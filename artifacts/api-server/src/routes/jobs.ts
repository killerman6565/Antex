import { Router, type IRouter } from "express";
import { rollsDb, historyDb } from "../lib/stores/index.js";
import { jobsDb } from "../lib/jobsDb.js";
import { allocate, usableOf, inQuarantine } from "../lib/jobAlloc.js";
import { claimStatus } from "../lib/stores/client.js";
import { deleteRollsAndTrail } from "../lib/stockCleanup.js";
import { saNow, saTodayDmy } from "../lib/saTime.js";
import { positiveNumber, nonNegativeNumber } from "../lib/stockNum.js";

const router: IRouter = Router();

function r2(n: number) { return Math.round(n * 100) / 100; }
function pid(req: any): string { const v = req.params.id; return Array.isArray(v) ? v[0] : v; }

const DECISIONS = ["REMNANT", "CUT_EXTRA", "REWORK"];
const RETURN_REASONS = ["Remnant", "Rework", "Fabric Flaw", "Shading Issue"];

router.get("/jobs", async (_req, res): Promise<void> => {
  try { res.json(await jobsDb.getAll()); }
  catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.get("/jobs/:id", async (req, res): Promise<void> => {
  try {
    const job = await jobsDb.getById(pid(req));
    if (!job) { res.status(404).json({ error: "Job not found" }); return; }
    res.json(job);
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// Preview only. Nothing is written.
router.post("/jobs/allocate", async (req, res): Promise<void> => {
  try {
    const { type, requiredMetres, markerMetres, exclude } = req.body || {};
    const need = parseFloat(requiredMetres);
    if (!type || !(need > 0)) { res.status(400).json({ error: "type and requiredMetres are required" }); return; }
    res.json(await allocate(String(type), need, parseFloat(markerMetres) || 0, Array.isArray(exclude) ? exclude.map(String) : []));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.post("/jobs", async (req, res): Promise<void> => {
  try {
    const b = req.body || {};
    const orderNo = String(b.orderNo || "").trim();
    if (!orderNo) { res.status(400).json({ error: "Order number is required" }); return; }
    const units = parseFloat(b.unitsRequired);
    if (!(units > 0)) { res.status(400).json({ error: "Units required must be more than 0" }); return; }
    const rawLines: any[] = Array.isArray(b.lines) ? b.lines : [];
    if (!rawLines.length) { res.status(400).json({ error: "At least one fabric line is required" }); return; }

    const lines: any[] = [];
    for (let i = 0; i < rawLines.length; i++) {
      const l = rawLines[i] || {};
      const type = String(l.type || "").trim();
      if (!type) { res.status(400).json({ error: "Line " + (i + 1) + ": fabric is required" }); return; }
      const markers = (Array.isArray(l.markers) ? l.markers : [])
        .map((m: any, k: number) => ({ label: String(m.label || "ABC"[k] || (k + 1)), metres: parseFloat(m.metres) || 0, lays: parseInt(m.lays, 10) || 0, bodies: parseInt(m.bodies, 10) || 0 }))
        .filter((m: any) => m.metres > 0);
      const markersTotal = r2(markers.reduce((a: number, m: any) => a + m.metres, 0));
      const rating = parseFloat(l.rating) || 0;
      const theoretical = rating > 0 ? r2(units * rating) : 0;
      const required = markersTotal > 0 ? markersTotal : (parseFloat(l.requiredMetres) || theoretical);
      if (!(required > 0)) { res.status(400).json({ error: "Line " + (i + 1) + ": enter marker metres, required metres or a rating" }); return; }
      const markerLength = markers.length === 1 && markers[0].lays > 0 ? r2(markers[0].metres / markers[0].lays) : 0;
      lines.push({ type, role: String(l.role || "Body"), rating, theoreticalMetres: theoretical, markers, requiredMetres: r2(required), markerLength, issued: [], actualMetres: null });
    }

    let job = await jobsDb.create({
      jobNo: String(b.jobNo || "").trim(),
      orderNo,
      orderId: String(b.orderId || ""),
      customer: String(b.customer || ""),
      productId: String(b.productId || ""),
      patternStyle: String(b.patternStyle || ""),
      deliveryDate: String(b.deliveryDate || ""),
      unitsRequired: units,
      lines,
      theoreticalMetres: r2(lines.reduce((a, l) => a + l.theoreticalMetres, 0)),
      plannedMetres: r2(lines.reduce((a, l) => a + l.requiredMetres, 0)),
      status: "DRAFT",
      createdBy: String(b.createdBy || ""),
    });
    if (!job.jobNo) job = await jobsDb.update(job.id, { jobNo: "JC-" + String(job.id).padStart(4, "0") });
    res.status(201).json(job);
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.delete("/jobs/:id", async (req, res): Promise<void> => {
  try {
    const job = await jobsDb.getById(pid(req));
    if (!job) { res.status(404).json({ error: "Job not found" }); return; }
    if (job.status !== "DRAFT") { res.status(400).json({ error: "Only jobs that have not been issued can be deleted" }); return; }
    await jobsDb.delete(job.id);
    res.json({ success: true });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.post("/jobs/:id/issue", async (req, res): Promise<void> => {
  try {
    const job = await jobsDb.getById(pid(req));
    if (!job) { res.status(404).json({ error: "Job not found" }); return; }
    if (job.status !== "DRAFT") { res.status(400).json({ error: "This job has already been issued" }); return; }
    const b = req.body || {};
    const operator = String(b.operator || "").trim();
    if (!operator) { res.status(400).json({ error: "Operator name is required" }); return; }
    const reqLines: any[] = Array.isArray(b.lines) ? b.lines : [];

    const seen = new Set<string>();
    const plan: { lineIndex: number; rolls: any[] }[] = [];
    let totalIssued = 0;
    let totalRequired = 0;
    let anyMixed = false;

    for (let i = 0; i < job.lines.length; i++) {
      const line = job.lines[i];
      const entry = reqLines.find((x) => Number(x.lineIndex) === i);
      const ids: string[] = entry && Array.isArray(entry.rollIds) ? entry.rollIds.map(String) : [];
      if (!ids.length) { res.status(400).json({ error: "Line " + (i + 1) + ": no rolls selected" }); return; }
      const rolls: any[] = [];
      for (const rid of ids) {
        if (seen.has(rid)) { res.status(400).json({ error: "Roll " + rid + " is selected twice" }); return; }
        const roll = await rollsDb.getById(rid);
        if (!roll) { res.status(400).json({ error: "Roll " + rid + " not found" }); return; }
        if (roll.type !== line.type) { res.status(400).json({ error: "Roll " + rid + " is " + roll.type + ", line " + (i + 1) + " needs " + line.type }); return; }
        if (!(roll.remain > 0)) { res.status(400).json({ error: "Roll " + rid + " has no metres left" }); return; }
        if (inQuarantine(roll)) { res.status(409).json({ error: "Roll " + rid + " is in quarantine. Release it from Quarantine before issuing it." }); return; }
        seen.add(rid);
        rolls.push(roll);
      }
      const usable = r2(rolls.reduce((a, r) => a + usableOf(r.remain, line.markerLength || 0), 0));
      if (usable < line.requiredMetres - 0.005) {
        res.status(400).json({ error: "Line " + (i + 1) + ": selected rolls give " + usable + " m usable, " + line.requiredMetres + " m needed" });
        return;
      }
      const groupKeys = new Set(rolls.map((r) => String(r.colour || "") + "||" + String(r.shade || "")));
      if (groupKeys.size > 1) anyMixed = true;
      totalIssued += rolls.reduce((a, r) => a + r.remain, 0);
      totalRequired += line.requiredMetres;
      plan.push({ lineIndex: i, rolls });
    }

    const shadingApprovalBy = String(b.shadingApprovalBy || "").trim();
    if (anyMixed && !shadingApprovalBy) { res.status(400).json({ error: "These rolls mix lots or shades. A manager name is required to approve." }); return; }

    const plannedExcess = r2(totalIssued - totalRequired);
    const ex = b.excess || {};
    const decision = String(ex.decision || "");
    const approvedBy = String(ex.approvedBy || "").trim();
    const extraUnits = parseFloat(ex.extraUnits) || 0;
    const customerApproval = String(ex.customerApproval || "").trim();
    if (plannedExcess > 0.5) {
      if (DECISIONS.indexOf(decision) < 0) { res.status(400).json({ error: "Choose what happens to the " + plannedExcess + " m excess" }); return; }
      if (!approvedBy) { res.status(400).json({ error: "The excess decision must be approved by name" }); return; }
      if (decision === "CUT_EXTRA" && !(extraUnits > 0)) { res.status(400).json({ error: "Enter how many extra units will be cut" }); return; }
    if (decision === "CUT_EXTRA" && !customerApproval) { res.status(400).json({ error: "Record who at the customer approved the extra units, with a reference" }); return; }
    }

    // Claim the job in one statement: only the first tap gets it, so a double tap cannot take the rolls twice.
    if (!(await claimStatus("cut_sheets", job.id, "DRAFT", "ISSUING"))) { res.status(409).json({ error: "This job is already being issued or has been issued. Reload to see it." }); return; }
    const now = saNow();
    const issuedAt = new Date().toISOString();
    const taken: { id: number; rollId: string; metres: number }[] = [];
    let updated: any;
    try {
      for (const p of plan) {
        const line = job.lines[p.lineIndex];
        line.issued = [];
        for (const roll of p.rolls) {
          const metres = r2(roll.remain);
          // Each roll is emptied by one statement that checks the metres are still there; the history line goes in with it.
          const out = await rollsDb.moveRemain(roll.id, -metres, (r: any) => ({
            date: now, rollId: roll.rollId, type: "ISSUE", qty: metres, balance: r.remain, operator,
            notes: "Job " + job.jobNo + " | Order " + job.orderNo + " | " + (job.customer || "—") + " | " + (job.patternStyle || "—")
              + (shadingApprovalBy ? " | [SHADING APPROVAL] Approved by: " + shadingApprovalBy : ""),
          }));
          if (!out) throw Object.assign(new Error("Roll " + roll.rollId + " no longer has " + metres + " m (someone else may have used it). Nothing was issued: reload and try again."), { status: 409 });
          taken.push({ id: roll.id, rollId: roll.rollId, metres });
          line.issued.push({ rollId: roll.rollId, metres, lot: String(roll.colour || ""), shade: String(roll.shade || ""), bin: String(roll.storageLoc || "") });
        }
      }

      updated = await jobsDb.update(job.id, {
        status: "ISSUED",
        lines: job.lines,
        issuedMetres: r2(totalIssued),
        plannedExcessMetres: plannedExcess,
        excess: plannedExcess > 0.5 ? { decision, extraUnits: decision === "CUT_EXTRA" ? extraUnits : 0, approvedBy, note: String(ex.note || ""), customerApproval: decision === "CUT_EXTRA" ? customerApproval : "" } : null,
        originalUnits: (job as any).originalUnits || (job as any).unitsRequired,
        unitsRequired: plannedExcess > 0.5 && decision === "CUT_EXTRA" ? (Number((job as any).originalUnits || (job as any).unitsRequired) || 0) + extraUnits : (job as any).unitsRequired,
        shadingApprovalBy,
        issuedAt,
        issuedBy: operator,
      });
    } catch (err) {
      // Put the metres back on the rolls already taken and open the job again, so nothing is left half issued.
      for (const t of taken.reverse()) {
        try { await rollsDb.moveRemain(t.id, t.metres, (r: any) => ({ date: saNow(), rollId: t.rollId, type: "RETURN", qty: t.metres, balance: r.remain, operator, notes: "Issue to job " + job.jobNo + " taken back: it could not be completed" })); } catch (_undo) { /* the original error is the one to report */ }
      }
      try { await claimStatus("cut_sheets", job.id, "ISSUING", "DRAFT"); } catch (_restore) { /* reported below */ }
      throw err;
    }
    await (await import("../cutting/index.js")).afterCutSheetIssued(updated);
    res.json(updated);
  } catch (e: any) { res.status(e.status || 500).json({ error: e.message }); }
});

router.post("/jobs/:id/close", async (req, res): Promise<void> => {
  try {
    const job = await jobsDb.getById(pid(req));
    if (!job) { res.status(404).json({ error: "Job not found" }); return; }
    if (job.status !== "ISSUED") { res.status(400).json({ error: "Only issued jobs can be closed out" }); return; }
    const b = req.body || {};
    const operator = String(b.operator || "").trim();
    if (!operator) { res.status(400).json({ error: "Operator name is required" }); return; }

    const reqLines: any[] = Array.isArray(b.lines) ? b.lines : [];
    let used = 0;
    for (let i = 0; i < job.lines.length; i++) {
      const entry = reqLines.find((x) => Number(x.lineIndex) === i);
      const m = entry ? nonNegativeNumber(entry.actualMetres) : null;
      if (m === null) { res.status(400).json({ error: "Line " + (i + 1) + ": enter the actual metres used" }); return; }
      job.lines[i].actualMetres = r2(m);
      used += m;
    }

    const issuedByRoll = new Map<string, number>();
    for (const l of job.lines) for (const it of l.issued || []) issuedByRoll.set(it.rollId, it.metres);
    const returns: any[] = Array.isArray(b.returns) ? b.returns : [];
    const returnedByRoll = new Map<string, number>();
    for (const r of returns) {
      const rid = String(r.rollId || "");
      const m = positiveNumber(r.metres);
      if (!issuedByRoll.has(rid)) { res.status(400).json({ error: "Roll " + rid + " was not issued to this job" }); return; }
      if (m === null) { res.status(400).json({ error: "Return metres for " + rid + " must be more than 0" }); return; }
      if (RETURN_REASONS.indexOf(String(r.reason)) < 0) { res.status(400).json({ error: "Choose a reason for the return of " + rid }); return; }
      returnedByRoll.set(rid, (returnedByRoll.get(rid) || 0) + m);
    }
    for (const [rid, m] of returnedByRoll) {
      if (m > (issuedByRoll.get(rid) || 0) + 0.005) { res.status(400).json({ error: "More metres returned from " + rid + " than were issued" }); return; }
    }

    // Claim the job in one statement so a double tap cannot close it twice (and make every remnant twice).
    if (!(await claimStatus("cut_sheets", job.id, "ISSUED", "CLOSING"))) { res.status(409).json({ error: "This job is already being closed or has been closed. Reload to see it." }); return; }
    const now = saNow();
    const done: any[] = [];
    const undo: (() => Promise<void>)[] = [];
    let returned = 0;
    let updated: any;
    try {
      for (const r of returns) {
        const rid = String(r.rollId);
        const m = r2(positiveNumber(r.metres) as number);
        const reason = String(r.reason);
        const note = String(r.note || "");
        returned += m;
        if (reason === "Remnant" || reason === "Rework") {
          const src = await rollsDb.getById(rid);
          // The remnant id is counted fresh on every try, so two at once do not clash.
          const made = await rollsDb.createUnique(async () => {
            const n = (await rollsDb.findByRollIdPrefix(rid + "-REM")).length + 1;
            return {
              rollId: rid + "-REM" + n, type: src ? src.type : "", cat: "REMNANT", colour: src ? src.colour : "", colCode: src ? src.colCode : "", fabricCat: src ? src.fabricCat : "",
              len: m, remain: m, loc: src ? src.loc : "Main", supplier: src ? src.supplier : "", customer: src ? src.customer : "", po: src ? src.po : "", cost: src ? src.cost : 0,
              colourCode: src ? src.colourCode : "", comp: src ? src.comp : "", width: src ? src.width : "", gsm: src ? src.gsm : "", date: saTodayDmy(),
              notes: reason + " from " + rid + " (job " + job.jobNo + ")" + (note ? " | " + note : ""), shade: src ? src.shade : "", storageLoc: "", isRemnant: true, sourceRoll: rid, photoPath: "", garmentType: src ? src.garmentType || "" : "",
            };
          });
          const remId = made.rollId;
          undo.push(() => deleteRollsAndTrail([remId]));
          await historyDb.create({ date: now, rollId: remId, type: "REMNANT", qty: m, balance: m, operator, notes: "[" + reason + "] Job " + job.jobNo + " | from " + rid + (note ? " | " + note : "") });
          done.push({ rollId: rid, metres: m, reason, note, newRollId: remId });
        } else {
          const qh = await historyDb.create({ date: now, rollId: rid, type: "QUALITY", qty: m, balance: 0, operator, notes: "[" + reason + "] " + m + "m written off. Job " + job.jobNo + (note ? " | " + note : "") });
          undo.push(() => historyDb.removeRecords([qh]));
          let qId = "";
          const qSrc = await rollsDb.getById(rid);
          if (qSrc && (reason === "Fabric Flaw" || reason === "Shading Issue")) {
            const qReason = reason === "Fabric Flaw" ? "Fabric flaw" : "Shade variation";
            const qTag = "[Q|" + [qReason, new Date().toISOString().slice(0, 10), qSrc.storageLoc || "", "", "", note].map((s) => String(s).replace(/[|\[\]]/g, " ").trim()).join("|") + "]";
            const made = await rollsDb.createUnique(async () => {
              const qn = (await rollsDb.findByRollIdPrefix(rid + "-Q")).length + 1;
              return { rollId: rid + "-Q" + qn, type: qSrc.type, cat: qSrc.cat, colour: qSrc.colour, colCode: qSrc.colCode, fabricCat: qSrc.fabricCat, len: m, remain: m, loc: qSrc.loc, supplier: qSrc.supplier, customer: qSrc.customer, po: qSrc.po, cost: qSrc.cost, colourCode: qSrc.colourCode, comp: qSrc.comp, width: qSrc.width, gsm: qSrc.gsm, date: saTodayDmy(), notes: qTag, shade: qSrc.shade, storageLoc: "QUARANTINE", isRemnant: false, sourceRoll: rid, photoPath: "", garmentType: qSrc.garmentType || "" };
            });
            qId = made.rollId;
            undo.push(() => deleteRollsAndTrail([made.rollId]));
            await historyDb.create({ date: now, rollId: qId, type: "RELOCATE", qty: 0, balance: m, operator, notes: "Moved to quarantine from " + rid + " [" + reason + "] Job " + job.jobNo });
          }
          done.push({ rollId: rid, metres: m, reason, note, newRollId: qId });
        }
      }

      const issued = job.issuedMetres || 0;
      const reconciliation = {
        issued: r2(issued),
        used: r2(used),
        returned: r2(returned),
        unaccounted: r2(issued - used - returned),
        theoretical: job.theoreticalMetres || 0,
        planned: job.plannedMetres || 0,
      };
      updated = await jobsDb.update(job.id, {
        status: "CLOSED",
        lines: job.lines,
        returns: done,
        actualMetresUsed: r2(used),
        actualUnitsCut: parseFloat(b.actualUnitsCut) || 0,
        reconciliation,
        closeNote: String(b.note || ""),
        closedAt: new Date().toISOString(),
        closedBy: operator,
      });
    } catch (err) {
      // Take back the remnants and write-offs this request made and open the job again.
      for (const u of undo.reverse()) { try { await u(); } catch (_undo) { /* the original error is the one to report */ } }
      try { await claimStatus("cut_sheets", job.id, "CLOSING", "ISSUED"); } catch (_restore) { /* reported below */ }
      throw err;
    }
    await (await import("../cutting/index.js")).afterCutSheetClosed(updated);
    res.json(updated);
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

export default router;
