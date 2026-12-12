import { axApi, send } from "../shared";

export type HoldKind = "unit" | "lot" | "job" | "order";
export type Hold = { id: number; kind: HoldKind; targetId: number; reason: string; status: "held" | "released" | "scrapped"; heldBy: string; heldAt: string; releasedBy: string; releasedAt: string | null; releaseNote: string; label: string | null; item?: string | null };
export type Spec = { id: number; name: string; unit: string; target: number | null; min: number | null; max: number | null; freqMin: number | null; est: boolean; dept: string; productCode: string; active: boolean };
export type Ncr = { id: number; no: string; source: string; where: string; dept: string; productCode: string; orderNo: string; targetLabel: string; description: string; severity: string; status: "open" | "action" | "closed"; rootCause: string; action: string; preventive: string; owner: string; due: string | null; overdue: boolean; raisedBy: string; raisedAt: string; closeNote: string; closedAt: string | null };
export type Complaint = { id: number; no: string; customer: string; orderNo: string; unitLabel: string; description: string; status: string; resolution: string; outcome: string; receivedAt: string; ncrNo: string | null };

/** Hook-free: is this thing (database id) on hold? Other pages can call this and show a banner with HoldBadge's `reason`. */
export const holdState = (kind: HoldKind, id: number) => axApi<{ held: boolean; reason: string; since: string | null }>("/quality/holds/state?kind=" + kind + "&id=" + id);
export const placeHold = (kind: string, code: string, reason: string) => axApi<{ id: number; label: string; inside?: number }>("/quality/holds", send("POST", { kind, code, reason }));
export const releaseHold = (id: number, note: string, scrap: boolean) => axApi("/quality/holds/" + id + "/release", send("POST", { note, scrap }));

export const ROOT_CAUSES = ["yarn", "set-up", "machine", "operator", "method", "material"];
export const NCR_STATUS: Record<string, string> = { open: "Open", action: "In progress", closed: "Closed" };
export const KIND_WORD: Record<string, string> = { unit: "Spool or box", lot: "Yarn lot", job: "Job", order: "Order" };
export const inLimits = (v: number, min: number | null, max: number | null) => (min === null || v >= min) && (max === null || v <= max);
export const limitText = (s: { min: number | null; max: number | null; unit: string; est?: boolean }) => (s.min !== null && s.max !== null ? s.min + " to " + s.max : s.min !== null ? "at least " + s.min : "at most " + s.max) + " " + s.unit + (s.est ? " (est.)" : "");
