import type { Pool } from "pg";
import { getRef, getRefSeeded, getSkills, newId, seedMachineTypes, setRef, syncRobotGarments } from "../ref/store";
import { recordGarmentTimes, withTaktLock, type GarmentTimes } from "./timeStudy";
import { adoptMmsGarments } from "../ref/readthrough";

// Benchmark time study: a starting operation breakdown, a standard time per operation and so a garment SMV for every
// garment type, so the Production Robot can be tried before the client's own time studies arrive.
//
// Where the numbers come from: operation names are BMA's own skills matrix columns, so the operators' skills already
// apply. The totals are set inside published industry ranges for a cut-make-trim line (a polo shirt about 9 minutes,
// a basic tee 4 to 6, trousers 10 to 18, a jacket 15 to 25). The seconds per operation are estimates, not a measured
// or licensed standard, so they are marked "benchmark" and are replaced as soon as the client's times are typed in or timed.

type Row = [name: string, machine: string, seconds: number];

const P = "Plain (lockstitch)";
const O = "Overlocker 4-thread";
const C = "Cover seam";
const B = "Bartacker";
const E = "Elasticator";
const H = "Button hole";
const S = "Button sew";

const TEE: Row[] = [
  ["Join Shoulder", O, 18],
  ["Tack Neck Seam", P, 14],
  ["Fit Binding to Neck Piece", C, 40],
  ["Top Stitching", P, 26],
  ["Fit neck labels", P, 16],
  ["Fit Sleeves", O, 45],
  ["Hem Sleeves", C, 38],
  ["Side Seam / Close & Wash Tag", O, 50],
  ["Hem Bottom", C, 42],
];

const JAY: Row[] = [
  ["Join Shoulder", O, 18],
  ["Tack Neck Seam", P, 14],
  ["Fit Binding to Neck Piece", C, 42],
  ["Cover Seam arm hole", C, 52],
  ["Top Stitching", P, 24],
  ["Fit neck labels", P, 16],
  ["Side Seam / Close & Wash Tag", O, 48],
  ["Hem Bottom", C, 44],
];

const POLO: Row[] = [
  ["Overlock Button Stand", O, 30],
  ["Boxing Plackards", P, 36],
  ["Overlocking Plackards", O, 28],
  ["Bartack", B, 18],
  ["Join Shoulder", O, 18],
  ["Join Collars", P, 38],
  ["Collar and Cuff", P, 45],
  ["Tack Neck Binding", P, 20],
  ["Top Stitching", P, 26],
  ["Fit neck labels", P, 16],
  ["Fit Sleeves", O, 40],
  ["Hem Sleeves", C, 34],
  ["Side Seam / Close & Wash Tag", O, 45],
  ["Tacking Slit", P, 20],
  ["Boxing Slit", P, 22],
  ["Hem Bottom", C, 40],
  ["Buttonhole", H, 22],
  ["Button Sew", S, 24],
];

const LEGGING: Row[] = [
  ["Join Frnt/bck pnls - Safety", O, 52],
  ["Join bck Panels - safety", O, 28],
  ["Fit elastic band to waiste", O, 36],
  ["Closing elastic waiste band", C, 30],
  ["Hem Bottom", C, 48],
  ["Side Seam / Close & Wash Tag", O, 20],
  ["Fit neck labels", P, 14],
];

const SHORTS: Row[] = [
  ["Fit Pockets", P, 52],
  ["Join Frnt/bck pnls - Safety", O, 48],
  ["Join bck Panels - safety", O, 24],
  ["Fit elastic band to waiste", O, 40],
  ["Closing elastic waiste band", C, 34],
  ["Hemming", P, 44],
  ["Bartack", B, 20],
  ["Fit neck labels", P, 14],
];

const CHINO: Row[] = [
  ["Overlocking Pockets - safety", O, 30],
  ["Fit Pockets", P, 60],
  ["Tacking Pockets", P, 40],
  ["Tacking Panels", P, 30],
  ["Overlock Fly", O, 26],
  ["Join Fly to Frnt Pnl", P, 45],
  ["Fit Zipper", P, 55],
  ["Jay Stitch", P, 28],
  ["Join Frnt/bck pnls - Safety", O, 70],
  ["Join bck Panels - safety", O, 40],
  ["Overlocking bottom", O, 36],
  ["Hemming", P, 50],
  ["Fit Waste band", P, 80],
  ["Tacking Waste Band", P, 45],
  ["Close waste band", P, 40],
  ["Top Stitching", P, 45],
  ["Bartack", B, 45],
  ["Buttonhole", H, 12],
  ["Button Sew", S, 14],
  ["Fit neck labels", P, 14],
];

