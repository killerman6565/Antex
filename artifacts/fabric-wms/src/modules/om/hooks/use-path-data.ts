import { omFetch } from "@/modules/om/lib/omFetch";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { differenceInCalendarDays, format, parseISO } from "date-fns";
import { useOrders } from "@/modules/om/hooks/use-orders";
import { useConfig, orderConfigSteps, resubmitLead } from "@/modules/om/hooks/use-config";
import { CP_STEPS, toSteps, withProductionDays, withoutRepeatSteps, withResubmissions, buildPlan, predict, latestCuttingStart, type CpActuals, type CpPrediction, type CpStep } from "@/modules/om/lib/criticalPath";

type ActualRow = { orderId: string; stepKey: string; actualDate: string | null };
type Details = { steps: { orderId: string; stepKey: string; skipped: boolean; outcome?: string | null }[]; orders: { orderId: string; sealNotRequired: boolean; productionDays: number | null; isRepeat?: boolean }[] };

async function getJson(url: string) {
  const r = await omFetch(url, { credentials: "include" });
  if (!r.ok) throw new Error("HTTP " + r.status);
  return r.json();
}

export type PathItem = { o: any; id: string; steps: CpStep[]; actuals: CpActuals; pred: CpPrediction; productionDays: number | null };

/** Every order with its own critical path steps (skips and seal-not-required applied) and prediction. */
export function usePathItems(): PathItem[] {
  const { data: orders = [] } = useOrders();
  const { data: cfg } = useConfig();
  // Only open jobs are used here (Dashboard and the overdue list skip dispatched and cancelled ones), so only their rows are asked for. Same keys as the Critical Path board uses when it hides closed jobs.
  const { data: actualRows = [] } = useQuery<ActualRow[]>({ queryKey: ["/api/critical-path", "open"], queryFn: () => getJson("/api/critical-path?open=1") });
  const { data: details } = useQuery<Details>({ queryKey: ["/api/cp-details", "open"], queryFn: () => getJson("/api/cp-details?open=1") });

  return useMemo(() => {
    const actualsBy: Record<string, CpActuals> = {};
    for (const r of actualRows) (actualsBy[r.orderId] ||= {})[r.stepKey] = r.actualDate;
    const skipped = new Set((details?.steps || []).filter((d) => d.skipped).map((d) => d.orderId + ":" + d.stepKey));
    const daysBy = new Map((details?.orders || []).map((d) => [d.orderId, d.productionDays]));
    const sealOff = new Set((details?.orders || []).filter((d) => d.sealNotRequired).map((d) => d.orderId));
    const repeat = new Set((details?.orders || []).filter((d) => d.isRepeat).map((d) => d.orderId));
    const outcomeBy = new Map((details?.steps || []).map((d) => [d.orderId + ":" + d.stepKey, d.outcome]));
    return (orders as any[]).map((o) => {
      const id = String(o.id);
      const steps = cfg
        ? toSteps(withResubmissions(withProductionDays(withoutRepeatSteps(orderConfigSteps(cfg, id) || cfg.steps, repeat.has(id)).filter((s) => !skipped.has(id + ":" + s.key) && !(sealOff.has(id) && s.needsLateReason)), daysBy.get(id)), (k) => outcomeBy.get(id + ":" + k), (stem) => resubmitLead(cfg, stem)))
        : CP_STEPS.filter((s) => !skipped.has(id + ":" + s.key));
      const actuals = actualsBy[id] || {};
      return { o, id, steps, actuals, pred: predict(o.deliveryDate, actuals, new Date(), steps), productionDays: daysBy.get(id) ?? null };
    });
  }, [orders, cfg, actualRows, details]);
}

export type OverdueStep = { id: string; orderNo: string; client: string; stepName: string; targetDate: string; daysOverdue: number };

/** An order is flagged when its next outstanding critical step has a target date before today. */
export function useOverdue(): { overdue: OverdueStep[] } {
  const items = usePathItems();
  return useMemo(() => {
    const today = format(new Date(), "yyyy-MM-dd");
    const out: OverdueStep[] = [];
    for (const x of items) {
      if (!x.o.deliveryDate || x.o.status === "Dispatched" || x.o.status === "Cancelled") continue;
      if (x.productionDays !== null) {
        const ls = latestCuttingStart(buildPlan(x.o.deliveryDate, x.actuals, x.steps), x.productionDays);
        if (ls && !ls.cuttingActual && ls.date < today) {
          out.push({ id: x.id, orderNo: x.o.orderNo, client: x.o.client, stepName: "Latest start for " + ls.stepName.toLowerCase() + " has passed", targetDate: ls.date, daysOverdue: differenceInCalendarDays(parseISO(today), parseISO(ls.date)) });
        }
      }
      if (x.pred.nextStep == null) continue;
      const row = buildPlan(x.o.deliveryDate, x.actuals, x.steps).find((r) => r.no === x.pred.nextStep);
      if (!row || row.targetDate >= today) continue;
      out.push({
        id: x.id, orderNo: x.o.orderNo, client: x.o.client, stepName: row.name, targetDate: row.targetDate,
        daysOverdue: differenceInCalendarDays(parseISO(today), parseISO(row.targetDate)),
      });
    }
    out.sort((a, b) => b.daysOverdue - a.daysOverdue);
    return { overdue: out };
  }, [items]);
}

/** Orders with a required delivery date from today to seven days ahead, split by tracking status. */
export function useNextSeven() {
  const items = usePathItems();
  return useMemo(() => {
    const from = format(new Date(), "yyyy-MM-dd");
    const to = format(new Date(Date.now() + 7 * 86400000), "yyyy-MM-dd");
    let onTime = 0, late = 0, delivered = 0;
    for (const x of items) {
      const d = x.o.deliveryDate;
      if (!d || d < from || d > to || x.o.status === "Cancelled") continue;
      if (x.o.status === "Dispatched") delivered++;
      else if (x.pred.status === "late") late++;
      else onTime++;
    }
    return { onTime, late, delivered, total: onTime + late + delivered };
  }, [items]);
}
