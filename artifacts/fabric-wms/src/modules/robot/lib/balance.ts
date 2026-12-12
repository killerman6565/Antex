// Line balancing engine. Pure TypeScript: no React, no imports from the app, so it runs with `npx tsx`.
// All numbers are plain floats. The screens round them for display.
//
// Two ways of working:
//   flow   - one station per operation, everyone works at once, the line runs at its slowest station.
//   stages - a small team works through the batch in rounds (stages); an operator can work in several stages.

export type BalOp = { operationId: string; name: string; machineTypeId: string; smv: number; seq: number };
export type BalOperator = { id: string; name: string; skills: Record<string, number>; homeLineId?: string }; // operationId -> 0..4
export type Station = {
  id: string;
  stage: number;
  opIds: string[];
  operatorIds: string[];
  locked?: boolean;
  lockedOperatorIds?: string[];
};
export type BalanceInput = {
  mode: "flow" | "stages";
  ops: BalOp[];
  operators: BalOperator[]; // the operators present today
  stations: Station[];
  speeds: Record<number, number>; // level -> % of standard
  allowancePct: number; // e.g. 10
  targetPerHour?: number; // hourly target the stations are sized for (default: everyone present at 100%)
  qty?: number; // stages mode
  changeoverMin?: number; // stages mode
  hoursPerDay?: number;
  machinesAvailable?: Record<string, number>;
  lineId?: string; // operators whose home line is this line are preferred
  stageCount?: number; // stages mode: override the default number of stages
};

export type Warning = { kind: string; text: string; stationId?: string; operatorId?: string };

export type StationEval = {
  id: string;
  stage: number;
  name: string;
  opIds: string[];
  smv: number;
  requiredOperators: number; // at the hourly target
  placed: number;
  capacity: number; // units per hour
  minutesPerUnit: number; // time the station needs per unit (60 / capacity), 0 when nobody works there
  loadPct: number | null; // required / placed x 100
  operators: { id: string; name: string; level: number; speed: number }[];
  locked: boolean;
};

export type OperatorEval = {
  id: string;
  name: string;
  stationIds: string[];
  loadByStage: Record<number, number>; // minutes of work per unit in each stage
  loadMin: number; // minutes per unit, busiest stage
};

export type StageEval = {
  stage: number;
  stationIds: string[];
  workContent: number; // minutes per unit
  operatorsActive: number;
  pitch: number;
  busiestLoad: number;
  busiestOperatorId: string;
  balanceEfficiency: number; // 0..1
  pace: number; // units per hour
  sewingHours: number;
  changeoverHours: number;
  totalHours: number;
};

export type BalanceResult = {
  mode: "flow" | "stages";
  garmentSmv: number;
  theoreticalTarget: number; // everyone present at 100%: operators x 60 / garment SMV
  target: number;
  stations: StationEval[];
  operators: OperatorEval[];
  stages: StageEval[];
  complete: boolean; // every station has someone who can work it
  outputPerHour: number; // flow: slowest station. stages: quantity / total hours
  bottleneckId: string;
  balanceEfficiency: number; // 0..1
  operatorsAvailable: number;
  operatorsPlaced: number;
  operatorsSpare: number;
  balancedTarget: number; // floor(output x (1 - allowance))
  machines: { machineTypeId: string; needed: number; available: number | null; short: number }[];
  totalHours: number; // stages mode
  days: number | null;
  earnedHours: number; // stages mode
  paidHours: number; // stages mode
  qtyAssumed: boolean;
  warnings: Warning[];
};

export type Move = {
  kind: "move" | "add" | "lift";
  operatorId: string;
  fromStationId: string | null;
  toStationId: string;
  gain: number; // output gain per hour
  before: number;
  after: number;
  text: string;
};

const EPS = 1e-9;

export function operatorSpeed(op: BalOp, operator: BalOperator, speeds: Record<number, number>): number {
  const level = Math.round(operator.skills[op.operationId] || 0);
  if (level <= 0) return 0;
  return (speeds[level] || 0) / 100;
}

export function operatorLevel(op: BalOp, operator: BalOperator): number {
  return Math.round(operator.skills[op.operationId] || 0);
}

export function stationSmv(station: Station, ops: BalOp[]): number {
  return stationOps(station, ops).reduce((a, o) => a + o.smv, 0);
}