// Elastic-waist work trousers with reflective trim. The slowest operation is the reflector, about 72 s (50 an hour).
const CONTIPANTS: Row[] = [
  ["Overlocking Pockets - safety", O, 28],
  ["Fit Pockets", P, 55],
  ["Tacking Pockets", P, 36],
  ["Fit Reflector", P, 72],
  ["Join Frnt/bck pnls - Safety", O, 66],
  ["Join bck Panels - safety", O, 38],
  ["Fit elastic band to waiste", O, 60],
  ["Closing elastic waiste band", C, 40],
  ["Overlocking bottom", O, 34],
  ["Hemming", P, 48],
  ["Top Stitching", P, 40],
  ["Bartack", B, 36],
  ["Fit neck labels", P, 14],
];

// Work jacket with zip, collar, pockets and reflective trim. Slowest operation is the reflector, about 90 s (40 an hour).
const CONTIJACKET: Row[] = [
  ["Overlocking Pockets - safety", O, 30],
  ["Fit Pockets", P, 80],
  ["Overlocking Plackards", O, 32],
  ["Boxing Plackards", P, 50],
  ["Fit Zipper", P, 85],
  ["Fit Reflector", P, 90],
  ["Join Shoulder", O, 24],
  ["Join Collars", P, 55],
  ["Collar and Cuff", P, 70],
  ["Fit Sleeves", O, 75],
  ["Side Seam / Close & Wash Tag", O, 65],
  ["Top Stitching", P, 60],
  ["Hem Sleeves", C, 40],
  ["Overlocking bottom", O, 38],
  ["Hemming", P, 48],
  ["Bartack", B, 40],
  ["Fit neck labels", P, 16],
];

// Skirt with an elastic waist. The slowest operation is the waist elastic, about 90 s (40 an hour).
const SKIRT: Row[] = [
  ["Tacking Panels", P, 35],
  ["Join Frnt/bck pnls - Safety", O, 50],
  ["Fit elastic band to waiste", O, 90],
  ["Closing elastic waiste band", C, 40],
  ["Overlocking bottom", O, 30],
  ["Hemming", P, 55],
  ["Bartack", B, 20],
  ["Fit neck labels", P, 14],
];

const SHIRT: Row[] = [
  ["Fit Pockets", P, 50],
  ["Overlock Button Stand", O, 40],
  ["Boxing Plackards", P, 55],
  ["Overlocking Plackards", O, 35],
  ["Join Shoulder", O, 28],
  ["Join Collars", P, 80],
  ["Collar and Cuff", P, 120],
  ["Fit Sleeves", O, 70],
  ["Side Seam / Close & Wash Tag", O, 75],
  ["Top Stitching", P, 60],
  ["Hem Sleeves", P, 45],
  ["Hemming", P, 55],
  ["Tacking Slit", P, 30],
  ["Bartack", B, 25],
  ["Fit neck labels", P, 16],
  ["Buttonhole", H, 40],
  ["Button Sew", S, 50],
];

const BOXER: Row[] = [
  ["Join Frnt/bck pnls - Safety", O, 45],
  ["Join bck Panels - safety", O, 24],
  ["Tacking Slit", P, 20],
  ["Fit elastic band to waiste", O, 45],
  ["Closing elastic waiste band", C, 28],
  ["Hemming", P, 40],
  ["Bartack", B, 14],
  ["Fit neck labels", P, 12],
];

const DRESS: Row[] = [
  ["Tacking Panels", P, 45],
  ["Join Shoulder", O, 24],
  ["Fit Neck Piece with Piping", O, 60],
  ["Fit Zipper", P, 85],
  ["Fit Pockets", P, 55],
  ["Join Frnt/bck pnls - Safety", O, 70],
  ["Fit Sleeves", O, 60],
  ["Hem Sleeves", P, 40],
  ["Top Stitching", P, 50],
  ["Hemming", P, 90],
  ["Bartack", B, 20],
  ["Fit neck labels", P, 14],
  ["Buttonhole", H, 12],
  ["Button Sew", S, 18],
];

