// Shapes returned by /api/ax. See artifacts/api-server/src/ax/*.ts for the source of each.
export type Dept = { yearlyCost?: number | null; key: string; name: string; lanes: boolean; minutesPerDay: number; workDays: number; dayStart: string; shifts?: { start: string; end: string; breakMin?: number; days: number[] }[] | null; changeoverMin: number; defaultRate: number; colour: string };
export type Machine = { inRate?: boolean; code: string; name: string; dept: string; grp: string; kind: "production" | "prep" | "packing"; make?: string; heads: number; active: boolean; status: "ok" | "down"; sort: number; notes?: string };
export type RouteStep = { key: string; name: string; group: string; kind: "prep" | "main" | "post" | "pack"; optional?: boolean };
export type Packaging = { key: string; name: string; tareG: number; defaultM: number; canHold: boolean };
export type Reason = { id: number; kind: "stop" | "reject" | "waste" | "changeover"; dept: string; name: string; offStandard: boolean };
export type SetupField = { key: string; label: string; type: "text" | "number" | "choice"; unit?: string; options?: string[] };
export type TargetNow = { value: number; warn: number | null; est?: boolean };
export type Lookups = {
  targets: Record<string, Record<string, TargetNow>>; // what applies today: "" = factory, else department key (Settings, Targets)
  departments: Dept[]; machines: Machine[]; routes: { key: string; name: string; steps: RouteStep[] }[]; packaging: Packaging[]; reasons: Reason[];
  settings: Record<string, any>; scope: string[]; setupFields: Record<string, SetupField[]>; setupResultFields: SetupField[];
};
export type Risk = "on_track" | "at_risk" | "late" | "no_date";
export type JobStatus = "draft" | "queued" | "planned" | "ready" | "running" | "stopped" | "done" | "cancelled";
export type Job = {
  id: number; no: string; kind: "main" | "prep"; prepType: string; orderId: number | null; orderNo: string; lineId: number | null; productCode: string; productName: string; customer: string; dept: string; machine: string; lane: number; heads: number;
  metres: number; producedM: number; pct: number; rateMpm: number | null; rateSource: string; status: JobStatus; seq: number; plannedStart: string | null; plannedEnd: string | null; actualStart: string | null; actualEnd: string | null;
  due: string | null; parentJob: number | null; feedsJob: number | null; risk: Risk; colour: string; beams: { minutes: number; beams: number; group: string } | null; draft: boolean; overdue: boolean;
};
export type Unit = {
  pieceLenCm?: number | null; // set when the product is sold by the piece

  id: number; label: string; kind: "unit" | "box"; productCode: string; productName: string; packaging: string; metres: number; grossG: number | null; tareG: number | null; netG: number | null; pieceWeightGpm: number | null;
  jobNo: string; orderId: number | null; lineId: number | null; orderNo: string; customer: string; machine: string; operator: string; packer: string; location: string; status: "stock" | "allocated" | "dispatched" | "transferred" | "void"; parentId: number | null; dispatchId: number | null; packedAt: string; note: string;
};
export type Person = { clock: string; name: string; label: string; dept: string; shift: string; lang: string; role: string };
