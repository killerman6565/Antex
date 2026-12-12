import { omFetch } from "@/modules/om/lib/omFetch";
import { useEffect, useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient, keepPreviousData } from "@tanstack/react-query";
import { differenceInCalendarDays, format, parseISO } from "date-fns";
import { useOrders, useUpdateOrder } from "@/modules/om/hooks/use-orders";
import { useToast } from "@/hooks/use-toast";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CP_STEPS, toSteps, withProductionDays, withoutRepeatSteps, withResubmissions, buildPlan, predict, latestCuttingStart, type CpActuals, type CpPrediction, type CpStep, type ConfigStep } from "@/modules/om/lib/criticalPath";
import { useConfig, orderConfigSteps, resubmitLead } from "@/modules/om/hooks/use-config";
import { CourierDocs } from "@/modules/om/components/critical-path/CourierDocs";
import { ReadinessCard, useReadiness } from "@/modules/om/components/critical-path/ReadinessCard";
import { DATE_CHANGES_KEY, logDateChange, useDateChanges, type DateCause } from "@/modules/om/hooks/use-date-changes";
import { DateChangeDialog } from "@/modules/om/components/orders/DateChangeDialog";
import { reasonOptions } from "@/modules/om/lib/lateReasons";
import { OrderFormButtons } from "@/modules/om/components/orders/OrderFormButtons";
import { RobotDate } from "@/modules/om/components/critical-path/RobotDate";
import { StoresSuggestion } from "@/modules/om/components/critical-path/StoresSuggestion";
import { OrderQuality } from "@/modules/om/components/qms/OrderQuality";
import { QMS_ENABLED } from "@/lib/features";
import { JobCardResults } from "@/modules/om/components/critical-path/JobCardResults";
import { LateAction } from "@/modules/om/components/critical-path/LateAction";
import { PlanDate } from "@/modules/om/components/critical-path/PlanDate";
import { LateView, type LateRow } from "@/modules/om/components/critical-path/LateView";

type ActualRow = { orderId: string; stepKey: string; actualDate: string | null };
type Outcome = "pass" | "fail" | "resubmit" | "cancel";
type StepDetail = { orderId: string; stepKey: string; skipped: boolean; outcome: Outcome | null; failReason: string | null; lateReason: string | null; lateNotes?: string | null };
type OrderDetail = { orderId: string; sealNotRequired: boolean; productionDays: number | null; durationMode: string; isRepeat?: boolean };
type Details = { steps: StepDetail[]; orders: OrderDetail[] };
type DetailBody = { skipped?: boolean; outcome?: Outcome | null; failReason?: string | null; lateReason?: string | null; lateNotes?: string | null };

const CP_KEY = ["/api/critical-path"];
const DET_KEY = ["/api/cp-details"];

async function cpFetch(url: string, init?: RequestInit) {
  const res = await omFetch(url, { credentials: "include", headers: { "Content-Type": "application/json" }, ...init });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as any).message || "HTTP " + res.status);
  return data;
}

const fmtDate = (s: string | null | undefined) => (s ? format(parseISO(s), "d MMM yyyy") : "-");

function statusLabel(p: CpPrediction): { text: string; cls: string } {
  const n = Math.abs(p.slipDays);
  const d = n + " day" + (n === 1 ? "" : "s");
  switch (p.status) {
    case "no-date": return { text: "No delivery date", cls: "bg-muted text-muted-foreground" };
    case "not-started": return { text: "Not started", cls: "bg-muted text-muted-foreground" };
    case "on-time": return { text: "On time", cls: "bg-green-50 text-green-800" };
    case "ahead": return { text: "On time (" + d + " ahead)", cls: "bg-green-50 text-green-800" };
    case "late": return { text: "Late by " + d, cls: "bg-red-50 text-red-800" };
    case "dispatched-on-time": return { text: "Dispatched on time", cls: "bg-green-50 text-green-800" };
    case "dispatched-late": return { text: "Dispatched " + d + " late", cls: "bg-red-50 text-red-800" };
  }
}

function varianceText(v: number | null) {
  if (v === null) return { text: "", cls: "" };
  if (v > 0) return { text: "+" + v + "d behind", cls: "text-red-700" };
  if (v < 0) return { text: -v + "d ahead", cls: "text-green-700" };
  return { text: "On target", cls: "text-green-700" };
}

// Approval status on the Fit and PPS approval steps. The decision date is the step's actual date.
// Resubmission adds a resubmission step to the critical path; Failed cancels the order.
const OUTCOMES: { v: Outcome; label: string }[] = [
  { v: "pass", label: "Passed" },
  { v: "resubmit", label: "Failed - resubmit" },
  { v: "cancel", label: "Failed - order cancelled" },
];