const SWIM: Row[] = [
  ["Fit Pockets", P, 55],
  ["Tacking Pockets", P, 30],
  ["Join Frnt/bck pnls - Safety", O, 55],
  ["Join bck Panels - safety", O, 28],
  ["Tacking Waste Band", P, 35],
  ["Fit elastic band to waiste", O, 50],
  ["Closing elastic waiste band", C, 32],
  ["Boxing Slit", P, 20],
  ["Overlocking bottom", O, 34],
  ["Hemming", P, 50],
  ["Bartack", B, 24],
  ["Fit neck labels", P, 12],
];

const JACKET: Row[] = [
  ["Overlocking Pockets - safety", O, 32],
  ["Fit Pockets", P, 90],
  ["Join Pocket Flaps", P, 50],
  ["Overlocking Plackards", O, 36],
  ["Boxing Plackards", P, 55],
  ["Fit Zipper", P, 90],
  ["Join Shoulder", O, 28],
  ["Join Collars", P, 70],
  ["Collar and Cuff", P, 90],
  ["Fit Sleeves", O, 85],
  ["Side Seam / Close & Wash Tag", O, 70],
  ["Tacking Panels", P, 55],
  ["Top Stitching", P, 70],
  ["Hem Sleeves", C, 48],
  ["Overlocking bottom", O, 40],
  ["Hemming", P, 60],
  ["Bartack", B, 40],
  ["Fit neck labels", P, 16],
  ["Buttonhole", H, 30],
  ["Button Sew", S, 24],
];

const JOGGER: Row[] = [
  ["Overlocking Pockets - safety", O, 28],
  ["Fit Pockets", P, 70],
  ["Join Frnt/bck pnls - Safety", O, 60],
  ["Join bck Panels - safety", O, 30],
  ["Fit elastic band to waiste", O, 60],
  ["Closing elastic waiste band", C, 40],
  ["Top Stitching", P, 45],
  ["Elasticator", E, 55],
  ["Collar and Cuff", P, 70],
  ["Bartack", B, 28],
  ["Fit neck labels", P, 14],
];

const HOODIE: Row[] = [
  ["Join Shoulder", O, 24],
  ["Join Collars", P, 55],
  ["Fit Neck Piece with Piping", O, 65],
  ["Fit Pockets", P, 85],
  ["Fit Sleeves", O, 60],
  ["Collar and Cuff", P, 90],
  ["Side Seam / Close & Wash Tag", O, 70],
  ["Top Stitching", P, 50],
  ["Boxing Slit", P, 30],
  ["Elasticator", E, 45],
  ["Hem Bottom", C, 45],
  ["Bartack", B, 30],
  ["Fit neck labels", P, 14],
];

const TEMPLATES: Record<string, Row[]> = { TEE, JAY, POLO, LEGGING, SHORTS, CHINO, CONTIPANTS, CONTIJACKET, SKIRT, SHIRT, BOXER, DRESS, SWIM, JACKET, JOGGER, HOODIE };

type Spec = { names: string[]; tpl: string; scale?: number; drop?: string[]; add?: Row[]; before?: string };

