// Daily management: improvement register items (actions, a project, A3s started from the data), ideas with a mix of answered and waiting, a floor walk, some ticks on the leader checklist.
// Runs after maintenance, quality and flow (it reads their numbers). All names are fictional.
import { get, post, put, step, log } from "./lib.mjs";
import { STAFF } from "./cast.mjs";

const S = "daily";
export async function seed() {
  const cur = await get("/improve/register?status=all");
  // Other sections can put items on the register (a non-conformance that needs a fix), so look for this section's own first item.
  if (cur.items.some((x) => x.title === "Fix the lighting over the examining table")) { log(S, "already seeded, skipping"); return; }
  const lines = (await get("/robot/config")).lines;
  const d = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
  await step(S, "register: actions, a project and A3s started from the data", async () => {
    await post("/improve/register", { kind: "action", title: "Fix the lighting over the examining table", owner: STAFF[1], due: d(3), lineId: lines[0] ? lines[0].id : "", level: 1 });
    await post("/improve/register", { kind: "action", title: "Agree a cut-work buffer between cutting and the lines", owner: STAFF[2], due: d(-2), level: 2 });
    await post("/improve/register", { kind: "project", title: "Move trims to a pick-by-job shelf layout", owner: STAFF[0], due: d(30), level: 2, savingRand: 18000 });
    const pareto = await get("/quality/reports/pareto?from=" + d(-60) + "&to=" + d(1), { allowFail: true });
    const top = pareto.ok && pareto.data.rows && pareto.data.rows[0];
    if (top) await post("/improve/from-data", { title: "Reduce " + top.reason + " defects", source: "pareto", sourceRef: "defect:" + top.reason, current: top.qty + " units in 60 days", metric: "quality.dhu", baseline: 4.2, target: 2.5, unit: "DHU", owner: STAFF[3] });
    const rk = await get("/maintenance/failure-modes/ranked", { allowFail: true });
    if (rk.ok && rk.data.rows[0]) await post("/improve/from-data", { title: "Stop " + rk.data.rows[0].symptom + " on " + rk.data.rows[0].machineTypeName, source: "repeat", sourceRef: "mode:" + rk.data.rows[0].id, current: rk.data.rows[0].breakdowns + " breakdowns", owner: STAFF[2] });
  });
  await step(S, "ideas, some answered and some waiting", async () => {
    const ideas = [["Colour code the bobbin boxes by machine type", "Easy to grab the wrong bobbin when the line changes.", STAFF[1]], ["Move the scissors holder to the left of the machine", "", "Thandi"], ["A mirror at the end of the line to see the examining queue", "", STAFF[3]], ["Label the trim shelves with the job number", "Saves the walk to the trims store.", "Nomvula"]];
    const ids = [];
    for (const [title, detail, by] of ideas) ids.push((await post("/improve/ideas", { title, detail, by, lineId: lines[0] ? lines[0].id : "" })).id);
    await put("/improve/register/" + ids[0], { status: "adopted", title: ideas[0][0], by: STAFF[1] }, { allowFail: true });
    await put("/improve/register/" + ids[1], { status: "trying", title: ideas[1][0], by: STAFF[1] }, { allowFail: true });
  });
  await step(S, "a floor walk and some ticks on the supervisor checklist", async () => {
    await post("/improve/walks", { area: "Sewing hall", lineId: lines[0] ? lines[0].id : "", obs1: "Cut work stacked on the floor beside Line 2", obs2: "Two machines without guards in place", obs3: "The target board is not updated since yesterday", action: "Put a rack for cut work beside Line 2", owner: STAFF[1], due: d(5), by: STAFF[0] });
    const std = await get("/improve/standard?role=supervisor");
    for (const it of std.items.filter((x) => x.frequency === "daily").slice(0, 2)) await post("/improve/standard/" + it.id + "/tick", { by: STAFF[1] });
  });
}