function stationOps(station: Station, ops: BalOp[]): BalOp[] {
  const out: BalOp[] = [];
  station.opIds.forEach((id) => {
    const o = ops.find((x) => x.operationId === id);
    if (o) out.push(o);
  });
  return out;
}

export function stationName(station: Station, ops: BalOp[]): string {
  const names = stationOps(station, ops).map((o) => o.name);
  return names.length ? names.join(" + ") : "Empty station";
}

// Minutes one operator needs per unit for all the station's operations. Infinity when they cannot do one of them.
function operatorMinutes(station: Station, operator: BalOperator, input: BalanceInput): number {
  let t = 0;
  for (const o of stationOps(station, input.ops)) {
    const sp = operatorSpeed(o, operator, input.speeds);
    if (sp <= 0) return Infinity;
    t += o.smv / sp;
  }
  return t;
}

// Units per hour the station can make: the sum over its operators of 60 / minutes per unit.
export function stationCapacity(station: Station, input: BalanceInput): number {
  let cap = 0;
  station.operatorIds.forEach((id) => {
    const operator = input.operators.find((x) => x.id === id);
    if (!operator) return;
    const t = operatorMinutes(station, operator, input);
    if (isFinite(t) && t > 0) cap += 60 / t;
  });
  return cap;
}

export function garmentSmv(input: BalanceInput): number {
  return input.ops.reduce((a, o) => a + o.smv, 0);
}