// Every garment type in Reference data except "Other". Names match after ignoring case, punctuation and "(assumed)".
const SPECS: Spec[] = [
  { names: ["Golfers", "Golfer"], tpl: "POLO" },
  { names: ["Men's golfer"], tpl: "POLO", scale: 1.1, add: [["Fit Pockets", P, 28]], before: "Fit neck labels" },
  { names: ["Contipants"], tpl: "CONTIPANTS" },
  { names: ["Contijackets"], tpl: "CONTIJACKET" },
  { names: ["Skirts"], tpl: "SKIRT" },
  { names: ["Workwear skirt (assumed)"], tpl: "SKIRT", scale: 1.2, drop: ["Fit elastic band to waiste", "Closing elastic waiste band"], add: [["Fit Zipper", P, 65], ["Fit Waste band", P, 70], ["Close waste band", P, 35], ["Top Stitching", P, 40]], before: "Overlocking bottom" },
  { names: ["Basil boys tee"], tpl: "TEE" },
  { names: ["Kiki ladies top"], tpl: "TEE", scale: 1.15 },
  { names: ["Lauren girls top"], tpl: "TEE", scale: 0.9 },
  { names: ["Jess girls top"], tpl: "TEE", add: [["Tacking Slit", P, 20], ["Boxing Slit", P, 22]], before: "Hem Bottom" },
  { names: ["Jay ladies top"], tpl: "JAY", scale: 1.25 },
  { names: ["Scuba jogger"], tpl: "JOGGER" },
  { names: ["Scuba hoodie"], tpl: "HOODIE" },
  { names: ["Girls long leggings (assumed)"], tpl: "LEGGING", scale: 1.15 },
  { names: ["Girls crop leggings (assumed)"], tpl: "LEGGING" },
  { names: ["Girls mid-thigh shorts (assumed)"], tpl: "SHORTS" },
  { names: ["Girls hot shorts"], tpl: "SHORTS", scale: 0.8, drop: ["Fit Pockets", "Bartack"] },
  { names: ["Workwear pants (assumed)"], tpl: "CHINO", scale: 1.15, add: [["Fit Reflector", P, 60]], before: "Join Frnt/bck pnls - Safety" },
  { names: ["Workwear jacket (assumed)"], tpl: "JACKET", scale: 1.15 },
  { names: ["Workwear shirt (assumed)"], tpl: "SHIRT", scale: 1.05 },
  { names: ["Shirt"], tpl: "SHIRT" },
  { names: ["Boxer"], tpl: "BOXER" },
  { names: ["Chino"], tpl: "CHINO" },
  { names: ["Dress"], tpl: "DRESS" },
  { names: ["Swimshort"], tpl: "SWIM" },
  { names: ["Jacket"], tpl: "JACKET" },
  { names: ["Short"], tpl: "CHINO", scale: 0.75 },
];

const norm = (s: unknown) =>
  String(s === undefined || s === null ? "" : s)
    .toLowerCase()
    .replace(/\(assumed\)/g, "")
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "");

