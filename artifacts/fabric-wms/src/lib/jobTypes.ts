export type JobMarker = { label: string; metres: number; lays: number; bodies?: number };
export type JobIssuedRoll = { rollId: string; metres: number; lot: string; shade: string; bin: string };
export type JobLine = {
  type: string;
  role: string;
  rating: number;
  theoreticalMetres: number;
  markers: JobMarker[];
  requiredMetres: number;
  markerLength: number;
  issued: JobIssuedRoll[];
  actualMetres: number | null;
};
export type JobReturn = { rollId: string; metres: number; reason: string; note: string; newRollId: string };
export type Job = {
  id: number;
  jobNo: string;
  orderNo: string;
  orderId?: string;
  customer: string;
  productId: string;
  patternStyle: string;
  deliveryDate: string;
  unitsRequired: number;
  lines: JobLine[];
  theoreticalMetres: number;
  plannedMetres: number;
  status: "DRAFT" | "ISSUED" | "CLOSED";
  createdBy: string;
  createdAt: string;
  issuedMetres?: number;
  plannedExcessMetres?: number;
  excess?: { decision: string; extraUnits: number; approvedBy: string; note: string; customerApproval?: string } | null;
  originalUnits?: number;
  shadingApprovalBy?: string;
  issuedAt?: string;
  issuedBy?: string;
  returns?: JobReturn[];
  actualMetresUsed?: number;
  actualUnitsCut?: number;
  reconciliation?: { issued: number; used: number; returned: number; unaccounted: number; theoretical: number; planned: number };
  closedAt?: string;
  closedBy?: string;
};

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

export const EXCESS_LABELS: Record<string, string> = {
  REMNANT: "Return to stores as remnant",
  CUT_EXTRA: "Cut extra units",
  REWORK: "Hold for rework",
};

// Point for decimals, comma for thousands.
export function fmtM(n: number): string {
  return (Math.round((n || 0) * 100) / 100).toLocaleString("en-GB", { minimumFractionDigits: 0, maximumFractionDigits: 2 }) + " m";
}

// YYYY-MM-DD (date input) to DD/MM/YYYY
export function fmtDate(iso: string): string {
  const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? m[3] + "/" + m[2] + "/" + m[1] : String(iso || "");
}

export async function apiJson(url: string, opts?: { method?: string; body?: any }): Promise<any> {
  const r = await fetch(url, {
    method: opts?.method || "GET",
    headers: opts?.body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: opts?.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "Request failed");
  return j;
}