export function evaluate(input: BalanceInput): BalanceResult {
  const warnings: Warning[] = [];
  const smvTotal = garmentSmv(input);
  const theoretical = smvTotal > 0 ? (input.operators.length * 60) / smvTotal : 0;
  const target = input.targetPerHour && input.targetPerHour > 0 ? input.targetPerHour : theoretical;
  const stationEvals: StationEval[] = input.stations.map((st) => {
    const ops = stationOps(st, input.ops);
    const smv = ops.reduce((a, o) => a + o.smv, 0);
    const capacity = stationCapacity(st, input);
    const members: StationEval["operators"] = [];
    st.operatorIds.forEach((id) => {
      const operator = input.operators.find((x) => x.id === id);
      if (!operator) return;
      const lv = ops.length ? Math.min(...ops.map((o) => operatorLevel(o, operator))) : 0;
      const sp = ops.length ? Math.min(...ops.map((o) => operatorSpeed(o, operator, input.speeds))) : 0;
      members.push({ id, name: operator.name, level: lv, speed: sp });
      if (lv <= 0) warnings.push({ kind: "cannot", text: operator.name + " cannot do " + stationName(st, input.ops) + " (level 0). They add nothing there.", stationId: st.id, operatorId: id });
      else if (lv === 1) warnings.push({ kind: "training", text: operator.name + " is learning " + stationName(st, input.ops) + " (in training).", stationId: st.id, operatorId: id });
    });
    const required = (target * smv) / 60;
    return {
      id: st.id,
      stage: st.stage || 1,
      name: stationName(st, input.ops),
      opIds: st.opIds.slice(),
      smv,
      requiredOperators: required,
      placed: st.operatorIds.length,
      capacity,
      minutesPerUnit: capacity > 0 ? 60 / capacity : 0,
      loadPct: st.operatorIds.length > 0 ? (required / st.operatorIds.length) * 100 : null,
      operators: members,
      locked: !!st.locked,
    };
  });
  const complete = stationEvals.length > 0 && stationEvals.every((s) => s.capacity > 0);
  stationEvals.forEach((s) => {
    if (s.capacity <= 0) warnings.push({ kind: "empty", text: "Nobody who can do it is placed on " + s.name + ".", stationId: s.id });
  });

  // Operators
  const opMap = new Map<string, OperatorEval>();
  input.stations.forEach((st, i) => {
    const se = stationEvals[i];
    st.operatorIds.forEach((id) => {
      const operator = input.operators.find((x) => x.id === id);
      if (!operator) return;
      let oe = opMap.get(id);
      if (!oe) {
        oe = { id, name: operator.name, stationIds: [], loadByStage: {}, loadMin: 0 };
        opMap.set(id, oe);
      }
      oe.stationIds.push(st.id);
      const t = operatorMinutes(st, operator, input);
      if (isFinite(t) && se.capacity > 0) oe.loadByStage[se.stage] = (oe.loadByStage[se.stage] || 0) + se.minutesPerUnit;
    });
  });
  const operatorEvals = Array.from(opMap.values());
  operatorEvals.forEach((o) => {
    o.loadMin = Math.max(0, ...Object.keys(o.loadByStage).map((k) => o.loadByStage[Number(k)]));
  });

  // Stages (in flow mode everything is one stage and the stage numbers are not shown)
  const stageNos = Array.from(new Set(stationEvals.map((s) => s.stage))).sort((a, b) => a - b);
  const qtyAssumed = input.mode === "stages" && !(input.qty && input.qty > 0);
  const qty = input.qty && input.qty > 0 ? input.qty : 1000;
  const changeoverHours = (input.changeoverMin || 0) / 60;
  const stageEvals: StageEval[] = stageNos.map((no, idx) => {
    const sts = stationEvals.filter((s) => s.stage === no);
    const work = sts.reduce((a, s) => a + s.smv, 0);
    const active = new Set<string>();
    sts.forEach((s) => s.operators.forEach((m) => m.level > 0 && active.add(m.id)));
    let busiest = 0;
    let busiestId = "";
    active.forEach((id) => {
      const o = opMap.get(id);
      const l = o ? o.loadByStage[no] || 0 : 0;
      if (l > busiest + EPS) {
        busiest = l;
        busiestId = id;
      }
    });
    const stageComplete = sts.length > 0 && sts.every((s) => s.capacity > 0);
    const pace = stageComplete && busiest > 0 ? 60 / busiest : 0;
    const pitch = active.size > 0 ? work / active.size : 0;
    const sewing = pace > 0 ? qty / pace : 0;
    const change = idx > 0 ? changeoverHours : 0;
    return {
      stage: no,
      stationIds: sts.map((s) => s.id),
      workContent: work,
      operatorsActive: active.size,
      pitch,
      busiestLoad: busiest,
      busiestOperatorId: busiestId,
      balanceEfficiency: busiest > 0 ? pitch / busiest : 0,
      pace,
      sewingHours: sewing,
      changeoverHours: change,
      totalHours: sewing + change,
    };
  });

  // Line totals
  let output = 0;
  let bottleneckId = "";
  let balanceEff = 0;
  let totalHours = 0;
  let earned = 0;
  let paid = 0;
  const placedSet = new Set<string>();
  input.stations.forEach((st) => st.operatorIds.forEach((id) => placedSet.add(id)));
  const placed = Array.from(placedSet).filter((id) => input.operators.some((o) => o.id === id)).length;
  if (input.mode === "flow") {
    let lowest = Infinity;
    stationEvals.forEach((s) => {
      if (s.capacity < lowest - EPS) {
        lowest = s.capacity;
        bottleneckId = s.id;
      }
    });
    output = complete && isFinite(lowest) ? lowest : 0;
    balanceEff = placed > 0 ? (smvTotal * output) / (placed * 60) : 0;
  } else {
    const allDone = stageEvals.length > 0 && stageEvals.every((s) => s.pace > 0) && complete;
    totalHours = stageEvals.reduce((a, s) => a + s.totalHours, 0);
    output = allDone && totalHours > 0 ? qty / totalHours : 0;
    earned = (qty * smvTotal) / 60;
    paid = stageEvals.reduce((a, s) => a + s.operatorsActive * s.totalHours, 0);
    balanceEff = allDone && paid > 0 ? earned / paid : 0;
    // Bottleneck: the station that sets the pace of the slowest stage.
    const slow = stageEvals.slice().sort((a, b) => b.totalHours - a.totalHours || a.stage - b.stage)[0];
    if (slow) {
      const sts = stationEvals.filter((s) => s.stage === slow.stage);
      const busy = slow.busiestOperatorId ? opMap.get(slow.busiestOperatorId) : undefined;
      const mine = busy ? sts.filter((s) => busy.stationIds.indexOf(s.id) >= 0) : sts;
      const pick = (mine.length ? mine : sts).slice().sort((a, b) => b.minutesPerUnit - a.minutesPerUnit)[0];
      bottleneckId = pick ? pick.id : "";
    }
    if (!complete) {
      const empty = stationEvals.find((s) => s.capacity <= 0);
      if (empty) bottleneckId = empty.id;
    }
  }

  // Machines: one machine per operator for each machine type they use in a stage; stages reuse the same machines.
  const needByType = new Map<string, number>();
  const perStage = new Map<number, Map<string, Set<string>>>();
  input.stations.forEach((st, i) => {
    const stage = stationEvals[i].stage;
    const byType = perStage.get(stage) || new Map<string, Set<string>>();
    perStage.set(stage, byType);
    Array.from(new Set(stationOps(st, input.ops).map((o) => o.machineTypeId).filter((x) => !!x))).forEach((t) => {
      const set = byType.get(t) || new Set<string>();
      st.operatorIds.forEach((id) => set.add(id));
      byType.set(t, set);
    });
  });
  perStage.forEach((byType) => byType.forEach((set, t) => needByType.set(t, Math.max(needByType.get(t) || 0, set.size))));
  const avail = input.machinesAvailable || {};
  const machines = Array.from(needByType.keys())
    .sort()
    .map((t) => {
      const have = avail[t] === undefined || avail[t] === null ? null : Number(avail[t]);
      const needed = needByType.get(t) || 0;
      return { machineTypeId: t, needed, available: have, short: have === null ? 0 : Math.max(0, needed - have) };
    });

  const hours = input.hoursPerDay && input.hoursPerDay > 0 ? input.hoursPerDay : 0;
  const balanced = Math.floor(output * (1 - (input.allowancePct || 0) / 100) + 1e-9);
  let days: number | null = null;
  if (input.mode === "stages") days = hours > 0 && totalHours > 0 && !qtyAssumed ? totalHours / hours : null;
  else days = hours > 0 && input.qty && input.qty > 0 && balanced > 0 ? input.qty / (balanced * hours) : null;

  return {
    mode: input.mode,
    garmentSmv: smvTotal,
    theoreticalTarget: theoretical,
    target,
    stations: stationEvals,
    operators: operatorEvals,
    stages: stageEvals,
    complete,
    outputPerHour: output,
    bottleneckId,
    balanceEfficiency: balanceEff,
    operatorsAvailable: input.operators.length,
    operatorsPlaced: placed,
    operatorsSpare: Math.max(0, input.operators.length - placed),
    balancedTarget: balanced,
    machines,
    totalHours,
    days,
    earnedHours: earned,
    paidHours: paid,
    qtyAssumed,
    warnings,
  };
}

