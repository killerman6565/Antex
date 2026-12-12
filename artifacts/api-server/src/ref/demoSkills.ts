import type { Pool } from "pg";
import { getRef, getSkills, setRef, type SkillsDoc } from "./store";

// Test data for the Production Robot: gives the operators a realistic spread of skill levels instead of the single
// level every cell has when it comes from a printed 90% matrix. The original matrix is saved first and can be restored.
// The same operators always get the same levels (the spread comes from a hash of their ids, not from chance).

const BACKUP_KEY = "skillsBackup";

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 100000) / 100000;
}

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

export type DemoSkillsResult = {
  operators: number;
  before: Record<string, number>;
  after: Record<string, number>;
  trainees: string[];
  gapsFilled: { operation: string; operators: string[] }[];
  crossTrained: number;
};

export async function hasSkillsBackup(pool: Pool): Promise<boolean> {
  return (await getRef<any>(pool, BACKUP_KEY, null)) !== null;
}

function histogram(levels: Record<string, Record<string, number>>, ids: Set<string>): Record<string, number> {
  const h: Record<string, number> = { "1": 0, "2": 0, "3": 0, "4": 0 };
  Object.keys(levels).forEach((oid) => {
    if (!ids.has(oid)) return;
    Object.values(levels[oid] || {}).forEach((v) => {
      if (v >= 1 && v <= 4) h[String(v)]++;
    });
  });
  return h;
}

export async function applyDemoSkills(pool: Pool): Promise<DemoSkillsResult> {
  const original = await getSkills(pool);
  // The very first run keeps the client's matrix. Later runs start again from that same original.
  const saved = await getRef<any>(pool, BACKUP_KEY, null);
  if (!saved) await setRef(pool, BACKUP_KEY, { levels: original.levels, updated: original.updated, savedAt: new Date().toISOString() });
  const base: SkillsDoc = saved ? { levels: saved.levels || {}, updated: saved.updated || {} } : original;

  const operators = (await getRef<any[]>(pool, "operators", [])).filter((o) => o && o.id && o.active !== false);
  const operations = await getRef<any[]>(pool, "operations", []);
  const mtOf = new Map<string, string>(operations.map((o) => [o.id, o.machineTypeId || ""] as [string, string]));
  const opName = new Map<string, string>(operations.map((o) => [o.id, o.name] as [string, string]));
  const ids = new Set(operators.map((o) => o.id));

  // Operations used by a time study must be doable by somebody.
  const used = new Set<string>();
  try {
    const t = await pool.query("SELECT data FROM robot_takt WHERE key = 'main'");
    const docs: Record<string, any[]> = (t.rows[0] && t.rows[0].data && t.rows[0].data.garments) || {};
    Object.values(docs).forEach((list) => (list || []).forEach((x) => x && x.operationId && used.add(x.operationId)));
  } catch (_e) {
    /* no time study yet */
  }

  const levels: Record<string, Record<string, number>> = { ...base.levels };
  const stamp = new Date().toISOString();
  const updated: Record<string, string> = { ...base.updated };
  const ability = new Map<string, number>();
  const known = new Map<string, Set<string>>();
  const trainees: string[] = [];
  let crossTrained = 0;

  operators.forEach((p) => {
    const a = hash(p.id + "ability");
    // About one in eight is still learning, a quarter work below standard pace, most are competent, one in five is expert.
    const grade = a < 0.12 ? 1.6 : a < 0.38 ? 2.4 : a < 0.8 ? 3.0 : 3.7;
    ability.set(p.id, grade);
    const held = Object.keys(base.levels[p.id] || {}).filter((k) => (base.levels[p.id] || {})[k] > 0);

    // Their best machine is where they hold the most operations.
    const count = new Map<string, number>();
    held.forEach((k) => count.set(mtOf.get(k) || "", (count.get(mtOf.get(k) || "") || 0) + 1));
    let best = "";
    let bestN = -1;
    count.forEach((n, m) => {
      if (n > bestN) {
        bestN = n;
        best = m;
      }
    });

    const row: Record<string, number> = {};
    held.forEach((k) => {
      const noise = (hash(p.id + k) - 0.5) * 1.4;
      row[k] = clamp(Math.round(grade + (mtOf.get(k) === best ? 0.6 : 0) + noise), 1, 4);
    });

    if (!held.length) {
      // Nobody on the matrix yet: treat as a new starter on a few plain-machine jobs.
      trainees.push(p.name);
      const plain = operations.filter((o) => /plain|lockstitch/i.test(String((o.machineTypeId || "") + " " + o.name)) || !o.machineTypeId);
      const pool2 = (plain.length ? plain : operations).slice().sort((x, y) => hash(p.id + x.id) - hash(p.id + y.id)).slice(0, 5);
      pool2.forEach((o) => (row[o.id] = hash(p.id + o.id) < 0.5 ? 1 : 2));
    }

    // Cross-training: some people can also do other jobs on machines they already use, at a lower level.
    const machines = new Set(Object.keys(row).map((k) => mtOf.get(k) || ""));
    const chance = grade >= 3.5 ? 0.45 : grade >= 3 ? 0.22 : 0.1;
    operations.forEach((o) => {
      if (row[o.id] || !machines.has(o.machineTypeId || "")) return;
      if (hash(p.id + o.id + "x") >= chance) return;
      row[o.id] = clamp(Math.round(grade - 0.9 + (hash(p.id + o.id + "y") - 0.5) * 1.2), 1, 3);
      crossTrained++;
    });

    levels[p.id] = row;
    updated[p.id] = stamp;
    known.set(p.id, machines);
  });

  // Fill the gaps: an operation in a time study that nobody can do is given to the three best people on that machine.
  const gapsFilled: { operation: string; operators: string[] }[] = [];
  used.forEach((opId) => {
    if (operators.some((p) => (levels[p.id] || {})[opId] > 0)) return;
    const mt = mtOf.get(opId) || "";
    const pick = operators
      .filter((p) => !mt || (known.get(p.id) || new Set()).has(mt))
      .sort((x, y) => (ability.get(y.id) || 0) - (ability.get(x.id) || 0) || hash(x.id + opId) - hash(y.id + opId));
    const chosen = (pick.length ? pick : operators).slice(0, 3);
    chosen.forEach((p, i) => {
      levels[p.id] = { ...(levels[p.id] || {}), [opId]: i === 0 ? 3 : 2 };
    });
    gapsFilled.push({ operation: opName.get(opId) || opId, operators: chosen.map((p) => p.name) });
  });

  await setRef(pool, "skills", { levels, updated });
  return { operators: operators.length, before: histogram(base.levels, ids), after: histogram(levels, ids), trainees, gapsFilled, crossTrained };
}

// Puts the matrix back exactly as it was before the first demo run.
export async function restoreSkills(pool: Pool): Promise<boolean> {
  const saved = await getRef<any>(pool, BACKUP_KEY, null);
  if (!saved) return false;
  await setRef(pool, "skills", { levels: saved.levels || {}, updated: saved.updated || {} });
  await pool.query("DELETE FROM ref_data WHERE key = $1", [BACKUP_KEY]);
  return true;
}