function ApprovalCell({ detail, hasDate, onSave }: { detail?: StepDetail; hasDate: boolean; onSave: (b: DetailBody) => void }) {
  const saved = detail?.outcome === "fail" ? "resubmit" : detail?.outcome || "";
  const [outcome, setOutcome] = useState<string>(saved);
  const [notes, setNotes] = useState<string>(detail?.failReason || "");
  const needsNotes = outcome === "resubmit" || outcome === "cancel";
  const dirty = outcome !== saved || (needsNotes && notes.trim() !== (detail?.failReason || ""));
  const save = () => {
    if (needsNotes && !notes.trim()) return;
    onSave({ outcome: (outcome || null) as Outcome | null, failReason: needsNotes ? notes.trim() : null });
  };
  if (!hasDate && !saved) return <div className="text-xs text-muted-foreground">Enter the date to record the approval status</div>;
  const tone = saved === "pass" ? "border-green-600 bg-green-50" : saved === "resubmit" ? "border-amber-500 bg-amber-50" : saved === "cancel" ? "border-red-600 bg-red-50" : "border-input bg-background";
  return (
    <div className="space-y-1.5" data-testid="approval-cell">
      <select
        className={"h-8 rounded-md border px-2 text-xs " + tone}
        value={outcome}
        onChange={(e) => {
          const v = e.target.value;
          setOutcome(v);
          if (v === "pass" || v === "") onSave({ outcome: (v || null) as Outcome | null, failReason: null });
        }}
        data-testid="select-approval-status"
      >
        <option value="">Approval status...</option>
        {OUTCOMES.map((o) => (
          <option key={o.v} value={o.v}>{o.label}</option>
        ))}
      </select>
      {needsNotes && (
        <div className="space-y-1">
          <textarea
            className="block w-full max-w-full min-h-[56px] rounded-md border border-input bg-background px-2 py-1 text-xs"
            placeholder={outcome === "cancel" ? "Why did it fail? (required)" : "What must change for the resubmission? (required)"}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            data-testid="input-approval-notes"
          />
          {dirty && (
            <button
              className={"rounded px-2.5 py-1 text-xs font-semibold text-white disabled:opacity-50 " + (outcome === "cancel" ? "bg-red-700" : "bg-amber-600")}
              disabled={!notes.trim()}
              onClick={save}
              data-testid="button-save-approval"
            >
              {outcome === "cancel" ? "Save and cancel the order" : "Save and add resubmission step"}
            </button>
          )}
          {!notes.trim() && <div className="text-xs text-red-700">Notes required</div>}
        </div>
      )}
    </div>
  );
}

