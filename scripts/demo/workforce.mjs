// People beyond the roll call: a training plan from the skill gaps (one item finished, which raises the matrix) and the induction checklist for recent starters. All names are fictional.
import { get, post, put, step, log, isoOffset } from "./lib.mjs";
import { STAFF } from "./cast.mjs";

const S = "workforce";
export async function seed() {
  const t0 = await get("/workforce/training");
  if (t0.plan.length + t0.done.length > 0) { log(S, "already seeded, skipping"); return; }
  // The open work an operation is needed for comes from the daily facts, which are worked out at start-up and nightly: refresh them so a freshly seeded database has them.
  await post("/mgmt/facts/refresh", {}, { allowFail: true });
  await step(S, "three recent starters, and a few operations only one or two people can run", async () => {
    const ref = await get("/ref"); const ops = ref.operators.map((o) => ({ ...o })); const starts = [-4, -13, -27];
    ops.filter((o) => o.active !== false).slice(-3).forEach((o, i) => { o.startDate = isoOffset(starts[i]); });
    await put("/ref/operators", ops);
    const crit = await get("/workforce/critical-skills");
    const pick = crit.rows.filter((r) => r.openJobs > 0 && r.capable >= 3).sort((a, b) => b.openJobs - a.openJobs).slice(0, 4);
    for (const [i, r] of pick.entries()) {
      const keep = i === 2 ? 0 : 1; let kept = 0;
      for (const p of ops.filter((o) => o.active !== false)) {
        const lv = Number(((ref.skills.levels || {})[p.id] || {})[r.operationId] || 0);
        if (lv >= 3) { if (kept < keep) kept++; else await put("/ref/skill", { operatorId: p.id, operationId: r.operationId, level: 2 }); }
      }
    }
  });
  await step(S, "training plan from the gaps", async () => {
    const t = await get("/workforce/training"); let made = 0;
    for (const s of t.suggestions.filter((x) => x.candidates.length)) {
      if (made >= 3) break;
      const c = s.candidates[0];
      const r = await post("/workforce/training", { operatorId: c.id, operationId: s.operationId, targetLevel: 3, due: isoOffset(14 + made * 7), source: "gap", note: "From the skill gap: " + s.capable + " capable, " + s.openJobs + " open jobs", by: STAFF[1] }, { allowFail: true });
      if (r.ok && made === 1) await post("/workforce/training/" + r.data.id + "/done", { newLevel: 3 }, { allowFail: true });
      if (r.ok) made++;
    }
    // one more by hand, so the list shows both kinds
    const ops = await get("/workforce/critical-skills");
    const low = ops.rows.find((x) => x.capable >= 2 && x.capable <= 3);
    const people = t.suggestions.flatMap((x) => x.candidates).concat(t.plan);
    if (low && people[0]) await post("/workforce/training", { operatorId: people[people.length - 1].id || people[people.length - 1].operatorId, operationId: low.operationId, targetLevel: 4, due: isoOffset(30), note: "Back-up for the supervisor", by: STAFF[1] }, { allowFail: true });
  });
  await step(S, "induction ticks for recent starters", async () => {
    const i = await get("/workforce/induction");
    for (const [k, p] of i.people.entries()) {
      const upTo = k === 0 ? 5 : k === 1 ? 3 : 1;
      for (const it of p.items.filter((x) => x.due <= isoOffset(0)).slice(0, upTo)) await post("/workforce/induction/" + p.operatorId + "/" + it.templateId + "/tick", { by: STAFF[1] }, { allowFail: true });
    }
  });
}
