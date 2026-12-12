import { monthOfDateText } from "../lib/saTime.js";
import { Router, type IRouter } from "express";
import { rollsDb, historyDb, receivingsDb, settingsDb } from "../lib/stores/index.js";
import { audit } from "../lib/audit.js";

const router: IRouter = Router();

function toMonthKey(dateStr: string): string {
  if (!dateStr) return "";
  const m = monthOfDateText(dateStr);
  return m ? `${String(m.month).padStart(2, "0")}/${m.year}` : "";
}

// Supplier name merges are an alias map in settings ("supplier-aliases": spelling to the name to keep). No record is rewritten, so a merge can be undone.
// shortcut: only the scorecard applies it; supplier pickers on receiving screens still list the raw spellings.
const norm = (s: unknown) => String(s ?? "").trim().toLowerCase();
async function loadAliases(): Promise<Record<string, string>> {
  const a: any = await settingsDb.get("supplier-aliases");
  return a && typeof a === "object" && !Array.isArray(a) ? a : {};
}

router.get("/supplier-scorecard/aliases", async (_req, res): Promise<void> => {
  try {
    const [aliases, recs, rolls] = await Promise.all([loadAliases(), receivingsDb.getAll(), rollsDb.getAll()]);
    const counts = new Map<string, { name: string; receivings: number; rolls: number }>();
    const bump = (name: string, k: "receivings" | "rolls") => { if (!name) return; const e = counts.get(norm(name)) || { name, receivings: 0, rolls: 0 }; e[k]++; counts.set(norm(name), e); };
    recs.forEach((r) => bump(r.supplier, "receivings"));
    rolls.forEach((r) => bump(r.supplier as string, "rolls"));
    res.json({ aliases, names: Array.from(counts.values()).sort((a, b) => a.name.localeCompare(b.name)) });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// Body: { names: string[], canonical: string, confirm?: boolean }. Without confirm it only returns the counts; with confirm it saves the merge and writes an audit line.
router.post("/supplier-scorecard/merge", async (req, res): Promise<void> => {
  try {
    const canonical = String(req.body?.canonical ?? "").trim();
    const names: string[] = Array.isArray(req.body?.names) ? req.body.names.map((n: unknown) => String(n ?? "").trim()).filter(Boolean) : [];
    const from = Array.from(new Set(names.filter((n) => norm(n) !== norm(canonical))));
    if (!canonical || from.length === 0) { res.status(400).json({ error: "Pick the name to keep and at least one other name to merge into it." }); return; }
    const [recs, rolls] = await Promise.all([receivingsDb.getAll(), rollsDb.getAll()]);
    const affected = from.map((n) => ({ name: n, receivings: recs.filter((r) => norm(r.supplier) === norm(n)).length, rolls: rolls.filter((r) => norm(r.supplier as string) === norm(n)).length }));
    if (req.body?.confirm !== true) { res.json({ canonical, affected, saved: false }); return; }
    const before = await loadAliases();
    const after: Record<string, string> = { ...before };
    // Anything already pointing at a merged name now points at the kept name, so chains never form.
    for (const k of Object.keys(after)) if (from.some((n) => norm(n) === norm(after[k]))) after[k] = canonical;
    for (const n of from) after[norm(n)] = canonical;
    delete after[norm(canonical)];
    await settingsDb.set("supplier-aliases", after);
    await audit(req, "Merged", "supplier-scorecard/merge", canonical, { aliases: before }, { aliases: after, merged: from });
    res.json({ canonical, affected, saved: true });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// Body: { name: string }. Takes one spelling out of the alias map so it shows as its own supplier again.
router.post("/supplier-scorecard/unmerge", async (req, res): Promise<void> => {
  try {
    const name = norm(req.body?.name);
    const before = await loadAliases();
    if (!name || !(name in before)) { res.status(404).json({ error: "That name is not merged." }); return; }
    const after = { ...before }; delete after[name];
    await settingsDb.set("supplier-aliases", after);
    await audit(req, "Unmerged", "supplier-scorecard/unmerge", name, { aliases: before }, { aliases: after });
    res.json({ aliases: after });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.get("/supplier-scorecard", async (req, res): Promise<void> => {
  try {
    const { month } = req.query as Record<string, string>;
    const [rawReceivings, rawRolls, qualityRows, aliases] = await Promise.all([receivingsDb.getAll(), rollsDb.getAll(), historyDb.getAllByType("QUALITY"), loadAliases()]);
    const canon = (s: any) => aliases[norm(s)] || s;
    const allReceivings = rawReceivings.map((r) => ({ ...r, supplier: canon(r.supplier) }));
    const allRolls = rawRolls.map((r) => ({ ...r, supplier: canon(r.supplier) }));
    const rollSupplierMap = new Map(allRolls.map(r => [r.rollId, r.supplier]));
    const filtReceivings = allReceivings.filter(r => !month || toMonthKey(r.date) === month);
    const filtRolls = allRolls.filter(r => (!month || toMonthKey(r.date) === month) && !r.isRemnant);
    const annotatedQuality = qualityRows.map(h => ({ ...h, supplier: rollSupplierMap.get(h.rollId) || "" }));
    const filtQuality = annotatedQuality.filter(r => !month || toMonthKey(r.date) === month);
    const suppliers = new Set<string>();
    allReceivings.forEach(r => r.supplier && suppliers.add(r.supplier));
    const availableMonths = Array.from(new Set(allReceivings.map(r => toMonthKey(r.date)).filter(Boolean))).sort((a, b) => { const [am, ay] = a.split("/"); const [bm, by] = b.split("/"); return Number(by) - Number(ay) || Number(bm) - Number(am); });
    const result = Array.from(suppliers).map(sup => {
      const recs = filtReceivings.filter(r => r.supplier === sup);
      const rolls = filtRolls.filter(r => r.supplier === sup);
      const qualEvents = filtQuality.filter(r => r.supplier === sup);
      const totalRolls = recs.reduce((a, r) => a + r.lineCount, 0);
      const discRolls = recs.reduce((a, r) => a + r.discCount, 0);
      const deliveryAccuracy = totalRolls > 0 ? ((totalRolls - discRolls) / totalRolls) * 100 : null;
      const qcDimensions = [{ key: "qcColour" as const, label: "Colour" }, { key: "qcShade" as const, label: "Shade Band" }, { key: "qcWidth" as const, label: "Width/Weight" }, { key: "qcPackaging" as const, label: "Fabric Packaging" }];
      let qcPassTotal = 0; let qcCheckTotal = 0;
      const qcBreakdown: { label: string; passes: number; total: number }[] = [];
      for (const dim of qcDimensions) { const vals = recs.map(r => r[dim.key] || "").filter(v => v && v !== "N/A" && v !== ""); const passes = vals.filter(v => v === "PASS").length; qcPassTotal += passes; qcCheckTotal += vals.length; qcBreakdown.push({ label: dim.label, passes, total: vals.length }); }
      const qcScore = qcCheckTotal > 0 ? (qcPassTotal / qcCheckTotal) * 100 : null;
      let shadingIssueMetres = 0; let fabricFlawMetres = 0; let remnantMetres = 0;
      for (const ev of qualEvents) { const match = (ev.notes || "").match(/^\[([^\]]+)\]/); const reason = match ? match[1] : "Other"; const qty = ev.qty; if (reason === "Shading Issue") shadingIssueMetres += qty; else if (reason === "Fabric Flaw") fabricFlawMetres += qty; else if (reason === "Remnant") remnantMetres += qty; }
      const totalQualityMetres = shadingIssueMetres + fabricFlawMetres + remnantMetres;
      const totalMetresSupplied = rolls.reduce((a, r) => a + r.len, 0);
      const qualityHealth = totalMetresSupplied > 0 ? Math.max(0, 100 - (totalQualityMetres / totalMetresSupplied) * 100) : null;
      const scores = [deliveryAccuracy, qcScore, qualityHealth].filter(s => s !== null) as number[];
      const healthScore = scores.length > 0 ? scores.reduce((a, b) => a + b, 0) / scores.length : null;
      return { supplier: sup, deliveries: recs.length, totalRolls, discRolls, deliveryAccuracy: deliveryAccuracy !== null ? parseFloat(deliveryAccuracy.toFixed(1)) : null, qcBreakdown, qcPassTotal, qcCheckTotal, qcScore: qcScore !== null ? parseFloat(qcScore.toFixed(1)) : null, shadingIssueMetres: parseFloat(shadingIssueMetres.toFixed(1)), fabricFlawMetres: parseFloat(fabricFlawMetres.toFixed(1)), remnantMetres: parseFloat(remnantMetres.toFixed(1)), totalQualityMetres: parseFloat(totalQualityMetres.toFixed(1)), totalMetresSupplied: parseFloat(totalMetresSupplied.toFixed(1)), qualityHealth: qualityHealth !== null ? parseFloat(qualityHealth.toFixed(1)) : null, healthScore: healthScore !== null ? parseFloat(healthScore.toFixed(1)) : null };
    });
    res.json({ suppliers: result.filter(s => s.deliveries > 0 || s.totalMetresSupplied > 0).sort((a, b) => (b.healthScore ?? 0) - (a.healthScore ?? 0)), availableMonths });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

export default router;
