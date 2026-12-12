import { rollsDb } from "./stores/index.js";

// Roll allocation for a job. Rules, in order:
//  1. Only rolls of the requested fabric with metres left (never CMT stock).
//  2. Rolls are grouped by supplier lot + QC shade group (blank = uniform). One group that covers the
//     requirement alone is always preferred (oldest group first) so a cut never mixes shades.
//  3. Inside a group: remnants first, then oldest first (FIFO). The last roll is the
//     smallest roll that still covers what is left, which keeps the excess low.
//  4. If a marker length is known, each roll only counts whole plies (end pieces are lost).
//  5. If no single group covers the job, rolls are taken across groups and flagged as mixed.

export type AllocRoll = {
  rollId: string;
  remain: number;
  usable: number;
  lot: string;
  shade: string;
  storageLoc: string;
  date: string;
  ageDays: number;
  isRemnant: boolean;
};

export type Allocation = {
  type: string;
  requiredMetres: number;
  markerMetres: number;
  feasible: boolean;
  shortBy: number;
  mixed: boolean;
  groups: { lot: string; shade: string; rolls: number; usable: number }[];
  rolls: AllocRoll[];
  issuedMetres: number;
  usableMetres: number;
  excessMetres: number;
  endPieceLoss: number;
  warnings: string[];
};

type Cand = AllocRoll & { t: number };

function r2(n: number): number {
  return Math.round(n * 100) / 100;
}

function parseDate(s: string): number {
  const m = String(s || "").match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (!m) return Date.now();
  return new Date(parseInt(m[3], 10), parseInt(m[2], 10) - 1, parseInt(m[1], 10)).getTime();
}

function sortFifo(a: Cand, b: Cand): number {
  if (a.isRemnant !== b.isRemnant) return a.isRemnant ? -1 : 1;
  if (a.t !== b.t) return a.t - b.t;
  return a.rollId.localeCompare(b.rollId);
}

function pick(list: Cand[], need: number, allowCoverShortcut: boolean): { sel: Cand[]; got: number } {
  const pool = [...list];
  const sel: Cand[] = [];
  let got = 0;
  while (got < need - 1e-9 && pool.length) {
    const remaining = need - got;
    if (allowCoverShortcut) {
      const covering = pool.filter((c) => c.usable >= remaining - 1e-9).sort((a, b) => a.usable - b.usable)[0];
      if (covering) {
        sel.push(covering);
        got += covering.usable;
        break;
      }
    }
    const next = pool.shift() as Cand;
    sel.push(next);
    got += next.usable;
  }
  // Prune: never send out a roll the job does not need. Drop the largest roll whose
  // removal still leaves the requirement covered, until none can be dropped.
  if (got >= need - 1e-9) {
    for (;;) {
      const droppable = sel.filter((c) => got - c.usable >= need - 1e-9).sort((a, b) => b.usable - a.usable)[0];
      if (!droppable) break;
      sel.splice(sel.indexOf(droppable), 1);
      got -= droppable.usable;
    }
  }
  return { sel, got };
}

export function usableOf(remain: number, markerMetres: number): number {
  if (markerMetres > 0) return r2(Math.floor(remain / markerMetres + 1e-9) * markerMetres);
  return r2(remain);
}

// A roll waiting for a quality decision in the quarantine area must not be issued or suggested for a job.
export function inQuarantine(r: { storageLoc?: unknown }): boolean {
  return String(r.storageLoc || "").trim().toUpperCase() === "QUARANTINE";
}

export async function allocate(type: string, requiredMetres: number, markerMetres = 0, exclude: string[] = []): Promise<Allocation> {
  const need = r2(requiredMetres);
  const now = Date.now();
  const all = await rollsDb.getAll();
  const cands: Cand[] = all
    .filter((r: any) => r.type === type && r.remain > 0 && r.cat !== "CMT" && !inQuarantine(r) && exclude.indexOf(r.rollId) < 0)
    .map((r: any) => ({
      rollId: r.rollId,
      remain: r2(r.remain),
      usable: usableOf(r.remain, markerMetres),
      lot: String(r.colour || "").trim() || "(no lot)",
      shade: String(r.shade || "").trim(),
      storageLoc: String(r.storageLoc || ""),
      date: String(r.date || ""),
      ageDays: Math.max(0, Math.floor((now - parseDate(r.date)) / 86400000)),
      isRemnant: !!r.isRemnant,
      t: parseDate(r.date),
    }))
    .filter((c: Cand) => c.usable > 0);

  const groupMap = new Map<string, Cand[]>();
  for (const c of cands) {
    const key = c.lot + "||" + c.shade;
    if (!groupMap.has(key)) groupMap.set(key, []);
    groupMap.get(key)!.push(c);
  }
  const groups = Array.from(groupMap.values())
    .map((list) => ({ list: list.sort(sortFifo), total: list.reduce((a, c) => a + c.usable, 0), oldest: Math.min(...list.map((c) => c.t)) }))
    .sort((a, b) => a.oldest - b.oldest);

  let chosen: { sel: Cand[]; got: number };
  const covering = groups.find((g) => g.total >= need - 1e-9);
  if (covering) {
    chosen = pick(covering.list, need, true);
  } else {
    const ordered: Cand[] = [];
    for (const g of groups) for (const c of g.list) ordered.push(c);
    chosen = pick(ordered, need, false);
  }

  const sel = chosen.sel;
  const feasible = chosen.got >= need - 1e-9;
  const totalUsable = cands.reduce((a, c) => a + c.usable, 0);
  const issuedMetres = r2(sel.reduce((a, c) => a + c.remain, 0));
  const usableMetres = r2(sel.reduce((a, c) => a + c.usable, 0));

  const selGroups = new Map<string, { lot: string; shade: string; rolls: number; usable: number }>();
  for (const c of sel) {
    const key = c.lot + "||" + c.shade;
    if (!selGroups.has(key)) selGroups.set(key, { lot: c.lot, shade: c.shade, rolls: 0, usable: 0 });
    const g = selGroups.get(key)!;
    g.rolls++;
    g.usable = r2(g.usable + c.usable);
  }
  const groupList = Array.from(selGroups.values());
  const mixed = groupList.length > 1;

  const warnings: string[] = [];
  if (!feasible) warnings.push("Not enough stock: " + r2(need - totalUsable) + " m short of the " + need + " m required.");
  if (mixed) warnings.push("Rolls come from " + groupList.length + " lot/shade groups (" + groupList.map((g) => g.lot + (g.shade ? " / " + g.shade : "")).join(", ") + "). Manager approval is needed.");
  if (sel.some((c) => c.lot === "OPENING" || c.lot === "(no lot)")) warnings.push("Opening stock: the supplier lot is unknown, so shading cannot be checked on these rolls.");

  return {
    type,
    requiredMetres: need,
    markerMetres,
    feasible,
    shortBy: feasible ? 0 : r2(need - totalUsable),
    mixed,
    groups: groupList,
    rolls: sel.map(({ t, ...rest }) => rest),
    issuedMetres,
    usableMetres,
    excessMetres: r2(issuedMetres - need),
    endPieceLoss: r2(issuedMetres - usableMetres),
    warnings,
  };
}
