import { Router, type IRouter } from "express";
import { saTodayDmy, monthOfDateText } from "../lib/saTime.js";
import { rollsDb, historyDb, discrepanciesDb, pricingDb, settingsDb } from "../lib/stores/index.js";
import { claimsDb } from "../lib/claimsDb.js";
import { jobsDb } from "../lib/jobsDb.js";
import { deliveriesDb } from "../lib/deliveriesDb.js";

const router: IRouter = Router();

// A claim is a record that an email or WhatsApp message was sent to a supplier about
// specific issues. It is not a tracker: it only stops the same issue being claimed twice by
// accident and feeds one small tile on the scorecard.

function r2(n: number) { return Math.round(n * 100) / 100; }
function monthKey(dateStr: string) { const m = monthOfDateText(dateStr); return m ? String(m.month).padStart(2, "0") + "/" + m.year : ""; }
function same(a: string, b: string) { return String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase(); }

// Keeps only what the person typed. Drops the system wording ("12m written off", "Balance unchanged",
// our internal job number) so nothing internal ends up in an email to a supplier.
function cleanDetail(notes: string): string {
  return notes
    .replace(/^\[[^\]]+\]\s*/, "")
    .replace(/[\d.]+\s?m written off\.?/i, "")
    .replace(/Balance unchanged:\s*[\d.]+m\.?/i, "")
    .replace(/Job [^\s|]+/i, "")
    .replace(/^[\s|]+|[\s|]+$/g, "")
    .replace(/\s*\|\s*\|\s*/g, " | ")
    .slice(0, 200);
}

type Item = {
  key: string; sort: number; kind: string; date: string; rollId: string; type: string; lot: string;
  metres: number; value: number; dn: string; po: string; orderNo: string; job: string; detail: string; photoPath: string; claimed: boolean;
};

async function buildCandidates(supplier: string): Promise<Item[]> {
  const [rolls, quality, discs, prices, jobs, deliveries, claims] = await Promise.all([
    rollsDb.getAll(), historyDb.getAllByType("QUALITY"), discrepanciesDb.getAll({ status: "OPEN" }),
    pricingDb.getAll(), jobsDb.getAll(), deliveriesDb.getAll(), claimsDb.getAll(),
  ]);
  const rollMap = new Map<string, any>(rolls.map((r: any) => [r.rollId, r]));
  const jobByNo = new Map<string, any>(jobs.map((j: any) => [String(j.jobNo), j]));
  const deliveryByRef = new Map<string, any>(deliveries.map((d: any) => [String(d.ref), d]));
  const claimed = new Set<string>();
  for (const c of claims) for (const it of c.items || []) claimed.add(it.key);
  const priceOf = (type: string) => Number((prices as any)[type]?.price) || 0;
  const items: Item[] = [];

  for (const h of quality) {
    const m = String(h.notes || "").match(/^\[([^\]]+)\]/);
    const reason = m ? m[1] : "";
    if (reason !== "Fabric Flaw" && reason !== "Shading Issue") continue;
    const roll = rollMap.get(h.rollId);
    if (!roll || !same(roll.supplier, supplier)) continue;
    const jm = String(h.notes || "").match(/Job ([^\s|]+)/);
    const job = jm ? jobByNo.get(jm[1]) : null;
    const rn = String(roll.notes || "").match(/Received[^:]*: (.*?)(?: \(ED-\d+\))?(?: \||$)/);
    const key = "q:" + h.id;
    items.push({
      key, sort: Number(h.id) || 0, kind: reason, date: String(h.date || ""), rollId: h.rollId, type: roll.type, lot: String(roll.colour || ""),
      metres: r2(h.qty), value: r2(h.qty * priceOf(roll.type)), dn: rn ? rn[1] : "", po: String(roll.po || ""),
      orderNo: job ? String(job.orderNo) : "", job: jm ? jm[1] : "", detail: cleanDetail(String(h.notes || "")),
      photoPath: String(roll.photoPath || ""), claimed: claimed.has(key),
    });
  }

  for (const d of discs) {
    const exp = Number(d.expected) || 0;
    const act = Number(d.actual) || 0;
    if (!(act < exp)) continue; // only shortfalls and missing rolls are claimable
    let sup = "";
    let delPo = "";
    const roll = rollMap.get(d.rollId);
    if (roll) sup = roll.supplier;
    else {
      const rm = String(d.rollId || "").match(/^MISSING-(ED-\d+)-/);
      const del = rm ? deliveryByRef.get(rm[1]) : null;
      if (del) { sup = del.supplier; delPo = String(del.po || ""); }
    }
    if (!same(sup, supplier)) continue;
    const parts = String(d.notes || "").split(" | ");
    const dn = (parts[0] || "").replace(/^DN:\s*/, "").replace(/^-$/, "");
    const type = parts[1] || (roll ? roll.type : "");
    const lm = String(d.notes || "").match(/lot ([^|]+?)(?: \||$)/);
    const missing = act === 0;
    const key = "d:" + d.id;
    items.push({
      key, sort: Number(d.id) || 0, kind: missing ? "Roll missing" : "Short length", date: String(d.date || ""), rollId: missing ? "" : String(d.rollId || ""),
      type, lot: lm ? lm[1].trim() : (roll ? String(roll.colour || "") : ""), metres: r2(exp - act), value: r2((exp - act) * priceOf(type)),
      dn, po: roll ? String(roll.po || "") : delPo, orderNo: "", job: "", detail: missing ? "Roll on the packing list did not arrive" : "Expected " + exp + " m, counted " + act + " m",
      photoPath: roll ? String(roll.photoPath || "") : "", claimed: claimed.has(key),
    });
  }
  items.sort((a, b) => b.sort - a.sort);
  return items;
}

