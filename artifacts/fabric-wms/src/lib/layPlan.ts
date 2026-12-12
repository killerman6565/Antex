// Lay plan: what the cutting room needs to know before the first roll is spread, worked out from what the app already holds.
//   - Each marker has a total length (metres) and a number of lays (plies). One lay of the marker is metres / lays long.
//   - A marker holds a number of "bodies": the garments cut from one lay. If nobody entered it, it is estimated from the
//     rating (metres per unit): marker length / rating, rounded. An estimate is marked as one.
//   - Units cut = bodies x lays. Compared with the units ordered it shows a shortfall or an excess before any fabric is cut.
//   - Each roll can only take whole lays, so the lays are dealt out to the rolls in order and what is left on each roll is shown.
export type PlanMarker = { label: string; metres: number; lays: number; bodies?: number };
export type PlanRoll = { rollId: string; lot?: string; metres?: number };

export type MarkerRoll = { rollId: string; lot?: string; lays: number; metres: number; rem: number };
export type MarkerPlan = {
  label: string;
  length: number; // metres in one lay
  lays: number;
  bodies: number; // 0 when it cannot be worked out (no rating and none entered)
  bodiesEstimated: boolean;
  units: number; // bodies x lays
  metres: number; // length x lays
  rolls: MarkerRoll[];
  unplaced: number; // lays no roll could take
};
export type LayPlan = {
  markers: MarkerPlan[];
  units: number;
  metres: number;
  orderUnits: number;
  unitsDiff: number | null; // plan - ordered; null when some marker has no bodies figure
  rollMetres: number; // metres on the rolls given to the plan
};

const r2 = (n: number) => Math.round(n * 100) / 100;

export function planLays(markers: PlanMarker[], rolls: PlanRoll[], rating: number, orderUnits: number): LayPlan {
  const left = new Map<string, number>();
  rolls.forEach((r) => {
    if (r.metres !== undefined && Number(r.metres) > 0) left.set(r.rollId, Number(r.metres));
  });
  const out: MarkerPlan[] = [];
  for (const m of markers) {
    const metres = Number(m.metres) || 0;
    const lays = Math.round(Number(m.lays) || 0);
    if (!(metres > 0) || !(lays > 0)) continue;
    const length = metres / lays;
    const entered = Math.round(Number(m.bodies) || 0);
    const bodies = entered > 0 ? entered : rating > 0 ? Math.max(1, Math.round(length / rating)) : 0;
    const placed: MarkerRoll[] = [];
    let todo = lays;
    for (const r of rolls) {
      if (todo <= 0) break;
      const have = left.get(r.rollId);
      if (have === undefined) continue;
      const take = Math.min(todo, Math.floor(have / length + 1e-9));
      if (take <= 0) continue;
      const rem = have - take * length;
      left.set(r.rollId, rem);
      placed.push({ rollId: r.rollId, lot: r.lot, lays: take, metres: r2(take * length), rem: r2(rem) });
      todo -= take;
    }
    out.push({ label: m.label, length: r2(length), lays, bodies, bodiesEstimated: entered <= 0 && bodies > 0, units: bodies * lays, metres: r2(metres), rolls: placed, unplaced: todo });
  }
  const units = out.reduce((a, m) => a + m.units, 0);
  return {
    markers: out,
    units,
    metres: r2(out.reduce((a, m) => a + m.metres, 0)),
    orderUnits: Number(orderUnits) || 0,
    unitsDiff: out.length && out.every((m) => m.bodies > 0) && Number(orderUnits) > 0 ? units - Number(orderUnits) : null,
    rollMetres: r2(rolls.reduce((a, r) => a + (Number(r.metres) || 0), 0)),
  };
}
