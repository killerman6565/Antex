import { cachedFetch, forgetCached } from "@/lib/dataCache";

export type RefCustomer = { id: string; name: string; active: boolean };
// hourlyTarget is the Production Robot hourly target and price is the Costing price. Saving copies both to those apps.
export type RefGarment = { id: string; name: string; category: string; smv: string; smvSource: string; smvUpdated: string; hourlyTarget?: string; price?: string };
export type RefLine = {
  id: string;
  name: string;
  operators: string;
  minutesPerDay: string;
  efficiency: string;
  active: boolean;
  robotLineId?: string;
  omLineName?: string;
  allowance?: string;
  machines?: Record<string, string>;
  // The Production Robot hourly target for this line: the pace of a garment type (robotGarmentId) or a manual number.
  robotGarmentId?: string;
  robotTarget?: string;
};

/** What saving copied to the apps, as reported by the server. */
export type PushSummary = { robot: number; costing: number; om: number; notes: string[] };
export type RefMachineType = { id: string; name: string };
// The factory machine list: one row per machine type, from the Machine Master. usable = owned less in repair.
export type RefMachineRegisterRow = { id: string; name: string; owned: number; repair: number; usable: number; workbookName?: string; source?: string };
export type RefOperation = { id: string; name: string; machineTypeId: string; category: string };
export type RefOperator = { id: string; name: string; employeeNo: string; homeLineId: string; active: boolean; startDate: string; birthday?: string };
// A birthday from the factory calendar: day and month only. check is set on entries that were hard to read.
export type RefBirthday = { id: string; name: string; month: number; day: number; check?: boolean };
export type RefAbsenceReason = { id: string; name: string };
export type RefSkills = { levels: Record<string, Record<string, number>>; updated: Record<string, string> };
export type RefSkillSpeeds = Record<string, number>;
export type RefData = {
  customers: RefCustomer[];
  garments: RefGarment[];
  lines: RefLine[];
  machineTypes: RefMachineType[];
  operations: RefOperation[];
  operators: RefOperator[];
  skills: RefSkills;
  skillSpeeds: RefSkillSpeeds;
  absenceReasons: RefAbsenceReason[];
  machineRegister?: RefMachineRegisterRow[];
  birthdays?: RefBirthday[];
};
export type RefListKey = "customers" | "garments" | "lines" | "machineTypes" | "operations" | "operators" | "absenceReasons" | "machineRegister" | "birthdays";

export const emptyRef = (): RefData => ({
  customers: [],
  garments: [],
  lines: [],
  machineTypes: [],
  operations: [],
  operators: [],
  skills: { levels: {}, updated: {} },
  skillSpeeds: { "1": 50, "2": 70, "3": 85, "4": 100 },
  absenceReasons: [],
});

export const DEFAULT_SKILL_SPEEDS: RefSkillSpeeds = { "1": 50, "2": 70, "3": 85, "4": 100 };

async function failure(r: Response): Promise<Error> {
  let m = r.statusText;
  try {
    const j = await r.json();
    m = j.message || j.error || m;
  } catch (_e) {
    /* ignore */
  }
  return new Error(m);
}

// The version of each list as of the last load. A save sends the version it was based on, and the server refuses it with a
// 409 if someone else (or a time study sync) changed that list since. See api-server ref/store.ts.
let knownVersions: Record<string, number> = {};

/** Thrown when a save was refused because the list had changed since it was loaded. The message is the server's. */
export class RefConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RefConflictError";
  }
}

async function loadRef(): Promise<RefData> {
  const r = await fetch("/api/ref");
  if (!r.ok) throw await failure(r);
  const j = await r.json();
  knownVersions = j.versions && typeof j.versions === "object" ? { ...j.versions } : {};
  return {
    customers: j.customers || [],
    garments: j.garments || [],
    lines: j.lines || [],
    machineTypes: j.machineTypes || [],
    operations: j.operations || [],
    operators: j.operators || [],
    skills: { levels: (j.skills && j.skills.levels) || {}, updated: (j.skills && j.skills.updated) || {} },
    skillSpeeds: { ...DEFAULT_SKILL_SPEEDS, ...(j.skillSpeeds || {}) },
    absenceReasons: j.absenceReasons || [],
    machineRegister: j.machineRegister || [],
    birthdays: j.birthdays || [],
  };
}

// Every page asks for the reference lists, and they change rarely, so they are kept for a minute. Every save clears them.
export function fetchRef(): Promise<RefData> {
  return cachedFetch<RefData>("ref", 60_000, loadRef);
}

// versionKey is the list being replaced whole: when its version from the last load is known it is sent as baseVersion.
async function put(path: string, body: unknown, versionKey?: string): Promise<any> {
  forgetCached();
  const base = versionKey !== undefined ? knownVersions[versionKey] : undefined;
  try {
    const r = await fetch(path + (base !== undefined ? "?baseVersion=" + base : ""), {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (r.status === 409 && base !== undefined) {
      const e = await failure(r);
      // Take the newer versions now, so the page's own reload (and the next save) starts from what is stored.
      await fetchRef().catch(() => undefined);
      throw new RefConflictError(e.message);
    }
    if (!r.ok) throw await failure(r);
    const j = await r.json().catch(() => ({}));
    if (versionKey !== undefined && j && typeof j.version === "number") knownVersions[versionKey] = j.version;
    return j;
  } finally {
    forgetCached();
  }
}

// Saves a list. For garment types, lines and customers the server also copies the fields to the apps and says what it did.
// Throws a RefConflictError when someone else changed the list since it was loaded: the caller should reload it.
export async function saveRef(key: RefListKey, list: unknown[]): Promise<PushSummary | null> {
  const j = await put("/api/ref/" + key, list, key);
  return j && j.pushed ? (j.pushed as PushSummary) : null;
}

export function saveSkillSpeeds(speeds: RefSkillSpeeds): Promise<void> {
  return put("/api/ref/skillSpeeds", speeds, "skillSpeeds");
}

// Replaces the whole skills document (admins only). Used by the bulk import; single edits use saveSkill.
export function saveSkills(doc: RefSkills): Promise<void> {
  return put("/api/ref/skills", doc, "skills");
}

// Writes one cell of the skills matrix (admins only). Level 0 clears it.
export function saveSkill(operatorId: string, operationId: string, level: number): Promise<void> {
  return put("/api/ref/skill", { operatorId, operationId, level });
}
