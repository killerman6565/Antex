// Run with: cd artifacts/api-server && npx tsx ../fabric-wms/src/lib/layPlan.check.ts
import { planLays } from "./layPlan";
let failed = 0;
const check = (n: string, ok: boolean) => { if (!ok) failed++; console.log((ok ? "PASS " : "FAIL ") + n); };

// One marker: 4 lays of 3.5 m (14 m in all), rating 0.9 m a unit, so 3.5 / 0.9 = 3.9, rounded to 4 bodies.
const rolls = [{ rollId: "R1", metres: 8 }, { rollId: "R2", metres: 8 }];
const p = planLays([{ label: "A", metres: 14, lays: 4 }], rolls, 0.9, 16);
check("marker length is metres / lays", p.markers[0].length === 3.5);
check("bodies are estimated from the rating", p.markers[0].bodies === 4 && p.markers[0].bodiesEstimated);
check("units are bodies x lays", p.markers[0].units === 16 && p.units === 16);
check("units match the order", p.unitsDiff === 0);
check("a roll takes whole lays only: 8 m takes 2 lays of 3.5, leaving 1 m", p.markers[0].rolls[0].lays === 2 && p.markers[0].rolls[0].rem === 1);
check("the second roll takes the last 2 lays", p.markers[0].rolls[1].lays === 2 && p.markers[0].rolls[1].rem === 1);
check("nothing is left unplaced", p.markers[0].unplaced === 0);

// Entered bodies win over the estimate, and an excess shows as a positive difference.
const q = planLays([{ label: "A", metres: 14, lays: 4, bodies: 5 }], rolls, 0.9, 16);
check("entered bodies are used and not marked as an estimate", q.markers[0].bodies === 5 && !q.markers[0].bodiesEstimated);
check("20 units planned against 16 ordered is +4", q.unitsDiff === 4);

// Not enough roll length: the lays no roll can take are reported.
const s = planLays([{ label: "A", metres: 14, lays: 4 }], [{ rollId: "R1", metres: 8 }], 0.9, 16);
check("two lays have no roll", s.markers[0].unplaced === 2);

// No rating and no bodies entered: no unit figure, so no difference is claimed.
const n = planLays([{ label: "A", metres: 14, lays: 4 }], rolls, 0, 16);
check("without a rating the units are unknown", n.markers[0].bodies === 0 && n.unitsDiff === null);

// A marker with no lays or no metres is left out.
check("an empty marker is skipped", planLays([{ label: "B", metres: 0, lays: 0 }], rolls, 0.9, 16).markers.length === 0);
if (failed) { console.log(failed + " failed"); process.exit(1); }
console.log("all passed");