router.get("/claims/candidates", async (req, res): Promise<void> => {
  try {
    const supplier = String((req.query as any).supplier || "").trim();
    if (!supplier) { res.status(400).json({ error: "supplier is required" }); return; }
    res.json({ supplier, items: await buildCandidates(supplier) });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.get("/claims", async (req, res): Promise<void> => {
  try {
    const month = String((req.query as any).month || "");
    let claims = await claimsDb.getAll();
    if (month && month !== "ALL") claims = claims.filter((c: any) => monthKey(c.date) === month);
    claims.sort((a: any, b: any) => (b.id ?? 0) - (a.id ?? 0));
    const real = claims.filter((c: any) => c.kind === "CLAIM");
    res.json({
      claims,
      summary: {
        claims: real.length,
        items: real.reduce((a: number, c: any) => a + (c.itemCount || 0), 0),
        metres: r2(real.reduce((a: number, c: any) => a + (c.metres || 0), 0)),
        value: r2(real.reduce((a: number, c: any) => a + (c.value || 0), 0)),
        monthlyReports: claims.filter((c: any) => c.kind === "MONTHLY").length,
      },
    });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// Logs that a claim or monthly report was sent. The server rebuilds the item list from the
// keys, so the totals can never be edited from the browser.
router.post("/claims", async (req, res): Promise<void> => {
  try {
    const b = req.body || {};
    const supplier = String(b.supplier || "").trim();
    const kind = b.kind === "MONTHLY" ? "MONTHLY" : "CLAIM";
    const channel = b.channel === "whatsapp" ? "whatsapp" : "email";
    if (!supplier) { res.status(400).json({ error: "supplier is required" }); return; }
    const keys: string[] = Array.isArray(b.keys) ? b.keys.map(String) : [];
    let items: Item[] = [];
    if (kind === "CLAIM") {
      const all = await buildCandidates(supplier);
      items = all.filter((i) => keys.indexOf(i.key) >= 0);
      if (!items.length) { res.status(400).json({ error: "Select at least one issue to claim" }); return; }
    }
    const record = await claimsDb.create({
      date: saTodayDmy(), supplier, kind, channel, subject: String(b.subject || ""), note: String(b.note || ""), createdBy: String(b.createdBy || ""),
      items: items.map((i) => ({ key: i.key, kind: i.kind, rollId: i.rollId, type: i.type, lot: i.lot, metres: i.metres, value: i.value, dn: i.dn, po: i.po, orderNo: i.orderNo, job: i.job })),
      itemCount: items.length, metres: r2(items.reduce((a, i) => a + i.metres, 0)), value: r2(items.reduce((a, i) => a + i.value, 0)),
    });
    res.status(201).json(record);
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.get("/settings/supplier-contacts", async (_req, res): Promise<void> => {
  try { res.json(await settingsDb.get("supplier-contacts")); }
  catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.post("/settings/supplier-contacts", async (req, res): Promise<void> => {
  try {
    const supplier = String(req.body?.supplier || "").trim();
    if (!supplier) { res.status(400).json({ error: "supplier is required" }); return; }
    const entry = { contact: String(req.body?.contact || "").trim(), email: String(req.body?.email || "").trim(), whatsapp: String(req.body?.whatsapp || "").trim() };
    // Read, add and save while holding the setting, so two people saving different suppliers at the same moment do not lose one.
    const next: any = await settingsDb.modify("supplier-contacts", (all: any) => ({ ...(all && typeof all === "object" && !Array.isArray(all) ? all : {}), [supplier]: entry }));
    res.json(next);
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.get("/settings/claim-settings", async (_req, res): Promise<void> => {
  try {
    const s: any = await settingsDb.get("claim-settings");
    res.json({ cc: String(s?.cc || ""), signature: String(s?.signature || "Fabric Stores, Demo Clothing Co") });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.post("/settings/claim-settings", async (req, res): Promise<void> => {
  try {
    const next = { cc: String(req.body?.cc || "").trim(), signature: String(req.body?.signature || "").trim() };
    await settingsDb.set("claim-settings", next);
    res.json(next);
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

export default router;
