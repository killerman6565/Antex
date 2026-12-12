import { vendorIdFor } from "../ref/resolve";
import { Router, type IRouter } from "express";
import { rollsDb, historyDb, discrepanciesDb, receivingsDb } from "../lib/stores/index.js";
import { genRollCode, getCatalogue } from "../lib/fabricCatalogue.js";
import { saNow, saTodayDmy } from "../lib/saTime.js";
import { positiveNumber } from "../lib/stockNum.js";
import { requireAdmin } from "../lib/authorization.js";
import { failedChecks, ncReasonFor, qTag } from "../lib/quarantine.js";
import { raiseNc } from "../om/qms";
import { rollsOfReceiving, deleteRollsAndTrail, deleteReceivingRecord } from "../lib/stockCleanup.js";
import { deliveriesDb } from "../lib/deliveriesDb.js";

const router: IRouter = Router();

// The two signatures (drawn images) are kept on the receiving as proof, but never sent back in lists: they are large.
function slim(r: any) { if (!r) return r; const { guardSignature: _g, managerSignature: _m, ...rest } = r; return rest; }
function sig(v: unknown): string { return typeof v === "string" && v.startsWith("data:image/") && v.length < 300000 ? v : ""; }
function r2(n: number) { return Math.round(n * 100) / 100; }
function pid(req: any): string { const v = req.params.id; return Array.isArray(v) ? v[0] : v; }

