import type { IRouter } from "express";
import { query } from "../lib/pg";
import { requireAdmin } from "../lib/authorization";
import { audit } from "../lib/audit";
import { newId } from "../ref/store";
import { linkOrderToMasters, colourwayIdFor } from "../ref/resolve";
import { recomputeOrderTotals, withAdvisoryLock, logDateChange } from "./jobs";

// Import a Sync "JobMasterTracking" file (CSV or the rows of the XLSX): one row for each job and colour. Idempotent on the job number: a job that is already here is updated, not
// duplicated. It makes the styles, colours and jobs, and writes the dates Sync holds (fabric PO date, sewing start and end) as actuals, so a factory can run our floor and insight
// layer on top of Sync before switching. All rows are checked first: if any is wrong nothing is written.
const clean = (v: unknown) => String(v === undefined || v === null ? "" : v).replace(/\s+/g, " ").trim();
const key = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, "");

export function parseCsv(textIn: string): string[][] {
  const t = textIn.replace(/^﻿/, "");
  const first = t.split(/\r?\n/, 1)[0] || "";
  const delim = (first.match(/\t/g) || []).length > (first.match(/,/g) || []).length ? "\t" : (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ";" : ",";
  const rows: string[][] = []; let row: string[] = [], cell = "", q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; continue; }
    if (c === '"') q = true; else if (c === delim) { row.push(cell); cell = ""; } else if (c === "\n" || c === "\r") { if (c === "\r" && t[i + 1] === "\n") i++; row.push(cell); cell = ""; if (row.some((x) => x.trim() !== "")) rows.push(row); row = []; } else cell += c;
  }
  row.push(cell); if (row.some((x) => x.trim() !== "")) rows.push(row);
  return rows;
}

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
// A date as the file has it: 2026-11-30, 30/11/2026, 30-11-26, 30 Nov 2026, or an Excel day number. Empty is allowed; anything else that is not a date is a problem.
export function parseDay(v: unknown): string | null {
  const s = clean(v);
  if (!s) return "";
  const ok = (y: number, m: number, d: number) => { const dt = new Date(Date.UTC(y, m - 1, d)); return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d ? dt.toISOString().slice(0, 10) : null; };
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s); if (m) return ok(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2}|\d{4})$/.exec(s); if (m) return ok(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[2], +m[1]);
  m = /^(\d{1,2})[ -]([A-Za-z]{3})[a-z]*[ -](\d{2}|\d{4})$/.exec(s); if (m && MONTHS[m[2].toLowerCase()]) return ok(m[3].length === 2 ? 2000 + +m[3] : +m[3], MONTHS[m[2].toLowerCase()], +m[1]);
  if (/^\d{5}(\.\d+)?$/.test(s) && +s > 30000 && +s < 70000) return new Date(Date.UTC(1899, 11, 30) + Math.floor(+s) * 86400000).toISOString().slice(0, 10);
  return null;
}

// Sync's job status words, and the status each becomes here. The Sync word itself is kept on the job (job_status).
const STATUS: Record<string, string> = { draft: "Prepping", editing: "Prepping", fitapproved: "Prepping", redseal: "Prepping", onhand: "Material received", production: "On-Line", delivered: "Dispatched", postreconedit: "Dispatched" };

type JobIn = { job: string; style: string; description: string; status: string; delivery: string; projected: string; prod: string; fabpo: string; online: string; offline: string; season: string; department: string; division: string; customer: string; colours: { colour: string; ordered: number; cut: number; cost: number | null; price: number | null; rows: number[] }[]; rows: number[] };

