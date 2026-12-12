// Cutting: cut sheets made from jobs' bills of materials, fabric issued on the one job that has all its fabric in stock, lays by roll, units cut by colour and
// size, a cut sheet finished and closed with its reconciliation, recuts with reasons, bundles made from the cut sheet, and a waiting-for-a-line list.
// Runs after trims (so the issue also makes a trims requisition). All names are fictional.
import { get, post, put, step, log } from "./lib.mjs";

const S = "cutting";

export async function seed() {
  if ((await get("/cutting/sheets")).some((s) => s.orderId)) { log(S, "cut sheets from jobs already seeded, skipping"); return; }

  const jobs = (await get("/purchasing/requirements")).jobs;
  const ready = [];
  for (const j of jobs) {
    const r = await get("/purchasing/requirements?orderId=" + j.orderId);
    const fab = r.lines.filter((l) => l.kind === "fabric");
    if (fab.length && fab.every((l) => l.onHand >= l.required)) ready.push(j);
  }
  const others = jobs.filter((j) => !ready.includes(j)).slice(0, 5);
  const made = {};

  await step(S, "cut sheets from jobs' bills of materials", async () => {
    for (const j of [...ready.slice(0, 1), ...others]) {
      const r = await post("/cutting/sheets/from-job", { orderId: j.orderId, by: "Thandi Mokoena" }, { allowFail: true });
      if (r.ok) made[j.orderId] = { ...r.data, job: j };
    }
    log(S, `     ${Object.keys(made).length} cut sheets (${ready.length} job(s) have all their fabric in stock)`);
  });

  const first = ready[0] && made[ready[0].orderId];
  if (first) {
    await step(S, `${first.jobNo}: fabric issued, lays recorded, units cut, finished and closed`, async () => {
      const d = await get("/cutting/sheets/" + first.id);
      const lines = [];
      for (let i = 0; i < d.lines.length; i++) {
        const al = await post("/jobs/allocate", { type: d.lines[i].type, requiredMetres: d.lines[i].requiredMetres, markerMetres: 0 });
        lines.push({ lineIndex: i, rollIds: al.rolls.map((r) => r.rollId) });
      }
      await post(`/jobs/${first.id}/issue`, { operator: "Sipho Dube", lines, shadingApprovalBy: "Megan Fourie", excess: { decision: "REMNANT", approvedBy: "Megan Fourie" } });
      const issued = await get("/cutting/sheets/" + first.id);
      // lays: about 96% of each roll is used, the rest is the end piece
      for (const l of issued.lines) for (const x of l.issued) await post(`/cutting/sheets/${first.id}/lays`, { marker: "A", rollId: x.rollId, metres: Math.round(x.metres * 0.96 * 100) / 100, plies: 40, endPieceM: Math.round(x.metres * 0.02 * 100) / 100, cutBy: "Thandi Mokoena" });
      // units cut: the ordered quantity, with a few rejects
      const rows = issued.units.map((u, i) => ({ colourwayId: u.colourwayId, size: u.size, cut: u.ordered, perfects: u.ordered - (i % 3), rejects: i % 3 }));
      await put(`/cutting/sheets/${first.id}/units`, { rows });
      await post(`/cutting/sheets/${first.id}/finish`, {});
      const done = await get("/cutting/sheets/" + first.id);
      const closeLines = done.lines.map((l) => ({ lineIndex: l.index, actualMetres: Math.round(l.issued.reduce((a, x) => a + x.usedInLays, 0) * 100) / 100 }));
      const returns = done.lines.flatMap((l) => l.issued.map((x) => ({ rollId: x.rollId, metres: Math.round((x.metres - x.usedInLays) * 100) / 100, reason: "Remnant", note: "End pieces" }))).filter((r) => r.metres >= 0.5);
      await post(`/jobs/${first.id}/close`, { operator: "Thandi Mokoena", lines: closeLines, returns, actualUnitsCut: rows.reduce((a, r) => a + r.cut, 0), note: "Closed from the seed" });
      await post(`/cutting/sheets/${first.id}/bundles`, { bundleSize: 12, by: "Thandi Mokoena" });
    });
  }

  await step(S, "recuts with reasons", async () => {
    const reasons = (await get("/reasons?kind=recut")).reasons;
    const id = (code) => reasons.find((r) => r.code === code).id;
    const ids = Object.values(made).map((m) => m.id);
    const plan = [
      ["FABRIC_FAULT", "M", 6, "cutting", 14.5, 18], ["CUTTING_ERROR", "L", 3, "cutting", 3.2, 10], ["SEWING_DAMAGE", "S", 8, "sewing", 9.6, 25], ["SHADE", "XL", 12, "examining", 20.4, 40],
      ["CUTTING_ERROR", "M", 2, "cutting", 2.1, 6], ["MEASUREMENT", "L", 5, "sewing", 6.0, 20], ["FABRIC_FAULT", "S", 4, "cutting", 5.2, 12],
    ];
    let k = 0;
    for (const [code, size, qty, foundAt, fabricM, minutes] of plan) {
      await post("/cutting/recuts", { cutSheetId: ids[k % ids.length], size, qty, reasonId: id(code), foundAt, fabricM, minutes, foundBy: "Thandi Mokoena", note: "Seed recut" });
      k++;
    }
  });

  await step(S, "cutting flow: one job started at the table, then the next, which ends the first (implied), the second finished by hand", async () => {
    const waiting = (await get("/cutting/sheets")).filter((x) => x.status === "ISSUED" && !x.started);
    if (waiting.length < 2) return;
    await post(`/cutting/sheets/${waiting[0].id}/start`, { cutter: "Sipho Ndebele", stationId: "demo-cutting-table" });
    await post(`/cutting/sheets/${waiting[1].id}/start`, { cutter: "Sipho Ndebele", stationId: "demo-cutting-table" });
    await post(`/cutting/sheets/${waiting[1].id}/finish`, {});
  });

  const board = await get("/cutting/board");
  log(S, `     board: ${board.rows.length} open cut sheets, ${board.rows.filter((r) => r.ready).length} ready (fabric and trims)`);
}
