import { Router, type IRouter } from "express";
import { rollsDb, historyDb, discrepanciesDb, receivingsDb, settingsDb } from "../lib/stores/index.js";
import { deliveriesDb } from "../lib/deliveriesDb.js";
import { requireAdmin } from "../lib/authorization.js";
import { failedChecks, ncReasonFor, qTag } from "../lib/quarantine.js";
import { raiseNc } from "../om/qms";
import { rollsOfReceiving, deleteRollsAndTrail, deleteReceivingRecord } from "../lib/stockCleanup.js";
import { getCatalogue, lookupType, typeName, genRollCode } from "../lib/fabricCatalogue.js";
import { claimStatus } from "../lib/stores/client.js";
import { saNow, saTodayDmy } from "../lib/saTime.js";
import { positiveNumber } from "../lib/stockNum.js";

const router: IRouter = Router();

function r2(n: number) { return Math.round(n * 100) / 100; }
function pid(req: any): string { const v = req.params.id; return Array.isArray(v) ? v[0] : v; }
function slim(d: any) { const { guardSignature, managerSignature, ...rest } = d; return { ...rest, signed: !!(guardSignature && managerSignature) }; }

router.get("/deliveries", async (_req, res): Promise<void> => {
  try { res.json((await deliveriesDb.getAll()).map(slim)); }
  catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.get("/deliveries/:id", async (req, res): Promise<void> => {
  try {
    const d = await deliveriesDb.getById(pid(req));
    if (!d) { res.status(404).json({ error: "Delivery not found" }); return; }
    res.json(slim(d));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// Rows come from the BMA import template (one row per roll). All rows are checked
// first; if any row has a problem nothing is created, so a delivery is never half-loaded.
router.post("/deliveries/import", async (req, res): Promise<void> => {
  try {
    const rows: any[] = Array.isArray(req.body?.rows) ? req.body.rows : [];
    if (!rows.length) { res.status(400).json({ error: "No rows to import" }); return; }
    const cat = await getCatalogue();
    const rejected: { row: number; error: string }[] = [];
    const groups = new Map<string, any>();

    rows.forEach((r, i) => {
      const rowNo = Number(r.rowNo) || i + 1;
      const supplier = String(r.supplier || "").trim();
      const hit = lookupType(cat, String(r.type || ""));
      const metres = positiveNumber(r.metres) ?? 0;
      if (!supplier) { rejected.push({ row: rowNo, error: "Supplier is missing" }); return; }
      if (!hit) { rejected.push({ row: rowNo, error: "Unknown fabric: " + String(r.type || "") }); return; }
      if (hit.q.archived || hit.c.archived) { rejected.push({ row: rowNo, error: "Fabric is archived: " + typeName(hit.q, hit.c) }); return; }
      if (!(metres > 0)) { rejected.push({ row: rowNo, error: "Metres must be more than 0" }); return; }
      const dn = String(r.dn || "").trim();
      const po = String(r.po || "").trim();
      const expectedDate = String(r.expectedDate || "").trim();
      const customer = String(r.customer || "").trim();
      const key = [supplier.toLowerCase(), dn.toLowerCase(), po.toLowerCase(), expectedDate, customer.toLowerCase()].join("||");
      if (!groups.has(key)) groups.set(key, { supplier, dn, po, expectedDate, customer, rolls: [] as any[] });
      const g = groups.get(key);
      g.rolls.push({
        idx: g.rolls.length + 1,
        type: typeName(hit.q, hit.c),
        supplierRollNo: String(r.supplierRollNo || "").trim(),
        lot: String(r.lot || "").trim(),
        metres: r2(metres),
        kg: String(r.kg || "").trim(),
        width: String(r.width || "").trim(),
        gsm: String(r.gsm || "").trim(),
        price: parseFloat(r.price) > 0 ? parseFloat(r.price) : 0,
        state: "EXPECTED",
        actualMetres: null,
        rollId: "",
        storageLoc: "",
        shade: "",
      });
    });

    if (rejected.length) { res.status(400).json({ error: rejected.length + " row(s) have problems. Nothing was imported.", rejected }); return; }

    const existing = await deliveriesDb.getAll();
    for (const g of groups.values()) {
      if (g.dn && existing.some((d) => d.status !== "CANCELLED" && String(d.supplier).toLowerCase() === g.supplier.toLowerCase() && String(d.dn).toLowerCase() === g.dn.toLowerCase())) {
        res.status(409).json({ error: g.supplier + " delivery note " + g.dn + " has already been imported. Nothing was imported." });
        return;
      }
    }

    const created: any[] = [];
    for (const g of groups.values()) {
      created.push(slim(await deliveriesDb.create({
        supplier: g.supplier, dn: g.dn, po: g.po, expectedDate: g.expectedDate, customer: g.customer,
        status: "EXPECTED", rolls: g.rolls, extras: [], createdBy: String(req.body?.createdBy || ""),
      })));
    }
    res.status(201).json({ created });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// Administrator only: remove a delivery that was loaded or received by mistake (or was test data). A received delivery also
// removes its receiving and the rolls it created that are still untouched. Rolls already issued from are kept.
router.get("/deliveries/:id/delete-preview", requireAdmin, async (req, res): Promise<void> => {
  try {
    const d = await deliveriesDb.getById(pid(req));
    if (!d) { res.status(404).json({ error: "Delivery not found" }); return; }
    const rec = d.receivingId != null ? (await receivingsDb.getAll()).find((r: any) => String(r.id) === String(d.receivingId)) : null;
    const found = rec ? await rollsOfReceiving(rec, d) : { deletable: [], issued: [] };
    res.json({ ref: d.ref, status: d.status, supplier: d.supplier, dn: d.dn || "", rolls: found.deletable.length, issuedKept: found.issued.length });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.delete("/deliveries/:id", requireAdmin, async (req, res): Promise<void> => {
  try {
    const d = await deliveriesDb.getById(pid(req));
    if (!d) { res.status(404).json({ error: "Delivery not found" }); return; }
    const rec = d.receivingId != null ? (await receivingsDb.getAll()).find((r: any) => String(r.id) === String(d.receivingId)) : null;
    const found = rec ? await rollsOfReceiving(rec, d) : { deletable: [] as string[], issued: [] as string[] };
    await deleteRollsAndTrail(found.deletable);
    if (rec) await deleteReceivingRecord(rec.id);
    await deliveriesDb.remove(d.id);
    await historyDb.create({ date: saNow(), rollId: "-", type: "DELETED", qty: 0, balance: 0, operator: "Administrator", notes: "Delivery deleted: " + d.ref + " " + d.supplier + " / " + (d.dn || "-") + ", " + found.deletable.length + " roll(s) removed" + (found.issued.length ? ", " + found.issued.length + " already-issued roll(s) kept" : "") });
    res.json({ success: true, rollsRemoved: found.deletable.length, issuedKept: found.issued.length });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// A delivery nobody told the store about. The tablet makes an empty expected delivery for the supplier, then receives it with every roll as an extra
// (not on the delivery list), which is how the difference is recorded. If that receive fails the tablet cancels this one again.
router.post("/deliveries/unexpected", async (req, res): Promise<void> => {
  try {
    const supplier = String(req.body?.supplier || "").trim().slice(0, 120);
    if (!supplier) { res.status(400).json({ error: "Say which supplier the delivery is from" }); return; }
    const dn = String(req.body?.dn || "").trim().slice(0, 60);
    const created = await deliveriesDb.create({ supplier, dn, po: "", expectedDate: "", customer: "", status: "EXPECTED", rolls: [], extras: [], unexpected: true, createdBy: String(req.body?.createdBy || "") });
    res.status(201).json(slim(created));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.post("/deliveries/:id/cancel", async (req, res): Promise<void> => {
  try {
    const d = await deliveriesDb.getById(pid(req));
    if (!d) { res.status(404).json({ error: "Delivery not found" }); return; }
    if (d.status !== "EXPECTED") { res.status(400).json({ error: "Only deliveries that have not been received can be cancelled" }); return; }
    res.json(slim(await deliveriesDb.update(d.id, { status: "CANCELLED", cancelReason: String(req.body?.reason || ""), cancelledAt: new Date().toISOString() })));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.post("/deliveries/:id/receive", async (req, res): Promise<void> => {
  // Everything this request made, so it can be taken back if the receiving fails half way (the delivery is then open again).
  let claimed = false;
  let deliveryId: any = null;
  const createdRolls: string[] = [];
  let receivingId: any = null;
  try {
    const d = await deliveriesDb.getById(pid(req));
    if (!d) { res.status(404).json({ error: "Delivery not found" }); return; }
    if (d.status !== "EXPECTED") { res.status(400).json({ error: "This delivery has already been received or cancelled" }); return; }
    const b = req.body || {};
    const receivedBy = String(b.receivedBy || "").trim();
    if (!receivedBy) { res.status(400).json({ error: "Receiver name is required" }); return; }
    if (!b.guardSignature || !b.managerSignature) { res.status(400).json({ error: "Both the security guard and the fabric stores manager must sign" }); return; }
    const qcShade = String(b.qcShade || "PASS");
    const failedQc = failedChecks({ qcColour: String(b.qcColour || ""), qcShade: String(b.qcShade || ""), qcWidth: String(b.qcWidth || ""), qcPackaging: String(b.qcPackaging || "") });
    const toQ = failedQc.length > 0; // a failed inspection is a quality defect: the rolls go to quarantine
    const qNote = (from: string) => (toQ ? " " + qTag("Inspection failed: " + failedQc.join(", "), from, String(b.qcNotes || "")) : "");
    const items: any[] = Array.isArray(b.items) ? b.items : [];
    const extras: any[] = Array.isArray(b.extras) ? b.extras : [];
    const cat = await getCatalogue();
    const itemFor = new Map<number, any>(items.map((x) => [Number(x.idx), x]));

    let arrivedCount = 0;
    for (const r of d.rolls) {
      const it = itemFor.get(r.idx);
      if (!it) { res.status(400).json({ error: "Roll " + r.idx + " has no tick-off decision" }); return; }
      if (!it.arrived) continue;
      arrivedCount++;
      if (positiveNumber(it.actualMetres) === null) { res.status(400).json({ error: "Roll " + r.idx + ": enter the actual metres" }); return; }
      if (!String(it.storageLoc || "").trim()) { res.status(400).json({ error: "Roll " + r.idx + ": enter a storage location" }); return; }
    }
    for (let i = 0; i < extras.length; i++) {
      const e = extras[i];
      if (!lookupType(cat, String(e.type || ""))) { res.status(400).json({ error: "Extra roll " + (i + 1) + ": choose a fabric" }); return; }
      if (positiveNumber(e.metres) === null) { res.status(400).json({ error: "Extra roll " + (i + 1) + ": enter the metres" }); return; }
      if (!String(e.storageLoc || "").trim()) { res.status(400).json({ error: "Extra roll " + (i + 1) + ": enter a storage location" }); return; }
    }
    if (arrivedCount === 0 && extras.length === 0) { res.status(400).json({ error: "Nothing arrived. Cancel the delivery instead." }); return; }

    // Claim the delivery in one statement. Only the first tap gets it; a double tap or a second tablet is told it is already in hand,
    // so the rolls are never made twice.
    deliveryId = d.id;
    if (!(await claimStatus("deliveries", d.id, "EXPECTED", "RECEIVING"))) { res.status(409).json({ error: "This delivery is already being received or has been received. Reload to see it." }); return; }
    claimed = true;

    const now = saNow();
    const today = saTodayDmy();
    let discCount = 0;

    for (const r of d.rolls) {
      const it = itemFor.get(r.idx);
      if (!it.arrived) {
        r.state = "MISSING";
        r.actualMetres = 0;
        await discrepanciesDb.create({
          date: now, rollId: "MISSING-" + d.ref + "-" + r.idx, expected: r.metres, actual: 0, variance: -r.metres,
          raisedBy: "Receiving-" + receivedBy, status: "OPEN",
          notes: "DN: " + (d.dn || "-") + " | " + r.type + " | lot " + (r.lot || "-") + " | supplier roll " + (r.supplierRollNo || "-") + " did not arrive",
        });
        createdRolls.push("MISSING-" + d.ref + "-" + r.idx);
        discCount++;
        continue;
      }
      const actual = r2(positiveNumber(it.actualMetres) as number);
      const lot = String(r.lot || "").trim() || "UNKNOWN";
      const shade = "";
      const bin = String(it.storageLoc).trim();
      const made = await rollsDb.createUnique(async () => {
        const gen = await genRollCode(r.type, lot, cat);
        return {
          rollId: gen.rollId, type: r.type, cat: "STOCK", colour: lot, colCode: gen.colCode, fabricCat: gen.fabricCat,
          len: actual, remain: actual, loc: "Main", supplier: d.supplier, customer: d.customer || "", po: d.po || "",
          cost: r.price > 0 ? r.price : 0, colourCode: "", comp: "", width: r.width || "", gsm: r.gsm || "", date: today,
          notes: "Received: " + (d.dn || d.supplier) + " (" + d.ref + ")" + (r.supplierRollNo ? " | supplier roll " + r.supplierRollNo : "") + qNote(bin),
          shade, storageLoc: toQ ? "QUARANTINE" : bin, isRemnant: false, sourceRoll: "", photoPath: "", garmentType: "",
        };
      });
      createdRolls.push(made.rollId);
      await historyDb.create({ date: now, rollId: made.rollId, type: "RECEIPT", qty: actual, balance: actual, operator: receivedBy, notes: "Receiving: " + d.supplier + " / " + (d.dn || "-") + " | " + r.type + " | lot " + lot + " | " + d.ref });
      if (Math.abs(actual - r.metres) >= 0.5) {
        await discrepanciesDb.create({
          date: now, rollId: made.rollId, expected: r.metres, actual, variance: r2(actual - r.metres),
          raisedBy: "Receiving-" + receivedBy, status: "OPEN", notes: "DN: " + (d.dn || "-") + " | " + r.type + " | lot " + lot,
        });
        discCount++;
      }
      r.state = "ARRIVED";
      r.actualMetres = actual;
      r.rollId = made.rollId;
      r.storageLoc = bin;
      r.shade = shade;
    }

    const savedExtras: any[] = [];
    for (const e of extras) {
      const hit = lookupType(cat, String(e.type));
      const type = hit ? typeName(hit.q, hit.c) : String(e.type);
      const actual = r2(positiveNumber(e.metres) as number);
      const lot = String(e.lot || "").trim() || "UNKNOWN";
      const shade = "";
      const bin = String(e.storageLoc).trim();
      const made = await rollsDb.createUnique(async () => {
        const gen = await genRollCode(type, lot, cat);
        return {
          rollId: gen.rollId, type, cat: "STOCK", colour: lot, colCode: gen.colCode, fabricCat: gen.fabricCat,
          len: actual, remain: actual, loc: "Main", supplier: d.supplier, customer: d.customer || "", po: d.po || "",
          cost: 0, colourCode: "", comp: "", width: "", gsm: "", date: today,
          notes: "Received (not on the delivery list): " + (d.dn || d.supplier) + " (" + d.ref + ")" + (e.supplierRollNo ? " | supplier roll " + e.supplierRollNo : "") + qNote(bin),
          shade, storageLoc: toQ ? "QUARANTINE" : bin, isRemnant: false, sourceRoll: "", photoPath: "", garmentType: "",
        };
      });
      createdRolls.push(made.rollId);
      await historyDb.create({ date: now, rollId: made.rollId, type: "RECEIPT", qty: actual, balance: actual, operator: receivedBy, notes: "Receiving: " + d.supplier + " / " + (d.dn || "-") + " | EXTRA roll | " + type + " | lot " + lot + " | " + d.ref });
      await discrepanciesDb.create({
        date: now, rollId: made.rollId, expected: 0, actual, variance: actual,
        raisedBy: "Receiving-" + receivedBy, status: "OPEN", notes: "DN: " + (d.dn || "-") + " | " + type + " | lot " + lot + " | not on the delivery list",
      });
      discCount++;
      savedExtras.push({ type, lot: String(e.lot || ""), supplierRollNo: String(e.supplierRollNo || ""), metres: actual, rollId: made.rollId, storageLoc: bin, shade });
    }

    const receiving = await receivingsDb.create({
      date: today, supplier: d.supplier, dn: d.dn || "", po: d.po || "", receivedBy, mode: "STOCK", customer: d.customer || "", location: "Main",
      lineCount: d.rolls.length + savedExtras.length, discCount,
      qcColour: String(b.qcColour || ""), qcShade, qcWidth: String(b.qcWidth || ""), qcPackaging: String(b.qcPackaging || ""), qcNotes: String(b.qcNotes || ""),
      qcInspector: receivedBy, qcSupervisor: "", garmentType: "", cmtOrderNo: "", cmtReturnedMetres: 0, cmtDispatched: false, cmtDispatchDate: "", cmtDispatchedBy: "",
      trimsCutSheet: null, trimsReceived: null, trimsSampleChecked: null, trimsBoxesReceived: null, trimsPolyBagsReceived: null,
      deliveryId: d.id, deliveryRef: d.ref,
    });
    receivingId = receiving.id;

    const updated = await deliveriesDb.update(d.id, {
      status: "RECEIVED", rolls: d.rolls, extras: savedExtras, receivedAt: new Date().toISOString(), receivedBy,
      receivingId: receiving.id, guardSignature: b.guardSignature, managerSignature: b.managerSignature, qcShade, discCount,
    });
    claimed = false; // the delivery is now received; a fault in the follow-up steps below must not undo it
    // A failed inspection also goes on the quality register, so the cause and the decision are followed up (control points 02 and 08).
    if (toQ) {
      const rolls = d.rolls.filter((r: any) => r && r.state !== "MISSING").length + savedExtras.length;
      await raiseNc({
        sourceRef: "Receiving " + d.ref, source: "Receiving inspection", stage: "Inbound and pre-production", reasonCode: ncReasonFor(failedQc), disposition: "Hold", by: receivedBy,
        problem: "Receiving inspection failed (" + failedQc.join(", ") + ") on delivery " + d.ref + " from " + d.supplier + (d.dn ? ", delivery note " + d.dn : "") + ". The rolls are in quarantine." + (b.qcNotes ? " " + String(b.qcNotes) : ""),
        value: rolls + " roll(s)",
      });
    }
    // An ASN against a purchase order: the PO is updated from what was received (purchasing/afterDelivery.ts).
    if (updated.poId) await (await import("../purchasing/afterDelivery.js")).afterDeliveryReceived(d.id);
    res.json({ ...slim(updated), rollIds: createdRolls.filter((r) => !r.startsWith("MISSING-")) });
  } catch (e: any) {
    // Never leave half a receiving behind: take back the rolls, history, ledger lines, differences and receiving this request
    // made, and open the delivery again so it can be received properly.
    if (claimed) {
      try {
        if (createdRolls.length) await deleteRollsAndTrail(createdRolls);
        if (receivingId != null) await deleteReceivingRecord(receivingId);
      } catch (_cleanup) { /* the original error is the one to report */ }
      try { await claimStatus("deliveries", deliveryId, "RECEIVING", "EXPECTED"); } catch (_restore) { /* reported below */ }
    }
    res.status(500).json({ error: e.message });
  }
});

// Dye lot cards: a swatch photo for each dye lot, kept as evidence for supplier shade claims.
router.get("/lot-cards", async (_req, res): Promise<void> => {
  try {
    const list0: any = await settingsDb.get("lot-cards");
    const list: any[] = Array.isArray(list0) ? list0.slice() : [];
    list.sort((a: any, b: any) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
    res.json(list);
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.post("/lot-cards", async (req, res): Promise<void> => {
  try {
    const b: any = req.body || {};
    const cards: any[] = Array.isArray(b.cards) ? b.cards : [b];
    // Read, add and save while holding the setting, so two people adding cards at the same moment do not lose each other's.
    const list = await settingsDb.modify("lot-cards", (cur: any) => {
      const list: any[] = Array.isArray(cur) ? cur.slice() : [];
      for (const c of cards) {
        const type = String((c && c.type) || "").trim();
        const lot = String((c && c.lot) || "").trim();
        if (!type || !lot) continue;
        const supplier = String(c.supplier || "").trim();
        const deliveryRef = String(c.deliveryRef || "").trim();
        const key = [supplier, type, lot, deliveryRef].join("|").toLowerCase();
        const next = {
          key, supplier, type, lot, deliveryRef,
          photoPath: String(c.photoPath || ""),
          note: String(c.note || "").trim(),
          by: String(c.by || "").trim(),
          createdAt: new Date().toISOString(),
        };
        const i = list.findIndex((x: any) => x.key === key);
        if (i >= 0) list[i] = { ...list[i], ...next, createdAt: list[i].createdAt || next.createdAt };
        else list.push(next);
      }
      return list;
    });
    res.json({ ok: true, count: list.length });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

export default router;