export function registerSyncImport(app: IRouter) {
  app.post("/import/sync-jobs", requireAdmin, async (req, res) => {
    try {
      const b = req.body || {};
      let table: Record<string, unknown>[] = [];
      if (typeof b.csv === "string" && b.csv.trim()) { const g = parseCsv(b.csv); if (g.length < 2) { res.status(400).json({ error: "The file has no rows." }); return; } const head = g[0].map(key); table = g.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""]))); }
      else if (Array.isArray(b.rows)) table = b.rows.map((r: any) => Object.fromEntries(Object.entries(r || {}).map(([k, v]) => [key(k), v])));
      else { res.status(400).json({ error: "Send the file as csv (text) or rows (a list)." }); return; }
      if (!table.length) { res.status(400).json({ error: "There are no rows to import." }); return; }
      if (table.length > 5000) { res.status(400).json({ error: "That is more than 5 000 rows. Import it in parts." }); return; }
      const defaultCustomer = clean(b.customer);
      const g = (r: Record<string, unknown>, ...ks: string[]) => { for (const k of ks) if (r[k] !== undefined && clean(r[k]) !== "") return clean(r[k]); return ""; };
      const problems: { row: number; error: string }[] = []; const jobs = new Map<string, JobIn>();
      const int = (v: string, label: string, row: number, min = 0): number | null => { if (v === "") return 0; const n = Number(v.replace(/[ ,]/g, "")); if (!Number.isFinite(n) || !Number.isInteger(n) || n < min) { problems.push({ row, error: label + " must be a whole number" + (min ? ", " + min + " or more" : ", 0 or more") + ". It says \"" + v + "\"." }); return null; } return n; };
      const money = (v: string, label: string, row: number): number | null | undefined => { if (v === "") return null; const n = Number(v.replace(/[ R,]/g, "")); if (!Number.isFinite(n) || n < 0) { problems.push({ row, error: label + " must be a number, 0 or more. It says \"" + v + "\"." }); return undefined; } return n; };
      table.forEach((r, i) => {
        const row = i + 2;
        const job = g(r, "job", "jobno", "jobnumber"), style = g(r, "style", "product");
        if (!job) { problems.push({ row, error: "The Job is empty." }); return; }
        if (!style) { problems.push({ row, error: "Job " + job + ": the Style is empty." }); return; }
        const colour = g(r, "colour", "color");
        if (!colour) { problems.push({ row, error: "Job " + job + ": the Colour is empty." }); return; }
        const dates: Record<string, string> = {};
        for (const [k, label, ks] of [["delivery", "DeliveryDate", ["deliverydate"]], ["projected", "ProjDelDate", ["projdeldate"]], ["prod", "ProdDate", ["proddate"]], ["fabpo", "Fabric PODate", ["fabricpodate"]], ["online", "OnlineDate", ["onlinedate"]], ["offline", "Offline Date", ["offlinedate"]]] as [string, string, string[]][]) {
          const d = parseDay(g(r, ...ks)); if (d === null) problems.push({ row, error: "Job " + job + ": " + label + " \"" + g(r, ...ks) + "\" is not a date (use 2026-11-30 or 30/11/2026)." }); else dates[k] = d;
        }
        const ordered = int(g(r, "orderedqty", "orderedquantity"), "Ordered Qty", row, 1), cut = int(g(r, "productionqty"), "Production Qty", row);
        const cost = money(g(r, "costprice"), "Cost Price", row), price = money(g(r, "sellingprice"), "Selling Price", row);
        const status = g(r, "status");
        if (status && !STATUS[key(status)]) problems.push({ row, error: "Job " + job + ": the status \"" + status + "\" is not one Sync uses (Draft, Editing, Fit Approved, Red Seal, On Hand, Production, Delivered, Post Recon Edit)." });
        if (!dates.delivery && !jobs.has(job)) { problems.push({ row, error: "Job " + job + ": the DeliveryDate is empty." }); }
        if (ordered === null || cut === null || cost === undefined || price === undefined) return;
        const cur = jobs.get(job);
        const rec: JobIn = cur || { job, style, description: g(r, "jobdescription", "description"), status, delivery: dates.delivery, projected: dates.projected, prod: dates.prod, fabpo: dates.fabpo, online: dates.online, offline: dates.offline, season: g(r, "season"), department: g(r, "department"), division: g(r, "division"), customer: g(r, "customer", "client") || defaultCustomer, colours: [], rows: [] };
        if (cur && cur.style !== style) { problems.push({ row, error: "Job " + job + " has two styles in the file (" + cur.style + " and " + style + ")." }); return; }
        if (cur && dates.delivery && cur.delivery && cur.delivery !== dates.delivery) { problems.push({ row, error: "Job " + job + " has two different DeliveryDates in the file." }); return; }
        if (!rec.customer) { problems.push({ row, error: "Job " + job + ": there is no customer. Add a Customer column or say which customer the file is for." }); return; }
        if (rec.colours.some((c) => c.colour.toLowerCase() === colour.toLowerCase())) { problems.push({ row, error: "Job " + job + " has the colour " + colour + " twice in the file." }); return; }
        rec.colours.push({ colour, ordered, cut, cost: cost, price: price, rows: [row] }); rec.rows.push(row); jobs.set(job, rec);
      });
      if (problems.length) { res.status(400).json({ error: problems.length + " row" + (problems.length === 1 ? " has a problem" : "s have problems") + ". Nothing was imported.", rejected: problems.slice(0, 100) }); return; }

      const { storage } = await import("./storage");
      // The whole write runs under one lock, so a double click on Import waits for the first run and then finds the jobs already there (updates them) instead of creating each one twice.
      const out = await withAdvisoryLock(718401, async () => {
      const out: { job: string; action: "created" | "updated"; colours: number; units: number }[] = [];
      const master = async (table: "seasons" | "divisions" | "departments", name: string): Promise<string> => {
        if (!name) return "";
        const f = (await query(`SELECT id FROM ${table} WHERE lower(name) = lower($1) OR lower(code) = lower($1)`, [name]))[0]; if (f) return String(f.id);
        const id = newId(); const code = name.toUpperCase().replace(/[^A-Z0-9]+/g, "").slice(0, 12) || id.slice(0, 6);
        await query(`INSERT INTO ${table} (id, code, name) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`, [id, code, name]);
        return String(((await query(`SELECT id FROM ${table} WHERE lower(name) = lower($1)`, [name]))[0] || { id: "" }).id);
      };
      for (const j of jobs.values()) {
        const total = j.colours.reduce((a, c) => a + c.ordered, 0), cutTotal = j.colours.reduce((a, c) => a + c.cut, 0);
        const mapped = j.status ? STATUS[key(j.status)] : "Prepping";
        let ex = (await query("SELECT id, delivery_date FROM orders WHERE order_no = $1 LIMIT 1", [j.job]))[0];
        let action: "created" | "updated" = "updated";
        if (!ex) {
          const o: any = await (storage as any).createOrder({ client: j.customer, deliveryDate: j.delivery, orderNo: j.job, styleName: j.style, description: j.description, colour: j.colours[0].colour, orderedQuantity: total, materialDeliveryDate: "", cutQuantity: cutTotal, dispatchedQuantity: 0, variances: 0, garmentType: "Other", orderType: "CMT", status: mapped, comments: "Imported from Sync", noDeliveryDate: !j.delivery, productionLines: [] });
          ex = { id: o.id }; action = "created";
        } else {
          const oldDelivery = String(ex.delivery_date || "");
          await query("UPDATE orders SET client = $2, style_name = $3, description = CASE WHEN $4 <> '' THEN $4 ELSE description END, status = CASE WHEN status ILIKE '%dispatch%' THEN status ELSE $5 END, delivery_date = CASE WHEN $6 <> '' THEN $6 ELSE delivery_date END, no_delivery_date = ($6 = '' AND COALESCE(delivery_date,'') = '') WHERE id = $1", [ex.id, j.customer, j.style, j.description, mapped, j.delivery]);
          // A moved delivery date goes in the date change log, as it does when someone moves it on the order screen.
          if (j.delivery && oldDelivery !== j.delivery) await logDateChange(Number(ex.id), oldDelivery, j.delivery, "Sync import", "Date changed by Sync import");
        }
        const id = Number(ex.id);
        await query("UPDATE orders SET job_status = $2, projected_date = CASE WHEN $3 <> '' THEN $3 ELSE projected_date END, production_start_date = CASE WHEN $4 <> '' THEN $4 ELSE production_start_date END, season_id = CASE WHEN $5 <> '' THEN $5 ELSE season_id END, division_id = CASE WHEN $6 <> '' THEN $6 ELSE division_id END, department_id = CASE WHEN $7 <> '' THEN $7 ELSE department_id END WHERE id = $1",
          [id, j.status || "Draft", j.projected, j.prod, await master("seasons", j.season), await master("divisions", j.division), await master("departments", j.department)]);
        await linkOrderToMasters(id);
        const styleId = (await query("SELECT style_id FROM orders WHERE id = $1", [id]))[0].style_id as string | null;
        let units = 0;
        for (const [n, c] of j.colours.entries()) {
          const cwMaster = styleId ? await colourwayIdFor(styleId, c.colour) : "";
          let cw = (await query("SELECT id FROM order_colourways WHERE order_id = $1 AND lower(colour) = lower($2) LIMIT 1", [id, c.colour]))[0];
          if (!cw) {
            const only = (await query("SELECT id, colour FROM order_colourways WHERE order_id = $1", [id]));
            if (n === 0 && only.length === 1 && (action === "created" || !only[0].colour)) { await query("UPDATE order_colourways SET colour = $2, colourway_id = $3 WHERE id = $1", [only[0].id, c.colour, cwMaster]); cw = only[0]; }
            else { const pos = Number((await query("SELECT COALESCE(MAX(position), -1) + 1 AS p FROM order_colourways WHERE order_id = $1", [id]))[0].p); cw = (await query("INSERT INTO order_colourways (order_id, colour, colourway_id, position) VALUES ($1,$2,$3,$4) RETURNING id", [id, c.colour, cwMaster, pos]))[0]; }
          } else if (cwMaster) await query("UPDATE order_colourways SET colourway_id = $2 WHERE id = $1 AND COALESCE(colourway_id,'') = ''", [cw.id, cwMaster]);
          const rows = await query("SELECT size FROM order_units WHERE order_colourway_id = $1", [cw.id]);
          if (rows.length === 0) await query("INSERT INTO order_units (order_id, order_colourway_id, size, ordered, cut, selling_price, cost_price) VALUES ($1,$2,'ALL',$3,$4,$5,$6)", [id, cw.id, c.ordered, c.cut, c.price, c.cost]);
          else if (rows.length === 1 && rows[0].size === "ALL") await query("UPDATE order_units SET ordered = $3, cut = $4, selling_price = COALESCE($5, selling_price), cost_price = COALESCE($6, cost_price) WHERE order_colourway_id = $1 AND size = $2", [cw.id, "ALL", c.ordered, c.cut, c.price, c.cost]);
          units += c.ordered;
        }
        await recomputeOrderTotals(id);
        for (const [stepKey, day] of [["fabpo", j.fabpo], ["s17a", j.online], ["s17", j.offline]] as [string, string][]) if (day) await query("INSERT INTO critical_path_actuals_v2 (order_id, step_key, actual_date, updated_at) VALUES ($1,$2,$3,now()) ON CONFLICT (order_id, step_key) DO UPDATE SET actual_date = EXCLUDED.actual_date, updated_at = now()", [String(id), stepKey, day]);
        out.push({ job: j.job, action, colours: j.colours.length, units });
      }
      return out;
      });
      await audit(req, "import", "sync_jobs", String(out.length), null, { created: out.filter((x) => x.action === "created").length, updated: out.filter((x) => x.action === "updated").length });
      res.status(201).json({ rows: table.length, jobs: out.length, created: out.filter((x) => x.action === "created").length, updated: out.filter((x) => x.action === "updated").length, result: out });
    } catch (e: any) { res.status(e && e.status ? e.status : 500).json({ error: e && e.message ? e.message : "Server error" }); }
  });
}
