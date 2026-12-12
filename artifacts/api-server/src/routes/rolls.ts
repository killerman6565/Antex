import { query } from "../lib/pg";
import { Router, type IRouter } from "express";
import { rollsDb, historyDb, statusOf } from "../lib/stores/index.js";
import { isUniqueViolation } from "../lib/stores/client.js";
import { genRollCode as genCatalogueRollCode, getCatalogue } from "../lib/fabricCatalogue.js";
import { saNow, saTodayDmy, saNowOnDay } from "../lib/saTime.js";
import { positiveNumber, nonNegativeNumber } from "../lib/stockNum.js";
import { inQuarantine } from "../lib/jobAlloc.js";

const router: IRouter = Router();

const r2 = (n: number) => Math.round(n * 100) / 100;
function pid(req: any): string { const v = req.params.id; return Array.isArray(v) ? v[0] : v; }

function toRollResponse(r: any) { return { ...r, status: statusOf(r.remain, r.len) }; }

router.get("/rolls", async (req, res): Promise<void> => {
  try {
    const { location, category, status, search, type, colour } = req.query as Record<string, string>;
    const rolls = await rollsDb.getAll({ location, category, status, search, type, colour });
    res.json(rolls.map(toRollResponse));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.post("/rolls", async (req, res): Promise<void> => {
  try {
    const { type, colour, len, loc, cat, supplier, customer, po, cost, colourCode, comp, width, gsm, date, notes, shade, storageLoc, garmentType } = req.body;
    if (!type || !colour || len == null || len === "" || !loc) { res.status(400).json({ error: "type, colour, len, loc are required" }); return; }
    const lenNum = positiveNumber(len);
    if (lenNum === null) { res.status(400).json({ error: "len must be a number more than 0" }); return; }
    const costNum = cost == null || cost === "" ? 0 : nonNegativeNumber(cost);
    if (costNum === null) { res.status(400).json({ error: "cost must be a number, 0 or more" }); return; }
    const catalogue = await getCatalogue();
    // The roll id is worked out fresh on every try: two receipts of one fabric at the same moment cannot end up with the same id.
    const roll = await rollsDb.createUnique(async () => {
      const gen = await genCatalogueRollCode(type, String(colour).trim(), catalogue);
      return { rollId: gen.rollId, type, cat: cat || "STOCK", colour, colCode: gen.colCode, fabricCat: gen.fabricCat, len: lenNum, remain: lenNum, loc, supplier: supplier || "", customer: customer || "", po: po || "", cost: costNum, colourCode: colourCode || "", comp: comp || "", width: width || "", gsm: gsm || "", date: date || saTodayDmy(), notes: notes || "", shade: shade || "", storageLoc: storageLoc || "", isRemnant: false, sourceRoll: "", photoPath: "", garmentType: garmentType || "" };
    });
    await historyDb.create({ date: saNow(), rollId: roll.rollId, type: "RECEIPT", qty: lenNum, balance: lenNum, operator: "Register", notes: `${type} / ${colour} / ${len}m @ ${loc}` });
    res.status(201).json(toRollResponse(roll));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// How much of each fabric was issued to cutting lately: lets the stock list put the fabrics that are used most first.
router.get("/rolls/usage", async (req, res): Promise<void> => {
  try {
    const days = Math.min(365, Math.max(7, Number(req.query.days) || 90));
    const rows = await query("SELECT r.type, SUM(h.qty)::float AS metres, COUNT(*)::int AS issues FROM roll_history h JOIN rolls r ON r.roll_id = h.roll_id WHERE h.type = 'ISSUE' AND h.created_at >= now() - ($1::int * interval '1 day') GROUP BY r.type ORDER BY metres DESC", [days]);
    res.json({ days, rows: rows.map((r: any) => ({ type: r.type, metres: Math.round(Number(r.metres) * 10) / 10, issues: Number(r.issues) })) });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.get("/rolls/:id", async (req, res): Promise<void> => {
  try {
    const roll = await rollsDb.getById(pid(req));
    if (!roll) { res.status(404).json({ error: "Roll not found" }); return; }
    res.json(toRollResponse(roll));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.patch("/rolls/:id", async (req, res): Promise<void> => {
  try {
    const existing = await rollsDb.getById(pid(req));
    if (!existing) { res.status(404).json({ error: "Roll not found" }); return; }
    const { rollId, type, colour, colourCode, cat, fabricCat, len, remain, loc, storageLoc, supplier, customer, po, width, gsm, comp, shade, notes, cost, date, photoPath, garmentType } = req.body;
    const updates: Partial<any> = {};
    if (rollId != null && rollId !== existing.rollId) updates.rollId = String(rollId).trim().toUpperCase();
    if (type != null) updates.type = String(type).trim();
    if (colour != null) updates.colour = String(colour).trim();
    if (colourCode != null) updates.colourCode = String(colourCode).trim();
    if (cat != null) updates.cat = String(cat).trim();
    if (fabricCat != null) updates.fabricCat = String(fabricCat).trim();
    if (len != null) {
      const n = positiveNumber(len);
      if (n === null) { res.status(400).json({ error: "len must be a number more than 0" }); return; }
      updates.len = n;
    }
    let newRemain: number | null = null;
    if (remain != null) {
      newRemain = nonNegativeNumber(remain);
      if (newRemain === null) { res.status(400).json({ error: "remain must be a number, 0 or more" }); return; }
    }
    if (cost != null) {
      const n = nonNegativeNumber(cost);
      if (n === null) { res.status(400).json({ error: "cost must be a number, 0 or more" }); return; }
      updates.cost = n;
    }
    if (loc != null) updates.loc = String(loc).trim();
    if (storageLoc != null) updates.storageLoc = String(storageLoc).trim();
    if (supplier != null) updates.supplier = String(supplier).trim();
    if (customer != null) updates.customer = String(customer).trim();
    if (po != null) updates.po = String(po).trim();
    if (width != null) updates.width = String(width).trim();
    if (gsm != null && String(gsm).trim() !== "") updates.gsm = String(gsm).trim();
    if (comp != null) updates.comp = String(comp).trim();
    if (shade != null) updates.shade = String(shade).trim();
    if (notes != null) updates.notes = String(notes).trim();
    if (date != null) updates.date = String(date).trim();
    if (photoPath != null) updates.photoPath = String(photoPath).trim();
    if (garmentType != null) updates.garmentType = String(garmentType).trim();
    let roll = await rollsDb.update(existing.id, updates);
    // A changed balance is a stock movement, so it leaves a history line (and a ledger line) like a stocktake does.
    if (newRemain !== null && Math.abs(newRemain - Number(existing.remain || 0)) > 0.0049) {
      const target = r2(newRemain);
      const counted = await rollsDb.countRemain(existing.id, target, (before, r) => ({
        date: saNow(), rollId: r.rollId, type: "ADJUSTMENT", qty: Math.abs(r2(target - before)), balance: target, operator: "Stock",
        notes: `[BALANCE EDITED] ${before}m → ${target}m (${target - before >= 0 ? "+" : ""}${r2(target - before)}m)`,
      }));
      if (counted) roll = counted.roll;
    }
    res.json(toRollResponse(roll));
  } catch (e: any) {
    if (isUniqueViolation(e)) { res.status(409).json({ error: "That roll id is already used by another roll." }); return; }
    res.status(500).json({ error: e.message });
  }
});

router.patch("/rolls/:id/relocate", async (req, res): Promise<void> => {
  try {
    const rawId = pid(req);
    const { storageLoc, operator } = req.body;
    if (!storageLoc) { res.status(400).json({ error: "storageLoc is required" }); return; }
    const existing = await rollsDb.getById(rawId);
    if (!existing) { res.status(404).json({ error: "Roll not found" }); return; }
    const prevLoc = existing.storageLoc || "—";
    const roll = await rollsDb.update(existing.id, { storageLoc });
    await historyDb.create({ date: saNow(), rollId: rawId, type: "RELOCATE", qty: 0, balance: existing.remain, operator: operator || "System", notes: `Storage location changed: ${prevLoc} → ${storageLoc}` });
    res.json(toRollResponse(roll));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.patch("/rolls/:id/stocktake", async (req, res): Promise<void> => {
  try {
    const rawId = pid(req);
    const { actual, operator, notes } = req.body;
    const actualBal = nonNegativeNumber(actual);
    if (actualBal === null) { res.status(400).json({ error: "actual is required and must be a number, 0 or more" }); return; }
    const existing = await rollsDb.getById(rawId);
    if (!existing) { res.status(404).json({ error: "Roll not found" }); return; }
    // The system balance is read inside the same locked step that writes the counted one, so the variance is always exact.
    const out = await rollsDb.countRemain(existing.id, actualBal, (systemBal) => {
      const variance = parseFloat((actualBal - systemBal).toFixed(2));
      return { date: saNow(), rollId: rawId, type: "STOCKTAKE", qty: Math.abs(variance), balance: actualBal, operator: operator || "Stocktake", notes: `[STOCKTAKE] System: ${systemBal}m → Actual: ${actualBal}m (${variance >= 0 ? "+" : ""}${variance}m)${notes ? " | " + notes : ""}` };
    });
    if (!out) { res.status(404).json({ error: "Roll not found" }); return; }
    res.json(toRollResponse(out.roll));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.post("/rolls/:id/issue", async (req, res): Promise<void> => {
  try {
    const rawId = pid(req);
    const { qty, operator, cutOrder, date, managementApproval, multiRollNote, notes } = req.body;
    const issueQty = positiveNumber(qty);
    if (issueQty === null) { res.status(400).json({ error: "qty is required and must be a number > 0" }); return; }
    const existing = await rollsDb.getById(rawId);
    if (!existing) { res.status(404).json({ error: "Roll not found" }); return; }
    if (inQuarantine(existing)) { res.status(409).json({ error: "This roll is in quarantine. Release it from Quarantine before issuing it." }); return; }
    if (issueQty > existing.remain) { res.status(400).json({ error: `Only ${existing.remain.toFixed(1)}m available` }); return; }
    const noteParts = [`Cut order: ${cutOrder || "—"}`];
    if (multiRollNote) noteParts.push(multiRollNote);
    if (managementApproval) noteParts.push(`[SHADING APPROVAL] Approved by: ${managementApproval}`);
    // The page sends the manual confirmation (no scan) here, so it is kept on the history line.
    if (notes) noteParts.push(String(notes).slice(0, 500));
    // One statement takes the metres off only if they are still there; the history line is written in the same transaction.
    const out = await rollsDb.moveRemain(existing.id, -issueQty, (roll) => ({ date: saNowOnDay(date), rollId: existing.rollId, type: "ISSUE", qty: issueQty, balance: roll.remain, operator: operator || "—", notes: noteParts.join(" | ") }));
    if (!out) { res.status(409).json({ error: "Those metres are no longer on the roll (someone else may have just used them). Reload and try again." }); return; }
    res.json(toRollResponse(out.roll));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.post("/rolls/:id/return", async (req, res): Promise<void> => {
  try {
    const rawId = pid(req);
    const { qty, operator, notes, date, reason } = req.body;
    const returnQty = positiveNumber(qty);
    if (returnQty === null) { res.status(400).json({ error: "qty is required and must be a number > 0" }); return; }
    const existing = await rollsDb.getById(rawId);
    if (!existing) { res.status(404).json({ error: "Roll not found" }); return; }
    const QUALITY_REASONS = new Set(["Shading Issue", "Fabric Flaw", "Remnant"]);
    const isQuality = QUALITY_REASONS.has(reason);
    let updatedRoll = existing;
    if (!isQuality) {
      const out = await rollsDb.moveRemain(existing.id, returnQty, (roll) => ({ date: saNowOnDay(date), rollId: existing.rollId, type: "RETURN", qty: returnQty, balance: roll.remain, operator: operator || "—", notes: `[${reason || "Return"}] Returned ${returnQty}m. Prev: ${r2(roll.remain - returnQty).toFixed(1)}m → New: ${Number(roll.remain).toFixed(1)}m. ${notes || ""}` }));
      if (!out) { res.status(404).json({ error: "Roll not found" }); return; }
      updatedRoll = out.roll;
    } else {
      const prevRemain = existing.remain;
      await historyDb.create({ date: saNowOnDay(date), rollId: rawId, type: "QUALITY", qty: returnQty, balance: prevRemain, operator: operator || "—", notes: `[${reason}] ${returnQty}m written off. Balance unchanged: ${prevRemain.toFixed(1)}m. ${notes || ""}` });
      if (reason === "Fabric Flaw" || reason === "Shading Issue") {
        const qReason = reason === "Fabric Flaw" ? "Fabric flaw" : "Shade variation";
        const qTag = "[Q|" + [qReason, new Date().toISOString().slice(0, 10), existing.storageLoc || "", "", "", String(notes || "")].map((s) => String(s).replace(/[|\[\]]/g, " ").trim()).join("|") + "]";
        // The quarantine id is counted fresh on every try, so two at once do not clash.
        const qRoll = await rollsDb.createUnique(async () => {
          const qn = (await rollsDb.findByRollIdPrefix(rawId + "-Q")).length + 1;
          return { rollId: rawId + "-Q" + qn, type: existing.type, cat: existing.cat, colour: existing.colour, colCode: existing.colCode, fabricCat: existing.fabricCat, len: returnQty, remain: returnQty, loc: existing.loc, supplier: existing.supplier, customer: existing.customer, po: existing.po, cost: existing.cost, colourCode: existing.colourCode, comp: existing.comp, width: existing.width, gsm: existing.gsm, date: saTodayDmy(), notes: qTag, shade: existing.shade, storageLoc: "QUARANTINE", isRemnant: false, sourceRoll: rawId, photoPath: "", garmentType: existing.garmentType || "" };
        });
        await historyDb.create({ date: saNow(), rollId: qRoll.rollId, type: "RELOCATE", qty: 0, balance: returnQty, operator: operator || "—", notes: "Moved to quarantine from " + rawId + " [" + reason + "]" });
      }
    }
    res.json(toRollResponse(updatedRoll));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.delete("/rolls/:id", async (req, res): Promise<void> => {
  try {
    const rawId = pid(req);
    const existing = await rollsDb.getById(rawId);
    if (!existing) { res.status(404).json({ error: "Roll not found" }); return; }
    await rollsDb.delete(existing.id);
    await historyDb.create({ date: saNow(), rollId: rawId, type: "DELETED", qty: existing.remain, balance: 0, operator: "Stock", notes: `Roll ${rawId} deleted from system. Was: ${existing.type} / ${existing.colour} — balance ${existing.remain.toFixed(1)}m` });
    res.json({ success: true, rollId: rawId });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.post("/rolls/:id/remnant", async (req, res): Promise<void> => {
  try {
    const rawId = pid(req);
    const { len, loc, operator, date } = req.body;
    const remnantLen = positiveNumber(len);
    if (remnantLen === null || remnantLen < 0.5) { res.status(400).json({ error: "len must be a number, at least 0.5m" }); return; }
    const src = await rollsDb.getById(rawId);
    if (!src) { res.status(404).json({ error: "Source roll not found" }); return; }
    if (remnantLen > src.remain) { res.status(400).json({ error: `Only ${Number(src.remain).toFixed(1)}m is left on ${rawId}, so a ${remnantLen}m remnant cannot be cut from it` }); return; }
    // The source roll goes down, the remnant is made and its history line is written in one transaction.
    const out = await rollsDb.cutRemnant(
      src.id, remnantLen,
      (source, remId) => ({ rollId: remId, type: source.type, cat: "REMNANT", colour: source.colour, colCode: source.colCode, fabricCat: source.fabricCat, len: remnantLen, remain: remnantLen, loc: loc || source.loc, supplier: source.supplier, customer: source.customer, po: source.po, cost: source.cost, colourCode: source.colourCode, comp: source.comp, width: source.width, gsm: source.gsm, date: saTodayDmy(), notes: `Remnant from ${rawId}`, shade: source.shade, storageLoc: "", isRemnant: true, sourceRoll: rawId, photoPath: "", garmentType: source.garmentType || "" }),
      (remnant) => ({ date: saNowOnDay(date), rollId: remnant.rollId, type: "REMNANT", qty: remnantLen, balance: remnantLen, operator: operator || "—", notes: `Remnant from ${rawId}` }),
      "Remnant cut from this roll", operator || "",
    );
    if (!out) { res.status(409).json({ error: "The roll no longer has that many metres (someone else may have just used them). Reload and try again." }); return; }
    res.status(201).json(toRollResponse(out.remnant));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

export default router;