router.get("/receivings", async (req, res): Promise<void> => {
  try {
    const { search } = req.query as Record<string, string>;
    res.json((await receivingsDb.getAll(search ? { search } : undefined)).map(slim));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.get("/receivings/cmt", async (_req, res): Promise<void> => {
  try { res.json((await receivingsDb.getCmtOrders()).map(slim)); }
  catch (e: any) { res.status(500).json({ error: e.message }); }
});

// One line is one dye lot: the lot number, how many rolls came in that lot, and the total metres. The lot becomes that many
// rolls (each with its own Roll ID and label, so rolls can still be scanned when issued). Each roll gets an equal share of
// the metres, the last one takes the rounding, and the length of any single roll can be corrected later in Stock.
// A line from an older client has no roll count and is one roll.
router.post("/receivings", async (req, res): Promise<void> => {
  const createdRolls: string[] = [];
  let receivingId: any = null;
  try {
    const { supplier, dn, date, receivedBy, mode, customer, location, lines, qcColour, qcShade, qcWidth, qcPackaging, qcNotes, qcInspector, qcSupervisor, garmentType, cmtOrderNo, trimsCutSheet, trimsReceived, trimsSampleChecked, trimsBoxesReceived, trimsPolyBagsReceived, po } = req.body;
    if (!supplier || !lines || !Array.isArray(lines) || lines.length === 0) { res.status(400).json({ error: "supplier and lines are required" }); return; }
    let discCount = 0;
    const now = saNow();
    const today = date || saTodayDmy();
    // A failed inspection is a quality defect: the rolls go straight to quarantine, to be decided on there.
    const failed = failedChecks({ qcColour, qcShade, qcWidth, qcPackaging });
    const toQ = failed.length > 0;
    const rollCountOf = (line: any) => Math.min(500, Math.max(1, Math.floor(Number(line && line.rolls) || 1)));
    const usable = lines.filter((l: any) => l && l.type && l.colour && positiveNumber(l.actual) !== null);
    // The fabric catalogue is read once for the whole receiving, not once per roll.
    const catalogue = await getCatalogue();
    const rollTotal = usable.reduce((s: number, l: any) => s + rollCountOf(l), 0);
    // The receiving is saved first so each roll can carry its id (that is how an administrator can later remove one
    // receiving together with its rolls).
    await vendorIdFor(supplier).catch(() => undefined); // a supplier typed here becomes a supplier in the one list
    const receiving = await receivingsDb.create({ date: today, guardSignature: sig(req.body.guardSignature), managerSignature: sig(req.body.managerSignature), supplier, dn: dn || "", po: po || "", receivedBy: receivedBy || "", mode: mode || "NKOSI", customer: customer || "", location: location || "Main", lineCount: rollTotal || lines.length, lotCount: usable.length, discCount: 0, qcColour: qcColour || "", qcShade: qcShade || "", qcWidth: qcWidth || "", qcPackaging: qcPackaging || "", qcNotes: qcNotes || "", qcInspector: qcInspector || "", qcSupervisor: qcSupervisor || "", garmentType: garmentType || "", cmtOrderNo: mode === "CMT" ? (cmtOrderNo || "") : "", cmtReturnedMetres: 0, cmtDispatched: false, cmtDispatchDate: "", cmtDispatchedBy: "", trimsCutSheet: mode === "CMT" ? (trimsCutSheet ?? null) : null, trimsReceived: mode === "CMT" ? (trimsReceived ?? null) : null, trimsSampleChecked: mode === "CMT" ? (trimsSampleChecked ?? null) : null, trimsBoxesReceived: mode === "CMT" ? (trimsBoxesReceived ?? null) : null, trimsPolyBagsReceived: mode === "CMT" ? (trimsPolyBagsReceived ?? null) : null });
    receivingId = receiving.id;
    for (const line of usable) {
      const { type, colour, actual, pl, storageLoc, garmentType: lineGarmentType } = line;
      // "colour" carries the supplier's lot number (free text, e.g. BN122779 or LOT 059).
      const lot = String(colour).trim();
      const total = r2(positiveNumber(actual) as number);
      const n = rollCountOf(line);
      const each = r2(total / n);
      // The client may send the real length of every roll (rollLengths). They are used only when there is one per roll and they add up to the lot total.
      const given: number[] = Array.isArray((line as any).rollLengths) ? (line as any).rollLengths.map((v: any) => r2(Number(v))) : [];
      const useGiven = given.length === n && given.every((v) => Number.isFinite(v) && v > 0) && Math.abs(given.reduce((s, v) => s + v, 0) - total) < 0.5;
      let firstRoll = "";
      for (let k = 0; k < n; k++) {
        const len = useGiven ? given[k] : k === n - 1 ? r2(total - each * (n - 1)) : each;
        // The roll id is worked out fresh on every try, so two receivings of one fabric at the same moment do not clash.
        const made = await rollsDb.createUnique(async () => { const gen = await genRollCode(type, lot, catalogue); return { rollId: gen.rollId, type, cat: mode === "CMT" ? "CMT" : "STOCK", colour: lot, colCode: gen.colCode, fabricCat: gen.fabricCat, len, remain: len, loc: location || "Main", supplier: mode !== "CMT" ? (supplier || "") : "", customer: customer || "", po: (line as any).po || po || "", cost: 0, colourCode: "", comp: "", width: "", gsm: "", date: today, notes: "Received: " + (dn || supplier) + (n > 1 ? " | roll " + (k + 1) + " of " + n + " in lot" : "") + (toQ ? " " + qTag("Inspection failed: " + failed.join(", "), storageLoc || "RECEIVING", qcNotes || "") : ""), shade: "", storageLoc: toQ ? "QUARANTINE" : (storageLoc || ""), isRemnant: false, sourceRoll: "", photoPath: (line as any).photoPath || "", garmentType: lineGarmentType || garmentType || "", receivingId, lotRolls: n }; });
        const rollId = made.rollId;
        if (!firstRoll) firstRoll = rollId;
        createdRolls.push(rollId);
        await historyDb.create({ date: now, rollId, type: "RECEIPT", qty: len, balance: len, operator: receivedBy || "Receiving", notes: "Receiving: " + supplier + " / " + (dn || "—") + " | " + type + " | lot " + lot + (n > 1 ? " (roll " + (k + 1) + " of " + n + ")" : "") + (cmtOrderNo ? " | CMT: " + cmtOrderNo : "") + (toQ ? " | QUARANTINED: inspection failed (" + failed.join(", ") + ")" : "") });
      }
      if (pl && Math.abs(total - parseFloat(pl)) >= 0.5) {
        const variance = parseFloat((total - parseFloat(pl)).toFixed(2));
        await discrepanciesDb.create({ date: now, rollId: firstRoll, expected: parseFloat(pl), actual: total, variance, raisedBy: "Receiving-" + (receivedBy || "—"), status: "OPEN", notes: "DN: " + (dn || "—") + " | " + type + " | lot " + lot });
        discCount++;
      }
    }
    const saved = discCount ? await receivingsDb.update(String(receivingId), { discCount }) : receiving;
    // A failed inspection also goes on the quality register, so the cause and the decision are followed up (control points 02 and 08).
    if (toQ) {
      await raiseNc({
        sourceRef: "Receiving " + receivingId, source: "Receiving inspection", stage: "Inbound and pre-production", reasonCode: ncReasonFor(failed), disposition: "Hold", by: receivedBy || "Receiving",
        problem: "Receiving inspection failed (" + failed.join(", ") + ") on the delivery from " + supplier + (dn ? ", delivery note " + dn : "") + ". The rolls are in quarantine." + (qcNotes ? " " + qcNotes : ""),
        value: createdRolls.length + " roll(s)",
      });
    }
    res.status(201).json({ ...slim(saved), rollIds: createdRolls });
  } catch (e: any) {
    // Never leave half a receiving behind.
    try {
      if (createdRolls.length) await deleteRollsAndTrail(createdRolls);
      if (receivingId != null) await deleteReceivingRecord(receivingId);
    } catch (_cleanup) { /* the original error is the one to report */ }
    res.status(500).json({ error: e.message });
  }
});

router.patch("/receivings/:id", async (req, res): Promise<void> => {
  try {
    const { id } = req.params;
    const { garmentType } = req.body;
    res.json(slim(await receivingsDb.update(id, { garmentType: garmentType ?? "" })));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.post("/receivings/:id/cmt-return", async (req, res): Promise<void> => {
  try {
    const { id } = req.params;
    const { returnedMetres } = req.body;
    if (!returnedMetres || isNaN(Number(returnedMetres))) { res.status(400).json({ error: "returnedMetres required" }); return; }
    res.json(slim(await receivingsDb.addReturn(id, Number(returnedMetres))));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.post("/receivings/:id/cmt-dispatch", async (req, res): Promise<void> => {
  try {
    const { id } = req.params;
    const { dispatchedBy, dispatchDate } = req.body;
    if (!dispatchedBy) { res.status(400).json({ error: "dispatchedBy required" }); return; }
    res.json(slim(await receivingsDb.dispatch(id, dispatchedBy, dispatchDate || saTodayDmy())));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// Administrator only: what deleting this receiving would remove. Rolls that have already been issued from are kept.
router.get("/receivings/:id/delete-preview", requireAdmin, async (req, res): Promise<void> => {
  try {
    const rec = (await receivingsDb.getAll()).find((r: any) => String(r.id) === pid(req));
    if (!rec) { res.status(404).json({ error: "Receiving not found" }); return; }
    const delivery = rec.deliveryId != null ? await deliveriesDb.getById(rec.deliveryId) : null;
    const found = await rollsOfReceiving(rec, delivery || undefined);
    res.json({ receiving: { id: rec.id, supplier: rec.supplier, dn: rec.dn, date: rec.date }, deliveryRef: rec.deliveryRef || "", rolls: found.deletable.length, issuedKept: found.issued.length });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// Administrator only: delete a receiving that was entered wrongly (or was test data) together with the rolls it created that
// are still untouched, and their history and discrepancy lines. A receiving that came from an expected delivery also removes
// that delivery, so the packing list does not stay "Received" with nothing behind it.
router.delete("/receivings/:id", requireAdmin, async (req, res): Promise<void> => {
  try {
    const rec = (await receivingsDb.getAll()).find((r: any) => String(r.id) === pid(req));
    if (!rec) { res.status(404).json({ error: "Receiving not found" }); return; }
    const delivery = rec.deliveryId != null ? await deliveriesDb.getById(rec.deliveryId) : null;
    const found = await rollsOfReceiving(rec, delivery || undefined);
    await deleteRollsAndTrail(found.deletable);
    await deleteReceivingRecord(rec.id);
    if (delivery) await deliveriesDb.remove(delivery.id);
    await historyDb.create({ date: saNow(), rollId: "-", type: "DELETED", qty: 0, balance: 0, operator: "Administrator", notes: "Receiving deleted: " + rec.supplier + " / " + (rec.dn || "—") + " (" + rec.date + "), " + found.deletable.length + " roll(s) removed" + (found.issued.length ? ", " + found.issued.length + " already-issued roll(s) kept" : "") });
    res.json({ success: true, rollsRemoved: found.deletable.length, issuedKept: found.issued.length });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

export default router;