function rowsFor(spec: Spec): Row[] {
  const base = TEMPLATES[spec.tpl].filter((r) => !(spec.drop || []).includes(r[0]));
  const scale = spec.scale || 1;
  let rows: Row[] = base.map((r): Row => [r[0], r[1], Math.round(r[2] * scale)]);
  if (spec.add && spec.add.length) {
    const add: Row[] = spec.add.map((r): Row => [r[0], r[1], Math.round(r[2])]);
    const at = spec.before ? rows.findIndex((r) => r[0] === spec.before) : -1;
    rows = at >= 0 ? [...rows.slice(0, at), ...add, ...rows.slice(at)] : [...rows, ...add];
  }
  const seen = new Set<string>();
  return rows.filter((r) => {
    const k = norm(r[0]);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export type BenchmarkGarment = {
  name: string;
  status: "added" | "replaced" | "kept";
  operations: number;
  smv: number;
  hourly: number;
  noSkill: string[];
};

export type BenchmarkResult = {
  garments: BenchmarkGarment[];
  libraryAdded: string[];
  notBenchmarked: string[];
};

const isBenchmark = (o: any) => o && o.source === "benchmark";
const hasClientTime = (o: any) => !isBenchmark(o) && parseFloat(o && o.seconds) > 0;

// Writes the benchmark operation breakdown into the time study for every garment type that has none yet.
// A garment with times typed in or measured by the client is never touched. Garments that already hold benchmark
// times are rewritten with the latest numbers, so running it again is safe.
export async function applyBenchmark(pool: Pool, getConfig: () => Promise<any>): Promise<BenchmarkResult> {
  const cfg: any = await getConfig();
  // The central garment types are the master list. The MMS garment names are taken into it first (once).
  await adoptMmsGarments().catch(() => undefined);
  const refGarments = await getRef<any[]>(pool, "garments", []);
  syncRobotGarments(refGarments, cfg);

  const machineTypes = await getRefSeeded<any[]>(pool, "machineTypes", seedMachineTypes());
  const mtId = (name: string) => (machineTypes.find((m) => norm(m.name) === norm(name)) || { id: "" }).id as string;
  const operations = await getRef<any[]>(pool, "operations", []);
  const skills = await getSkills(pool);
  const operators = (await getRef<any[]>(pool, "operators", [])).filter((o) => o && o.active !== false);

  const libraryAdded: string[] = [];
  const times: GarmentTimes[] = [];
  const out: BenchmarkGarment[] = [];
  const done = new Set<string>();
  let doc: any = { garments: {} };

  // Read, change and write the time study under the same lock as a save from the Takt times page, so the two cannot
  // overwrite each other. (The block below is not indented further, to keep the change small.)
  await withTaktLock(async (stored) => {
  doc = stored && typeof stored === "object" ? stored : { garments: {} };
  doc.garments = doc.garments || {};

  for (const spec of SPECS) {
    const rows = rowsFor(spec);
    for (const name of spec.names) {
      const g = (cfg.garments || []).find((x: any) => norm(x.name) === norm(name));
      if (!g) continue;
      done.add(g.id);
      const existing: any[] = doc.garments[g.id] || [];
      if (existing.some(hasClientTime)) {
        out.push({ name: g.name, status: "kept", operations: existing.length, smv: parseFloat(g.smv) || 0, hourly: parseFloat(g.target) || 0, noSkill: [] });
        continue;
      }
      const replaced = existing.length > 0;
      const ops: any[] = [];
      for (const [opName, machine, secs] of rows) {
        let lib = operations.find((o) => norm(o.name) === norm(opName));
        if (!lib) {
          lib = { id: newId(), name: opName, machineTypeId: mtId(machine), category: "" };
          operations.push(lib);
          libraryAdded.push(opName);
        }
        ops.push({
          id: newId(),
          name: lib.name,
          seconds: String(secs),
          cycles: [],
          operator: "",
          date: "",
          operationId: lib.id,
          machineTypeId: lib.machineTypeId || mtId(machine),
          source: "benchmark",
        });
      }
      doc.garments[g.id] = ops;
      const total = ops.reduce((a, o) => a + parseFloat(o.seconds), 0);
      const slowest = Math.max(...ops.map((o) => parseFloat(o.seconds)));
      // Same rule as saving the time study: SMV is the total, the hourly target follows the slowest operation.
      g.smv = String(Math.round((total / 60) * 100) / 100);
      g.target = String(Math.floor(3600 / slowest));
      g.fromTakt = true;
      times.push({ id: g.id, name: g.name, smv: g.smv, target: g.target });
      const noSkill = ops
        .filter((o) => !operators.some((p) => ((skills.levels[p.id] || {})[o.operationId] || 0) > 0))
        .map((o) => o.name);
      out.push({ name: g.name, status: replaced ? "replaced" : "added", operations: ops.length, smv: parseFloat(g.smv), hourly: parseFloat(g.target), noSkill });
    }
  }

  if (libraryAdded.length) await setRef(pool, "operations", operations);
  await recordGarmentTimes(pool, cfg, times);
  await markBenchmarkSource(pool, doc, cfg);
  return { doc, out: null };
  });

  const notBenchmarked = (cfg.garments || []).filter((g: any) => !done.has(g.id) && !(doc.garments[g.id] || []).length).map((g: any) => g.name);
  return { garments: out, libraryAdded, notBenchmarked };
}

// A garment whose time study is entirely benchmark estimates is labelled that way in Reference data,
// so nobody mistakes the SMV for a measured one.
export async function markBenchmarkSource(pool: Pool, doc: any, cfg: any): Promise<void> {
  const list = await getRef<any[]>(pool, "garments", []);
  let changed = false;
  (cfg.garments || []).forEach((g: any) => {
    const ops: any[] = (doc && doc.garments && doc.garments[g.id]) || [];
    if (!ops.length || !ops.every(isBenchmark)) return;
    const hit = list.find((x) => norm(x.name) === norm(g.name));
    if (hit && hit.smvSource !== "benchmark estimate") {
      hit.smvSource = "benchmark estimate";
      changed = true;
    }
  });
  if (changed) await setRef(pool, "garments", list);
}