// ---- Editing helpers (return new inputs, never change the old one) ----

export function cloneStations(stations: Station[]): Station[] {
  return stations.map((s) => ({ ...s, opIds: s.opIds.slice(), operatorIds: s.operatorIds.slice(), lockedOperatorIds: s.lockedOperatorIds ? s.lockedOperatorIds.slice() : undefined }));
}

export function placedIds(stations: Station[]): Set<string> {
  const s = new Set<string>();
  stations.forEach((st) => st.operatorIds.forEach((id) => s.add(id)));
  return s;
}

export function freeOperators(input: BalanceInput): BalOperator[] {
  const used = placedIds(input.stations);
  return input.operators.filter((o) => !used.has(o.id));
}

export function withOperatorMoved(input: BalanceInput, operatorId: string, fromId: string | null, toId: string | null): BalanceInput {
  const stations = cloneStations(input.stations);
  stations.forEach((s) => {
    if (fromId && s.id === fromId) {
      s.operatorIds = s.operatorIds.filter((x) => x !== operatorId);
      if (s.lockedOperatorIds) s.lockedOperatorIds = s.lockedOperatorIds.filter((x) => x !== operatorId);
    }
  });
  if (toId) {
    const to = stations.find((s) => s.id === toId);
    if (to && to.operatorIds.indexOf(operatorId) < 0) to.operatorIds.push(operatorId);
  }
  return { ...input, stations };
}

// One station per operation in sewing order (flow), or per operation inside its stage (stages).
export function buildStations(input: BalanceInput, stageOf?: (op: BalOp, index: number) => number): Station[] {
  const ops = input.ops.slice().sort((a, b) => a.seq - b.seq);
  return ops.map((o, i) => ({ id: "st-" + o.operationId, stage: stageOf ? stageOf(o, i) : 1, opIds: [o.operationId], operatorIds: [] }));
}

function minLevel(station: Station, operator: BalOperator, ops: BalOp[]): number {
  const list = stationOps(station, ops);
  if (!list.length) return 0;
  return Math.min(...list.map((o) => operatorLevel(o, operator)));
}

