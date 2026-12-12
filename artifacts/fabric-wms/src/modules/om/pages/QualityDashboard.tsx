import { BRAND_NAME } from "@/lib/brand";
import { useMemo, useState, type ReactNode } from "react";
import { useLocation, Link } from "wouter";
import { addDays, format, parseISO, subMonths } from "date-fns";
import { Bar, BarChart, CartesianGrid, LabelList, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { FileText } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useOrders } from "@/modules/om/hooks/use-orders";
import { useApprovalDecisions, useAuditFindings, useDcRejects, useQualityActions } from "@/modules/om/hooks/use-quality";
import { useQuery } from "@tanstack/react-query";
import { qFetch } from "@/modules/om/hooks/use-quality";
import { JOB_PHASES } from "@/modules/om/components/critical-path/JobCardResults";
import { useInspections, useRecords } from "@/modules/om/components/qms/qmsApi";
import { AgendaButton, ScorecardButton, type ScoreRow } from "@/modules/om/components/qms/Scorecard";
import { CostOfPoorQuality } from "@/modules/om/components/qms/CostOfPoorQuality";
import { QMS_ENABLED } from "@/lib/features";

// The quality dashboard: the numbers behind the quality meeting as graphs. Every graph has a "Start A3" button that opens a
// new A3 report with the graph's numbers already written in, so a problem that shows up on a graph goes straight into the
// problem-solving sheet. The targets are starting points (the A3 says so): the team confirms or changes them.
const FIT_TARGET = 90;
const PPS_TARGET = 90;
const DC_TARGET = 1;
const FULL_TARGET = 95;

const ink = "hsl(var(--primary))";
const grey = "#6b7a72";
const iso = (d: Date) => format(d, "yyyy-MM-dd");
const rate = (pass: number, n: number) => (n ? Math.round((pass / n) * 100) : null);

type A3Draft = { title: string; problem: string; current: string; goal: string; kpiName: string; kpiUnit: string; kpiBaseline: string; kpiTarget: string; readings: { date: string; value: string; note: string }[] };

function ChartCard({ title, note, busy, onA3, children }: { title: string; note: string; busy: boolean; onA3: () => void; children: ReactNode }) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-3 pb-2">
        <div>
          <CardTitle className="text-base">{title}</CardTitle>
          <p className="mt-0.5 text-xs text-muted-foreground">{note}</p>
        </div>
        <Button type="button" size="sm" variant="outline" className="shrink-0 gap-1.5" disabled={busy} onClick={onA3} title="Open a new A3 report with this graph's numbers already filled in">
          <FileText className="h-3.5 w-3.5" /> Start A3
        </Button>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

const Empty = ({ text }: { text: string }) => <div className="flex h-48 items-center justify-center rounded border border-dashed text-sm text-muted-foreground">{text}</div>;

