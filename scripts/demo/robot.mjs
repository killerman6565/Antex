// Production Robot. Uses the app's own demo builders in the order they need:
//   Settings unified (ref section) -> benchmark time study -> skills matrix -> demo spread of skills -> demo factory.
// Then adds actions and ideas, A3 reports, 5S audits and two future order plans through the same endpoints the pages use.
import { get, post, put, step, log, iso, dayOffset, workday } from "./lib.mjs";
import { STAFF, PEOPLE } from "./cast.mjs";

const nrm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "");

export async function seed() {
  // Already seeded? The demo factory leaves a manifest, and its status says so.
  const status = await get("/robot/demo");
  if (status.loaded) { log("robot", "robot demo factory already seeded, skipping"); return; }

  const ok = await step("robot", "Settings is the one source (unified)", async () => {
    let u = await get("/ref/unify");
    if (!u.unified) { await post("/ref/unify"); u = await get("/ref/unify"); }
    if (!u.unified) throw new Error("Settings is not unified. Run the ref section first.");
    return true;
  });
  if (!ok) return;

  // 0. The shift calendar: the starting pattern (Monday to Thursday 07:00 to 16:00 with a tea and a lunch break, 510 minutes; a short Friday to
  //    13:00, 345 minutes; weekends closed), set before the demo factory is built so its days and hours follow it.
  await step("robot", "shift calendar (Monday to Thursday 510 minutes, short Friday 345)", async () => {
    const { shift, starting } = await get("/robot/shift");
    const hasOwn = shift.patterns.length > 1 || (shift.patterns[0] && shift.patterns[0].slots.some((x) => x.start >= "07:00" && x.start < "08:00"));
    if (!hasOwn) await put("/robot/shift", { shift: { ...starting, holidays: shift.holidays || [] } });
  });

  // 1. Benchmark time study for every garment type: adds the operations to the library and sets each SMV and hourly target.
  await step("robot", "benchmark time study (takt times)", async () => {
    const r = await post("/robot/takt/benchmark");
    log("robot", `     ${r.garments.length} garments, ${r.libraryAdded.length} operations added to the library`);
  });

  // 2. Skills matrix. Nobody has one on a fresh database, and the demo-skills spread treats an empty row as a new starter.
  //    So first give everyone the printed-matrix starting point (one level), by machine, then let the app spread the levels.
  await step("robot", "skills matrix (starting point)", async () => {
    const ref = await get("/ref");
    if (Object.keys((ref.skills && ref.skills.levels) || {}).length > 0) return;
    const mtName = new Map((ref.machineTypes || []).map((m) => [m.id, nrm(m.name)]));
    const group = (op) => {
      const m = mtName.get(op.machineTypeId) || "";
      if (m.includes("plain")) return "plain";
      if (m.includes("overlock")) return "overlock";
      if (m.includes("cover")) return "cover";
      if (m.includes("bartack")) return "bartack";
      if (m.includes("buttonhole")) return "buttonhole";
      if (m.includes("buttonsew")) return "buttonsew";
      if (m.includes("elasticator")) return "elasticator";
      return "other";
    };
    const ops = ref.operations || [];
    const people = (ref.operators || []).filter((o) => o.active !== false);
    const levels = {};
    const updated = {};
    const stamp = new Date().toISOString();
    const bartackPeople = new Set([3, 10, 19, 25, 36]);
    const elasticPeople = new Set([5, 17, 30]);
    people.forEach((p, i) => {
      const mine = new Set(i < 16 ? ["plain"] : i < 28 ? ["overlock"] : i < 34 ? ["cover"] : ["plain", "overlock"]);
      if (bartackPeople.has(i)) ["bartack", "buttonhole", "buttonsew"].forEach((g) => mine.add(g));
      if (elasticPeople.has(i)) ["elasticator", "bartack"].forEach((g) => mine.add(g));
      const row = {};
      ops.forEach((o) => { if (mine.has(group(o)) || (group(o) === "other" && i % 5 === 0)) row[o.id] = 3; });
      levels[p.id] = row;
      updated[p.id] = stamp;
    });
    await put("/ref/skills", { levels, updated });
  });

  // 3. A realistic spread of skill levels (the app saves the matrix first and can restore it).
  await step("robot", "demo skills (spread of levels)", async () => {
    if ((await get("/ref/demo-skills")).backedUp) return;
    const r = await post("/ref/demo-skills");
    log("robot", `     ${r.operators} operators, ${r.trainees.length} trainees, ${r.gapsFilled.length} gaps filled`);
  });

  // 4. The demo factory: demo lines, plans, 15 days of hourly scores, roll call with absences, today ready to be shared out.
  const demo = await step("robot", "demo factory (lines, plans, 15 days of scores, roll call)", async () => {
    const r = await post("/robot/demo");
    log("robot", `     ${r.lines.map((l) => l.name + ": " + l.garment).join(", ")}; ${r.days} days, ${r.absences} absences`);
    return r;
  });
  if (!demo) return; // without the demo lines the rest has nothing to hang on

  const cfg = await get("/robot/config");
  const demoLines = (cfg.lines || []).filter((l) => /^demo line/i.test(l.name));
  const lid = (i) => (demoLines[i] ? demoLines[i].id : "");
  const supervisors = PEOPLE.slice(0, 4); // the first four act as supervisors in the dummy data
  const today = iso(dayOffset(0));
  const d = (n) => iso(dayOffset(n));

  // 5. Huddle actions and ideas.
  await step("robot", "actions and ideas", async () => {
    const mk = (b) => post("/robot/ext/actions", { source: "huddle", ...b });
    await mk({ title: "Replace worn needle plates on the overlockers", detail: "Skipped stitches on side seams. Maintenance has the parts.", owner: supervisors[0], due: d(-3), lineId: lid(0) });
    await mk({ title: "Re-train two operators on collar attach", detail: "Rework on collars is the biggest quality loss this week.", owner: supervisors[1], due: d(4), lineId: lid(1) });
    await mk({ title: "Order spare bobbin cases and needles", owner: STAFF[0], due: d(2) });
    const done = await mk({ title: "Move bundle trolleys closer to the line feed", detail: "Saves a walk per bundle.", owner: supervisors[2], due: d(-5), lineId: lid(0) });
    await put("/robot/ext/actions/" + done.id, { status: "done" });
    await mk({ kind: "idea", title: "Colour-coded bundle tickets per size", detail: "Fewer size mix-ups at the end of the line.", owner: supervisors[3], source: "floor" });
    const trying = await mk({ kind: "idea", title: "Pre-assemble pocket sets before the line", detail: "Trial on Chino pockets for one week.", owner: supervisors[0], source: "floor" });
    await put("/robot/ext/actions/" + trying.id, { status: "trying" });
    const adopted = await mk({ kind: "idea", title: "Stools for pressers and checkers", owner: supervisors[1], source: "floor" });
    await put("/robot/ext/actions/" + adopted.id, { status: "adopted" });
  });

  // 6. A3 problem-solving reports: one in progress with readings, one at the plan stage, one closed.
  await step("robot", "A3 reports (3)", async () => {
    const readings = (vals) => vals.map(([n, v, note]) => ({ date: d(n), value: String(v), note: note || "" }));
    const first = await post("/robot/ext/a3", { data: {
      title: "Output on Demo line 3 is below target",
      owner: STAFF[0], coach: STAFF[1], team: "Supervisor, quality checker, two machinists, maintenance", stakeholders: "Production manager, Pinnacle Retail account manager", startDate: d(-21),
      problem: "Demo line 3 reaches about 60% of its hourly target on most days. The customer order is at risk.",
      current: "Output drops in the second hour and after lunch. Rework on collars is about 9% of units. Two operators regularly wait for work at the bottleneck.",
      goal: "Reach 85% of the hourly target within six weeks, with rework below 3%.",
      analysis: "Why is output low? The bottleneck operation is slow. Why? The operator is new and the machine is shared. Why shared? Only one lockstitch machine is set for this operation. Root cause: no second machine and no cross-trained back-up.",
      countermeasures: "1. Set up a second machine at the bottleneck.\n2. Cross-train two operators.\n3. Pre-assemble parts before the line.",
      plan: [
        { what: "Move a spare lockstitch machine to the bottleneck", who: supervisors[0], when: d(-10), done: true },
        { what: "Cross-train two operators on the bottleneck operation", who: supervisors[1], when: d(7), done: false },
        { what: "Trial pre-assembly of parts", who: STAFF[1], when: d(14), done: false },
      ],
      kpiName: "Output vs target", kpiUnit: "%", kpiBaseline: "60", kpiTarget: "85",
      readings: readings([[-21, 60, "Baseline"], [-14, 63], [-10, 68, "Second machine in"], [-7, 71], [-3, 74]]),
      followUp: "Review each Friday at the huddle. Close when 85% holds for two weeks.",
    } });
    await post("/robot/ext/a3", { data: {
      title: "Shade variation on dyed knit fabric",
      owner: STAFF[2], coach: STAFF[1], team: "Cutting room lead, quality checker, stores", startDate: d(-9),
      problem: "Shade differences between rolls from the same lot show up at final inspection.",
      current: "Four garments in a hundred are failed for shade. Rolls are cut in the order they arrive, not shaded together.",
      goal: "Fewer than one shade failure in a hundred garments.",
      analysis: "Rolls from one lot differ slightly. They are mixed in one cut.",
      countermeasures: "Sort rolls by shade card before spreading. Agree the shade tolerance with the dye works.",
      plan: [{ what: "Introduce a shade card at goods receipt", who: STAFF[2], when: d(10), done: false }],
      kpiName: "Shade failures", kpiUnit: "per 100", kpiBaseline: "4", kpiTarget: "1", readings: readings([[-9, 4, "Baseline"]]),
    } });
    const closed = await post("/robot/ext/a3", { data: {
      title: "Late fabric delivery delays cutting",
      owner: STAFF[3], coach: STAFF[1], team: "Stores, planner, buyer", startDate: d(-60),
      problem: "Cutting started late on 5 of 12 orders last quarter because fabric arrived after the planned date.",
      current: "Delivery dates are only confirmed with the supplier a week before cutting.",
      goal: "Cutting starts on the planned date on 11 of 12 orders.",
      analysis: "No early warning on late deliveries. The planner learns about it on the day.",
      countermeasures: "Confirm delivery dates two weeks ahead. Weekly look at fabric on order.",
      plan: [{ what: "Weekly fabric-on-order review", who: STAFF[3], when: d(-45), done: true }, { what: "Confirm dates with suppliers two weeks ahead", who: STAFF[0], when: d(-40), done: true }],
      kpiName: "Orders cut on time", kpiUnit: "of 12", kpiBaseline: "7", kpiTarget: "11",
      readings: readings([[-60, 7, "Baseline"], [-40, 9], [-20, 11], [-5, 11]]),
      followUp: "Held for five weeks. Closed.",
    } });
    await put("/robot/ext/a3/" + closed.id, { status: "closed", data: {
      title: "Late fabric delivery delays cutting", owner: STAFF[3], coach: STAFF[1], team: "Stores, planner, buyer", startDate: d(-60),
      problem: "Cutting started late on 5 of 12 orders last quarter because fabric arrived after the planned date.",
      current: "Delivery dates are only confirmed with the supplier a week before cutting.",
      goal: "Cutting starts on the planned date on 11 of 12 orders.",
      analysis: "No early warning on late deliveries. The planner learns about it on the day.",
      countermeasures: "Confirm delivery dates two weeks ahead. Weekly look at fabric on order.",
      plan: [{ what: "Weekly fabric-on-order review", who: STAFF[3], when: d(-45), done: true }, { what: "Confirm dates with suppliers two weeks ahead", who: STAFF[0], when: d(-40), done: true }],
      kpiName: "Orders cut on time", kpiUnit: "of 12", kpiBaseline: "7", kpiTarget: "11",
      readings: readings([[-60, 7, "Baseline"], [-40, 9], [-20, 11], [-5, 11]]),
      followUp: "Held for five weeks. Closed.",
    } });
    return first;
  });

  // 7. 5S audits: five sections (sort, set in order, shine, standardise, sustain) of five questions, each scored 0 to 4.
  //    Two audits of the same area show the previous score and the change. One audit is left part-filled.
  await step("robot", "5S audits (6)", async () => {
    const rows = (a) => a.map((n) => [n, n, Math.min(4, n + 1), Math.max(0, n - 1), n]); // five questions around a section level
    const audit = (area, n, auditor, levels, comments) => post("/robot/ext/s5", { area, day: d(n), auditor, who: "Area supervisor", company: "Demo Clothing Co", scores: rows(levels), comments });
    await audit("Cutting room", -42, STAFF[1], [2, 2, 3, 2, 2], ["Offcuts on the floor", "", "Cutting tables dusty", "", ""]);
    await audit("Cutting room", -14, STAFF[1], [3, 3, 3, 3, 2], ["Much better", "Shadow boards for shears", "", "Checklist in use", "Needs daily check"]);
    await audit("Sewing floor", -35, STAFF[1], [2, 3, 2, 2, 2], ["", "", "Lint under machines", "", ""]);
    await audit("Sewing floor", -7, STAFF[1], [3, 3, 3, 3, 3], ["", "", "Weekly deep clean agreed", "", "Audit repeated monthly"]);
    await audit("Fabric store", -21, STAFF[3], [3, 4, 3, 3, 3], ["", "Racks clearly marked", "", "", ""]);
    // Part-filled: only the first two sections scored.
    const partial = rows([3, 3, 0, 0, 0]).map((r, i) => (i < 2 ? r : [null, null, null, null, null]));
    await post("/robot/ext/s5", { area: "Finishing and packing", day: today, auditor: STAFF[1], who: "Packing supervisor", company: "Demo Clothing Co", scores: partial, comments: ["", "", "", "", ""] });
  });

  // 8. Two future order plans, so the plan calendar shows more than the running orders.
  await step("robot", "future order plans (2)", async () => {
    const plans = [
      { customer: "Karoo Outfitters", garment: "Chino", style: "Stretch chino", qty: 2400, goal: 300, start: iso(workday(9)), line: 1 },
      { customer: "Pinnacle Retail", garment: "Skirts", style: "A-line skirt", qty: 1800, goal: 200, start: iso(workday(12)), line: 2 },
    ];
    for (const p of plans) {
      const idx = Math.min(p.line, demoLines.length - 1);
      if (idx < 0) continue;
      await post("/robot/ext/plan", { orderNo: "", customer: p.customer, style: p.style, garment: p.garment, lineId: lid(idx), startDay: p.start, qty: p.qty, dailyGoal: p.goal, note: "Planned" });
    }
  });

  // 9. Stoppages captured at the line (typed in after the fact, as the paper path would): they add to End of shift's lost time.
  await step("robot", "stoppages captured at the line (feed End of shift)", async () => {
    const lines = (await get("/robot/config")).lines.filter((l) => l.demo || /Demo line/i.test(l.name));
    const days = [workday(-1), workday(-2), workday(-4)].map((d) => iso(d));
    const plan = [["Waiting for work", 35, 6], ["Machine breakdown", 50, 2], ["Waiting for work", 20, 5]];
    for (let i = 0; i < plan.length && lines[i % Math.max(1, lines.length)]; i++) {
      await post("/robot/downtime", { date: days[i], lineId: lines[i % lines.length].id, reason: plan[i][0], minutes: plan[i][1], operators: plan[i][2], note: "Captured at the line" });
    }
  });

  // 10. Work every day's record out again with the shift calendar and the lost time, so the efficiency is on the one formula.
  await step("robot", "daily records rebuilt on the shift calendar (on standard and gross efficiency)", async () => {
    const r = await post("/robot/ext/rebuild", { from: iso(dayOffset(-60)), to: iso(dayOffset(0)) });
    log("robot", `     ${r.days} days, ${r.lineDays} line-days`);
  });

  log("robot", "Board and TV show today's scores only: they fill as scores are entered. Morning plan, Roll call and Factory balance are ready for today.");
}