function versatility(operator: BalOperator, exceptOpIds: string[]): number {
  return Object.keys(operator.skills).filter((k) => exceptOpIds.indexOf(k) < 0 && (operator.skills[k] || 0) >= 3).length;
}

// Best free operator for a station: highest minimum level, then the least versatile (keep the all-rounders free),
// then home line, then name and id so the answer never changes between runs. Level 1 only when nobody at 2 or more can.
function bestOperator(station: Station, free: BalOperator[], input: BalanceInput): BalOperator | null {
  const can = free.filter((o) => minLevel(station, o, input.ops) >= 1);
  if (!can.length) return null;
  const strong = can.filter((o) => minLevel(station, o, input.ops) >= 2);
  const pool = strong.length ? strong : can;
  return (
    pool.slice().sort((a, b) => {
      const la = minLevel(station, a, input.ops);
      const lb = minLevel(station, b, input.ops);
      if (la !== lb) return lb - la;
      const va = versatility(a, station.opIds);
      const vb = versatility(b, station.opIds);
      if (va !== vb) return va - vb;
      const ha = input.lineId && a.homeLineId === input.lineId ? 0 : 1;
      const hb = input.lineId && b.homeLineId === input.lineId ? 0 : 1;
      if (ha !== hb) return ha - hb;
      return a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
    })[0] || null
  );
}

export type AutoResult = { stations: Station[]; warnings: string[]; suggestStages: boolean };