export default function QualityDashboard() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const { data: orders = [] } = useOrders();
  const { decisions, ready } = useApprovalDecisions();
  const { data: rejects = [] } = useDcRejects();
  const { data: findings = [] } = useAuditFindings();
  const { data: actions = [] } = useQualityActions();
  const [busy, setBusy] = useState(false);
  const [days, setDays] = useState(90);
  const { data: jobRows = [] } = useQuery<any[]>({ queryKey: ["/api/quality/job-card-results"], queryFn: () => qFetch("GET", "/api/quality/job-card-results"), staleTime: 15_000, retry: false });

  const months = useMemo(() => Array.from({ length: 6 }, (_v, i) => subMonths(new Date(), 5 - i)).map((d) => ({ key: format(d, "yyyy-MM"), label: format(d, "MMM") })), []);

  const stageSeries = (st: "Fit" | "PPS") =>
    months.map((m) => {
      const l = decisions.filter((d) => d.stage === st && d.date.slice(0, 7) === m.key);
      return { month: m.label, key: m.key, rate: rate(l.filter((d) => d.passed).length, l.length), n: l.length, pass: l.filter((d) => d.passed).length };
    });
  const fit = stageSeries("Fit");
  const pps = stageSeries("PPS");

  const dc = months.map((m) => {
    const sent = (orders as any[]).filter((o) => o.status === "Dispatched" && o.dispatchedDate && String(o.dispatchedDate).slice(0, 7) === m.key).reduce((s, o) => s + (Number(o.dispatchedQuantity) || 0), 0);
    const rej = rejects.filter((r) => r.day.slice(0, 7) === m.key).reduce((s, r) => s + r.qty, 0);
    return { month: m.label, key: m.key, rate: sent ? Math.round((rej / sent) * 1000) / 10 : null, rejected: rej, sent };
  });

  const full = months.map((m) => {
    const l = (orders as any[]).filter((o) => o.status === "Dispatched" && o.dispatchedDate && String(o.dispatchedDate).slice(0, 7) === m.key);
    const ok = l.filter((o) => (Number(o.dispatchedQuantity) || 0) >= (Number(o.orderedQuantity) || 0));
    return { month: m.label, key: m.key, rate: rate(ok.length, l.length), n: l.length, pass: ok.length };
  });

  const since = iso(addDays(new Date(), -56));
  const pareto = useMemo(() => {
    const by = new Map<string, number>();
    for (const f of findings) if (f.day >= since) by.set(f.defect, (by.get(f.defect) || 0) + f.qty);
    const total = Array.from(by.values()).reduce((s, n) => s + n, 0);
    return { total, rows: Array.from(by.entries()).map(([defect, qty]) => ({ defect, qty, pct: total ? Math.round((qty / total) * 100) : 0 })).sort((a, b) => b.qty - a.qty).slice(0, 8) };
  }, [findings, since]);

  const today = iso(new Date());
  const last = (s: { rate: number | null; key: string; month: string }[]) => [...s].reverse().find((x) => x.rate !== null);

  // Rejects, reworks and time per phase, from the job card results typed in on the critical path.
  const phaseStats = useMemo(() => {
    const from = days > 0 ? iso(addDays(new Date(), -days)) : "";
    const rows = jobRows.filter((r: any) => !from || String(r.updatedAt || "").slice(0, 10) >= from);
    const hoursOf = (r: any) => {
      const a = Date.parse(r.started);
      const b = Date.parse(r.finished);
      return Number.isFinite(a) && Number.isFinite(b) && b >= a ? (b - a) / 3600000 : null;
    };
    return JOB_PHASES.map((p) => {
      const l = rows.filter((r: any) => r.phase === p);
      const sum = (k: string) => l.reduce((a: number, r: any) => a + (Number(r[k]) || 0), 0);
      const rejects = sum("rejects");
      const reworks = sum("reworks");
      const base = l.reduce((a: number, r: any) => a + (Number(r.unitsIn) > 0 ? Number(r.unitsIn) : (Number(r.unitsOut) || 0) + (Number(r.rejects) || 0)), 0);
      const hours = l.map(hoursOf).filter((h: number | null) => h !== null) as number[];
      return {
        phase: p, orders: l.length, unitsIn: sum("unitsIn"), unitsOut: sum("unitsOut"), rejects, reworks, base,
        rejectPct: base > 0 ? Math.round((rejects / base) * 1000) / 10 : null,
        reworkPct: base > 0 ? Math.round((reworks / base) * 1000) / 10 : null,
        avgHours: hours.length ? Math.round((hours.reduce((a, b) => a + b, 0) / hours.length) * 10) / 10 : null,
      };
    });
  }, [jobRows, days]);
  const phaseHasData = phaseStats.some((x) => x.orders > 0);

  // Coded defects from the QMS: the daily quality log, the inspection forms and the non-conformance register, over the same period.
  const { data: dailyLog = [] } = useRecords("dailylog");
  const { data: inspectionList = [] } = useInspections(days > 0 ? days : 3650);
  const coded = useMemo(() => {
    const from = days > 0 ? iso(addDays(new Date(), -days)) : "";
    const t = new Map<string, number>();
    const bump = (code: string, n: number) => code && t.set(code, (t.get(code) || 0) + n);
    for (const d of dailyLog) if (!from || d.date >= from) bump(d.reasonCode, 1);
    for (const i of inspectionList) if (!from || i.day >= from) for (const d of i.defects || []) bump(d.code, Number(d.qty) || 0);
    for (const a of actions) if (!from || a.createdAt.slice(0, 10) >= from) bump(a.reasonCode || "", 1);
    const total = Array.from(t.values()).reduce((s, n) => s + n, 0);
    return { total, rows: Array.from(t.entries()).map(([defect, qty]) => ({ defect, qty, pct: total ? Math.round((qty / total) * 100) : 0 })).sort((a, b) => b.qty - a.qty).slice(0, 8) };
  }, [dailyLog, inspectionList, actions, days]);
  // An A3 for one scorecard KPI, with its number, target and baseline already written in.
  const a3Kpi = (k: ScoreRow) =>
    startA3({
      title: k.name + (k.state === "bad" ? " off target" : ""),
      problem: k.name + " is " + (k.latest || "not yet measured") + (k.target ? " against a target of " + k.target : "") + ". " + k.detail + ".",
      current: k.definition + (k.baseline ? " Started at: " + k.baseline + "." : "") + " Source: quality dashboard scorecard (owner " + (k.owner || "not set") + ").",
      goal: k.target ? "Reach " + k.target + ". " + "This target is a starting point: confirm or change it with the team." : "Agree a target with the team once there is a baseline.",
      kpiName: k.name, kpiUnit: k.unit === "%" ? "%" : k.unit, kpiBaseline: k.value === null ? "" : String(k.value), kpiTarget: k.target.replace(/[^0-9.]/g, ""), readings: [],
    });
  const a3Coded = () => {
    const top = coded.rows[0];
    return startA3({
      title: top ? top.defect + ": top coded defect" : "Coded defects",
      problem: top ? top.defect + " is the biggest coded defect: " + top.qty + " of " + coded.total + " (" + top.pct + "%) in the " + (days ? "last " + days + " days" : "period shown") + "." : "No coded defects recorded yet.",
      current: coded.rows.map((r) => r.defect + ": " + r.qty + " (" + r.pct + "%)").join("; ") + ". Source: quality dashboard, QMS reason codes.",
      goal: "Remove the cause of the top defect. Agree the target with the team.",
      kpiName: top ? top.defect : "Coded defects", kpiUnit: "count", kpiBaseline: top ? String(top.qty) : "", kpiTarget: "", readings: [],
    });
  };

  const a3Phases = () => {
    const worst = phaseStats.filter((x) => x.rejectPct !== null).sort((a, b) => (b.rejectPct as number) - (a.rejectPct as number))[0];
    return startA3({
      title: worst ? "Rejects in " + worst.phase : "Rejects and reworks by phase",
      problem: worst ? worst.phase + " has the highest reject rate: " + worst.rejectPct + "% (" + worst.rejects + " of " + worst.base + " units) in the " + (days ? "last " + days + " days" : "period shown") + "." : "No job card results recorded yet.",
      current: phaseStats.filter((x) => x.orders > 0).map((x) => x.phase + ": " + x.rejects + " rejects" + (x.rejectPct !== null ? " (" + x.rejectPct + "%)" : "") + ", " + x.reworks + " reworks" + (x.avgHours !== null ? ", about " + x.avgHours + " h per order" : "")).join("; ") + ". Source: quality dashboard, job card results.",
      goal: "Bring the reject rate of the worst phase down. Agree the target with the team.",
      kpiName: worst ? worst.phase + " reject rate" : "Reject rate", kpiUnit: "%", kpiBaseline: worst && worst.rejectPct !== null ? String(worst.rejectPct) : "", kpiTarget: "",
      readings: [],
    });
  };

  // ---- A3 from a graph ----
  async function startA3(d: A3Draft) {
    setBusy(true);
    try {
      const r = await fetch("/api/robot/ext/a3", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ data: { ...d, startDate: today, owner: "" } }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.id) throw new Error(j.message || "Could not start the A3");
      setLocation("~/robot/a3/" + j.id);
    } catch (e: any) {
      toast({ title: "Could not start the A3", description: String(e && e.message ? e.message : e), variant: "destructive" });
      setBusy(false);
    }
  }
  const readingsOf = (s: { key: string; rate: number | null; n?: number; rejected?: number }[]) =>
    s.filter((x) => x.rate !== null).map((x) => ({ date: x.key + "-01", value: String(x.rate), note: x.n !== undefined ? x.n + " in the month" : x.rejected !== undefined ? x.rejected + " units rejected" : "" })).slice(-12);
  const monthLines = (s: { month: string; rate: number | null }[], unit: string) => s.map((x) => x.month + ": " + (x.rate === null ? "no data" : x.rate + unit)).join(", ");
  const targetNote = "This target is a starting point from the quality dashboard. Confirm or change it with the team.";

  const a3Stage = (name: string, s: typeof fit, target: number) => {
    const l = last(s);
    return startA3({
      title: name + " pass rate below target",
      problem: l ? name + " pass rate was " + l.rate + "% in " + l.month + " (" + (l as any).pass + " of " + (l as any).n + " passed). Target " + target + "%." : name + " pass rate: no decisions recorded yet.",
      current: "Last six months: " + monthLines(s, "%") + ". Source: quality dashboard.",
      goal: "Pass rate of " + target + "% or better. " + targetNote,
      kpiName: name + " pass rate", kpiUnit: "%", kpiBaseline: l && l.rate !== null ? String(l.rate) : "", kpiTarget: String(target),
      readings: readingsOf(s),
    });
  };

  const a3Dc = () => {
    const l = [...dc].reverse().find((x) => x.rate !== null);
    return startA3({
      title: "DC rejects above target",
      problem: l ? "The DC rejected " + l.rejected + " units in " + l.month + ": " + l.rate + "% of the " + l.sent + " units dispatched. Target " + DC_TARGET + "% or less." : "DC rejects: no dispatches recorded yet.",
      current: "Last six months (% of units dispatched): " + monthLines(dc, "%") + ". Source: quality dashboard.",
      goal: "DC rejects at " + DC_TARGET + "% of units dispatched or lower. " + targetNote,
      kpiName: "DC reject rate", kpiUnit: "%", kpiBaseline: l && l.rate !== null ? String(l.rate) : "", kpiTarget: String(DC_TARGET),
      readings: readingsOf(dc),
    });
  };

  const a3Full = () => {
    const l = last(full);
    return startA3({
      title: "Orders not delivered in full",
      problem: l ? "In " + l.month + " " + (l as any).pass + " of " + (l as any).n + " dispatched orders went out in full (" + l.rate + "%). Target " + FULL_TARGET + "%." : "In full: no dispatched orders recorded yet.",
      current: "Last six months: " + monthLines(full, "%") + ". Source: quality dashboard.",
      goal: FULL_TARGET + "% of orders dispatched in full. " + targetNote,
      kpiName: "Orders dispatched in full", kpiUnit: "%", kpiBaseline: l && l.rate !== null ? String(l.rate) : "", kpiTarget: String(FULL_TARGET),
      readings: readingsOf(full),
    });
  };

  const a3Pareto = () => {
    const top = pareto.rows[0];
    return startA3({
      title: top ? "Recurring defect: " + top.defect : "Recurring defects",
      problem: top ? "Over the last 8 weeks the most frequent defect in audits is " + top.defect + ": " + top.qty + " units, " + top.pct + "% of the " + pareto.total + " units found." : "No audit findings recorded in the last 8 weeks.",
      current: pareto.rows.map((r) => r.defect + ": " + r.qty + " units (" + r.pct + "%)").join("; ") + ". Source: quality dashboard, audit findings since " + since + ".",
      goal: "Remove the main cause of the top defect. Agree the target with the team.",
      kpiName: top ? top.defect + " (units found)" : "Defects found", kpiUnit: "units", kpiBaseline: top ? String(top.qty) : "", kpiTarget: "",
      readings: [],
    });
  };

  const rateAxis = <YAxis domain={[0, 100]} unit="%" tick={{ fontSize: 11 }} width={42} />;
  const lineChart = (data: { month: string; rate: number | null }[], target: number) =>
    data.every((d) => d.rate === null) ? (
      <Empty text="No decisions recorded in these months yet" />
    ) : (
      <ResponsiveContainer width="100%" height={200}>
        <LineChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="month" tick={{ fontSize: 11 }} />
          {rateAxis}
          <Tooltip formatter={(v: any) => (v === null ? "no data" : v + "%")} />
          <ReferenceLine y={target} stroke={grey} strokeDasharray="4 4" label={{ value: "Target " + target + "%", fontSize: 10, fill: grey, position: "insideTopRight" }} />
          <Line type="monotone" dataKey="rate" stroke={ink} strokeWidth={2} dot={{ r: 3 }} connectNulls={false} />
        </LineChart>
      </ResponsiveContainer>
    );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Quality dashboard</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
          What {BRAND_NAME} is measured on for quality, and who owns each number. The graphs come first; the KPI scorecard and the meeting agendas are the two buttons. If a number or a graph shows a problem, press A3 or Start A3 on it: a new A3 report opens with the numbers already filled in.
          Failed approvals, DC rejects and audit findings are recorded in the <Link href="/quality" className="underline">Quality records</Link> page.
        </p>
      </div>

      {!ready && <div className="text-sm text-muted-foreground">Loading approvals...</div>}

      {QMS_ENABLED && (
        <div className="flex flex-wrap gap-2">
          <ScorecardButton busy={busy} onA3={a3Kpi} />
          <AgendaButton />
        </div>
      )}
      {QMS_ENABLED && <CostOfPoorQuality />}

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard title="Fit approval pass rate" note="Share of fit approvals that passed, by month. Resubmissions count as a fail." busy={busy} onA3={() => a3Stage("Fit approval", fit, FIT_TARGET)}>
          {lineChart(fit, FIT_TARGET)}
        </ChartCard>
        <ChartCard title="PPS approval pass rate" note="Share of pre-production sample approvals that passed, by month." busy={busy} onA3={() => a3Stage("PPS approval", pps, PPS_TARGET)}>
          {lineChart(pps, PPS_TARGET)}
        </ChartCard>
        <ChartCard title="DC reject rate" note="Units the distribution centre rejected as a share of units dispatched, by month." busy={busy} onA3={a3Dc}>
          {dc.every((d) => d.rate === null) ? (
            <Empty text="No dispatches recorded in these months yet" />
          ) : (
            <ResponsiveContainer width="100%" height={200}>
              <BarChart data={dc} margin={{ top: 16, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                <YAxis unit="%" tick={{ fontSize: 11 }} width={42} />
                <Tooltip formatter={(v: any) => (v === null ? "no data" : v + "%")} />
                <ReferenceLine y={DC_TARGET} stroke={grey} strokeDasharray="4 4" label={{ value: "Target " + DC_TARGET + "%", fontSize: 10, fill: grey, position: "insideTopRight" }} />
                <Bar dataKey="rate" fill={ink} radius={[3, 3, 0, 0]}>
                  <LabelList dataKey="rate" position="top" fontSize={10} formatter={(v: any) => (v === null || v === undefined ? "" : v + "%")} />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          )}
        </ChartCard>
        <ChartCard title="Orders dispatched in full" note="Share of dispatched orders where the quantity sent matched the quantity ordered, by month." busy={busy} onA3={a3Full}>
          {lineChart(full, FULL_TARGET)}
        </ChartCard>
        <div className="lg:col-span-2">
          <ChartCard title="Defects found in audits, last 8 weeks" note={pareto.total ? pareto.total + " units found. The biggest bars are where to start." : "From RBA, internal and customer audit findings."} busy={busy} onA3={a3Pareto}>
            {pareto.rows.length === 0 ? (
              <Empty text="No audit findings recorded in the last 8 weeks" />
            ) : (
              <ResponsiveContainer width="100%" height={Math.max(180, pareto.rows.length * 34)}>
                <BarChart data={pareto.rows} layout="vertical" margin={{ top: 4, right: 40, left: 8, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                  <XAxis type="number" tick={{ fontSize: 11 }} />
                  <YAxis type="category" dataKey="defect" width={190} tick={{ fontSize: 11 }} />
                  <Tooltip formatter={(v: any, _n: any, p: any) => v + " units (" + p.payload.pct + "%)"} />
                  <Bar dataKey="qty" fill={ink} radius={[0, 3, 3, 0]}>
                    <LabelList dataKey="qty" position="right" fontSize={10} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </ChartCard>
        </div>
        {QMS_ENABLED && <div className="lg:col-span-2">
          <ChartCard title="Defects by reason code" note="From the QMS: the daily quality log, the inspection forms and the non-conformance register, over the period chosen below. The same reason codes are used everywhere, so they add up." busy={busy} onA3={a3Coded}>
            {coded.rows.length === 0 ? (
              <Empty text="No coded defects in this period. Use the daily quality log (Production Robot, Huddle) and the inspection forms." />
            ) : (
              <ResponsiveContainer width="100%" height={Math.max(160, coded.rows.length * 32)}>
                <BarChart data={coded.rows} layout="vertical" margin={{ top: 4, right: 24, left: 8, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                  <XAxis type="number" tick={{ fontSize: 11 }} allowDecimals={false} />
                  <YAxis type="category" dataKey="defect" width={190} tick={{ fontSize: 11 }} />
                  <Tooltip formatter={(v: any, _n: any, p: any) => v + " (" + (p && p.payload ? p.payload.pct : 0) + "%)"} />
                  <Bar dataKey="qty" name="Count" fill={ink} radius={[0, 3, 3, 0]}><LabelList dataKey="qty" position="right" style={{ fontSize: 11 }} /></Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </ChartCard>
        </div>}
        <div className="lg:col-span-2">
          <ChartCard title="Rejects and reworks per phase" note="From the job card results typed in on the Critical Path. Reject rate is rejects as a share of units in (or units out plus rejects when units in is blank)." busy={busy} onA3={a3Phases}>
            <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
              <span className="text-muted-foreground">Period</span>
              {[{ d: 30, l: "30 days" }, { d: 90, l: "90 days" }, { d: 365, l: "12 months" }, { d: 0, l: "All" }].map((o) => (
                <button key={o.d} type="button" onClick={() => setDays(o.d)} className={"rounded border px-2 py-0.5 text-xs " + (days === o.d ? "bg-primary text-white" : "hover:bg-muted")}>{o.l}</button>
              ))}
            </div>
            {!phaseHasData ? (
              <Empty text="No job card results in this period. Type them in on the Critical Path with Job card results." />
            ) : (
              <>
                <ResponsiveContainer width="100%" height={220}>
                  <BarChart data={phaseStats} margin={{ top: 16, right: 12, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="phase" tick={{ fontSize: 11 }} />
                    <YAxis unit="%" tick={{ fontSize: 11 }} width={42} />
                    <Tooltip formatter={(v: any) => (v === null ? "no data" : v + "%")} />
                    <Bar dataKey="rejectPct" name="Reject rate" fill={ink} radius={[3, 3, 0, 0]} />
                    <Bar dataKey="reworkPct" name="Rework rate" fill="#d9a3a3" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left text-xs  text-muted-foreground">
                        <th className="py-1 pr-3">Phase</th><th className="py-1 pr-3 text-right">Orders</th><th className="py-1 pr-3 text-right">Units in</th><th className="py-1 pr-3 text-right">Units out</th>
                        <th className="py-1 pr-3 text-right">Rejects</th><th className="py-1 pr-3 text-right">Reject %</th><th className="py-1 pr-3 text-right">Reworks</th><th className="py-1 pr-3 text-right">Rework %</th><th className="py-1 text-right">Average hours</th>
                      </tr>
                    </thead>
                    <tbody>
                      {phaseStats.map((x) => (
                        <tr key={x.phase} className="border-t">
                          <td className="py-1 pr-3 font-medium">{x.phase}</td>
                          <td className="py-1 pr-3 text-right font-mono">{x.orders}</td>
                          <td className="py-1 pr-3 text-right font-mono">{x.unitsIn || "-"}</td>
                          <td className="py-1 pr-3 text-right font-mono">{x.unitsOut || "-"}</td>
                          <td className="py-1 pr-3 text-right font-mono">{x.orders ? x.rejects : "-"}</td>
                          <td className="py-1 pr-3 text-right font-mono">{x.rejectPct === null ? "-" : x.rejectPct + "%"}</td>
                          <td className="py-1 pr-3 text-right font-mono">{x.orders ? x.reworks : "-"}</td>
                          <td className="py-1 pr-3 text-right font-mono">{x.reworkPct === null ? "-" : x.reworkPct + "%"}</td>
                          <td className="py-1 text-right font-mono">{x.avgHours === null ? "-" : x.avgHours}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </ChartCard>
        </div>
      </div>

      <p className="text-xs text-muted-foreground">
        Targets on the graphs (Fit and PPS {FIT_TARGET}%, DC rejects {DC_TARGET}%, in full {FULL_TARGET}%) are starting points. A3 reports opened from here say so, so the team can confirm or change them.
      </p>
    </div>
  );
}
