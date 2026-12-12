// Asset care: failure modes per machine type, the start-of-shift check items, spares with minimum and critical flags, the existing breakdowns classified (failure mode and an operator from the
// list), parts used on a few of them, a maintenance budget, a service on running hours. Runs after maintenance and stockops. All names are fictional.
import { get, post, put, step, log } from "./lib.mjs";

const S = "assetcare";
const MODES = [
  ["Skipped stitches", "Needle bent or timing out", "Replace the needle, reset the timing", 3, 2],
  ["Thread breaks", "Tension too tight or a burr on the hook", "Reset tension, polish or replace the hook", 2, 2],
  ["Motor will not start", "Belt or clutch worn", "Replace the belt or clutch", 4, 3],
  ["Oil leak", "Seal worn", "Replace the seal and clean", 3, 4],
  ["Fabric not feeding", "Feed dog worn", "Replace the feed dog and set the height", 3, 3],
];
const CHECKS = ["Needle in good condition", "Bobbin and thread loaded correctly", "No oil on the table or leaking", "Foot pedal and guards working", "Stitch on a scrap is even"];

export async function seed() {
  if ((await get("/maintenance/failure-modes")).length > 0) { log(S, "already seeded, skipping"); return; }
  const lk = await get("/maintenance/lookups");
  const types = lk.machineTypes.filter((t) => /lockstitch|overlock|mock|bartack|cover/i.test(t.name)).slice(0, 4);
  await step(S, "failure modes per machine type", async () => { for (const t of types) for (const m of MODES.slice(0, 3 + (t.name.length % 2))) await post("/maintenance/failure-modes", { machineTypeId: t.id, symptom: m[0], cause: m[1], fix: m[2], severity: m[3], detectability: m[4] }); });
  await step(S, "start-of-shift check items", async () => { for (const c of CHECKS) await post("/maintenance/check-items", { machineTypeId: "*", text: c }); });
  await step(S, "spares with minimum, maximum and a critical flag", async () => {
    const spares = [["SP-NEEDLE", "Needles box of 100", 85, 4, 20, false, 12], ["SP-BELT", "Motor belt", 140, 3, 10, true, 5], ["SP-HOOK", "Rotary hook", 410, 2, 6, true, 1], ["SP-FEED", "Feed dog", 95, 3, 8, false, 6], ["SP-SEAL", "Oil seal kit", 60, 2, 8, false, 4]];
    for (const [code, name, cost, min, max, critical, open] of spares) await post("/maintenance/spares", { code, name, stdCost: cost, min, max, critical, openingQty: open });
  });
  const ops = (await get("/ref")).operators.filter((o) => o.active !== false).slice(0, 12);
  const modes = await get("/maintenance/failure-modes");
  const bds = await get("/maintenance/breakdowns");
  await step(S, "classify the breakdowns and cost parts to a few", async () => {
    const spares = await get("/maintenance/spares");
    let i = 0;
    for (const b of bds) {
      const m = modes.filter((x) => true); const mode = m[(i * 3) % m.length]; const op = ops[(i * 5) % Math.max(1, ops.length)];
      await put("/maintenance/breakdowns/" + b.id + "/classify", { failureModeId: mode ? mode.id : "", operatorId: op ? op.id : "" });
      if (i % 3 === 0 && spares[0] && spares[0].onHand > 1) await post("/maintenance/breakdowns/" + b.id + "/parts", { itemId: spares[i % spares.length].id, qty: 1, by: "Mechanic" }, { allowFail: true });
      i++;
    }
  });
  await step(S, "budget for this month and a service on running hours", async () => {
    await put("/maintenance/budget", { month: new Date().toISOString().slice(0, 7), amount: 8000, labourRate: 220 });
    if (types[0]) await post("/maintenance/schedules", { name: "Full service every 400 running hours", machineTypeId: types[0].id, intervalDays: 180, intervalHours: 400, checklist: ["Replace belt if cracked", "Clean and oil the hook", "Check timing"] }, { allowFail: true });
  });
}