// Deterministic auto balance. Locked stations and locked operator placements are kept as they are.
export function autoBalance(input: BalanceInput, target?: number): AutoResult {
  const warnings: string[] = [];
  let suggestStages = false;
  const tgt = target && target > 0 ? target : input.targetPerHour && input.targetPerHour > 0 ? input.targetPerHour : 0;
  const smvTotal = garmentSmv(input);
  const effTarget = tgt > 0 ? tgt : smvTotal > 0 ? (input.operators.length * 60) / smvTotal : 0;
  const ops = input.ops.slice().sort((a, b) => a.seq - b.seq);

  // 1. Keep what is locked. A station with locked operators keeps its operations and those operators.
  const keep: Station[] = [];
  input.stations.forEach((s) => {
    if (s.locked) keep.push({ ...s, opIds: s.opIds.slice(), operatorIds: s.operatorIds.slice() });
    else if (s.lockedOperatorIds && s.lockedOperatorIds.length) {
      const ids = s.lockedOperatorIds.filter((id) => input.operators.some((o) => o.id === id));
      keep.push({ ...s, opIds: s.opIds.slice(), operatorIds: ids, lockedOperatorIds: ids.slice() });
    }
  });
  const keptOps = new Set<string>();
  keep.forEach((s) => s.opIds.forEach((id) => keptOps.add(id)));
  const keptOperators = placedIds(keep);
  const freeOps = ops.filter((o) => !keptOps.has(o.operationId));
  let free = input.operators.filter((o) => !keptOperators.has(o.id));

  let fresh: Station[] = [];
  if (input.mode === "flow") {
    fresh = freeOps.map((o) => ({ id: "st-" + o.operationId, stage: 1, opIds: [o.operationId], operatorIds: [] as string[] }));
    // Fewer people than stations: combine neighbours on the same machine type that each need under half an operator.
    const need = (s: Station) => (effTarget * stationSmv(s, ops)) / 60;
    const machineOf = (s: Station) => {
      const t = Array.from(new Set(stationOps(s, ops).map((o) => o.machineTypeId)));
      return t.length === 1 ? t[0] : "";
    };
    const slots = () => fresh.length + keep.length;
    while (slots() > input.operators.length) {
      let best = -1;
      let bestNeed = Infinity;
      for (let i = 0; i + 1 < fresh.length; i++) {
        const a = fresh[i];
        const b = fresh[i + 1];
        const m = machineOf(a);
        if (!m || m !== machineOf(b)) continue;
        if (need(a) >= 0.5 || need(b) >= 0.5) continue;
        const sum = need(a) + need(b);
        if (sum < bestNeed - EPS) {
          bestNeed = sum;
          best = i;
        }
      }
      if (best < 0) break;
      const a = fresh[best];
      const b = fresh[best + 1];
      fresh.splice(best, 2, { id: a.id, stage: 1, opIds: a.opIds.concat(b.opIds), operatorIds: [] });
    }
    if (slots() > input.operators.length) {
      suggestStages = true;
      warnings.push("There are fewer operators (" + input.operators.length + ") than stations (" + slots() + "). Try the Stages mode.");
    }
  } else {
    const n = Math.max(1, input.operators.length);
    const stages = Math.max(1, Math.min(freeOps.length || 1, input.stageCount && input.stageCount > 0 ? Math.floor(input.stageCount) : Math.ceil(ops.length / n)));
    const total = freeOps.reduce((a, o) => a + o.smv, 0);
    let cum = 0;
    fresh = freeOps.map((o) => {
      const mid = cum + o.smv / 2;
      cum += o.smv;
      const st = total > 0 ? Math.min(stages, Math.floor((mid / total) * stages) + 1) : 1;
      return { id: "st-" + o.operationId, stage: st, opIds: [o.operationId], operatorIds: [] };
    });
  }

  const all = (): Station[] => keep.concat(fresh);
  const sortSeq = (list: Station[]) => {
    const seq = (s: Station) => Math.min(...s.opIds.map((id) => (ops.find((o) => o.operationId === id) || { seq: 9999 }).seq));
    return list.slice().sort((a, b) => seq(a) - seq(b));
  };

  if (input.mode === "flow") {
    // 2. Coverage: scarcest stations first, so the few people who can do a rare operation are not used up elsewhere.
    const needCover = fresh.filter((s) => s.operatorIds.length === 0);
    const order = needCover
      .map((s) => ({ s, scarce: free.filter((o) => minLevel(s, o, ops) >= 2).length, smv: stationSmv(s, ops) }))
      .sort((a, b) => a.scarce - b.scarce || b.smv - a.smv || a.s.id.localeCompare(b.s.id));
    order.forEach(({ s }) => {
      const pick = bestOperator(s, free, input);
      if (!pick) {
        warnings.push("Nobody present can do " + stationName(s, ops) + ".");
        return;
      }
      s.operatorIds.push(pick.id);
      free = free.filter((o) => o.id !== pick.id);
    });
    // Stations that kept locked operators already have cover. Operators that are free after locking stay in the pool.
    if (fresh.some((s) => s.operatorIds.length === 0) || keep.some((s) => s.operatorIds.length === 0)) suggestStages = true;

    // 3. Fill: give the next best free operator to the bottleneck while the target is not reached.
    for (let guard = 0; guard < 1000 && free.length > 0; guard++) {
      const cur: BalanceInput = { ...input, stations: sortSeq(all()) };
      const ev = evaluate(cur);
      if (!ev.complete) break;
      if (tgt > 0 && ev.outputPerHour >= tgt - EPS) break;
      const bn = all().find((s) => s.id === ev.bottleneckId);
      if (!bn || bn.locked) break;
      const pick = bestOperator(bn, free, input);
      if (!pick) break; // nobody left can work the bottleneck, and people placed elsewhere would not raise the output
      bn.operatorIds.push(pick.id);
      free = free.filter((o) => o.id !== pick.id);
    }
  } else {
    // 4. Stages: inside each stage give the biggest operations first to the least loaded qualified operator.
    const stageNos = Array.from(new Set(all().map((s) => s.stage))).sort((a, b) => a - b);
    stageNos.forEach((no) => {
      const load = new Map<string, number>();
      keep.filter((s) => s.stage === no).forEach((s) => {
        const t = s.operatorIds.length ? stationSmv(s, ops) : 0;
        s.operatorIds.forEach((id) => {
          const o = input.operators.find((x) => x.id === id);
          if (o) load.set(id, (load.get(id) || 0) + (t / Math.max(1, s.operatorIds.length)) / Math.max(0.01, avgSpeed(s, o, input)));
        });
      });
      const todo = fresh.filter((s) => s.stage === no && s.operatorIds.length === 0).sort((a, b) => stationSmv(b, ops) - stationSmv(a, ops) || a.id.localeCompare(b.id));
      todo.forEach((s) => {
        const pool = input.operators.filter((o) => minLevel(s, o, ops) >= 1);
        if (!pool.length) {
          warnings.push("Nobody present can do " + stationName(s, ops) + ".");
          return;
        }
        const strong = pool.filter((o) => minLevel(s, o, ops) >= 2);
        const cand = strong.length ? strong : pool;
        const pick = cand.slice().sort((a, b) => {
          const la = load.get(a.id) || 0;
          const lb = load.get(b.id) || 0;
          if (Math.abs(la - lb) > EPS) return la - lb;
          const ka = minLevel(s, a, ops);
          const kb = minLevel(s, b, ops);
          if (ka !== kb) return kb - ka;
          return a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
        })[0];
        s.operatorIds.push(pick.id);
        load.set(pick.id, (load.get(pick.id) || 0) + stationSmv(s, ops) / Math.max(0.01, avgSpeed(s, pick, input)));
      });
    });
  }

  fresh.forEach((s) => {
    s.operatorIds.forEach((id) => {
      const o = input.operators.find((x) => x.id === id);
      if (o && minLevel(s, o, ops) === 1) warnings.push(o.name + " is placed on " + stationName(s, ops) + " while still learning it (in training).");
    });
  });

  return { stations: sortSeq(all()), warnings, suggestStages };
}

