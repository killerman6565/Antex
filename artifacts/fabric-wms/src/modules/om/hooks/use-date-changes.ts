import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { omFetch } from "@/modules/om/lib/omFetch";

export type DateChange = { id: number; orderId: string; oldDate: string; newDate: string; reason: string; notes: string; by: string; at: string; internal?: boolean };

/** Who caused a delivery date move. A customer move counts for OTIF (the new date applies); our own delay does not (the original date stays). */
export type DateCause = "customer" | "internal";

// Reasons that are normally our own doing. They pre-select "Us" in the dialog; the user can still change it.
export const INTERNAL_DATE_REASONS = [
  "Our material or trims were late",
  "Swing tags, labels or packaging issue",
  "Our capacity or production delay",
];

export const DATE_CHANGES_KEY = ["/api/order-date-changes"];

// Reasons offered when a delivery date is moved. Customer-driven moves are kept apart from our own slips.
export const DATE_CHANGE_REASONS = [
  "Customer moved the date out",
  "Customer brought the date forward",
  "Customer changed quantity or style",
  "Our material or trims were late",
  "Swing tags, labels or packaging issue",
  "Our capacity or production delay",
  "Approval (fit or PPS) delay",
  "Other (add notes)",
];

export async function logDateChange(body: { orderId: string; oldDate: string; newDate: string; reason: string; notes: string; cause: DateCause }): Promise<void> {
  const r = await omFetch("/api/order-date-changes", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) {
    const d = await r.json().catch(() => ({}));
    throw new Error((d as any).message || "HTTP " + r.status);
  }
}

/** Every date change by default. Pass { orderId } to load only that order's changes (nothing is loaded while the id is empty). */
export function useDateChanges(only?: { orderId: string }) {
  const oneId = only ? String(only.orderId || "") : "";
  const q = useQuery<DateChange[]>({
    queryKey: only ? [...DATE_CHANGES_KEY, oneId] : DATE_CHANGES_KEY,
    enabled: !only || !!oneId,
    queryFn: async () => {
      const r = await omFetch("/api/order-date-changes" + (only ? "?orderIds=" + encodeURIComponent(oneId) : ""), { credentials: "include" });
      if (!r.ok) throw new Error("Could not load date changes");
      return r.json();
    },
    staleTime: 30_000,
    retry: false,
  });
  const byOrder = useMemo(() => {
    const m = new Map<string, DateChange[]>();
    for (const c of q.data || []) {
      const k = String(c.orderId);
      m.set(k, (m.get(k) || []).concat(c));
    }
    return m;
  }, [q.data]);
  return { byOrder, isLoading: q.isLoading };
}
