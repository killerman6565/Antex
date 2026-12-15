import { replaceReasons, lateReasonList } from "../lib/reasons";
import express from "express";
import { requireAdmin } from "../lib/authorization";
import type { IRouter, Express, Request, Response, NextFunction } from "express";
import { sql } from "drizzle-orm";
import { db } from "./db";
import { whoIs } from "./quality";
import { storage, setInFullTolerance, deleteOrderCascade } from "./storage";
import { syncJobFromOrder, withAdvisoryLock, logDateChange } from "./jobs";
import { idList, sqlList } from "./idList";
import { garmentNames, reconcileOm, refAddName, refRemoveCustomer, refSetActive } from "../ref/readthrough";

type Row = Record<string, any>;
const rows = async (q: any): Promise<Row[]> => ((await db.execute(q)) as any).rows;

// key, stem, name, leadDays, critical, daysBeforeDispatch, qtyDependent, canSkip, isDispatch
type SeedStep = [string, string, string, number, boolean, number | null, boolean, boolean, boolean];
const SEED_STEPS: SeedStep[] = [
  ["s1", "Briefing", "Tech pack received", 0, true, null, false, false, false],
  ["s2", "Briefing", "Costing submitted", 3, true, null, false, false, false],
  ["s3", "Briefing", "Approval and PO raised", 7, true, null, false, false, false],
  ["labdip", "Briefing", "Lab dip approval", 0, true, null, false, true, false],
  ["s4", "Fit", "Pattern created", 7, true, null, false, false, false],
  ["s5", "Fit", "Fit sample created", 7, true, null, false, false, false],
  ["s6", "Fit", "Submission and approval", 3, true, null, false, false, false],
  ["s11", "Fit", "Approval", 3, true, null, false, false, false],
  ["s12", "PPS", "Approval & final amendments to pattern", 7, true, null, false, false, false],
  ["s13", "PPS", "PPS submission", 14, true, null, false, false, false],
  ["s14", "PPS", "PPS approval", 3, true, null, false, false, false],
  ["s15", "PPS", "Seal receiving", 7, true, null, false, false, false],
  ["s16", "Production", "Cutting", 0, true, null, true, false, false],
  ["s17a", "Production", "Sewing start", 0, true, null, true, false, false],
  ["s17", "Production", "Sewing end", 0, true, null, true, false, false],
  ["s18", "Production", "Packing", 0, true, null, true, false, false],
  ["s19", "Production", "Quality inspection (RBA)", 1, true, null, false, false, false],
  ["s20", "Production", "Book DC", 0, false, 14, false, false, false],
  ["s21", "Production", "Dispatch", 0, true, null, false, false, true],
];
const SEED_CUSTOMERS = ["Northwind Apparel", "Bluecrest Workwear", "Summit Uniforms"];
const SEED_LINES = ["Line 1", "Line 2", "Line 3", "Line 4", "Line 5", "Model Line 1", "Model Line 2"];
// Old per-step loss reasons. No longer used by the Critical Path (see DEFAULT_LATE_REASONS); kept so saved lists are not lost.
const DEFAULT_LOSS: Record<string, string[]> = {
  s1: [
    "Tech pack late (Customer)",
    "Tech pack incomplete or unclear (Customer)",
    "Style or spec changed (Customer)"
  ],
  s2: [
    "Waiting for fabric or trim prices (Supplier)",
    "Tech pack queries unresolved (Customer)",
    "Costing backlog (Internal)"
  ],
  s3: [
    "Customer approval delayed (Customer)",
    "Price renegotiation (Customer)",
    "PO not issued or amended (Customer)"
  ],
  labdip: [
    "Lab dip late from mill (Supplier)",
    "Lab dip rejected and redone (Supplier)",
    "Customer feedback late (Customer)"
  ],
  s4: [
    "Spec queries outstanding (Customer)",
    "Pattern error or rework (Internal)"
  ],
  s5: [
    "Sample fabric or trims not available (Supplier)",
    "Pattern late or incorrect (Internal)"
  ],
  s6: [
    "Courier delay (Logistics)",
    "Fit session postponed (Customer)",
    "Fit comments late (Customer)"
  ],
  s11: [
    "Sign-off delayed (Customer)",
    "Spec changed after fit (Customer)"
  ],
  s12: [
    "Fit comments unclear (Customer)",
    "Pattern or grading rework (Internal)"
  ],
  s13: [
    "Bulk fabric not received (Supplier)",
    "Bulk trims not received (Supplier)",
    "Courier delay (Logistics)"
  ],
  s14: [
    "Approval delayed (Customer)",
    "PPS comments late (Customer)",
    "Test or quality failure (Supplier)"
  ],
  s15: [
    "Supplier delay (Supplier)",
    "Lab dip rework (Supplier)",
    "Trims late (Supplier)",
    "Customer feedback late (Customer)",
    "Courier delay (Logistics)"
  ],
  s16: [
    "Fabric late (Supplier)",
    "Fabric quality issue (shading, shrinkage, faults) (Supplier)",
    "Markers not ready (Internal)",
    "Readiness check incomplete (Internal)",
    "Load-shedding or power outage (Internal)"
  ],
  s17: [
    "Line loading or capacity (Internal)",
    "Absenteeism or labour shortage (Internal)",
    "Machine breakdown (Internal)",
    "Trims short at the line (Supplier)",
    "Outwork late (print, embroidery) (Supplier)",
    "Rework (Internal)",
    "Load-shedding or power outage (Internal)"
  ],
  s18: [
    "Labels, swing tags or packaging late (Supplier)",
    "End-of-line QC rework (Internal)"
  ],
  s19: [
    "Inspection failed, rework needed (Internal)",
    "Inspector or booking not available (Customer)",
    "Documents incomplete (Internal)"
  ],
  s20: [
    "No DC slot available (Customer)",
    "Booking made late (Internal)"
  ],
  s21: [
    "Transport not available (Logistics)",
    "DC appointment moved (Customer)",
    "Documents or ASN issue (Internal)"
  ]
};
const DEFAULT_COMMON_LOSS = ["Knock-on from an earlier late step (Internal)","Capacity or resource shortage (Internal)","Other (add notes)"];
// One list of late reasons for the whole app: the Critical Path steps and the order form both use it. Admins add
// their own in Control Panel > Late reasons. "Knock-on from an earlier step" always comes first and "Other" last,
// and neither can be removed. Keep the client copy (modules/om/lib/lateReasons.ts) in step with this default.
const LATE_FIRST = "Knock-on from an earlier step";
const LATE_LAST = "Other";
export const DEFAULT_LATE_REASONS = [
  LATE_FIRST,
  "Customer approval late",
  "Sample or fit rejected",
  "Pattern rework",
  "Material late from supplier",
  "Trims late",
  "Line capacity full",
  "Machine breakdown",
  "Labour shortage",
  "Quality failure or rework",
  "Transport or booking delay",
  LATE_LAST,
];
const lateList = (v: any, cur: string[]): string[] => {
  if (!Array.isArray(v)) return cur;
  const seen = new Set<string>([LATE_FIRST.toLowerCase(), LATE_LAST.toLowerCase()]);
  const mid: string[] = [];
  for (const x of v) {
    const s = String(x).trim().replace(/\s+/g, " ").slice(0, 80);
    const k = s.toLowerCase();
    if (!s || seen.has(k)) continue;
    seen.add(k);
    mid.push(s);
  }
  return [LATE_FIRST, ...mid.slice(0, 58), LATE_LAST];
};

export const DEFAULT_SETTINGS = {
  lateReasons: DEFAULT_LATE_REASONS,
  sealLateReasons: ["Supplier delay", "Lab dip rework", "Trims late", "Customer feedback late", "Courier delay", "Other"],
  readinessItems: ["Material", "Cutting", "Prep", "Cotton", "Buttons", "Elastic", "Neck labels", "Washcare labels", "Vinyl stickers", "Tapes", "Fusing", "Seal sample"],
  inFullTolerancePct: 0,
  resubmitLeadDays: { Fit: 12, PPS: 14 } as Record<string, number>,
  lossReasons: DEFAULT_LOSS,
  commonLossReasons: DEFAULT_COMMON_LOSS,
};