export default function CriticalPath({ lateView = false }: { lateView?: boolean }) {
  const { data: orders = [], isLoading } = useOrders();
  const updateOrder = useUpdateOrder();
  const { toast } = useToast();
  const qc = useQueryClient();
  const { data: cfg } = useConfig();
  const [showClosed, setShowClosed] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string>(() => new URLSearchParams(window.location.search).get("order") || "");
  // Only the selected job's date moves are shown, so only those are asked for.
  const { byOrder: dateChanges } = useDateChanges({ orderId: selectedId });
  // Open jobs only until "show closed" is ticked. The open keys are shared with the Dashboard; the keys start with CP_KEY and DET_KEY, so saves refresh both. The old rows stay on screen while the full set loads.
  const { data: actualRows = [] } = useQuery<ActualRow[]>({ queryKey: showClosed ? CP_KEY : [...CP_KEY, "open"], placeholderData: keepPreviousData, queryFn: () => cpFetch("/api/critical-path" + (showClosed ? "" : "?open=1")) });
  const { data: details } = useQuery<Details>({ queryKey: showClosed ? DET_KEY : [...DET_KEY, "open"], placeholderData: keepPreviousData, queryFn: () => cpFetch("/api/cp-details" + (showClosed ? "" : "?open=1")) });
  useEffect(() => {
    const h = (e: Event) => setSelectedId(String((e as CustomEvent).detail || ""));
    window.addEventListener("cp-open-order", h);
    return () => window.removeEventListener("cp-open-order", h);
  }, []);

  const onError = (e: Error) => toast({ title: "Could not save", description: e.message, variant: "destructive" });

  const save = useMutation({
    mutationFn: (v: { orderId: string; stepKey: string; actualDate: string | null }) =>
      cpFetch("/api/critical-path/" + encodeURIComponent(v.orderId) + "/" + encodeURIComponent(v.stepKey), { method: "PUT", body: JSON.stringify({ actualDate: v.actualDate }) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: CP_KEY }),
    onError,
  });
  const saveStep = useMutation({
    mutationFn: (v: { orderId: string; stepKey: string; body: DetailBody }) =>
      cpFetch("/api/cp-details/step/" + encodeURIComponent(v.orderId) + "/" + encodeURIComponent(v.stepKey), { method: "PUT", body: JSON.stringify(v.body) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: DET_KEY }),
    onError,
  });
  const saveOrder = useMutation({
    mutationFn: (v: { orderId: string; body: { sealNotRequired?: boolean; isRepeat?: boolean; productionDays?: number | string | null } }) =>
      cpFetch("/api/cp-details/order/" + encodeURIComponent(v.orderId), { method: "PUT", body: JSON.stringify(v.body) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: DET_KEY }),
    onError,
  });

  const actualsByOrder = useMemo(() => {
    const m: Record<string, CpActuals> = {};
    for (const r of actualRows) (m[r.orderId] ||= {})[r.stepKey] = r.actualDate;
    return m;
  }, [actualRows]);

  const stepDetail = useMemo(() => {
    const m: Record<string, Record<string, StepDetail>> = {};
    for (const d of details?.steps || []) (m[d.orderId] ||= {})[d.stepKey] = d;
    return m;
  }, [details]);
  const orderDetail = useMemo(() => {
    const m: Record<string, OrderDetail> = {};
    for (const d of details?.orders || []) m[d.orderId] = d;
    return m;
  }, [details]);

  const cfgSteps: ConfigStep[] | null = cfg ? cfg.steps : null;
  const stepsFor = (orderId: string): CpStep[] => {
    const sd = stepDetail[orderId] || {};
    const seal = !!orderDetail[orderId]?.sealNotRequired;
    const base = orderConfigSteps(cfg, orderId);
    if (!base) return CP_STEPS.filter((s) => !sd[s.key]?.skipped);
    return toSteps(withResubmissions(withProductionDays(withoutRepeatSteps(base, orderDetail[orderId]?.isRepeat).filter((s) => !sd[s.key]?.skipped && !(seal && s.needsLateReason)), orderDetail[orderId]?.productionDays), (k) => sd[k]?.outcome, (stem) => resubmitLead(cfg, stem)));
  };

  const list = useMemo(() => {
    return (orders as any[])
      .filter((o) => showClosed || (o.status !== "Dispatched" && o.status !== "Cancelled"))
      .map((o) => {
        const id = String(o.id);
        const actuals = actualsByOrder[id] || {};
        const steps = stepsFor(id);
        return { o, id, actuals, steps, pred: predict(o.deliveryDate, actuals, new Date(), steps) };
      })
      .sort((a, b) => String(a.o.deliveryDate || "9999").localeCompare(String(b.o.deliveryDate || "9999")));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orders, actualsByOrder, showClosed, cfg, cfgSteps, stepDetail, orderDetail]);

  const selected = list.find((x) => x.id === selectedId) || null;
  // An order opened from the search (Ctrl-K) may be dispatched or cancelled, which the list hides: show closed orders so it can be found.
  useEffect(() => {
    if (selectedId && !showClosed && !list.some((x) => x.id === selectedId) && (orders as any[]).some((o) => String(o.id) === selectedId)) setShowClosed(true);
  }, [selectedId, showClosed, list, orders]);
  const plan =selected && selected.o.deliveryDate ? buildPlan(selected.o.deliveryDate, selected.actuals, selected.steps) : [];
  const lateCount = list.filter((x) => x.pred.status === "late").length;
  const skippedSteps = selected && cfg ? (orderConfigSteps(cfg, selected.id) || []).filter((s) => stepDetail[selected.id]?.[s.key]?.skipped) : [];
  const od = selected ? orderDetail[selected.id] : undefined;
  const dispQty = selected ? Number(selected.o.dispatchedQuantity) || 0 : 0;
  // Late reasons offered when a step is late: one shared list for every step, set in Control Panel > Late reasons.
  // A saved reason that was later removed from the list stays visible.
  const lossFor = (_key: string, current?: string | null) => reasonOptions(cfg?.settings.lateReasons, current);
  const readyList = useMemo(() => cfg?.settings.readinessItems || [], [cfg]);
  const readyEff = useMemo(() => readyList.filter((i) => !(od?.sealNotRequired && /^seal/i.test(i))), [readyList, od?.sealNotRequired]);
  const rd = useReadiness(selected ? selected.id : "", readyEff);

  if (isLoading) return <div className="p-6 text-sm text-muted-foreground">Loading orders...</div>;

  // The Late orders page: the same data as this page, listed by step instead of by order.
  if (lateView) {
    const today = format(new Date(), "yyyy-MM-dd");
    const rows: LateRow[] = [];
    for (const x of list) {
      if (!x.o.deliveryDate) continue;
      for (const r of buildPlan(x.o.deliveryDate, x.actuals, x.steps)) {
        if (!r.critical) continue;
        const late = r.actualDate ? (r.varianceDays || 0) > 0 : r.targetDate < today;
        if (!late) continue;
        const dd = stepDetail[x.id]?.[r.key];
        rows.push({
          orderId: x.id, orderNo: String(x.o.orderNo || ""), client: String(x.o.client || ""), style: String(x.o.styleName || ""),
          stepKey: r.key, stepName: r.name, stage: String((r as any).stem || "Other"), target: r.targetDate, actual: r.actualDate,
          daysLate: r.actualDate ? (r.varianceDays || 0) : differenceInCalendarDays(parseISO(today), parseISO(r.targetDate)),
          open: !r.actualDate, reason: dd?.lateReason || null, notes: dd?.lateNotes || null,
        });
      }
    }
    return <LateView rows={rows} />;
  }

  const detailFor = (key: string) => (selected ? stepDetail[selected.id]?.[key] : undefined);
  const saveDetail = (key: string, body: DetailBody) => selected && saveStep.mutate({ orderId: selected.id, stepKey: key, body });
  const saveApproval = (key: string, body: DetailBody) => {
    if (!selected) return;
    const id = selected.id;
    const o = selected.o;
    saveStep.mutate({ orderId: id, stepKey: key, body }, {
      onSuccess: () => {
        if (body.outcome !== "cancel" || o.status === "Cancelled") return;
        updateOrder.mutate({ id, data: { status: "Cancelled" } } as any);
        toast({ title: "Order cancelled", description: o.orderNo + " failed approval and is now Cancelled. Tick Include dispatched / cancelled to see it again." });
      },
    });
  };
  // Moves the required delivery date: the reason is logged first (old date, new date, why, who, when), then the order is
  // updated. If the log cannot be written the reason goes into the order comments so it is not lost.
  const moveDeliveryDate = async (reason: string, notes: string, newDate: string, cause: DateCause) => {
    if (!selected) return;
    const o = selected.o;
    const before = String(o.deliveryDate || "");
    setMoveOpen(false);
    let data: any = { deliveryDate: newDate, noDeliveryDate: false };
    try {
      await logDateChange({ orderId: String(o.id), oldDate: before, newDate, reason, notes, cause });
      qc.invalidateQueries({ queryKey: DATE_CHANGES_KEY });
    } catch (e: any) {
      const line = "Delivery date moved " + (before || "none") + " to " + newDate + " (" + (cause === "internal" ? "our delay" : "customer") + "): " + reason + (notes ? " (" + notes + ")" : "");
      data = { ...data, comments: o.comments ? o.comments + "\n" + line : line };
      toast({ title: "Date change saved in the comments", description: "The change log could not be reached (" + e.message + "), so the reason was added to the order comments.", variant: "destructive" });
    }
    updateOrder.mutate({ id: o.id, data } as any);
  };
  // Repeat style: leaves the steps marked "left off repeat styles" (pattern, fit and the final pattern amendments) off this
  // critical path, and switches the seal off with it. Dates already entered on those steps are kept, only hidden.
  const toggleRepeat = () => {
    if (!selected) return;
    const next = !od?.isRepeat;
    if (next) {
      const base = orderConfigSteps(cfg, selected.id) || [];
      const left = base.filter((s) => !withoutRepeatSteps(base, true).includes(s));
      const dated = left.filter((s) => selected.actuals[s.key]).length;
      const msg =
        "Mark " + selected.o.orderNo + " as a repeat style?\n\n" +
        "These steps are left off its critical path: " + left.map((s) => s.name).join(", ") + ".\n" +
        "The seal is not required." +
        (dated ? "\n\n" + dated + " of those steps already have a date entered. The dates are kept but no longer counted." : "");
      if (!window.confirm(msg)) return;
    }
    saveOrder.mutate({ orderId: selected.id, body: { isRepeat: next } });
  };
  const dateInput = (key: string, value: string | null, disabled = false, title?: string) => (
    <input
      type="date"
      className="rounded-md border border-input bg-background px-2 py-1 text-sm disabled:opacity-50"
      value={value || ""}
      disabled={disabled}
      title={title}
      onChange={(e) => selected && save.mutate({ orderId: selected.id, stepKey: key, actualDate: e.target.value || null })}
      data-testid={"input-cp-actual-" + key}
    />
  );

  return (
    <div className="space-y-6">
      {selected && (
        <DateChangeDialog
          open={moveOpen}
          allowDateEdit
          orderNo={selected.o.orderNo}
          oldDate={String(selected.o.deliveryDate || "")}
          newDate={String(selected.o.deliveryDate || "")}
          onCancel={() => setMoveOpen(false)}
          onConfirm={moveDeliveryDate}
        />
      )}
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Critical Path</h1>
        <p className="text-muted-foreground text-sm mt-1">
          Target dates are calculated backwards from each order's required delivery date. Enter actual dates to predict whether the order will dispatch on time.
        </p>
      </div>

      <Card>
        <CardContent className="pt-6 space-y-4">
          <div className="flex flex-wrap items-end gap-4">
            <label className="flex-1 min-w-[260px] text-sm font-medium">
              Order
              <select
                className="mt-1 block w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                value={selectedId}
                onChange={(e) => setSelectedId(e.target.value)}
                data-testid="select-cp-order"
              >
                <option value="">Select an order...</option>
                {list.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.o.orderNo} | {x.o.client} | {x.o.styleName} | due {fmtDate(x.o.deliveryDate)}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-2 text-sm pb-2">
              <input type="checkbox" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} />
              Include dispatched / cancelled
            </label>
          </div>

          {selected && (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-xs text-muted-foreground">Forms for this order:</span>
              <OrderFormButtons order={selected.o as any} />
              <JobCardResults orderId={selected.id} orderNo={String(selected.o.orderNo)} />
            </div>
          )}

          {selected && (
            <div className="grid gap-4 md:grid-cols-5 text-sm">
              <div><div className="text-muted-foreground text-xs">Client</div><div className="font-semibold">{selected.o.client}</div></div>
              <div><div className="text-muted-foreground text-xs">Required delivery</div><div className="font-semibold">{fmtDate(selected.o.deliveryDate)}</div></div>
              <div><div className="text-muted-foreground text-xs">Predicted dispatch</div><div className="font-semibold">{fmtDate(selected.pred.predictedDispatch)}</div></div>
              <div>
                <div className="text-muted-foreground text-xs">Prediction</div>
                <span className={"inline-block mt-0.5 rounded px-2 py-0.5 text-xs font-semibold " + statusLabel(selected.pred).cls}>{statusLabel(selected.pred).text}</span>
              </div>
              <div className="space-y-1.5" data-testid="order-status-blocks">
                {readyEff.length > 0 && (() => {
                  const notReady = readyEff.filter((i) => rd.map.get(i) === "not_ready").length;
                  const text = rd.ready ? "Production Ready" : notReady > 0 ? "Not Ready" : "Not Production Ready";
                  const cls = rd.ready ? "bg-green-600 border-green-600" : "bg-red-700 border-red-700 animate-pulse alert-pulse";
                  const tip = rd.ready
                    ? "All readiness checks are Ready or Not required"
                    : rd.open.length + " of " + readyEff.length + " readiness checks open" + (notReady > 0 ? ", " + notReady + " marked Not ready" : "");
                  return (
                    <div className={"rounded-md border px-2.5 py-1 text-center text-xs font-semibold text-white " + cls} title={tip} data-testid="block-production-ready">
                      {text}
                    </div>
                  );
                })()}
                {(() => {
                  if (od?.sealNotRequired) {
                    return <div className="rounded-md border border-slate-300 bg-slate-100 px-2.5 py-1 text-center text-xs font-semibold text-slate-600" data-testid="block-seal">Seal not required</div>;
                  }
                  const seal = plan.find((r) => r.key === "s15") || plan.find((r) => r.needsLateReason) || plan.find((r) => /seal/i.test(r.name));
                  if (!seal) return null;
                  const got = !!seal.actualDate;
                  return (
                    <div
                      className={"rounded-md border px-2.5 py-1 text-center text-xs font-semibold text-white " + (got ? "bg-green-600 border-green-600" : "bg-red-700 border-red-700")}
                      title={got ? seal.name + " recorded on " + fmtDate(seal.actualDate) : "Waiting for the seal sample (" + seal.name + ")"}
                      data-testid="block-seal"
                    >
                      {got ? "Seal received" : "No Seal"}
                    </div>
                  );
                })()}
                {selected.o.status !== "Dispatched" && selected.o.status !== "Cancelled" && (
                  <button
                    type="button"
                    className="w-full rounded-md border border-input bg-background px-2.5 py-1 text-center text-xs font-semibold hover:bg-muted"
                    onClick={() => setMoveOpen(true)}
                    data-testid="button-change-delivery-date"
                  >
                    Change delivery date
                  </button>
                )}
                {selected.o.status !== "Dispatched" && selected.o.status !== "Cancelled" && (
                  <button
                    type="button"
                    className={"w-full rounded-md border px-2.5 py-1 text-center text-xs font-semibold " + (od?.isRepeat ? "border-green-600 bg-green-50 text-green-800 hover:bg-green-100" : "border-input bg-background hover:bg-muted")}
                    onClick={toggleRepeat}
                    disabled={saveOrder.isPending}
                    title={od?.isRepeat ? "Click to put the pattern and fit steps back" : "A repeat style leaves the pattern and fit steps off the critical path and does not need a seal"}
                    data-testid="button-repeat-style"
                  >
                    {od?.isRepeat ? "Repeat style: on" : "Repeat style"}
                  </button>
                )}
              </div>
            </div>
          )}

          {selected && (dateChanges.get(selected.id) || []).length > 0 && (
            <details className="rounded border border-amber-200 bg-amber-50 px-3 py-2 text-sm" data-testid="date-change-history">
              <summary className="cursor-pointer font-medium text-amber-900">
                Delivery date moved {(dateChanges.get(selected.id) || []).length} {(dateChanges.get(selected.id) || []).length === 1 ? "time" : "times"}
              </summary>
              <ul className="mt-2 space-y-1 text-xs text-amber-950">
                {(dateChanges.get(selected.id) || []).map((c) => (
                  <li key={c.id}>
                    <span className="font-semibold">{fmtDate(c.oldDate || null)} to {fmtDate(c.newDate || null)}</span>, {c.reason}
                    {c.notes ? " (" + c.notes + ")" : ""}. {c.internal ? "Our delay, OTIF keeps the original date. " : "Customer move, OTIF uses the new date. "}{c.by ? c.by + ", " : ""}{c.at.slice(0, 10)}
                  </li>
                ))}
              </ul>
            </details>
          )}

          {selected && (
            <div className="grid gap-4 md:grid-cols-2 border-t pt-4 text-sm">
              <div className="space-y-2">
                <div className="text-xs text-muted-foreground">Sales status</div>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={!!od?.sealNotRequired}
                    onChange={(e) => saveOrder.mutate({ orderId: selected.id, body: { sealNotRequired: e.target.checked } })}
                  />
                  Seal not required (the seal step is not counted as outstanding)
                </label>
                {od?.isRepeat && <div className="text-xs text-muted-foreground">Repeat style: the pattern and fit steps are left off this critical path and the seal is not required.</div>}
              </div>
              <div className="space-y-2">
                <div className="text-xs text-muted-foreground">Expected production duration</div>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="flex items-center gap-2">
                    <input type="radio" checked readOnly />
                    Manual input
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={365}
                    className="h-8 w-24 rounded-md border border-input bg-background px-2 text-sm font-mono"
                    defaultValue={od?.productionDays ?? ""}
                    key={selected.id + ":" + (od?.productionDays ?? "")}
                    onBlur={(e) => saveOrder.mutate({ orderId: selected.id, body: { productionDays: e.target.value } })}
                    placeholder="days"
                  />
                  <span className="text-xs text-muted-foreground">days</span>
                </div>
                <label className="flex items-center gap-2 text-muted-foreground">
                  <input type="radio" disabled />
                  SMV production database <span className="rounded bg-muted px-1.5 py-0.5 text-[11px] font-semibold ">TBC, future activation</span>
                </label>
                {(() => {
                  const ls = latestCuttingStart(plan, od?.productionDays);
                  if (!ls) return od?.productionDays != null ? <div className="text-xs text-muted-foreground">A delivery date and quantity-based steps are needed to work out the latest cutting start.</div> : null;
                  if (ls.cuttingActual) {
                    const diff = differenceInCalendarDays(parseISO(ls.cuttingActual), parseISO(ls.date));
                    return <div className={"text-xs " + (diff > 0 ? "text-red-700" : "text-green-700")}>{diff > 0 ? "Cutting started " + diff + " days after the latest start of " + fmtDate(ls.date) : "Cutting started in time (latest start " + fmtDate(ls.date) + ")"}</div>;
                  }
                  const late = differenceInCalendarDays(new Date(), parseISO(ls.date));
                  return late > 0
                    ? <div className="text-xs font-medium text-red-700">Latest cutting start was {fmtDate(ls.date)}, {late} days ago. Delivery is at risk.</div>
                    : <div className="text-xs text-muted-foreground">Latest cutting start: <span className="font-semibold text-foreground">{fmtDate(ls.date)}</span> (in {-late} days)</div>;
                })()}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {QMS_ENABLED && selected && <OrderQuality order={{ id: String(selected.id), orderNo: String(selected.o.orderNo), client: String(selected.o.client || ""), styleName: String(selected.o.styleName || ""), orderedQuantity: Number(selected.o.orderedQuantity) || 0 }} />}
      {selected && cfg && <ReadinessCard orderId={selected.id} orderNo={String(selected.o.orderNo)} items={readyEff} sealOff={!!od?.sealNotRequired} />}

      {selected && !selected.o.deliveryDate && (
        <Card><CardContent className="py-8 text-center text-sm text-muted-foreground">This order has no required delivery date, so target dates cannot be calculated.</CardContent></Card>
      )}

      {selected && plan.length > 0 && (
        <Card>
          <CardHeader><CardTitle className="font-display">Critical path: {selected.o.orderNo}</CardTitle></CardHeader>
          <CardContent>
            <table className="w-full table-fixed text-sm">
              <colgroup>
                <col style={{ width: "4%" }} /><col style={{ width: "9%" }} /><col style={{ width: "24%" }} />
                <col style={{ width: "7%" }} /><col style={{ width: "11%" }} /><col style={{ width: "35%" }} /><col style={{ width: "10%" }} />
              </colgroup>
              <thead>
                <tr className="text-left text-xs text-muted-foreground border-b">
                  <th className="py-2 pr-3">#</th><th className="py-2 pr-3">Stage</th><th className="py-2 pr-3">Step</th>
                  <th className="py-2 pr-3 text-right">Lead (days)</th><th className="py-2 pr-3">Target date</th>
                  <th className="py-2 pr-3">Actual date</th><th className="py-2 pr-3">Variance</th>
                </tr>
              </thead>
              <tbody>
                {plan.map((r) => {
                  const v = varianceText(r.varianceDays);
                  const isNext = selected.pred.nextStep === r.no;
                  const d = detailFor(r.key);
                  const needReason = !!r.actualDate && (r.varianceDays || 0) > 0;
                  const blockedDispatch = !!r.isDispatch && dispQty <= 0;
                  const blockedReady = !!r.needsReadiness && !rd.ready && !rd.override;
                  return (
                    <>
                      <tr key={r.key} className={"border-b last:border-0 " + (isNext ? "bg-amber-50" : "")}>
                        <td className="py-2 pr-3 text-muted-foreground align-top">{r.no}</td>
                        <td className="py-2 pr-3 align-top">{r.stem}</td>
                        <td className="py-2 pr-3 align-top">
                          {r.name}
                          {/^cutting$/i.test(String(r.name).trim()) && <OrderFormButtons order={selected.o as any} className="mt-1" />}
                          {/^cutting$/i.test(String(r.name).trim()) && <StoresSuggestion orderNo={String(selected.o.orderNo)} kind="cut" current={r.actualDate} onUse={(d) => save.mutate({ orderId: selected.id, stepKey: r.key, actualDate: d })} />}
                          {/^packing$/i.test(String(r.name).trim()) && <JobCardResults orderId={selected.id} orderNo={String(selected.o.orderNo)} className="mt-1" />}
                          {!r.critical && <span className="ml-2 text-xs text-muted-foreground">(parallel, {r.daysBeforeDispatch} days before dispatch)</span>}
                          {r.usesProductionDays
                            ? <span className="ml-2 text-xs text-amber-700">{od?.productionDays != null ? "(" + od.productionDays + " production days after the step before)" : "(enter the expected production days above)"}</span>
                            : r.qtyDependent && <span className="ml-2 text-xs text-amber-700">(quantity-based lead time to follow)</span>}
                          {r.canSkip && (
                            <button
                              className="ml-2 rounded border px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-muted"
                              onClick={() => saveDetail(r.key, { skipped: true })}
                            >
                              Skip
                            </button>
                          )}
                        </td>
                        <td className="py-2 pr-3 text-right align-top">{r.daysBeforeDispatch !== undefined ? "-" : r.leadDays}</td>
                        <td className="py-2 pr-3 whitespace-nowrap align-top">{fmtDate(r.targetDate)}</td>
                        <td className="py-2 pr-3 space-y-1.5">
                          {r.isDispatch && (
                            <label className="flex items-center gap-2 text-xs text-muted-foreground">
                              Dispatched qty
                              <input
                                type="number"
                                min={0}
                                className="h-8 w-28 rounded-md border border-input bg-background px-2 text-sm font-mono"
                                defaultValue={dispQty || ""}
                                key={selected.id + ":q:" + dispQty}
                                onBlur={(e) => {
                                  const n = Math.max(0, Math.round(Number(e.target.value) || 0));
                                  if (n !== dispQty) updateOrder.mutate({ id: selected.id, data: { dispatchedQuantity: n } } as any);
                                }}
                              />
                            </label>
                          )}
                          {dateInput(r.key, r.actualDate, blockedDispatch || (blockedReady && !r.actualDate), blockedDispatch ? "Enter the dispatched quantity first" : blockedReady ? "Complete the readiness check first" : undefined)}
                          {/sewing\s*start/i.test(String(r.name)) && <RobotDate orderId={selected.id} qty={Number(selected.o.orderedQuantity) || 0} kind="start" current={r.actualDate} onUse={(d) => save.mutate({ orderId: selected.id, stepKey: r.key, actualDate: d })} />}
                          {/sewing\s*end/i.test(String(r.name)) && <RobotDate orderId={selected.id} qty={Number(selected.o.orderedQuantity) || 0} kind="end" current={r.actualDate} onUse={(d) => save.mutate({ orderId: selected.id, stepKey: r.key, actualDate: d })} />}
                          {/sewing\s*start/i.test(String(r.name)) && <PlanDate orderId={selected.id} kind="start" target={r.targetDate} actual={r.actualDate} />}
                          {/sewing\s*end/i.test(String(r.name)) && <PlanDate orderId={selected.id} kind="end" target={r.targetDate} actual={r.actualDate} />}
                          {blockedReady && !r.actualDate && <div className="text-xs text-red-700">Readiness check incomplete ({rd.open.length} open). Complete it or record an override.</div>}
                          {blockedDispatch && <div className="text-xs text-red-700">Enter the dispatched quantity first</div>}
                          {r.needsOutcome && <ApprovalCell key={r.key + ":" + (d?.outcome || "") + (d?.failReason || "")} detail={d} hasDate={!!r.actualDate} onSave={(b) => saveApproval(r.key, b)} />}
                          {(r.needsOutcome || r.key === "labdip" || /lab ?dip/i.test(r.name)) && <CourierDocs orderId={selected.id} stepKey={r.key} />}
                          {needReason && (
                            <div className="space-y-1" data-testid={"loss-reason-" + r.key}>
                              <div className="flex flex-wrap items-center gap-2">
                                <select
                                  className={"h-8 rounded-md border bg-background px-2 text-xs " + (d?.lateReason ? "border-input" : "border-red-400")}
                                  value={d?.lateReason || ""}
                                  onChange={(e) => saveDetail(r.key, { lateReason: e.target.value || null })}
                                  data-testid={"select-loss-reason-" + r.key}
                                >
                                  <option value="">Late reason...</option>
                                  {lossFor(r.key, d?.lateReason).map((x) => (
                                    <option key={x} value={x}>{x}</option>
                                  ))}
                                </select>
                                {!d?.lateReason && <span className="text-xs text-red-700">Reason required</span>}
                              </div>
                              <input
                                className="h-8 w-full max-w-full rounded-md border border-input bg-background px-2 text-xs"
                                placeholder={/^other/i.test(d?.lateReason || "") ? "Notes (required for Other)" : "Notes (optional)"}
                                defaultValue={d?.lateNotes || ""}
                                key={r.key + ":notes:" + (d?.lateNotes || "")}
                                onBlur={(e) => { if (e.target.value.trim() !== (d?.lateNotes || "")) saveDetail(r.key, { lateNotes: e.target.value }); }}
                                data-testid={"input-loss-notes-" + r.key}
                              />
                              {/^other/i.test(d?.lateReason || "") && !d?.lateNotes && <div className="text-xs text-red-700">Notes required for Other</div>}
                              {d?.lateReason && (
                                <LateAction t={{ orderId: selected.id, orderNo: String(selected.o.orderNo || ""), client: String(selected.o.client || ""), stepKey: r.key, stage: String((r as any).stem || "Other"), targetDate: r.targetDate, reason: d.lateReason, notes: d.lateNotes }} />
                              )}
                            </div>
                          )}
                        </td>
                        <td className={"py-2 pr-3 font-medium align-top " + v.cls}>{v.text}</td>
                      </tr>
                    </>
                  );
                })}
              </tbody>
              <tfoot>
                {(() => {
                  const p = selected.pred;
                  const late = p.slipDays > 0;
                  const none = p.status === "not-started";
                  const n = Math.abs(p.slipDays);
                  const d = n + " day" + (n === 1 ? "" : "s");
                  const total = p.slipDays > 0 ? "+" + p.slipDays + " days" : p.slipDays + " days";
                  const msg = p.status === "dispatched-late" ? "Order dispatched " + d + " late"
                    : p.status === "dispatched-on-time" ? "Order dispatched on time"
                    : none ? "No actual dates entered yet"
                    : late ? "Order predicted LATE by " + d + " (dispatch " + fmtDate(p.predictedDispatch) + ")"
                    : "Order predicted ON TIME (dispatch " + fmtDate(p.predictedDispatch) + ")";
                  const tone = none ? "text-muted-foreground" : late ? "text-red-700" : "text-green-700";
                  return (
                    <>
                      <tr className={"border-t-2 " + (none ? "bg-muted/40" : late ? "bg-red-50" : "bg-green-50")} data-testid="cp-total-row">
                        <td colSpan={5} className={"py-3 px-3 text-base font-semibold " + tone}>{msg}</td>
                        <td className="py-3 pr-3 text-right text-xs font-semibold  text-muted-foreground">Total variance</td>
                        <td className={"py-3 pr-3 whitespace-nowrap text-base font-semibold " + tone}>{total}</td>
                      </tr>
                      <tr>
                        <td colSpan={7} className="pt-2 text-xs text-muted-foreground">
                          Total variance = days behind (+) or ahead (-) on the latest step with an actual date entered. Steps without an actual date are not counted. Skipped steps and the seal step on orders marked "seal not required" are left out.
                        </td>
                      </tr>
                    </>
                  );
                })()}
              </tfoot>
            </table>
            {skippedSteps.length > 0 && (
              <div className="mt-4 text-sm">
                <span className="text-muted-foreground">Skipped for this order: </span>
                {skippedSteps.map((s) => (
                  <span key={s.key} className="mr-3">
                    {s.name}{" "}
                    <button className="rounded border px-1.5 py-0.5 text-[11px] hover:bg-muted" onClick={() => saveDetail(s.key, { skipped: false })}>Restore</button>
                  </span>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="font-display">All orders: predicted delivery</CardTitle>
          <p className="text-xs text-muted-foreground">{list.length} orders shown, {lateCount} predicted late. Click a row to open its critical path.</p>
        </CardHeader>
        <CardContent>
          <table className="w-full table-fixed text-sm">
            <colgroup>
              <col style={{ width: "11%" }} /><col style={{ width: "16%" }} /><col style={{ width: "17%" }} /><col style={{ width: "12%" }} />
              <col style={{ width: "18%" }} /><col style={{ width: "12%" }} /><col style={{ width: "14%" }} />
            </colgroup>
            <thead>
              <tr className="text-left text-xs text-muted-foreground border-b">
                <th className="py-2 pr-3">Order</th><th className="py-2 pr-3">Client</th><th className="py-2 pr-3">Style</th>
                <th className="py-2 pr-3">Required delivery</th><th className="py-2 pr-3">Last completed step</th>
                <th className="py-2 pr-3">Predicted dispatch</th><th className="py-2 pr-3">Prediction</th>
              </tr>
            </thead>
            <tbody>
              {list.map((x) => {
                const s = statusLabel(x.pred);
                const last = x.steps.find((st) => st.no === x.pred.lastCompletedStep);
                return (
                  <tr key={x.id} onClick={() => setSelectedId(x.id)} className="border-b last:border-0 cursor-pointer hover:bg-muted/50">
                    <td className="py-2 pr-3 font-medium">{x.o.orderNo}</td>
                    <td className="py-2 pr-3">{x.o.client}</td>
                    <td className="py-2 pr-3">{x.o.styleName}</td>
                    <td className="py-2 pr-3 whitespace-nowrap">{fmtDate(x.o.deliveryDate)}</td>
                    <td className="py-2 pr-3">{last ? last.no + ". " + last.name : "-"}</td>
                    <td className="py-2 pr-3 whitespace-nowrap">{fmtDate(x.pred.predictedDispatch)}</td>
                    <td className="py-2 pr-3"><span className={"rounded px-2 py-0.5 text-xs font-semibold " + s.cls}>{s.text}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}
