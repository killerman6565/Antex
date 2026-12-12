import { useMemo, useState } from "react";
import { useLocation } from "wouter";
import { addDays, format, parseISO, startOfWeek, subMonths } from "date-fns";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { useOrders } from "@/modules/om/hooks/use-orders";
import { useAuth } from "@/modules/om/contexts/AuthContext";
import { useReasonCodes } from "@/modules/om/components/qms/qmsApi";
import {
  ACTIONS_KEY, AUDIT_DEFECTS, AUDIT_SOURCES, DC_REJECT_REASONS, FINDINGS_KEY, REJECTS_KEY, qFetch, useApprovalDecisions, useAuditFindings, useDcRejects, useQualityActions,
  type ApprovalDecision, type DcReject, type QualityAction,
} from "@/modules/om/hooks/use-quality";

const iso = (d: Date) => format(d, "yyyy-MM-dd");
const fmt = (s: string) => (s ? format(parseISO(s), "d MMM yyyy") : "-");
const lastFullWeek = () => iso(addDays(startOfWeek(new Date(), { weekStartsOn: 1 }), -7));
const rate = (pass: number, n: number) => (n ? Math.round((pass / n) * 100) : null);
const pctText = (v: number | null) => (v === null ? "-" : v + "%");
const tone = (v: number | null) => (v === null ? "text-muted-foreground" : v >= 90 ? "text-green-700" : v >= 75 ? "text-amber-700" : "text-red-700");
const field = "mt-1 block w-full rounded-md border border-input bg-background px-3 py-2 text-sm";

function Kpi({ title, value, sub, cls }: { title: string; value: string; sub: string; cls?: string }) {
  return (
    <div className="rounded-lg border bg-card p-3">
      <div className="text-xs font-medium text-muted-foreground">{title}</div>
      <div className={"mt-1 text-3xl font-semibold " + (cls || "")}>{value}</div>
      <div className="mt-0.5 text-xs text-muted-foreground">{sub}</div>
    </div>
  );
}

