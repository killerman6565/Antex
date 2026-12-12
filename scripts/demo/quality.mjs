// Quality: the quality system's demo records (inspections on every form, non-conformances, customer rejects, audit findings, the daily log), defects logged on
// scanned bundles by reason with what happened to them, measurements against a style's spec, and AQL audits (one failed, which blocks shipment). Runs after
// cutting (which makes the bundle runs). All names are fictional.
import { get, post, put, step, log, isoOffset, between, pick } from "./lib.mjs";
import { STAFF } from "./cast.mjs";

const S = "quality";

export async function seed() {
  if ((await get("/om/quality/qms/inspections")).length > 0) { log(S, "quality records already seeded, skipping"); return; }
  const orders = (await get("/om/orders")).filter((o) => o.status !== "Cancelled").slice(0, 14);
  const lines = ((await get("/robot/config")).lines || []).filter((l) => l.demo || /^demo line/i.test(l.name));
  const reasons = (await get("/om/quality/qms/records/reasons")).map((r) => r.reason).filter(Boolean);
  const defects = reasons.length ? reasons : (await get("/quality/defect-names")).names;
  const day = (n) => isoOffset(-n);
  const q = (i) => STAFF[i % STAFF.length];

  await step(S, "inspections on every form over the last 12 days", async () => {
    const forms = [
      ["inline", "In-line check", "CP-26"], ["eol", "End-of-line inspection", "CP-27"], ["embell", "Print and embroidery check", "CP-32"], ["finishing", "Pressing and finishing check", "CP-35"],
    ];
    let n = 0;
    for (let i = 0; i < 12; i++) {
      const [form, formName, cp] = forms[i % forms.length]; const o = orders[i % orders.length]; const checked = between(40, 120); const defective = between(0, 9);
      const d = [pick(defects), pick(defects)].filter((x, k, a) => a.indexOf(x) === k).map((code, k) => ({ code, severity: k ? "Major" : "Minor", qty: Math.max(1, Math.ceil(defective / 2)) }));
      await post("/om/quality/qms/inspections", { form, formName, cp, day: day(i), orderId: String(o.id), orderNo: o.orderNo, client: o.client, style: o.styleName, line: lines.length ? lines[i % lines.length].name : "Line 1", operation: "Side seam", checked, defective, defects: defective ? d : [], checklist: [], signatures: [], result: defective > 6 ? "Fail" : "Pass", disposition: defective > 6 ? "Rework" : "", notes: "", inspector: q(i) });
      n++;
    }
    for (let i = 0; i < 3; i++) {
      const o = orders[i + 2]; const major = i === 1 ? 7 : 2; const minor = i === 2 ? 9 : 4;
      await post("/om/quality/qms/inspections", { form: "final", formName: "Final inspection (AQL)", cp: "CP-37", day: day(i * 2 + 1), orderId: String(o.id), orderNo: o.orderNo, client: o.client, style: o.styleName, line: "", operation: "", checked: 80, defective: major + minor, defects: [], checklist: [], aql: { lot: 1000, code: "J", sample: 80, majorAql: 2.5, minorAql: 4, acMajor: 5, acMinor: 7, majors: major, minors: minor }, signatures: [], result: major > 5 || minor > 7 ? "Fail" : "Pass", disposition: major > 5 || minor > 7 ? "Hold" : "", notes: "", inspector: q(i + 1) });
      n++;
    }
    log(S, `     ${n} inspections`);
  });

  await step(S, "non-conformances (three open, three closed with five whys), customer rejects, audit findings, daily log", async () => {
    const ncs = [
      ["Production", "Seam puckering on the side seams of 120 garments", "Needle too heavy for the fabric", "Changed to a size 70 needle; added to the line start check", true],
      ["Inbound and pre-production", "Shade variation between two rolls on the same lot", "Rolls from two dye batches mixed", "Rolls grouped by shade lot before laying", true],
      ["Production", "Care labels attached on the wrong side", "Operator trained on the old style", "Operator retrained; visual standard at the station", true],
      ["Dispatch", "Carton count short by one carton at the DC", "", "", false],
      ["Production", "Print placement 12 mm low on 40 garments", "", "", false],
      ["Fit", "Chest measurement 15 mm over the spec at the fit sample", "", "", false],
    ];
    for (let i = 0; i < ncs.length; i++) {
      const [stage, problem, rootCause, solution, closed] = ncs[i]; const o = orders[i % orders.length];
      await post("/om/quality/actions", { orderId: String(o.id), orderNo: o.orderNo, client: o.client, stage, problem, rootCause, solution, whys: closed ? ["The garments were not checked at the line start", "The check sheet had no needle item", "The sheet was written for another fabric", "Nobody owned the sheet", "No review of the sheet after a style change"] : [], owner: q(i), due: day(closed ? 3 : -5), status: closed ? "closed" : "open", signedBy: closed ? q(i + 1) : "", signedOn: closed ? day(1) : "", result: closed ? "Not seen again in the following two weeks" : "", sourceDate: day(i + 2), reasonCode: pick(defects), qtyAffected: between(20, 150) });
    }
    for (let i = 0; i < 4; i++) { const o = orders[i + 4]; await post("/om/quality/dc-rejects", { orderId: String(o.id), orderNo: o.orderNo, client: o.client, day: day(i * 3 + 2), qty: between(6, 40), reason: pick(defects.filter((d) => !/^other/i.test(d))), notes: "" }); }
    for (let i = 0; i < 5; i++) { const o = orders[i + 1]; await post("/om/quality/audit-findings", { day: day(i * 2 + 1), source: "Customer audit", orderId: String(o.id), orderNo: o.orderNo, client: o.client, defect: pick(defects.filter((d) => !/^other/i.test(d))), qty: between(1, 6), severity: i % 3 === 0 ? "Major" : "Minor", notes: "" }); }
    for (let i = 0; i < 10; i++) await post("/om/quality/qms/records/dailylog", { date: day(i), line: lines.length ? lines[i % lines.length].name : "Line 1", issue: pick(["Skipped stitches on the hem", "Labels crooked", "Shade difference on a panel", "Thread tension", "Needle breaks"]), reasonCode: pick(defects.filter((d) => !/^other/i.test(d))), action: "Operator re-shown the standard; checked again after an hour", owner: q(i), repeat: i % 4 === 0 ? "yes" : "" });
  });

  // defects on scanned bundles
  const runs = (await get("/robot/bundles")).runs.filter((r) => /^JC-/.test(r.cutSheet));
  const run = runs.sort((a, b) => b.units - a.units)[0];
  if (run) {
    await step(S, `bundle run ${run.id}: first 60 bundles scanned off a line, defects logged by reason with what happened to them`, async () => {
      if (lines[0]) await put(`/robot/bundles/${run.id}/link`, { lineId: lines[0].id });
      // The defects found in sewing (Settings, Reason lists), the same list the line tablet offers
      const sew = (((await get("/reasons?kind=defect", { allowFail: true })).data || {}).reasons || []).map((x) => x.name);
      const names = (sew.length ? sew : defects).filter((d) => !/^other/i.test(d));
      let logged = 0;
      for (let no = 1; no <= 60; no++) {
        const rej = no % 7 === 0 ? 2 : no % 5 === 0 ? 1 : 0;
        const rw = no % 4 === 0 ? 1 + (no % 2) : 0;
        const x = await post(`/robot/bundles/${run.id}/scan`, { no, event: "off", rejects: rej, reworks: rw, examiner: q(no % 3), sorter: q(no % 2) }, { allowFail: true });
        if (!x.ok && x.status !== undefined) continue;
        if (rw > 0) { const r2 = await post("/quality/bundle-rejects", { runId: run.id, bundleNo: no, qty: rw, kind: "rework", reason: names[(no + 3) % names.length], severity: "Minor", stage: "line", disposition: "pending", operator: q(no % 3) }, { allowFail: true }); if (r2.ok !== false) logged++; }
        for (let k = 0; k < rej; k++) {
          const disp = k === 0 ? (no % 2 ? "repaired" : "scrapped") : "pending";
          const r = await post("/quality/bundle-rejects", { runId: run.id, bundleNo: no, qty: 1, reason: names[(no + k) % names.length], severity: (no + k) % 4 === 0 ? "Major" : "Minor", stage: "examining", disposition: disp, operator: q(no), reworkMinutes: disp === "repaired" ? 6 : 0, note: "" }, { allowFail: true });
          if (r.ok !== false) logged++;
        }
      }
      log(S, `     ${logged} defects logged`);
    });
  }

  await step(S, "measurements against the spec on a job that has one", async () => {
    for (const o of orders) {
      const sp = await get("/quality/measurements/spec?orderId=" + o.id, { allowFail: true });
      if (!sp.ok || !sp.data.sizes.length) continue;
      const size = sp.data.sizes[0];
      const pts = (await get(`/quality/measurements/spec?orderId=${o.id}&size=${encodeURIComponent(size)}`)).points.filter((p) => p.target !== null);
      if (!pts.length) continue;
      for (let s = 0; s < 8; s++) {
        const readings = pts.map((p, k) => ({ specPointId: p.id, value: Math.round((p.target + (((s + k) % 6 === 0 ? 1.8 : ((s * 3 + k) % 5) / 10 - 0.2)) * Math.max(p.tolPlus, 0.5)) * 10) / 10 }));
        await post("/quality/measurements", { orderId: o.id, size, readings, by: q(s) });
      }
      log(S, `     8 garments measured on ${o.orderNo} (${pts.length} points, size ${size})`);
      return;
    }
    log(S, "     no job with a specification to measure against");
  });

  await step(S, "AQL audits: three passed, one failed (it blocks shipment), one failed then passed", async () => {
    const plan = [[0, 0, 1, 1000], [1, 0, 2, 600], [2, 0, 3, 2000], [3, 0, 9, 800], [4, 0, 8, 500], [4, 0, 2, 500]];
    for (const [i, critical, minor, lot] of plan) await post("/quality/aql", { orderId: orders[i].id, lotSize: lot, critical, major: i === 3 ? 7 : 1, minor: i === 3 ? 5 : minor, inspector: q(i), notes: "" });
  });
  const a = await get("/quality/aql");
  log(S, `     ${a.length} AQL audits: ${a.filter((x) => x.result === "pass").length} passed, ${a.filter((x) => x.result === "fail").length} failed`);
}
