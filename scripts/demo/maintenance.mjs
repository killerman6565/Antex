// Maintenance: machines on the demo lines (with asset numbers, serials, a spare or two), a service schedule (weekly clean and oil, quarterly full service) with some
// done and some overdue, breakdowns over the last three weeks closed by a mechanic (their minutes flow into End of shift's lost time), one still open, and a
// move between lines. Runs after quality. All names are fictional.
import { get, post, step, log, isoOffset, between, pick } from "./lib.mjs";
import { STAFF } from "./cast.mjs";

const S = "maintenance";

export async function seed() {
  if ((await get("/maintenance/machines")).length > 0) { log(S, "machines already seeded, skipping"); return; }
  const lk = await get("/maintenance/lookups");
  const lines = lk.lines.filter((l) => /^demo line/i.test(l.name)).length ? lk.lines.filter((l) => /^demo line/i.test(l.name)) : lk.lines.slice(0, 4);
  const types = lk.machineTypes.filter((t) => /lockstitch|overlock|mock|bartack|cover|twin/i.test(t.name)).slice(0, 5);
  const mech = STAFF[2];

  await step(S, "machines on the lines (a few spare), with serials and purchase dates", async () => {
    let k = 0;
    for (const line of lines) {
      for (const t of types) {
        const count = /lockstitch|overlock/i.test(t.name) ? 3 : 1;
        for (let i = 0; i < count; i++) { await post("/maintenance/machines", { machineTypeId: t.id, lineId: line.id, serial: `SN${100000 + k * 37}`, purchasedAt: isoOffset(-between(200, 1400)), notes: "" }); k++; }
      }
    }
    for (const t of types.slice(0, 2)) await post("/maintenance/machines", { machineTypeId: t.id, status: "spare", serial: `SN${900000 + k++}`, purchasedAt: isoOffset(-300) });
    log(S, `     ${k} machines`);
  });

  const machines = await get("/maintenance/machines");
  await step(S, "service schedule: weekly clean and oil on lockstitch and overlockers, quarterly full service on all", async () => {
    for (const t of types.filter((x) => /lockstitch|overlock/i.test(x.name))) await post("/maintenance/schedules", { name: "Weekly clean and oil", machineTypeId: t.id, intervalDays: 7, checklist: ["Clean lint from the hook and feed dogs", "Oil the points in the manual", "Check the needle and change if bent", "Check belt tension"] });
    for (const t of types) await post("/maintenance/schedules", { name: "Quarterly full service", machineTypeId: t.id, intervalDays: 90, checklist: ["Strip and clean the hook assembly", "Check the timing", "Replace worn belts", "Test run on the fabric type used"] });
    const due = await get("/maintenance/services/due?days=0");
    // services done: about two thirds of the weekly ones in the last week, most quarterly ones 30 to 80 days ago, so some are due and some overdue
    const sched = await get("/maintenance/schedules");
    let done = 0;
    for (const m of machines.filter((x) => x.status !== "spare")) {
      for (const s of sched.filter((x) => x.machineTypeId === m.machineTypeId)) {
        const weekly = s.intervalDays === 7;
        if (weekly && done % 3 === 2) continue; // left overdue on purpose
        const ago = weekly ? between(0, 8) : between(20, 80);
        await post("/maintenance/services", { machineId: m.id, scheduleId: s.id, doneAt: isoOffset(-ago), checklistResult: s.checklist.map((item, i) => ({ item, ok: !(done % 11 === 0 && i === 1) })), notes: done % 11 === 0 ? "Oil seal weeping, to watch" : "", by: mech });
        done++;
      }
    }
    log(S, `     ${done} services recorded; ${due.overdue} overdue before them`);
  });

  await step(S, "breakdowns over the last three weeks, closed by the mechanic (minutes go into lost time)", async () => {
    const reasons = lk.reasons.filter((r) => r.code !== "OTHER");
    const onLines = machines.filter((m) => m.lineId && m.status !== "spare");
    let n = 0;
    for (let i = 0; i < 12; i++) {
      const m = onLines[(i * 5) % onLines.length];
      const daysAgo = between(1, 20);
      const start = new Date(Date.now() - daysAgo * 86400000 - between(0, 5) * 3600000);
      const mins = between(12, 95);
      const r = await post("/maintenance/breakdowns", { machineId: m.id, reasonId: pick(reasons).id, operator: STAFF[i % STAFF.length], comment: "", operatorsAffected: 1 + (i % 3), reportedAt: start.toISOString() }, { allowFail: true });
      if (r.ok === false) continue;
      const id = r.id ?? (r.data && r.data.id);
      await post(`/maintenance/breakdowns/${id}/close`, { mechanic: mech, comment: pick(["Replaced the belt", "Re-timed the hook and tested", "Cleaned and re-threaded, tension set", "New needle bar bushing fitted", "Reset the clutch and checked the motor"]), signature: mech, fixedAt: new Date(start.getTime() + mins * 60000).toISOString() });
      n++;
    }
    // one repeat fault on the same machine, and one still open today
    const rep = onLines[2]; const tension = lk.reasons.find((r) => r.code === "TENSION");
    for (let k = 0; k < 2; k++) { const st = new Date(Date.now() - (k + 2) * 86400000 * 3); const r = await post("/maintenance/breakdowns", { machineId: rep.id, reasonId: tension.id, operator: STAFF[0], reportedAt: st.toISOString() }); await post(`/maintenance/breakdowns/${r.id}/close`, { mechanic: mech, comment: "Tension assembly cleaned", signature: mech, fixedAt: new Date(st.getTime() + 25 * 60000).toISOString() }); n += 1; }
    const open = onLines[7]; await post("/maintenance/breakdowns", { machineId: open.id, reasonId: lk.reasons.find((r) => r.code === "MOTOR").id, operator: STAFF[1], comment: "Motor hums but the needle does not move", reportedAt: new Date(Date.now() - 40 * 60000).toISOString() });
    log(S, `     ${n} closed breakdowns, 1 open`);
  });

  await step(S, "a machine moved between lines", async () => {
    const m = machines.find((x) => x.status === "spare") || machines[0]; await post(`/maintenance/machines/${m.id}/move`, { toLineId: lines[0].id, by: mech });
  });
  const dash = await get("/maintenance/dashboard");
  log(S, `     ${dash.breakdowns} breakdowns in 30 days, ${dash.minutesDown} minutes down, MTTR ${dash.mttrMinutes} min`);
}