// Resubmission lead times per stage, whole days from 0 to 365
const leadMap = (v: any, cur: Record<string, number>) => {
  if (!v || typeof v !== "object") return cur;
  const out: Record<string, number> = { ...cur };
  for (const k of ["Fit", "PPS"]) if (v[k] !== undefined) out[k] = Math.min(365, Math.max(0, Math.round(Number(v[k]) || 0)));
  return out;
};

// Loss reasons per step: { stepKey: [reason, ...] }
const lossMap = (v: any, cur: Record<string, string[]>) => {
  if (!v || typeof v !== "object") return cur;
  const out: Record<string, string[]> = {};
  for (const [k, list] of Object.entries(v)) {
    if (/^[a-z0-9_~-]{1,40}$/i.test(k) && Array.isArray(list)) out[k] = (list as any[]).map((x) => String(x).trim()).filter(Boolean).slice(0, 40);
  }
  return out;
};

export const cpReady: Promise<void> = (async () => {
  await db.execute(sql`CREATE TABLE IF NOT EXISTS cp_steps (key TEXT PRIMARY KEY, stem TEXT NOT NULL, name TEXT NOT NULL, lead_days INTEGER NOT NULL DEFAULT 0, critical BOOLEAN NOT NULL DEFAULT TRUE, days_before_dispatch INTEGER, qty_dependent BOOLEAN NOT NULL DEFAULT FALSE, can_skip BOOLEAN NOT NULL DEFAULT FALSE, is_dispatch BOOLEAN NOT NULL DEFAULT FALSE, position INTEGER NOT NULL, active BOOLEAN NOT NULL DEFAULT TRUE)`);
  await db.execute(sql`CREATE TABLE IF NOT EXISTS cp_customers (id SERIAL PRIMARY KEY, name TEXT NOT NULL UNIQUE, active BOOLEAN NOT NULL DEFAULT TRUE)`);
  await db.execute(sql`CREATE TABLE IF NOT EXISTS cp_lines (id SERIAL PRIMARY KEY, name TEXT NOT NULL UNIQUE, active BOOLEAN NOT NULL DEFAULT TRUE, position INTEGER NOT NULL DEFAULT 0)`);
  await db.execute(sql`CREATE TABLE IF NOT EXISTS cp_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`);
  await db.execute(sql`CREATE TABLE IF NOT EXISTS critical_path_actuals_v2 (order_id TEXT NOT NULL, step_key TEXT NOT NULL, actual_date TEXT NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), PRIMARY KEY (order_id, step_key))`);
  await db.execute(sql`ALTER TABLE cp_steps ADD COLUMN IF NOT EXISTS needs_outcome BOOLEAN NOT NULL DEFAULT FALSE`);
  // A step flagged this way takes its lead time from the order's expected production days (Sewing end).
  await db.execute(sql`ALTER TABLE cp_steps ADD COLUMN IF NOT EXISTS uses_production_days BOOLEAN NOT NULL DEFAULT FALSE`);
  // A step flagged this way is left off the critical path of a repeat style (pattern, fit and final pattern amendments).
  await db.execute(sql`ALTER TABLE cp_steps ADD COLUMN IF NOT EXISTS skip_on_repeat BOOLEAN NOT NULL DEFAULT FALSE`);
  await db.execute(sql`ALTER TABLE cp_steps ADD COLUMN IF NOT EXISTS needs_late_reason BOOLEAN NOT NULL DEFAULT FALSE`);
  await db.execute(sql`CREATE TABLE IF NOT EXISTS cp_step_details (order_id TEXT NOT NULL, step_key TEXT NOT NULL, skipped BOOLEAN NOT NULL DEFAULT FALSE, outcome TEXT, fail_reason TEXT, late_reason TEXT, PRIMARY KEY (order_id, step_key))`);
  await db.execute(sql`CREATE TABLE IF NOT EXISTS cp_order_details (order_id TEXT PRIMARY KEY, seal_not_required BOOLEAN NOT NULL DEFAULT FALSE, production_days INTEGER, duration_mode TEXT NOT NULL DEFAULT 'manual')`);
  // A repeat order reuses an approved pattern, so its Fit steps are left off the critical path.
  await db.execute(sql`ALTER TABLE cp_order_details ADD COLUMN IF NOT EXISTS is_repeat BOOLEAN NOT NULL DEFAULT FALSE`);
  await db.execute(sql`ALTER TABLE cp_steps ADD COLUMN IF NOT EXISTS needs_readiness BOOLEAN NOT NULL DEFAULT FALSE`);
  await db.execute(sql`ALTER TABLE cp_step_details ADD COLUMN IF NOT EXISTS late_notes TEXT`);
  await db.execute(sql`CREATE TABLE IF NOT EXISTS cp_readiness (order_id TEXT NOT NULL, item TEXT NOT NULL, status TEXT NOT NULL, PRIMARY KEY (order_id, item))`);
  await db.execute(sql`CREATE TABLE IF NOT EXISTS cp_readiness_override (order_id TEXT PRIMARY KEY, by_user TEXT NOT NULL, reason TEXT NOT NULL, at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
  if (!(await rows(sql`SELECT 1 FROM cp_settings WHERE key = 'p3_flags'`)).length) {
    await db.execute(sql`UPDATE cp_steps SET needs_readiness = TRUE WHERE key = 's16'`);
    await db.execute(sql`INSERT INTO cp_settings (key, value) VALUES ('p3_flags', '1') ON CONFLICT DO NOTHING`);
  }
  await db.execute(sql`CREATE TABLE IF NOT EXISTS cp_template_versions (id SERIAL PRIMARY KEY, steps TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
  await db.execute(sql`CREATE TABLE IF NOT EXISTS cp_order_template (order_id TEXT PRIMARY KEY, version_id INTEGER NOT NULL)`);
  await db.execute(sql`CREATE TABLE IF NOT EXISTS cp_attachments (id SERIAL PRIMARY KEY, order_id TEXT NOT NULL, step_key TEXT NOT NULL, filename TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL, data BYTEA NOT NULL, uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
  if (!(await rows(sql`SELECT 1 FROM cp_settings WHERE key = 'p2_flags'`)).length) {
    await db.execute(sql`UPDATE cp_steps SET needs_outcome = TRUE WHERE key IN ('s6', 's14')`);
    await db.execute(sql`UPDATE cp_steps SET needs_late_reason = TRUE WHERE key = 's15'`);
    await db.execute(sql`INSERT INTO cp_settings (key, value) VALUES ('p2_flags', '1') ON CONFLICT DO NOTHING`);
  }
  if (!(await rows(sql`SELECT 1 FROM cp_steps LIMIT 1`)).length) {
    let i = 0;
    for (const s of SEED_STEPS) {
      await db.execute(sql`INSERT INTO cp_steps (key, stem, name, lead_days, critical, days_before_dispatch, qty_dependent, can_skip, is_dispatch, position) VALUES (${s[0]}, ${s[1]}, ${s[2]}, ${s[3]}, ${s[4]}, ${s[5]}, ${s[6]}, ${s[7]}, ${s[8]}, ${i++})`);
    }
    await db.execute(sql`UPDATE cp_steps SET uses_production_days = TRUE WHERE key = 's17'`);
  }
  // One-off: split Sewing into Sewing start and Sewing end. Sewing keeps its key (s17) and its saved dates and becomes
  // Sewing end, whose lead time is the order's expected production days. Sewing start goes in front of it with 0 days,
  // straight after cutting. Orders keep the template they had until now (a template version is saved), then open
  // orders are moved to the new one, the same as Control Panel > Apply to open orders. Skipped if the saved template
  // does not have the standard sewing step; the step can then be added by hand in the Control Panel.
  try {
    if (!(await rows(sql`SELECT 1 FROM cp_settings WHERE key = 'p6_sewing_split'`)).length) {
      const sew = await rows(sql`SELECT position, stem FROM cp_steps WHERE key = 's17' AND active AND lower(name) = 'sewing'`);
      const already = await rows(sql`SELECT 1 FROM cp_steps WHERE active AND lower(name) LIKE 'sewing start%'`);
      if (sew.length && !already.length) {
        const pos = Number(sew[0].position);
        const before = (await rows(sql`SELECT * FROM cp_steps WHERE active ORDER BY position`)).map((r) => ({
          key: r.key, stem: r.stem, name: r.name, leadDays: r.lead_days, critical: r.critical,
          daysBeforeDispatch: r.days_before_dispatch, qtyDependent: r.qty_dependent, canSkip: r.can_skip, isDispatch: r.is_dispatch, needsOutcome: r.needs_outcome, needsLateReason: r.needs_late_reason, needsReadiness: r.needs_readiness,
        }));
        const ver = await rows(sql`INSERT INTO cp_template_versions (steps) VALUES (${JSON.stringify(before)}) RETURNING id`);
        await db.execute(sql`INSERT INTO cp_order_template (order_id, version_id) SELECT id::text, ${Number(ver[0].id)} FROM orders WHERE id::text NOT IN (SELECT order_id FROM cp_order_template)`);
        await db.execute(sql`UPDATE cp_steps SET position = position + 1 WHERE position >= ${pos}`);
        await db.execute(sql`INSERT INTO cp_steps (key, stem, name, lead_days, critical, days_before_dispatch, qty_dependent, can_skip, is_dispatch, position, active) VALUES ('s17a', ${String(sew[0].stem)}, 'Sewing start', 0, TRUE, NULL, TRUE, FALSE, FALSE, ${pos}, TRUE) ON CONFLICT (key) DO NOTHING`);
        await db.execute(sql`UPDATE cp_steps SET name = 'Sewing end', uses_production_days = TRUE WHERE key = 's17'`);
        await db.execute(sql`DELETE FROM cp_order_template WHERE order_id IN (SELECT id::text FROM orders WHERE status NOT IN ('Dispatched', 'Cancelled'))`);
      }
      await db.execute(sql`INSERT INTO cp_settings (key, value) VALUES ('p6_sewing_split', '1') ON CONFLICT DO NOTHING`);
    }
  } catch (e: any) { console.error("[controlPanel] sewing split skipped:", e.message); }
  if (!(await rows(sql`SELECT 1 FROM cp_customers LIMIT 1`)).length) {
    const names = new Set<string>(SEED_CUSTOMERS);
    try { for (const r of await rows(sql`SELECT DISTINCT client FROM orders WHERE client IS NOT NULL AND client <> ''`)) names.add(String(r.client)); } catch {}
    for (const n of Array.from(names)) await db.execute(sql`INSERT INTO cp_customers (name) VALUES (${n}) ON CONFLICT DO NOTHING`);
  }
  if (!(await rows(sql`SELECT 1 FROM cp_lines LIMIT 1`)).length) {
    let i = 0;
    for (const n of SEED_LINES) await db.execute(sql`INSERT INTO cp_lines (name, position) VALUES (${n}, ${i++}) ON CONFLICT DO NOTHING`);
  }
  try {
    await db.execute(sql`INSERT INTO critical_path_actuals_v2 (order_id, step_key, actual_date, updated_at) SELECT order_id, 's' || step_no::text, actual_date, updated_at FROM critical_path_actuals ON CONFLICT DO NOTHING`);
  } catch (e: any) { console.log("[controlPanel] no legacy actuals to migrate:", e.message); }
  // One-off: mark the steps a repeat style does not need, from Pattern created to Approval and final amendments to
  // pattern: every Fit step plus the final pattern amendments step. Editable afterwards in the Control Panel.
  try {
    if (!(await rows(sql`SELECT 1 FROM cp_settings WHERE key = 'p6_repeat_steps'`)).length) {
      await db.execute(sql`UPDATE cp_steps SET skip_on_repeat = TRUE WHERE active AND (lower(btrim(stem)) = 'fit' OR key = 's12' OR (lower(name) LIKE 'approval%' AND lower(name) LIKE '%final amendments%'))`);
      await db.execute(sql`INSERT INTO cp_settings (key, value) VALUES ('p6_repeat_steps', '1') ON CONFLICT DO NOTHING`);
    }
  } catch (e: any) { console.error("[controlPanel] repeat step flags skipped:", e.message); }

  // One-off tidies agreed on site, each run once (guarded by a cp_settings flag): items taken off the production
  // readiness check are removed from the saved list and from every order's saved checks.
  //  - Dri-sport: covered by the vinyl stickers.
  //  - Branding (in-house) and Branding (outsourced): branding is the vinyl stickers.
  const dropReadiness = async (flag: string, drop: RegExp) => {
    try {
      if ((await rows(sql`SELECT 1 FROM cp_settings WHERE key = ${flag}`)).length) return;
      const st = await rows(sql`SELECT value FROM cp_settings WHERE key = 'settings'`);
      if (st.length) {
        const cur = JSON.parse(st[0].value);
        if (Array.isArray(cur.readinessItems)) {
          cur.readinessItems = cur.readinessItems.filter((i: any) => !drop.test(String(i).trim()));
          await db.execute(sql`UPDATE cp_settings SET value = ${JSON.stringify(cur)} WHERE key = 'settings'`);
        }
      }
      for (const r of await rows(sql`SELECT DISTINCT item FROM cp_readiness`)) {
        if (drop.test(String(r.item).trim())) await db.execute(sql`DELETE FROM cp_readiness WHERE item = ${String(r.item)}`);
      }
      await db.execute(sql`INSERT INTO cp_settings (key, value) VALUES (${flag}, '1') ON CONFLICT DO NOTHING`);
    } catch (e: any) { console.error("[controlPanel] readiness tidy skipped (" + flag + "):", e.message); }
  };
  await dropReadiness("p6_drop_drisport", /^dri[\s-]?sport$/i);
  await dropReadiness("p6_drop_branding", /^branding\s*\((in-house|outsourced)\)$/i);
  try {
    const st = await rows(sql`SELECT value FROM cp_settings WHERE key = 'settings'`);
    if (st.length) setInFullTolerance(JSON.parse(st[0].value).inFullTolerancePct);
  } catch {}
})().catch((e) => { console.error("[controlPanel] init failed", e.message); });

export async function getActiveCustomerNames(): Promise<string[]> {
  await cpReady;
  await reconcileOm().catch((e: any) => console.error("[controlPanel] could not read Settings:", e.message));
  return (await rows(sql`SELECT name FROM cp_customers WHERE active ORDER BY name`)).map((r) => String(r.name));
}

const authed = (_req: Request, _res: Response, next: NextFunction) => next();

const adminOnly = requireAdmin;

const wrap = (fn: (req: Request, res: Response) => Promise<void | Response>) => async (req: Request, res: Response) => {
  try { await fn(req, res); } catch (e: any) { console.error("[controlPanel]", e.message); res.status(500).json({ message: e.message }); }
};

export async function getConfig() {
  await cpReady;
  // Customers and production lines come from Settings: bring this app's tables level with them first.
  let garments: string[] = [];
  try {
    await reconcileOm();
    garments = await garmentNames();
  } catch (e: any) { console.error("[controlPanel] could not read Settings:", e.message); }
  const steps = (await rows(sql`SELECT * FROM cp_steps WHERE active ORDER BY position`)).map((r) => ({
    key: r.key, stem: r.stem, name: r.name, leadDays: r.lead_days, critical: r.critical,
    daysBeforeDispatch: r.days_before_dispatch, qtyDependent: r.qty_dependent, canSkip: r.can_skip, isDispatch: r.is_dispatch, needsOutcome: r.needs_outcome, needsLateReason: r.needs_late_reason, needsReadiness: r.needs_readiness, usesProductionDays: !!r.uses_production_days, skipOnRepeat: !!r.skip_on_repeat,
  }));
  const customers = await rows(sql`SELECT id, name, active FROM cp_customers ORDER BY name`);
  const lines = await rows(sql`SELECT id, name, active FROM cp_lines ORDER BY position, id`);
  const s = await rows(sql`SELECT value FROM cp_settings WHERE key = 'settings'`);
  const settings: any = { ...DEFAULT_SETTINGS, ...(s[0] ? JSON.parse(s[0].value) : {}) };
  // The late reasons are kept in Settings, Reason lists (lib/reasons.ts); the list in this record is only a fallback.
  const lateFromCodes = await lateReasonList();
  if (lateFromCodes) settings.lateReasons = lateList(lateFromCodes, settings.lateReasons);
  const vm = await rows(sql`SELECT order_id, version_id FROM cp_order_template`);
  const orderVersion: Record<string, number> = {};
  for (const r of vm) orderVersion[String(r.order_id)] = Number(r.version_id);
  const used = new Set(Object.values(orderVersion));
  const versions: Record<string, any> = {};
  if (used.size) for (const v of await rows(sql`SELECT id, steps FROM cp_template_versions`)) if (used.has(Number(v.id))) versions[String(v.id)] = JSON.parse(v.steps);
  return { steps, customers, lines, garments, settings, versions, orderVersion };
}


function parseCsv(text: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') {
        if (text[i + 1] === '"') { cur += '"'; i++; } else q = false;
      } else cur += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(cur); cur = ""; }
    else if (c === "\n") { row.push(cur); out.push(row); row = []; cur = ""; }
    else if (c === "\r") { /* skip */ }
    else cur += c;
  }
  if (cur.length || row.length) { row.push(cur); out.push(row); }
  return out;
}

const dmy = (iso: string) => (iso ? iso.slice(8, 10) + "/" + iso.slice(5, 7) + "/" + iso.slice(0, 4) : "");
const garmentOf = (item: string) => {
  const s = item.toLowerCase();
  if (/(tee|t-shirt|crew|golfer|vest|top)/.test(s)) return "T-shirts";
  if (/(short|midthigh|mid thigh)/.test(s)) return "Shorts";
  return "Other";
};

// The customer the on-order report import books orders to (a fictional customer in the demo; set per client when this is used for real).
const ON_ORDER_CUSTOMER = "Karoo Outfitters";

// A commit runs under one lock and reads the existing orders only after it has the lock, so a double click cannot create every new order twice.
// An optional filter for the lists that are otherwise whole tables: ?orderIds=1,2,3 (only those orders) or ?open=1 (only orders that are not dispatched or cancelled). With neither, no filter.
const orderScope = (req: Request, col = "order_id") => {
  const ids = idList(req.query.orderIds);
  if (ids) return sql` WHERE ${sql.raw(col)} IN (${sqlList(ids)})`;
  if (String(req.query.open || "") === "1") return sql` WHERE ${sql.raw(col)} IN (SELECT id::text FROM orders WHERE COALESCE(status,'') !~* 'dispatch|cancel')`;
  return sql``;
};

export async function runMpsImport(text: string, from: string, commit: boolean, cancelMissing = false) {
  if (!commit) return runMpsImportInner(text, from, commit, cancelMissing);
  return withAdvisoryLock(718402, () => runMpsImportInner(text, from, commit, cancelMissing));
}

async function runMpsImportInner(text: string, from: string, commit: boolean, cancelMissing = false) {
  const fail = (m: string) => Object.assign(new Error(m), { status: 400 });
  const table = parseCsv(text.replace(/^\uFEFF/, ""));
  if (table.length < 2) throw fail("The file is empty");
  const head = table[0].map((h) => h.trim());
  const ix = (n: string) => head.indexOf(n);
  for (const need of ["PurchaseOrderNumber", "ItemDesc", "SupplierColor", "OrderQTY", "DeliveryDateFrom"]) {
    if (ix(need) < 0) throw fail("Column missing from the file: " + need);
  }
  const iso = (s: string) => { const m = /^(\d{4})\/(\d{2})\/(\d{2})$/.exec((s || "").trim()); return m ? m[1] + "-" + m[2] + "-" + m[3] : ""; };
  const val = (r: string[], n: string) => (ix(n) >= 0 ? (r[ix(n)] || "").trim() : "");
  type G = { po: string; item: string; colour: string; style: string; qty: number; from: string; to: string; stage: string; ship: string; dest: string };
  const groups = new Map<string, G>();
  let rowsTotal = 0;
  let rowsKept = 0;
  for (const r of table.slice(1)) {
    const po = val(r, "PurchaseOrderNumber");
    if (!po) continue;
    rowsTotal++;
    const d = iso(val(r, "DeliveryDateFrom"));
    if (!d || d < from) continue;
    rowsKept++;
    const item = val(r, "ItemDesc");
    const colour = val(r, "SupplierColor");
    const key = po + "|" + item + "|" + colour;
    const g = groups.get(key) || { po, item, colour, style: val(r, "SupplierStyleNo"), qty: 0, from: d, to: iso(val(r, "DeliveryDateTo")), stage: val(r, "Stage"), ship: iso(val(r, "ShipByDate")), dest: val(r, "DeliveryDestination") };
    g.qty += Number(val(r, "OrderQTY").replace(/[^0-9.-]/g, "")) || 0;
    groups.set(key, g);
  }
  const ex = await rows(sql`SELECT id, order_no, style_name, ordered_quantity, delivery_date, status FROM orders WHERE client = ${ON_ORDER_CUSTOMER}`);
  const byPo = new Map<string, Row>();
  for (const e of ex) byPo.set(String(e.order_no).trim(), e);
  const fresh: G[] = [];
  const changed: { id: number; g: G; was: { qty: number; date: string } }[] = [];
  let unchanged = 0;
  let locked = 0;
  for (const g of Array.from(groups.values())) {
    const e = byPo.get(g.po);
    if (!e) { fresh.push(g); continue; }
    if (e.status === "Dispatched" || e.status === "Cancelled") { locked++; continue; }
    if (Number(e.ordered_quantity) !== g.qty || String(e.delivery_date) !== g.from) changed.push({ id: e.id, g, was: { qty: Number(e.ordered_quantity), date: String(e.delivery_date) } });
    else unchanged++;
  }
  const inFile = new Set(Array.from(groups.values()).map((g) => g.po));
  const missing = ex.filter((e) => e.status !== "Dispatched" && e.status !== "Cancelled" && String(e.delivery_date) >= from && !inFile.has(String(e.order_no).trim()));
  const note = (g: G) => "Customer on-order report. Stage: " + g.stage + ". Delivery window " + dmy(g.from) + " to " + dmy(g.to) + ". Ship by " + dmy(g.ship) + ". " + g.dest + ".";
  if (commit) {
    await db.execute(sql`INSERT INTO cp_customers (name) VALUES (${ON_ORDER_CUSTOMER}) ON CONFLICT DO NOTHING`);
    for (const g of fresh) {
      await storage.createOrder({
        client: ON_ORDER_CUSTOMER, deliveryDate: g.from, orderNo: g.po, styleName: g.item, description: g.style, colour: g.colour,
        orderedQuantity: g.qty, materialDeliveryDate: "", cutQuantity: 0, dispatchedQuantity: 0, variances: 0,
        garmentType: garmentOf(g.item), orderType: "CMT", status: "Awaiting material", comments: note(g),
        dispatchedDate: null, lateReason: null, noDeliveryDate: false, trimsOnTime: null,
        productionStartDate: null, productionEndDate: null, productionLines: [], priority: "Medium",
      } as any);
    }
    for (const c of changed) {
      await db.execute(sql`UPDATE orders SET ordered_quantity = ${c.g.qty}, delivery_date = ${c.g.from}, balance = ${c.g.qty} - COALESCE(dispatched_quantity, 0) WHERE id = ${c.id}`);
      // Keep the unit rows in step with the new quantity, and log a moved delivery date as the order screen does.
      await syncJobFromOrder(Number(c.id));
      await logDateChange(Number(c.id), c.was.date, c.g.from, "On-order report import", "Date changed by the on-order report import");
    }
    if (cancelMissing) {
      for (const m of missing) await db.execute(sql`UPDATE orders SET status = 'Cancelled' WHERE id = ${m.id}`);
    }
  }
  const all = Array.from(groups.values());
  return {
    committed: commit, from, rowsTotal, rowsKept, rowsExcluded: rowsTotal - rowsKept,
    orders: all.length, units: all.reduce((s, g) => s + g.qty, 0),
    earliest: all.length ? all.map((g) => g.from).sort()[0] : null, latest: all.length ? all.map((g) => g.from).sort().slice(-1)[0] : null,
    newCount: fresh.length, changedCount: changed.length, unchangedCount: unchanged, lockedCount: locked,
    missingCount: missing.length, cancelledCount: commit && cancelMissing ? missing.length : 0,
    sampleMissing: missing.slice(0, 8).map((m) => ({ po: String(m.order_no), item: String(m.style_name || ""), qty: Number(m.ordered_quantity), date: String(m.delivery_date) })),
    sampleNew: fresh.slice(0, 6).map((g) => ({ po: g.po, item: g.item, colour: g.colour, qty: g.qty, date: g.from })),
    sampleChanged: changed.slice(0, 6).map((c) => ({ po: c.g.po, item: c.g.item, qty: c.g.qty, was: c.was, date: c.g.from })),
  };
}


export async function orderStepFlags(orderId: string, stepKey: string) {
  const m = await rows(sql`SELECT version_id FROM cp_order_template WHERE order_id = ${orderId}`);
  if (m.length) {
    const v = await rows(sql`SELECT steps FROM cp_template_versions WHERE id = ${m[0].version_id}`);
    const s = v.length ? (JSON.parse(v[0].steps) as any[]).find((x) => x.key === stepKey) : null;
    if (s) return { dispatch: !!s.isDispatch, gate: !!s.needsReadiness };
  }
  const l = await rows(sql`SELECT is_dispatch, needs_readiness FROM cp_steps WHERE key = ${stepKey}`);
  return { dispatch: !!l[0]?.is_dispatch, gate: !!l[0]?.needs_readiness };
}


const WB_PRIORITY: Record<string, string> = { urgent: "High", high: "High", normal: "Medium", low: "Low" };
const wbStatus = (v: string) => {
  const t = String(v || "").trim().toLowerCase();
  if (t === "ready") return "ready";
  if (t === "not ready" || t === "partial" || t === "blocked") return "not_ready";
  if (t === "not required" || t === "n/a") return "not_required";
  return null;
};
const itemKey = (s: string) => s.toLowerCase().replace(/\(x\)/g, "").replace(/[^a-z]/g, "");

export async function runWorkbookImport(input: any[], commit: boolean) {
  await cpReady;
  const cfg: any = await getConfig();
  const items = (cfg.settings.readinessItems || []) as string[];
  const lineNames = cfg.lines.filter((l: any) => l.active).map((l: any) => String(l.name));
  const byKey = new Map(items.map((i) => [itemKey(i), i]));
  const res = { rows: input.length, matched: 0, notFound: [] as string[], startDates: 0, lines: 0, priorities: 0, statuses: 0, readinessItems: 0 };
  for (const r of input) {
    const po = String(r.po || "").trim();
    if (!po) continue;
    const o = (await rows(sql`SELECT id, status FROM orders WHERE order_no = ${po}`))[0];
    if (!o) { res.notFound.push(po); continue; }
    res.matched++;
    const id = Number(o.id);
    const open = o.status !== "Dispatched" && o.status !== "Cancelled";
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(r.start || ""))) {
      res.startDates++;
      if (commit) await db.execute(sql`UPDATE orders SET production_start_date = ${String(r.start)} WHERE id = ${id}`);
    }
    const pick = String(r.line || "").split(/[+,\/|]/).map((x) => x.trim()).filter((x) => lineNames.includes(x));
    if (pick.length) {
      res.lines++;
      if (commit) await db.execute(sql`UPDATE orders SET production_lines = ${pick.join("|")} WHERE id = ${id}`);
    }
    const pr = WB_PRIORITY[String(r.priority || "").trim().toLowerCase()];
    if (pr) {
      res.priorities++;
      if (commit) await db.execute(sql`UPDATE orders SET priority = ${pr} WHERE id = ${id}`);
    }
    const os = String(r.orderStatus || "").trim().toLowerCase();
    let next: string | null = null;
    if (open && (os === "order on hold" || os === "blocked")) next = "Paused";
    else if (open && o.status === "Awaiting material" && wbStatus(r.material) === "ready") next = "Material received";
    if (next && next !== o.status) {
      res.statuses++;
      if (commit) await db.execute(sql`UPDATE orders SET status = ${next} WHERE id = ${id}`);
    }
    const checks: [string, string][] = [["Material", r.material], ["Cutting", r.cutting], ["Prep", r.prep]];
    for (const [k, v] of Object.entries(r.trims || {})) checks.push([k, String(v)]);
    for (const [name, v] of checks) {
      const item = byKey.get(itemKey(name));
      const st = wbStatus(v);
      if (!item || !st) continue;
      res.readinessItems++;
      if (commit) await db.execute(sql`INSERT INTO cp_readiness (order_id, item, status) VALUES (${String(id)}, ${item}, ${st}) ON CONFLICT (order_id, item) DO UPDATE SET status = EXCLUDED.status`);
    }
  }
  return { committed: commit, ...res };
}

export async function readinessState(orderId: string) {
  const list = ((await getConfig()).settings.readinessItems || []) as string[];
  const st = await rows(sql`SELECT item, status FROM cp_readiness WHERE order_id = ${orderId}`);
  const m = new Map(st.map((r) => [String(r.item), String(r.status)]));
  const sd = await rows(sql`SELECT seal_not_required FROM cp_order_details WHERE order_id = ${orderId}`);
  const eff = sd[0]?.seal_not_required ? list.filter((i) => !/^seal/i.test(i)) : list;
  return { list: eff, open: eff.filter((i) => m.get(i) !== "ready" && m.get(i) !== "not_required") };
}


export function registerControlPanel(app: IRouter) {
  app.get("/config", authed, wrap(async (_req, res) => { res.json(await getConfig()); }));

  for (const kind of ["customers", "lines"] as const) {
    app.post("/config/" + kind, adminOnly, wrap(async (req, res): Promise<void | Response> => {
      const name = String(req.body?.name ?? "").trim();
      if (!name || name.length > 80) return res.status(400).json({ message: "Enter a name of up to 80 characters" });
      await cpReady;
      // The list lives in Settings. An add from here goes there, then this app's table is brought level with it.
      await refAddName(kind, name);
      res.json(await getConfig());
    }));
    app.patch("/config/" + kind + "/:id", adminOnly, wrap(async (req, res): Promise<void | Response> => {
      const id = parseInt(String(req.params.id), 10);
      if (isNaN(id)) return res.status(400).json({ message: "Bad id" });
      const active = !!req.body?.active;
      await cpReady;
      const row = kind === "lines" ? await rows(sql`SELECT name FROM cp_lines WHERE id = ${id}`) : await rows(sql`SELECT name FROM cp_customers WHERE id = ${id}`);
      if (!row.length) return res.status(404).json({ message: "Not found" });
      await refSetActive(kind, String(row[0].name), active);
      res.json(await getConfig());
    }));
  }

  // Merge a duplicate customer into another: its orders move across, its factory capacity share is added to the other
  // customer's, and the duplicate is removed. Nothing else is deleted.
  app.post("/config/customers/:id/merge", adminOnly, wrap(async (req, res): Promise<void | Response> => {
    const id = parseInt(String(req.params.id), 10);
    const intoId = parseInt(String(req.body?.intoId), 10);
    if (isNaN(id) || isNaN(intoId) || id === intoId) return res.status(400).json({ message: "Choose a different customer to merge into" });
    await cpReady;
    const a = await rows(sql`SELECT name FROM cp_customers WHERE id = ${id}`);
    const b = await rows(sql`SELECT name FROM cp_customers WHERE id = ${intoId}`);
    if (!a.length || !b.length) return res.status(404).json({ message: "Customer not found" });
    const from = String(a[0].name);
    const to = String(b[0].name);
    const capacity = !!(await rows(sql`SELECT to_regclass('factory_capacity_settings') AS r`))[0]?.r;
    let moved = 0;
    await db.transaction(async (tx) => {
      const u: any = await tx.execute(sql`UPDATE orders SET client = ${to} WHERE client = ${from}`);
      moved = Number(u.rowCount) || 0;
      if (capacity) {
        const cap: any = await tx.execute(sql`SELECT allocations FROM factory_capacity_settings WHERE id = 1`);
        if (cap.rows.length) {
          const alloc = JSON.parse(cap.rows[0].allocations || "{}");
          if (alloc[from] !== undefined) {
            alloc[to] = (Number(alloc[to]) || 0) + (Number(alloc[from]) || 0);
            delete alloc[from];
            await tx.execute(sql`UPDATE factory_capacity_settings SET allocations = ${JSON.stringify(alloc)}, updated_at = NOW() WHERE id = 1`);
          }
        }
      }
      await tx.execute(sql`DELETE FROM cp_customers WHERE id = ${id}`);
      await tx.execute(sql`UPDATE cp_customers SET active = TRUE WHERE id = ${intoId}`);
    });
    await refRemoveCustomer(from).catch(() => undefined); // the duplicate must not come back from Settings
    console.log("[controlPanel] merged customer", from, "into", to, "-", moved, "orders moved");
    res.json({ ...(await getConfig()), merged: { from, to, orders: moved } });
  }));

  // Delete a customer for good, with every one of its orders and all data linked to those orders.
  // The customer name must be sent as ?confirm=<name> so it cannot happen by accident.
  app.delete("/config/customers/:id", adminOnly, wrap(async (req, res): Promise<void | Response> => {
    const id = parseInt(String(req.params.id), 10);
    if (isNaN(id)) return res.status(400).json({ message: "Bad id" });
    await cpReady;
    const c = await rows(sql`SELECT name FROM cp_customers WHERE id = ${id}`);
    if (!c.length) return res.status(404).json({ message: "Customer not found" });
    const name = String(c[0].name);
    if (String(req.query.confirm ?? "") !== name) return res.status(400).json({ message: "Type the customer name exactly to confirm" });
    const exists = async (t: string) => !!(await rows(sql`SELECT to_regclass(${t}) AS r`))[0]?.r;
    const capacity = await exists("factory_capacity_settings");
    let deletedOrders = 0;
    await db.transaction(async (tx) => {
      // The same clean-up as deleting one order (storage.ts), for every order of this customer.
      const ids: any = await tx.execute(sql`SELECT id FROM orders WHERE client = ${name}`);
      deletedOrders = await deleteOrderCascade(tx, ids.rows.map((r: any) => Number(r.id)));
      await tx.execute(sql`DELETE FROM cp_customers WHERE id = ${id}`);
      if (capacity) await tx.execute(sql`UPDATE factory_capacity_settings SET allocations = (allocations::jsonb - ${name})::text`);
    });
    await refRemoveCustomer(name).catch(() => undefined); // and from Settings, or it would be added back
    console.log("[controlPanel] deleted customer", name, "and", deletedOrders, "orders");
    res.json({ ...(await getConfig()), deletedCustomer: name, deletedOrders });
  }));

  app.put("/config/steps", adminOnly, wrap(async (req, res): Promise<void | Response> => {
    const list = req.body?.steps;
    if (!Array.isArray(list) || !list.length || list.length > 80) return res.status(400).json({ message: "Provide between 1 and 80 steps" });
    const out: any[] = [];
    for (let i = 0; i < list.length; i++) {
      const s = list[i] || {};
      const n = "Step " + (i + 1) + ": ";
      const name = String(s.name ?? "").trim();
      const stem = String(s.stem ?? "").trim();
      if (!name || !stem) return res.status(400).json({ message: n + "name and stage are required" });
      const lead = Number(s.leadDays);
      if (!Number.isInteger(lead) || lead < 0 || lead > 365) return res.status(400).json({ message: n + "lead time must be whole days from 0 to 365" });
      const critical = !!s.critical;
      const raw = s.daysBeforeDispatch;
      const dbd = raw === null || raw === undefined || raw === "" ? null : Number(raw);
      if (!critical && (dbd === null || !Number.isInteger(dbd) || dbd < 0 || dbd > 365)) return res.status(400).json({ message: n + "a parallel step needs whole days before dispatch" });
      const key = /^[a-z0-9_-]{1,40}$/.test(String(s.key ?? "")) ? String(s.key) : "c" + Date.now().toString(36) + i;
      out.push({ key, stem, name, lead, critical, dbd: critical ? null : dbd, qty: !!s.qtyDependent, skip: !!s.canSkip, disp: !!s.isDispatch, outc: !!s.needsOutcome, late: !!s.needsLateReason, gate: !!s.needsReadiness, prod: !!s.usesProductionDays, rep: !!s.skipOnRepeat });
    }
    if (new Set(out.map((o) => o.key)).size !== out.length) return res.status(400).json({ message: "Duplicate step keys" });
    const d = out.filter((o) => o.disp);
    if (d.length !== 1 || !d[0].critical) return res.status(400).json({ message: "Exactly one critical step must be marked as Dispatch" });
    await cpReady;
    const cur = (await getConfig()).steps as any[];
    const norm = (a: any[]) => JSON.stringify(a.map((x) => [x.key, x.stem, x.name, x.leadDays ?? x.lead, !!x.critical, x.daysBeforeDispatch ?? x.dbd ?? null, !!(x.qtyDependent ?? x.qty), !!(x.canSkip ?? x.skip), !!(x.isDispatch ?? x.disp), !!(x.needsOutcome ?? x.outc), !!(x.needsLateReason ?? x.late), !!(x.needsReadiness ?? x.gate), !!(x.usesProductionDays ?? x.prod), !!(x.skipOnRepeat ?? x.rep)]));
    if (norm(cur) !== norm(out)) {
      const ver = await rows(sql`INSERT INTO cp_template_versions (steps) VALUES (${JSON.stringify(cur)}) RETURNING id`);
      await db.execute(sql`INSERT INTO cp_order_template (order_id, version_id) SELECT id::text, ${Number(ver[0].id)} FROM orders WHERE id::text NOT IN (SELECT order_id FROM cp_order_template)`);
    }
    await db.transaction(async (tx) => {
      await tx.execute(sql`UPDATE cp_steps SET active = FALSE`);
      for (let i = 0; i < out.length; i++) {
        const o = out[i];
        await tx.execute(sql`INSERT INTO cp_steps (key, stem, name, lead_days, critical, days_before_dispatch, qty_dependent, can_skip, is_dispatch, position, active, needs_outcome, needs_late_reason, needs_readiness, uses_production_days, skip_on_repeat) VALUES (${o.key}, ${o.stem}, ${o.name}, ${o.lead}, ${o.critical}, ${o.dbd}, ${o.qty}, ${o.skip}, ${o.disp}, ${i}, TRUE, ${o.outc}, ${o.late}, ${o.gate}, ${o.prod}, ${o.rep}) ON CONFLICT (key) DO UPDATE SET stem = EXCLUDED.stem, name = EXCLUDED.name, lead_days = EXCLUDED.lead_days, critical = EXCLUDED.critical, days_before_dispatch = EXCLUDED.days_before_dispatch, qty_dependent = EXCLUDED.qty_dependent, can_skip = EXCLUDED.can_skip, is_dispatch = EXCLUDED.is_dispatch, position = EXCLUDED.position, active = TRUE, needs_outcome = EXCLUDED.needs_outcome, needs_late_reason = EXCLUDED.needs_late_reason, needs_readiness = EXCLUDED.needs_readiness, uses_production_days = EXCLUDED.uses_production_days, skip_on_repeat = EXCLUDED.skip_on_repeat`);
      }
    });
    res.json(await getConfig());
  }));

  app.put("/config/settings", adminOnly, wrap(async (req, res) => {
    const b = req.body || {};
    const strs = (v: any) => Array.isArray(v) ? v.map((x) => String(x).trim()).filter(Boolean).slice(0, 60) : null;
    await cpReady;
    const cur = (await getConfig()).settings;
    const next = {
      sealLateReasons: strs(b.sealLateReasons) ?? cur.sealLateReasons,
      readinessItems: strs(b.readinessItems) ?? cur.readinessItems,
      inFullTolerancePct: b.inFullTolerancePct === undefined ? cur.inFullTolerancePct : Math.min(100, Math.max(0, Number(b.inFullTolerancePct) || 0)),
      resubmitLeadDays: leadMap(b.resubmitLeadDays, cur.resubmitLeadDays),
      lossReasons: lossMap(b.lossReasons, cur.lossReasons),
      commonLossReasons: strs(b.commonLossReasons) ?? cur.commonLossReasons,
      lateReasons: lateList(b.lateReasons, cur.lateReasons),
    };
    if (b.lateReasons !== undefined) await replaceReasons("late", next.lateReasons.map((n: string) => ({ name: n })));
    await db.execute(sql`INSERT INTO cp_settings (key, value) VALUES ('settings', ${JSON.stringify(next)}) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`);
    setInFullTolerance(next.inFullTolerancePct);
    res.json(await getConfig());
  }));

  app.get("/critical-path", authed, wrap(async (req, res) => {
    await cpReady;
    const r = await rows(sql`SELECT order_id, step_key, actual_date FROM critical_path_actuals_v2${orderScope(req)}`);
    res.json(r.map((x) => ({ orderId: x.order_id, stepKey: x.step_key, actualDate: x.actual_date })));
  }));
  app.put("/critical-path/:orderId/:stepKey", authed, wrap(async (req, res): Promise<void | Response> => {
    await cpReady;
    const { orderId, stepKey } = req.params;
    const date = req.body?.actualDate;
    if (!date) {
      await db.execute(sql`DELETE FROM critical_path_actuals_v2 WHERE order_id = ${orderId} AND step_key = ${stepKey}`);
      return res.json({ ok: true });
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date))) return res.status(400).json({ message: "Date must be YYYY-MM-DD" });
    const flags = await orderStepFlags(String(orderId), String(stepKey));
    const isDisp = flags.dispatch;
    if (isDisp) {
      const q = await rows(sql`SELECT dispatched_quantity FROM orders WHERE id = ${parseInt(String(orderId), 10) || 0}`);
      if (!q.length || !(Number(q[0].dispatched_quantity) > 0)) return res.status(400).json({ message: "Enter the dispatched quantity before recording the dispatch date" });
    }
    const gated = flags.gate;
    if (gated) {
      const rs = await readinessState(String(orderId));
      if (rs.open.length) {
        const ov = await rows(sql`SELECT 1 FROM cp_readiness_override WHERE order_id = ${String(orderId)}`);
        if (!ov.length) return res.status(400).json({ message: "The production readiness check is incomplete (" + rs.open.length + " open). Complete it or record a manager override first." });
      }
    }
    await db.execute(sql`INSERT INTO critical_path_actuals_v2 (order_id, step_key, actual_date) VALUES (${orderId}, ${stepKey}, ${String(date)}) ON CONFLICT (order_id, step_key) DO UPDATE SET actual_date = EXCLUDED.actual_date, updated_at = NOW()`);
    res.json({ ok: true });
  }));


  app.get("/cp-details", authed, wrap(async (req, res) => {
    await cpReady;
    const st = await rows(sql`SELECT order_id, step_key, skipped, outcome, fail_reason, late_reason, late_notes FROM cp_step_details${orderScope(req)}`);
    const od = await rows(sql`SELECT order_id, seal_not_required, production_days, duration_mode, is_repeat FROM cp_order_details${orderScope(req)}`);
    res.json({
      steps: st.map((x) => ({ orderId: x.order_id, stepKey: x.step_key, skipped: x.skipped, outcome: x.outcome, failReason: x.fail_reason, lateReason: x.late_reason, lateNotes: x.late_notes })),
      orders: od.map((x) => ({ orderId: x.order_id, sealNotRequired: x.seal_not_required, productionDays: x.production_days, durationMode: x.duration_mode, isRepeat: !!x.is_repeat })),
    });
  }));

  app.put("/cp-details/step/:orderId/:stepKey", authed, wrap(async (req, res): Promise<void | Response> => {
    await cpReady;
    const orderId = String(req.params.orderId);
    const stepKey = String(req.params.stepKey);
    const b = req.body || {};
    const cur: any = (await rows(sql`SELECT * FROM cp_step_details WHERE order_id = ${orderId} AND step_key = ${stepKey}`))[0] || {};
    const skipped = b.skipped === undefined ? !!cur.skipped : !!b.skipped;
    const outcome = b.outcome === undefined ? (cur.outcome ?? null) : b.outcome;
    let failReason = b.failReason === undefined ? (cur.fail_reason ?? null) : b.failReason;
    const lateReason = b.lateReason === undefined ? (cur.late_reason ?? null) : b.lateReason;
    const lateNotes = b.lateNotes === undefined ? (cur.late_notes ?? null) : (String(b.lateNotes ?? "").trim() || null);
    if (b.lateReason !== undefined && b.lateReason !== null && b.lateReason !== "") {
      // Only reasons from the shared list, or the reason already saved on this step (older data keeps working).
      const allowed = ((await getConfig()).settings.lateReasons || []) as string[];
      if (!allowed.includes(String(b.lateReason)) && String(b.lateReason) !== String(cur.late_reason ?? "")) {
        return res.status(400).json({ message: "Choose a reason from the late reasons list" });
      }
    }
    if (outcome !== null && !["pass", "fail", "resubmit", "cancel"].includes(outcome)) return res.status(400).json({ message: "Unknown approval status" });
    if (["fail", "resubmit", "cancel"].includes(outcome) && !String(failReason ?? "").trim()) return res.status(400).json({ message: "Enter notes for a resubmission or failure" });
    if (!["fail", "resubmit", "cancel"].includes(outcome)) failReason = null;
    await db.execute(sql`INSERT INTO cp_step_details (order_id, step_key, skipped, outcome, fail_reason, late_reason, late_notes) VALUES (${orderId}, ${stepKey}, ${skipped}, ${outcome}, ${failReason}, ${lateReason}, ${lateNotes}) ON CONFLICT (order_id, step_key) DO UPDATE SET skipped = EXCLUDED.skipped, outcome = EXCLUDED.outcome, fail_reason = EXCLUDED.fail_reason, late_reason = EXCLUDED.late_reason, late_notes = EXCLUDED.late_notes`);
    res.json({ ok: true });
  }));

  app.put("/cp-details/order/:orderId", authed, wrap(async (req, res): Promise<void | Response> => {
    await cpReady;
    const orderId = String(req.params.orderId);
    const b = req.body || {};
    const cur: any = (await rows(sql`SELECT * FROM cp_order_details WHERE order_id = ${orderId}`))[0] || {};
    // A repeat style does not need a seal, so switching Repeat style on or off switches "seal not required" with it,
    // unless the request sets seal not required itself.
    const seal = b.sealNotRequired !== undefined ? !!b.sealNotRequired : b.isRepeat !== undefined ? !!b.isRepeat : !!cur.seal_not_required;
    let days: any = b.productionDays === undefined ? (cur.production_days ?? null) : b.productionDays;
    if (days === "" || days === undefined) days = null;
    if (days !== null) {
      days = Number(days);
      if (!Number.isInteger(days) || days < 0 || days > 365) return res.status(400).json({ message: "Production duration must be whole days from 0 to 365" });
    }
    const repeat = b.isRepeat === undefined ? !!cur.is_repeat : !!b.isRepeat;
    await db.execute(sql`INSERT INTO cp_order_details (order_id, seal_not_required, production_days, duration_mode, is_repeat) VALUES (${orderId}, ${seal}, ${days}, 'manual', ${repeat}) ON CONFLICT (order_id) DO UPDATE SET seal_not_required = EXCLUDED.seal_not_required, production_days = EXCLUDED.production_days, is_repeat = EXCLUDED.is_repeat`);
    res.json({ ok: true });
  }));


  app.get("/cp-attachments", authed, wrap(async (req, res) => {
    await cpReady;
    const r = await rows(sql`SELECT id, order_id, step_key, filename, size, uploaded_at FROM cp_attachments${orderScope(req)} ORDER BY id`);
    res.json(r.map((x) => ({ id: x.id, orderId: x.order_id, stepKey: x.step_key, filename: x.filename, size: x.size, uploadedAt: x.uploaded_at })));
  }));

  app.post("/cp-attachments/:orderId/:stepKey", authed, express.raw({ type: "*/*", limit: "8mb" }), wrap(async (req, res): Promise<void | Response> => {
    await cpReady;
    const buf = req.body as Buffer;
    if (!Buffer.isBuffer(buf) || !buf.length) return res.status(400).json({ message: "No file received" });
    if (buf.length > 5 * 1024 * 1024) return res.status(413).json({ message: "The file is larger than 5 MB" });
    let name = "document";
    try { name = decodeURIComponent(String(req.headers["x-filename"] || "document")).slice(0, 200); } catch {}
    const mime = String(req.headers["x-mime"] || "").slice(0, 100);
    if (!/^(application\/pdf|image\/(jpeg|png|webp))$/.test(mime)) return res.status(400).json({ message: "Attach a PDF or a photo (JPEG or PNG)" });
    await db.execute(sql`INSERT INTO cp_attachments (order_id, step_key, filename, mime, size, data) VALUES (${String(req.params.orderId)}, ${String(req.params.stepKey)}, ${name}, ${mime}, ${buf.length}, ${buf})`);
    res.json({ ok: true });
  }));

  app.get("/cp-attachments/file/:id", authed, wrap(async (req, res): Promise<void | Response> => {
    await cpReady;
    const r = await rows(sql`SELECT filename, mime, data FROM cp_attachments WHERE id = ${parseInt(String(req.params.id), 10) || 0}`);
    if (!r.length) return res.status(404).json({ message: "Not found" });
    res.setHeader("Content-Type", r[0].mime);
    res.setHeader("Content-Disposition", "inline; filename*=UTF-8''" + encodeURIComponent(r[0].filename));
    res.send(r[0].data);
  }));

  app.delete("/cp-attachments/:id", authed, wrap(async (req, res) => {
    await cpReady;
    await db.execute(sql`DELETE FROM cp_attachments WHERE id = ${parseInt(String(req.params.id), 10) || 0}`);
    res.json({ ok: true });
  }));


  app.post("/import/mps", adminOnly, express.text({ type: "*/*", limit: "6mb" }), async (req, res) => {
    try {
      await cpReady;
      const from = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.from)) ? String(req.query.from) : "2026-01-01";
      res.json(await runMpsImport(String(req.body || ""), from, req.query.commit === "1", req.query.cancelMissing === "1"));
    } catch (e: any) {
      console.error("[import]", e.message);
      res.status(e.status || 500).json({ message: e.message });
    }
  });


  app.get("/cp-readiness", authed, wrap(async (req, res) => {
    await cpReady;
    const a = await rows(sql`SELECT order_id, item, status FROM cp_readiness${orderScope(req)}`);
    const o = await rows(sql`SELECT order_id, by_user, reason, at FROM cp_readiness_override${orderScope(req)}`);
    res.json({
      items: a.map((x) => ({ orderId: x.order_id, item: x.item, status: x.status })),
      overrides: o.map((x) => ({ orderId: x.order_id, by: x.by_user, reason: x.reason, at: new Date(x.at).toISOString() })),
    });
  }));

  app.put("/cp-readiness/:orderId/all", authed, wrap(async (req, res): Promise<void | Response> => {
    await cpReady;
    const orderId = String(req.params.orderId);
    const status = String(req.body?.status || "");
    if (!["ready", "not_ready", "not_required"].includes(status)) return res.status(400).json({ message: "Bad status" });
    for (const item of ((await getConfig()).settings.readinessItems || []) as string[]) {
      await db.execute(sql`INSERT INTO cp_readiness (order_id, item, status) VALUES (${orderId}, ${item}, ${status}) ON CONFLICT (order_id, item) DO UPDATE SET status = EXCLUDED.status`);
    }
    res.json({ ok: true });
  }));

  app.put("/cp-readiness/:orderId/override", authed, wrap(async (req, res): Promise<void | Response> => {
    await cpReady;
    const orderId = String(req.params.orderId);
    const reason = String(req.body?.reason || "").trim();
    if (reason.length < 3) return res.status(400).json({ message: "Enter a reason for the override" });
    const by = await whoIs(req);
    await db.execute(sql`INSERT INTO cp_readiness_override (order_id, by_user, reason) VALUES (${orderId}, ${by}, ${reason}) ON CONFLICT (order_id) DO UPDATE SET by_user = EXCLUDED.by_user, reason = EXCLUDED.reason, at = NOW()`);
    res.json({ ok: true });
  }));

  app.delete("/cp-readiness/:orderId/override", authed, wrap(async (req, res) => {
    await cpReady;
    await db.execute(sql`DELETE FROM cp_readiness_override WHERE order_id = ${String(req.params.orderId)}`);
    res.json({ ok: true });
  }));

  app.put("/cp-readiness/:orderId", authed, wrap(async (req, res): Promise<void | Response> => {
    await cpReady;
    const orderId = String(req.params.orderId);
    const item = String(req.body?.item || "").trim();
    const status = req.body?.status;
    if (!item) return res.status(400).json({ message: "Item required" });
    if (status === null || status === undefined) {
      await db.execute(sql`DELETE FROM cp_readiness WHERE order_id = ${orderId} AND item = ${item}`);
      return res.json({ ok: true });
    }
    if (!["ready", "not_ready", "not_required"].includes(status)) return res.status(400).json({ message: "Bad status" });
    await db.execute(sql`INSERT INTO cp_readiness (order_id, item, status) VALUES (${orderId}, ${item}, ${status}) ON CONFLICT (order_id, item) DO UPDATE SET status = EXCLUDED.status`);
    res.json({ ok: true });
  }));


  app.post("/config/steps/apply-open", adminOnly, wrap(async (_req, res) => {
    await cpReady;
    await db.execute(sql`DELETE FROM cp_order_template WHERE order_id IN (SELECT id::text FROM orders WHERE status NOT IN ('Dispatched', 'Cancelled'))`);
    res.json(await getConfig());
  }));


  app.post("/import/workbook", adminOnly, wrap(async (req, res): Promise<void | Response> => {
    const rowsIn = Array.isArray(req.body?.rows) ? req.body.rows : null;
    if (!rowsIn || rowsIn.length > 2000) return res.status(400).json({ message: "No rows to import" });
    res.json(await runWorkbookImport(rowsIn, req.query.commit === "1"));
  }));
}

cpReady.catch((e: any) => console.error("[om] control panel init failed:", e.message));
