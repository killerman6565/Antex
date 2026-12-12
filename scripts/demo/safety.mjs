// Safety: incidents and near misses over the last three months (one investigated and closed, one open and overdue), a needle and blade log with one broken needle not found. All names are fictional.
import { get, post, put, step, log, isoOffset, between } from "./lib.mjs";
import { STAFF } from "./cast.mjs";

const S = "safety";
export async function seed() {
  if ((await get("/safety/incidents")).length > 0) { log(S, "already seeded, skipping"); return; }
  const cfg = await get("/robot/config"); const lines = cfg.lines.slice(0, 4);
  const near = [
    ["Sewing hall", "Scissors left on the edge of a cutting table, caught before they fell", 80], ["Cutting room", "Roll of fabric stacked too high leaned and was caught", 66], ["Sewing hall", "Loose cable across the walkway at Line 2", 51],
    ["Despatch", "Pallet jack nearly hit a person at the loading door", 44], ["Sewing hall", "Wet floor near the tea area with no sign", 33], ["Finishing", "Steam hose cracked, found before use", 27], ["Sewing hall", "Guard on a machine left off after a service", 19], ["Cutting room", "Cutting blade dropped, no one hurt", 12], ["Stores", "Ladder with a broken rung found and removed", 6],
  ];
  const created = [];
  await step(S, "near misses", async () => { for (const [area, d, ago] of near) { const r = await post("/safety/incidents", { kind: "near_miss", occurredOn: isoOffset(-ago), area, lineId: area === "Sewing hall" ? lines[between(0, lines.length - 1)].id : "", description: d, by: STAFF[1] }); created.push(r); } });
  await step(S, "incidents", async () => {
    const a = await post("/safety/incidents", { kind: "incident", severity: "first_aid", occurredOn: isoOffset(-58), area: "Sewing hall", lineId: lines[0].id, description: "Needle through a fingertip while threading", injury: "Puncture, finger", people: "One operator", by: STAFF[1] });
    const b = await post("/safety/incidents", { kind: "incident", severity: "lost_time", occurredOn: isoOffset(-39), area: "Cutting room", description: "Strained back lifting a fabric roll without help", injury: "Back strain", lostDays: 4, people: "One cutter", by: STAFF[1] });
    const c = await post("/safety/incidents", { kind: "incident", severity: "first_aid", occurredOn: isoOffset(-23), area: "Finishing", description: "Burn to the forearm from the press", injury: "Minor burn", people: "One finisher", by: STAFF[1] });
    await put("/safety/incidents/" + a.id, { status: "closed", rootCause: "Hand too close to the needle while threading with the machine on", action: "Machine off before threading, reminder at the start of shift, needle guards checked", owner: STAFF[1], due: isoOffset(-50) });
    await put("/safety/incidents/" + b.id, { status: "actioned", rootCause: "No second person or trolley for rolls over 20 kg", action: "Buy a roll trolley and make two-person lifts the rule", owner: STAFF[2], due: isoOffset(-5) });
    await put("/safety/incidents/" + c.id, { status: "investigating", rootCause: "", action: "", owner: STAFF[1] });
  });
  await step(S, "needle and blade log", async () => {
    for (let d = 20; d >= 1; d--) { const line = lines[d % lines.length].id; const n = between(6, 14); await post("/safety/needles", { day: isoOffset(-d), lineId: line, item: "needle", action: "issued", qty: n, by: STAFF[0] }); await post("/safety/needles", { day: isoOffset(-d), lineId: line, item: "needle", action: "returned_whole", qty: n - 2, by: STAFF[0] }); await post("/safety/needles", { day: isoOffset(-d), lineId: line, item: "needle", action: "broken_found", qty: 2, note: "All pieces in the tin", by: STAFF[0] }); }
    await post("/safety/needles", { day: isoOffset(-9), lineId: lines[1].id, item: "needle", action: "broken_missing", qty: 1, operatorName: "Operator on Line 2", note: "Tip not found, garments in the bundle re-checked", by: STAFF[0] });
  });
}
