import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { omFetch } from "@/modules/om/lib/omFetch";
import { useConfig } from "@/modules/om/hooks/use-config";
import { useOrders } from "@/modules/om/hooks/use-orders";

export type QualityAction = {
  id: number;
  orderId: string;
  orderNo: string;
  client: string;
  stage: string;
  stepKey: string;
  sourceDate: string;
  problem: string;
  value: string;
  whys: string[];
  rootCause: string;
  solution: string;
  owner: string;
  due: string;
  signedBy: string;
  signedOn: string;
  result: string;
  status: "open" | "closed";
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  // Non-conformance details (QMS)
  reasonCode?: string;
  qtyAffected?: number | null;
  disposition?: string;
  source?: string;
  sourceRef?: string;
  verifiedBy?: string;
  closedOn?: string;
};

export type DcReject = { id: number; orderId: string; orderNo: string; client: string; day: string; qty: number; reason: string; notes: string; createdBy: string };

export type AuditFinding = { id: number; day: string; source: string; orderId: string; orderNo: string; client: string; defect: string; qty: number; notes: string; createdBy: string; severity?: string };

export const ACTIONS_KEY = ["/api/quality/actions"];
export const REJECTS_KEY = ["/api/quality/dc-rejects"];
export const FINDINGS_KEY = ["/api/quality/audit-findings"];

// Defect types an audit report can list. Other needs notes.
export const AUDIT_DEFECTS = [
  "Loose or untrimmed threads",
  "Broken stitch",
  "Skipped stitch",
  "Open seam",
  "Bottom hem",
  "Puckering",
  "Stain or dirt",
  "Shading",
  "Measurement out of spec",
  "Label or swing tag",
  "Pressing or finish",
  "Other (add notes)",
];
export const AUDIT_SOURCES = ["RBA report", "Internal audit", "Customer audit"];

// Reasons offered when a DC rejects an order. Other needs notes.
export const DC_REJECT_REASONS = [
  "Quality defect",
  "Wrong or missing labels or swing tags",
  "Packing or carton issue",
  "Short quantity",
  "Documents or ASN error",
  "Missed booking slot",
  "Other (add notes)",
];

export async function qFetch(method: string, url: string, body?: unknown) {
  const r = await omFetch(url, { method, credentials: "include", headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((d as any).message || "HTTP " + r.status);
  return d;
}

export function useQualityActions() {
  return useQuery<QualityAction[]>({ queryKey: ACTIONS_KEY, queryFn: () => qFetch("GET", "/api/quality/actions"), staleTime: 15_000, retry: false });
}

export function useDcRejects() {
  return useQuery<DcReject[]>({ queryKey: REJECTS_KEY, queryFn: () => qFetch("GET", "/api/quality/dc-rejects"), staleTime: 15_000, retry: false });
}

export function useAuditFindings() {
  return useQuery<AuditFinding[]>({ queryKey: FINDINGS_KEY, queryFn: () => qFetch("GET", "/api/quality/audit-findings"), staleTime: 15_000, retry: false });
}

export type ApprovalDecision = {
  orderId: string;
  orderNo: string;
  client: string;
  style: string;
  stepKey: string;
  stepName: string;
  stage: "Fit" | "PPS";
  passed: boolean;
  outcome: string;
  date: string; // yyyy-MM-dd the decision was recorded
  notes: string;
};

type ActualRow = { orderId: string; stepKey: string; actualDate: string | null };
type StepDetail = { orderId: string; stepKey: string; outcome: string | null; failReason: string | null };

/**
 * Every recorded Fit and PPS approval decision with its date. A decision is a step that asks for an outcome (pass,
 * resubmit or cancel) and has an actual date. Resubmission steps (key~r1, key~r2) are decisions of their own.
 * Resubmit and cancel both count as a fail.
 */
export function useApprovalDecisions(): { decisions: ApprovalDecision[]; ready: boolean } {
  const { data: orders = [] } = useOrders();
  const { data: cfg } = useConfig();
  const { data: actuals } = useQuery<ActualRow[]>({ queryKey: ["/api/critical-path"], queryFn: () => qFetch("GET", "/api/critical-path") });
  const { data: details } = useQuery<{ steps: StepDetail[] }>({ queryKey: ["/api/cp-details"], queryFn: () => qFetch("GET", "/api/cp-details") });
  const ready = !!(cfg && actuals && details);
  const decisions = useMemo(() => {
    if (!cfg || !actuals || !details) return [];
    // key -> step, from the current template and from the older template versions orders may still follow
    const byKey = new Map<string, { stem: string; name: string }>();
    for (const list of [cfg.steps, ...Object.values(cfg.versions || {})]) for (const s of list || []) if (!byKey.has(s.key)) byKey.set(s.key, { stem: s.stem, name: s.name });
    const dateOf = new Map(actuals.filter((a) => a.actualDate).map((a) => [a.orderId + ":" + a.stepKey, a.actualDate as string]));
    const orderOf = new Map((orders as any[]).map((o) => [String(o.id), o]));
    const out: ApprovalDecision[] = [];
    for (const d of details.steps) {
      if (!d.outcome) continue;
      const date = dateOf.get(d.orderId + ":" + d.stepKey);
      const base = byKey.get(d.stepKey.split("~")[0]);
      const o = orderOf.get(d.orderId);
      if (!date || !base || !o) continue;
      const stem = base.stem.trim().toLowerCase();
      if (stem !== "fit" && stem !== "pps") continue;
      const resub = d.stepKey.indexOf("~r");
      out.push({
        orderId: d.orderId,
        orderNo: String(o.orderNo),
        client: String(o.client),
        style: String(o.styleName || ""),
        stepKey: d.stepKey,
        stepName: resub >= 0 ? base.stem + " resubmission " + d.stepKey.slice(resub + 2) : base.name,
        stage: stem === "fit" ? "Fit" : "PPS",
        passed: d.outcome === "pass",
        outcome: d.outcome,
        date,
        notes: d.failReason || "",
      });
    }
    out.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
    return out;
  }, [cfg, actuals, details, orders]);
  return { decisions, ready };
}