export default function QualityMeeting() {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const { data: orders = [] } = useOrders();
  const { decisions, ready } = useApprovalDecisions();
  const { data: actions = [] } = useQualityActions();
  const { data: rejects = [] } = useDcRejects();
  const [, setLocation] = useLocation();
  const qc = useQueryClient();
  const { toast } = useToast();
  const [weekStart, setWeekStart] = useState(lastFullWeek());

  const weekEnd = iso(addDays(parseISO(weekStart), 6));
  const inWeek = (d: string) => d >= weekStart && d <= weekEnd;
  const shift = (days: number) => setWeekStart(iso(addDays(parseISO(weekStart), days)));

  // ── Month figures ─────────────────────────────────────────────────────────
  const months = useMemo(() => Array.from({ length: 6 }, (_v, i) => subMonths(new Date(), i)).map((d) => ({ key: format(d, "yyyy-MM"), label: format(d, "MMM yyyy") })), []);
  const stage = (st: "Fit" | "PPS", month: string) => {
    const l = decisions.filter((d) => d.stage === st && d.date.slice(0, 7) === month);
    return { n: l.length, pass: l.filter((d) => d.passed).length };
  };
  const dispatchedUnits = (month: string) =>
    (orders as any[]).filter((o) => o.status === "Dispatched" && o.dispatchedDate && String(o.dispatchedDate).slice(0, 7) === month).reduce((s, o) => s + (Number(o.dispatchedQuantity) || 0), 0);
  const rejectedUnits = (month: string) => rejects.filter((r) => r.day.slice(0, 7) === month).reduce((s, r) => s + r.qty, 0);
  const dcRate = (month: string) => {
    const d = dispatchedUnits(month);
    return d ? Math.round((rejectedUnits(month) / d) * 1000) / 10 : null;
  };
  const thisM = months[0].key;
  const lastM = months[1].key;

  // ── This week ─────────────────────────────────────────────────────────────
  const weekDecisions = decisions.filter((d) => inWeek(d.date));
  const weekRejects = rejects.filter((r) => inWeek(r.day));
  const actionFor = (orderId: string, stepKey: string, sourceDate: string): QualityAction | undefined =>
    actions.find((a) => a.orderId === orderId && a.stepKey === stepKey && a.sourceDate === sourceDate);
  const needsAction = weekDecisions.filter((d) => !d.passed && !actionFor(d.orderId, d.stepKey, d.date)).length + weekRejects.filter((r) => !actionFor(r.orderId, "dc:" + r.id, r.day)).length;
  const openActions = actions.filter((a) => a.status === "open");
  const today = iso(new Date());

  const start = useMutation({
    mutationFn: (b: any) => qFetch("POST", "/api/quality/actions", b),
    onSuccess: (r: any) => {
      qc.invalidateQueries({ queryKey: ACTIONS_KEY });
      setLocation("/quality/actions/" + r.id);
    },
    onError: (e: Error) => toast({ title: "Could not start the action", description: e.message, variant: "destructive" }),
  });
  const startFromDecision = (d: ApprovalDecision) =>
    start.mutate({
      orderId: d.orderId, orderNo: d.orderNo, client: d.client, stage: d.stage, stepKey: d.stepKey, sourceDate: d.date,
      problem: d.stage + " approval failed (" + (d.outcome === "cancel" ? "order cancelled" : "resubmit") + ")" + (d.notes ? ": " + d.notes : ""),
    });
  const startFromReject = (r: DcReject) =>
    start.mutate({
      orderId: r.orderId, orderNo: r.orderNo, client: r.client, stage: "DC", stepKey: "dc:" + r.id, sourceDate: r.day, value: r.qty + " units",
      problem: "DC rejected " + r.qty + " units: " + r.reason + (r.notes ? ". " + r.notes : ""),
    });

  // ── Record a DC reject ────────────────────────────────────────────────────
  const [rej, setRej] = useState({ orderId: "", day: today, qty: "", reason: "", notes: "" });
  const rejectOrders = useMemo(() => {
    const l = (orders as any[]).filter((o) => o.status === "Dispatched" || o.status === "Part Delivered" || Number(o.dispatchedQuantity) > 0);
    return (l.length ? l : (orders as any[])).slice().sort((a, b) => String(b.dispatchedDate || "").localeCompare(String(a.dispatchedDate || ""))).slice(0, 300);
  }, [orders]);
  const addReject = useMutation({
    mutationFn: () => {
      const o = (orders as any[]).find((x) => String(x.id) === rej.orderId);
      return qFetch("POST", "/api/quality/dc-rejects", { orderId: rej.orderId, orderNo: o ? o.orderNo : "", client: o ? o.client : "", day: rej.day, qty: Number(rej.qty), reason: rej.reason, notes: rej.notes });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: REJECTS_KEY });
      setRej({ orderId: "", day: today, qty: "", reason: "", notes: "" });
      toast({ title: "DC reject recorded" });
    },
    onError: (e: Error) => toast({ title: "Could not save", description: e.message, variant: "destructive" }),
  });
  const delReject = useMutation({
    mutationFn: (id: number) => qFetch("DELETE", "/api/quality/dc-rejects/" + id),
    onSuccess: () => qc.invalidateQueries({ queryKey: REJECTS_KEY }),
    onError: (e: Error) => toast({ title: "Could not delete", description: e.message, variant: "destructive" }),
  });
  const rejOk = !!rej.orderId && !!rej.day && Number(rej.qty) >= 1 && !!rej.reason && (!/^other/i.test(rej.reason) || !!rej.notes.trim());

  // ── Audit findings (defect history) ───────────────────────────────────────
  const { data: findings = [] } = useAuditFindings();
  const weekOf = (d: string) => iso(startOfWeek(parseISO(d), { weekStartsOn: 1 }));
  const trendWeeks = useMemo(() => {
    const monday = startOfWeek(new Date(), { weekStartsOn: 1 });
    return Array.from({ length: 8 }, (_v, i) => iso(addDays(monday, -7 * (7 - i))));
  }, []);
  const trend = useMemo(() => {
    const byDefect = new Map<string, Record<string, number>>();
    for (const f of findings) {
      const wk = weekOf(f.day);
      if (trendWeeks.indexOf(wk) < 0) continue;
      const row = byDefect.get(f.defect) || {};
      row[wk] = (row[wk] || 0) + f.qty;
      byDefect.set(f.defect, row);
    }
    return Array.from(byDefect.entries())
      .map(([defect, row]) => ({ defect, row, total: Object.values(row).reduce((s, n) => s + n, 0) }))
      .sort((a, b) => b.total - a.total);
  }, [findings, trendWeeks]);
  const weekFindings = findings.filter((f) => inWeek(f.day));
  // The same defect names as the inspections and non-conformances (Settings, Quality); the built-in list only if that one is empty.
  const reasonCodes = useReasonCodes();
  const auditDefects = reasonCodes.length ? reasonCodes : AUDIT_DEFECTS;
  const [fin, setFin] = useState({ day: today, source: AUDIT_SOURCES[0], orderId: "", defect: "", qty: "", notes: "", severity: "Minor" });
  const addFinding = useMutation({
    mutationFn: () => {
      const o = (orders as any[]).find((x) => String(x.id) === fin.orderId);
      return qFetch("POST", "/api/quality/audit-findings", { ...fin, qty: Number(fin.qty), orderNo: o ? o.orderNo : "", client: o ? o.client : "" });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: FINDINGS_KEY });
      setFin({ ...fin, orderId: "", defect: "", qty: "", notes: "" });
      toast({ title: "Audit finding recorded" });
    },
    onError: (e: Error) => toast({ title: "Could not save", description: e.message, variant: "destructive" }),
  });
  const delFinding = useMutation({
    mutationFn: (id: number) => qFetch("DELETE", "/api/quality/audit-findings/" + id),
    onSuccess: () => qc.invalidateQueries({ queryKey: FINDINGS_KEY }),
    onError: (e: Error) => toast({ title: "Could not delete", description: e.message, variant: "destructive" }),
  });
  const finOk = !!fin.day && !!fin.defect && Number(fin.qty) >= 1 && (!/^other/i.test(fin.defect) || !!fin.notes.trim());

  const fitThis = stage("Fit", thisM);
  const fitLast = stage("Fit", lastM);
  const ppsThis = stage("PPS", thisM);
  const ppsLast = stage("PPS", lastM);

  return (
    <div className="space-y-6">
      <style>{"@page { size: A4 landscape; margin: 10mm; }"}</style>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Quality records</h1>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
            Where the Fit approvals, PPS approvals, DC rejects and audit findings are recorded each week, with a corrective action for every failure. They feed the numbers on the quality dashboard. The meeting pack is the printed scorecard on that dashboard.
          </p>
        </div>
      </div>

      <div className="no-print flex flex-wrap items-end gap-2 text-sm">
        <Button variant="outline" size="sm" onClick={() => shift(-7)}>Previous week</Button>
        <label className="text-xs text-muted-foreground">Week starting (Monday)
          <input type="date" className="mt-1 block rounded-md border border-input bg-background px-2 py-1.5 text-sm" value={weekStart} onChange={(e) => e.target.value && setWeekStart(iso(startOfWeek(parseISO(e.target.value), { weekStartsOn: 1 })))} />
        </label>
        <Button variant="outline" size="sm" onClick={() => shift(7)}>Next week</Button>
        <Button variant="ghost" size="sm" onClick={() => setWeekStart(lastFullWeek())}>Last full week</Button>
      </div>
      <div className="text-sm font-medium">Week: {fmt(weekStart)} to {fmt(weekEnd)}</div>

      {!ready && <div className="text-sm text-muted-foreground">Loading approvals...</div>}

      <div className="grid gap-3 md:grid-cols-3">
        <Kpi title="Fit approval pass rate" value={pctText(rate(fitThis.pass, fitThis.n))} cls={tone(rate(fitThis.pass, fitThis.n))} sub={"This month: " + fitThis.pass + " of " + fitThis.n + " passed. Last month " + pctText(rate(fitLast.pass, fitLast.n))} />
        <Kpi title="PPS approval pass rate" value={pctText(rate(ppsThis.pass, ppsThis.n))} cls={tone(rate(ppsThis.pass, ppsThis.n))} sub={"This month: " + ppsThis.pass + " of " + ppsThis.n + " passed. Last month " + pctText(rate(ppsLast.pass, ppsLast.n))} />
        <Kpi
          title="DC rejects"
          value={rejectedUnits(thisM).toLocaleString() + " units"}
          cls={rejectedUnits(thisM) > 0 ? "text-red-700" : "text-green-700"}
          sub={(dcRate(thisM) === null ? "No dispatches this month" : dcRate(thisM) + "% of units dispatched this month") + ". Last month " + (dcRate(lastM) === null ? "-" : dcRate(lastM) + "%")}
        />
      </div>

      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-base">Last six months</CardTitle></CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th className="py-2 pr-3">Month</th>
                <th className="py-2 pr-3 text-right">Fit approvals</th><th className="py-2 pr-3 text-right">Fit pass rate</th>
                <th className="py-2 pr-3 text-right">PPS approvals</th><th className="py-2 pr-3 text-right">PPS pass rate</th>
                <th className="py-2 pr-3 text-right">Units dispatched</th><th className="py-2 pr-3 text-right">DC rejected units</th><th className="py-2 pr-3 text-right">DC reject rate</th>
              </tr>
            </thead>
            <tbody>
              {months.map((m) => {
                const f = stage("Fit", m.key);
                const p = stage("PPS", m.key);
                return (
                  <tr key={m.key} className="border-b last:border-0">
                    <td className="py-1.5 pr-3 font-medium">{m.label}</td>
                    <td className="py-1.5 pr-3 text-right">{f.n}</td>
                    <td className={"py-1.5 pr-3 text-right font-semibold " + tone(rate(f.pass, f.n))}>{pctText(rate(f.pass, f.n))}</td>
                    <td className="py-1.5 pr-3 text-right">{p.n}</td>
                    <td className={"py-1.5 pr-3 text-right font-semibold " + tone(rate(p.pass, p.n))}>{pctText(rate(p.pass, p.n))}</td>
                    <td className="py-1.5 pr-3 text-right">{dispatchedUnits(m.key).toLocaleString()}</td>
                    <td className="py-1.5 pr-3 text-right">{rejectedUnits(m.key).toLocaleString()}</td>
                    <td className="py-1.5 pr-3 text-right font-semibold">{dcRate(m.key) === null ? "-" : dcRate(m.key) + "%"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="mt-2 text-xs text-muted-foreground">An approval counts in the month its decision date was entered on the critical path. A resubmission is a decision of its own. Resubmit and cancelled both count as a fail. The DC reject rate is rejected units against units dispatched that month.</p>
        </CardContent>
      </Card>

      {needsAction > 0 && (
        <div className="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900" data-testid="needs-action">
          {needsAction} failure{needsAction === 1 ? "" : "s"} this week still need a corrective action. Open each one below and start the action.
        </div>
      )}

      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-base">Approvals decided this week</CardTitle></CardHeader>
        <CardContent className="overflow-x-auto">
          {weekDecisions.length === 0 ? (
            <p className="text-sm text-muted-foreground">No Fit or PPS decisions were recorded this week.</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-xs text-muted-foreground">
                  <th className="py-2 pr-3">Date</th><th className="py-2 pr-3">Order</th><th className="py-2 pr-3">Customer</th><th className="py-2 pr-3">Step</th>
                  <th className="py-2 pr-3">Outcome</th><th className="py-2 pr-3">Why it failed</th><th className="no-print py-2 pr-3">Action</th>
                </tr>
              </thead>
              <tbody>
                {weekDecisions.map((d) => {
                  const a = actionFor(d.orderId, d.stepKey, d.date);
                  return (
                    <tr key={d.orderId + d.stepKey} className="border-b align-top last:border-0">
                      <td className="py-1.5 pr-3 whitespace-nowrap">{fmt(d.date)}</td>
                      <td className="py-1.5 pr-3 font-medium">{d.orderNo}</td>
                      <td className="py-1.5 pr-3">{d.client}</td>
                      <td className="py-1.5 pr-3">{d.stepName}</td>
                      <td className="py-1.5 pr-3">
                        <span className={"rounded px-2 py-0.5 text-xs font-semibold " + (d.passed ? "bg-green-50 text-green-800" : d.outcome === "cancel" ? "bg-red-50 text-red-800" : "bg-amber-100 text-amber-900")}>
                          {d.passed ? "Passed" : d.outcome === "cancel" ? "Failed, order cancelled" : "Failed, resubmit"}
                        </span>
                      </td>
                      <td className="py-1.5 pr-3">{d.passed ? "" : d.notes}</td>
                      <td className="no-print py-1.5 pr-3">
                        {!d.passed && (a
                          ? <button className="text-xs underline" onClick={() => setLocation("/quality/actions/" + a.id)}>{a.status === "closed" ? "View action (closed)" : "Open action"}</button>
                          : <Button size="sm" variant="outline" disabled={start.isPending} onClick={() => startFromDecision(d)} data-testid={"button-start-action-" + d.orderId}>Start action</Button>)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-base">DC rejects this week</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          {weekRejects.length === 0 ? (
            <p className="text-sm text-muted-foreground">No DC rejects were recorded this week.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-xs text-muted-foreground">
                    <th className="py-2 pr-3">Date</th><th className="py-2 pr-3">Order</th><th className="py-2 pr-3">Customer</th><th className="py-2 pr-3 text-right">Units</th>
                    <th className="py-2 pr-3">Reason</th><th className="py-2 pr-3">Notes</th><th className="no-print py-2 pr-3">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {weekRejects.map((r) => {
                    const a = actionFor(r.orderId, "dc:" + r.id, r.day);
                    return (
                      <tr key={r.id} className="border-b align-top last:border-0">
                        <td className="py-1.5 pr-3 whitespace-nowrap">{fmt(r.day)}</td>
                        <td className="py-1.5 pr-3 font-medium">{r.orderNo}</td>
                        <td className="py-1.5 pr-3">{r.client}</td>
                        <td className="py-1.5 pr-3 text-right">{r.qty.toLocaleString()}</td>
                        <td className="py-1.5 pr-3">{r.reason}</td>
                        <td className="py-1.5 pr-3">{r.notes}</td>
                        <td className="no-print whitespace-nowrap py-1.5 pr-3">
                          {a
                            ? <button className="text-xs underline" onClick={() => setLocation("/quality/actions/" + a.id)}>{a.status === "closed" ? "View action (closed)" : "Open action"}</button>
                            : <Button size="sm" variant="outline" disabled={start.isPending} onClick={() => startFromReject(r)}>Start action</Button>}
                          {isAdmin && <button className="ml-3 text-xs text-muted-foreground underline" onClick={() => window.confirm("Delete this DC reject?") && delReject.mutate(r.id)}>Delete</button>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <div className="no-print rounded-lg border bg-muted/20 p-3">
            <div className="mb-2 text-sm font-semibold">Record a DC reject</div>
            <div className="grid gap-3 md:grid-cols-4">
              <label className="text-xs font-medium md:col-span-2">Order
                <select className={field} value={rej.orderId} onChange={(e) => setRej({ ...rej, orderId: e.target.value })} data-testid="select-reject-order">
                  <option value="">Choose the order...</option>
                  {rejectOrders.map((o: any) => <option key={o.id} value={o.id}>{o.orderNo} | {o.client} | {o.styleName}</option>)}
                </select>
              </label>
              <label className="text-xs font-medium">Date rejected
                <input type="date" className={field} value={rej.day} onChange={(e) => setRej({ ...rej, day: e.target.value })} />
              </label>
              <label className="text-xs font-medium">Units rejected
                <input type="number" min={1} className={field} value={rej.qty} onChange={(e) => setRej({ ...rej, qty: e.target.value })} data-testid="input-reject-qty" />
              </label>
              <label className="text-xs font-medium md:col-span-2">Reason
                <select className={field} value={rej.reason} onChange={(e) => setRej({ ...rej, reason: e.target.value })} data-testid="select-reject-reason">
                  <option value="">Choose a reason...</option>
                  {DC_REJECT_REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
              </label>
              <label className="text-xs font-medium md:col-span-2">Notes {/^other/i.test(rej.reason) ? <span className="text-red-600">(required)</span> : "(optional)"}
                <input className={field} value={rej.notes} onChange={(e) => setRej({ ...rej, notes: e.target.value })} />
              </label>
            </div>
            <Button className="mt-3" disabled={!rejOk || addReject.isPending} onClick={() => addReject.mutate()} data-testid="button-add-reject">Save DC reject</Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Audit findings: defect history</CardTitle>
          <p className="text-xs text-muted-foreground">Enter each audit report as it arrives, one line per defect type. The table shows how many were found each week, biggest problem first, so the meeting can see whether the main defect is coming down.</p>
        </CardHeader>
        <CardContent className="space-y-4">
          {trend.length === 0 ? (
            <p className="text-sm text-muted-foreground">No audit findings recorded in the last eight weeks.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-xs text-muted-foreground">
                    <th className="py-2 pr-3">Defect</th>
                    {trendWeeks.map((w) => <th key={w} className="py-2 pr-3 text-right whitespace-nowrap">{format(parseISO(w), "d MMM")}</th>)}
                    <th className="py-2 pr-3 text-right">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {trend.map((t, i) => (
                    <tr key={t.defect} className="border-b last:border-0">
                      <td className={"py-1.5 pr-3 " + (i === 0 ? "font-semibold text-red-700" : "")}>{t.defect}</td>
                      {trendWeeks.map((w) => <td key={w} className="py-1.5 pr-3 text-right">{t.row[w] || ""}</td>)}
                      <td className="py-1.5 pr-3 text-right font-semibold">{t.total}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-2 text-xs text-muted-foreground">Columns are weeks starting on that Monday. Counts are items found, as written on the audit report.</p>
            </div>
          )}

          {weekFindings.length > 0 && (
            <div className="overflow-x-auto">
              <div className="mb-1 text-sm font-semibold">Recorded this week</div>
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-xs text-muted-foreground">
                    <th className="py-2 pr-3">Date</th><th className="py-2 pr-3">Source</th><th className="py-2 pr-3">Order</th><th className="py-2 pr-3">Defect</th><th className="py-2 pr-3 text-right">Found</th><th className="py-2 pr-3">Notes</th><th className="no-print py-2 pr-3" />
                  </tr>
                </thead>
                <tbody>
                  {weekFindings.map((f) => (
                    <tr key={f.id} className="border-b align-top last:border-0">
                      <td className="py-1.5 pr-3 whitespace-nowrap">{fmt(f.day)}</td>
                      <td className="py-1.5 pr-3">{f.source}</td>
                      <td className="py-1.5 pr-3">{f.orderNo ? f.orderNo + (f.client ? " | " + f.client : "") : "-"}</td>
                      <td className="py-1.5 pr-3">{f.defect}</td>
                      <td className="py-1.5 pr-3 text-right">{f.qty}</td>
                      <td className="py-1.5 pr-3">{f.notes}</td>
                      <td className="no-print py-1.5 pr-3">{isAdmin && <button className="text-xs text-muted-foreground underline" onClick={() => window.confirm("Delete this finding?") && delFinding.mutate(f.id)}>Delete</button>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="no-print rounded-lg border bg-muted/20 p-3">
            <div className="mb-2 text-sm font-semibold">Record an audit finding</div>
            <div className="grid gap-3 md:grid-cols-4">
              <label className="text-xs font-medium">Audit date
                <input type="date" className={field} value={fin.day} onChange={(e) => setFin({ ...fin, day: e.target.value })} data-testid="input-finding-date" />
              </label>
              <label className="text-xs font-medium">Source
                <select className={field} value={fin.source} onChange={(e) => setFin({ ...fin, source: e.target.value })}>
                  {AUDIT_SOURCES.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </label>
              <label className="text-xs font-medium md:col-span-2">Order (optional)
                <select className={field} value={fin.orderId} onChange={(e) => setFin({ ...fin, orderId: e.target.value })}>
                  <option value="">Not linked to an order</option>
                  {rejectOrders.map((o: any) => <option key={o.id} value={o.id}>{o.orderNo} | {o.client} | {o.styleName}</option>)}
                </select>
              </label>
              <label className="text-xs font-medium md:col-span-2">Defect
                <select className={field} value={fin.defect} onChange={(e) => setFin({ ...fin, defect: e.target.value })} data-testid="select-finding-defect">
                  <option value="">Choose a defect...</option>
                  {auditDefects.map((d) => <option key={d} value={d}>{d}</option>)}
                </select>
              </label>
              <label className="text-xs font-medium">Found
                <input type="number" min={1} className={field} value={fin.qty} onChange={(e) => setFin({ ...fin, qty: e.target.value })} data-testid="input-finding-qty" />
              </label>
              <label className="text-xs font-medium">Major or minor
                <select className={field} value={fin.severity} onChange={(e) => setFin({ ...fin, severity: e.target.value })}>
                  <option>Minor</option><option>Major</option>
                </select>
              </label>
              <label className="text-xs font-medium">Notes {/^other/i.test(fin.defect) ? <span className="text-red-600">(required)</span> : "(optional)"}
                <input className={field} value={fin.notes} onChange={(e) => setFin({ ...fin, notes: e.target.value })} />
              </label>
            </div>
            <Button className="mt-3" disabled={!finOk || addFinding.isPending} onClick={() => addFinding.mutate()} data-testid="button-add-finding">Save audit finding</Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Open corrective actions ({openActions.length})</CardTitle>
          <p className="text-xs text-muted-foreground">Everything still open, from any week. Each action needs a solution and a result before it can be closed.</p>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          {openActions.length === 0 ? (
            <p className="text-sm text-muted-foreground">No open actions.</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-xs text-muted-foreground">
                  <th className="py-2 pr-3">Stage</th><th className="py-2 pr-3">Order</th><th className="py-2 pr-3">Problem</th><th className="py-2 pr-3">Owner</th><th className="py-2 pr-3">Due</th><th className="py-2 pr-3">Signed off</th>
                </tr>
              </thead>
              <tbody>
                {openActions.map((a) => (
                  <tr key={a.id} className="cursor-pointer border-b align-top last:border-0 hover:bg-muted/40" onClick={() => setLocation("/quality/actions/" + a.id)}>
                    <td className="py-1.5 pr-3 font-medium">{a.stage}</td>
                    <td className="py-1.5 pr-3">{a.orderNo || "-"}</td>
                    <td className="py-1.5 pr-3">{a.problem}</td>
                    <td className="py-1.5 pr-3">{a.owner || <span className="text-red-700">No owner</span>}</td>
                    <td className={"py-1.5 pr-3 whitespace-nowrap " + (a.due && a.due < today ? "font-semibold text-red-700" : "")}>{fmt(a.due)}</td>
                    <td className="py-1.5 pr-3">{a.signedBy ? a.signedBy : "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <div className="no-print mt-3">
            <Button variant="outline" size="sm" onClick={() => start.mutate({ stage: "Other", problem: "New problem to solve" })}>Start an action without an order</Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