function avgSpeed(station: Station, operator: BalOperator, input: BalanceInput): number {
  const list = stationOps(station, input.ops);
  if (!list.length) return 1;
  const smv = list.reduce((a, o) => a + o.smv, 0);
  const minutes = list.reduce((a, o) => a + o.smv / Math.max(0.01, operatorSpeed(o, operator, input.speeds)), 0);
  return minutes > 0 ? smv / minutes : 1;
}

const r0 = (n: number) => Math.round(n);

// Up to three plain-text suggestions: move someone to the bottleneck, or add a free operator there.
export function suggestMoves(input: BalanceInput): Move[] {
  const base = evaluate(input);
  if (!base.bottleneckId || !base.complete) return [];
  const bn = input.stations.find((s) => s.id === base.bottleneckId);
  if (!bn || bn.locked) return [];
  const bnName = stationName(bn, input.ops);
  const bnBefore = base.stations.find((s) => s.id === bn.id)!.capacity;
  const moves: Move[] = [];
  const tryMove = (operator: BalOperator, from: Station | null) => {
    if (minLevel(bn, operator, input.ops) < 2) return;
    const next = withOperatorMoved(input, operator.id, from ? from.id : null, bn.id);
    const ev = evaluate(next);
    if (!ev.complete) return;
    const gain = ev.outputPerHour - base.outputPerHour;
    const bnAfter = ev.stations.find((s) => s.id === bn.id)!.capacity;
    if (gain > EPS) {
      moves.push({
        kind: from ? "move" : "add",
        operatorId: operator.id,
        fromStationId: from ? from.id : null,
        toStationId: bn.id,
        gain,
        before: base.outputPerHour,
        after: ev.outputPerHour,
        text: (from ? "Move " + operator.name + " from " + stationName(from, input.ops) + " to " + bnName : "Add " + operator.name + " (free) to " + bnName) + ": output " + r0(base.outputPerHour) + " → " + r0(ev.outputPerHour) + " an hour",
      });
    } else if (gain > -EPS && bnAfter > bnBefore + EPS) {
      moves.push({
        kind: "lift",
        operatorId: operator.id,
        fromStationId: from ? from.id : null,
        toStationId: bn.id,
        gain: bnAfter - bnBefore,
        before: bnBefore,
        after: bnAfter,
        text: (from ? "Move " + operator.name + " from " + stationName(from, input.ops) + " to " + bnName : "Add " + operator.name + " (free) to " + bnName) + ": lifts " + bnName + " from " + r0(bnBefore) + " to " + r0(bnAfter) + " an hour (other stations still limit the line)",
      });
    }
  };
  freeOperators(input).forEach((o) => tryMove(o, null));
  input.stations.forEach((s) => {
    if (s.id === bn.id || s.locked || s.operatorIds.length < 2 && input.mode === "flow") return;
    s.operatorIds.forEach((id) => {
      if (s.lockedOperatorIds && s.lockedOperatorIds.indexOf(id) >= 0) return;
      const o = input.operators.find((x) => x.id === id);
      if (o) tryMove(o, s);
    });
  });
  const real = moves.filter((m) => m.kind !== "lift");
  const list = real.length ? real : moves;
  return list
    .sort((a, b) => b.gain - a.gain || a.text.localeCompare(b.text))
    .filter((m, i, arr) => arr.findIndex((x) => x.operatorId === m.operatorId) === i)
    .slice(0, 3);
}

export function applyMove(input: BalanceInput, move: Move): BalanceInput {
  return withOperatorMoved(input, move.operatorId, move.fromStationId, move.toStationId);
}
