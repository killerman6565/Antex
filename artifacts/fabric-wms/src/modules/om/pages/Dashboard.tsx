import { useMemo, useState } from "react";
import { useOrders } from "@/modules/om/hooks/use-orders";
import { useNextSeven, usePathItems } from "@/modules/om/hooks/use-path-data";
import { Link } from "wouter";
import { OtifGraphs } from "@/modules/om/components/dashboard/OtifGraphs";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  isBefore, startOfDay, startOfYear, startOfMonth,
  parseISO, differenceInDays, format
} from "date-fns";
import { PackageOpen, CheckCircle2, AlertTriangle, TrendingUp, Boxes, Download, CalendarClock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Legend,
  LabelList,
} from "recharts";
import { Skeleton } from "@/components/ui/skeleton";
import { KNOCK_ON_REASON, TRIM_REASONS } from "@/modules/om/lib/lateReasons";

// A dashboard tile that opens the matching Orders tab.
function TileLink({ href, label, children }: { href: string; label: string; children: React.ReactNode }) {
  return (
    <Link href={href} aria-label={"Show " + label} className="block rounded-xl transition-shadow hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-primary">
      {children}
    </Link>
  );
}

const ORDER_TYPES = ["Stitch", "CMT", "Full Supply"] as const;
const ORDER_TYPE_COLORS: Record<string, string> = {
  "Stitch": "hsl(217 91% 60%)",
  "CMT": "hsl(142 71% 45%)",
  "Full Supply": "hsl(38 92% 50%)",
};

function inPeriod(dateStr: string | null | undefined, from: Date, to: Date): boolean {
  if (!dateStr) return false;
  const d = parseISO(dateStr);
  return d >= from && d <= to;
}

function otifPct(list: any[]) {
  const eligible = list.filter(o => !o.noDeliveryDate);
  if (eligible.length === 0) return null;
  return Math.round((eligible.filter(o => o.isOnTimeFull).length / eligible.length) * 100);
}

function avgTurnaround(list: any[]) {
  const valid = list.filter(o => o.materialDeliveryDate && o.dispatchedDate);
  if (!valid.length) return null;
  const total = valid.reduce((s: number, o: any) =>
    s + differenceInDays(parseISO(o.dispatchedDate), parseISO(o.materialDeliveryDate)), 0);
  return Math.round(total / valid.length);
}

interface KpiDualCardProps {
  title: string;
  icon: React.ReactNode;
  borderColor: string;
  ytdValue: string | number;
  monthValue: string | number;
  ytdSub?: string;
  monthSub?: string;
  ytdClass?: string;
  monthClass?: string;
  testId?: string;
}

function KpiDualCard({
  title, icon, borderColor,
  ytdValue, monthValue, ytdSub, monthSub,
  ytdClass = "text-foreground", monthClass = "text-foreground", testId
}: KpiDualCardProps) {
  return (
    <Card className={` shadow-sm hover:shadow-md transition-shadow ${borderColor}`}>
      <CardHeader className="flex flex-row items-center justify-between pb-2 pt-4 px-4">
        <CardTitle className="text-sm font-medium text-muted-foreground">{title}</CardTitle>
        {icon}
      </CardHeader>
      <CardContent className="px-4 pb-4">
        <div className="grid grid-cols-2 divide-x divide-border mt-1">
          <div className="pr-3">
            <p className="text-[11px] text-muted-foreground mb-0.5 font-semibold">Year to Date</p>
            <p className={`text-2xl font-semibold font-display ${ytdClass}`} data-testid={testId ? `${testId}-ytd` : undefined}>{ytdValue}</p>
            {ytdSub && <p className="text-[11px] text-muted-foreground mt-0.5">{ytdSub}</p>}
          </div>
          <div className="pl-3">
            <p className="text-[11px] text-muted-foreground mb-0.5 font-semibold">This Month</p>
            <p className={`text-2xl font-semibold font-display ${monthClass}`} data-testid={testId ? `${testId}-month` : undefined}>{monthValue}</p>
            {monthSub && <p className="text-[11px] text-muted-foreground mt-0.5">{monthSub}</p>}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

const CSV_COLUMNS = [
  { key: "orderNo",              label: "Order No" },
  { key: "client",               label: "Client" },
  { key: "styleName",            label: "Style" },
  { key: "description",          label: "Description" },
  { key: "colour",               label: "Colour" },
  { key: "garmentType",          label: "Line" },
  { key: "orderType",            label: "Order Type" },
  { key: "status",               label: "Status" },
  { key: "orderedQuantity",      label: "Ordered" },
  { key: "cutQuantity",          label: "Cut" },
  { key: "dispatchedQuantity",   label: "Dispatched" },
  { key: "balance",              label: "Balance" },
  { key: "variances",            label: "Variances" },
  { key: "materialDeliveryDate", label: "Mat. Delivery" },
  { key: "deliveryDate",         label: "Delivery Date" },
  { key: "dispatchedDate",       label: "Dispatched Date" },
  { key: "isOnTimeFull",         label: "OTIF" },
  { key: "lateReason",           label: "Late Reason" },
  { key: "comments",             label: "Comments" },
];

function downloadCSV(orders: any[]) {
  const header = CSV_COLUMNS.map(c => c.label).join(",");
  const escape = (v: any) => {
    if (v === null || v === undefined) return "";
    const s = String(v);
    return s.includes(",") || s.includes('"') || s.includes("\n")
      ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rows = orders.map(o =>
    CSV_COLUMNS.map(c => {
      const v = o[c.key];
      if (c.key === "isOnTimeFull") return v ? "Yes" : "No";
      return escape(v);
    }).join(",")
  );
  const csv = [header, ...rows].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `orders-${format(new Date(), "yyyy-MM-dd")}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

// Critical path prediction shown on the "Next 3 orders due" box
function predPill(p: any): { text: string; cls: string } {
  if (!p) return { text: "-", cls: "bg-muted text-muted-foreground" };
  if (p.status === "late") return { text: "Tracking late by " + p.slipDays + "d", cls: "bg-red-50 text-red-800" };
  if (p.status === "not-started") return { text: "Critical path not started", cls: "bg-muted text-muted-foreground" };
  if (p.status === "no-date") return { text: "No delivery date", cls: "bg-muted text-muted-foreground" };
  return { text: "Tracking on time", cls: "bg-green-50 text-green-800" };
}

// Clients shown in the Performance Summary dropdown

export default function Dashboard() {
  const ns = useNextSeven();
  const pathItems = usePathItems();
  const { data: orders = [], isLoading } = useOrders();
  const [selectedClient, setSelectedClient] = useState<string>("");
  const CLIENTS = useMemo(() => Array.from(new Set((orders as any[]).map((o) => String(o.client || "")).filter(Boolean))).sort(), [orders]);
  const selClient = selectedClient && CLIENTS.includes(selectedClient) ? selectedClient : CLIENTS[0] || "";

  const lateReasonData = useMemo(() => {
    const currentYear = new Date().getFullYear();
    const counts: Record<string, number> = {};
    for (const o of orders as any[]) {
      if (!o.lateReason || !o.lateReason.trim()) continue;
      // A knock-on delay was caused by an earlier late step, so it is not counted again as a root cause.
      if (o.lateReason === KNOCK_ON_REASON) continue;
      const dateStr = o.dispatchedDate || o.deliveryDate;
      if (!dateStr) continue;
      try {
        if (parseISO(dateStr).getFullYear() !== currentYear) continue;
      } catch {
        continue;
      }
      counts[o.lateReason] = (counts[o.lateReason] || 0) + 1;
    }
    return Object.entries(counts)
      .sort(([, a], [, b]) => b - a)
      .map(([reason, count]) => ({ reason, count }));
  }, [orders]);

  const lateTrimsData = useMemo(() => {
    const counts: Record<string, number> = {};
    const counted = new Set<number>();
    for (const o of orders as any[]) {
      if (counted.has(o.id)) continue;
      const hasPoorTrims =
        o.trimsOnTime === false ||
        TRIM_REASONS.includes(o.lateReason || "");
      if (!hasPoorTrims) continue;
      counted.add(o.id);
      counts[o.client] = (counts[o.client] || 0) + 1;
    }
    return Object.entries(counts)
      .sort(([, a], [, b]) => b - a)
      .map(([client, count]) => ({ client, count }));
  }, [orders]);

  if (isLoading) {
    return (
      <div className="space-y-6">
        <h2 className="text-3xl font-display font-semibold text-foreground">Dashboard Overview</h2>
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map(i => <Skeleton key={i} className="h-32 rounded-xl" />)}
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          {[1, 2].map(i => <Skeleton key={i} className="h-24 rounded-xl" />)}
        </div>
        <div className="grid gap-6 md:grid-cols-3">
          {[1, 2, 3].map(i => <Skeleton key={i} className="h-24 rounded-xl" />)}
        </div>
        <div className="grid gap-6 md:grid-cols-2">
          <Skeleton className="h-[350px] rounded-xl" />
          <Skeleton className="h-[350px] rounded-xl" />
        </div>
      </div>
    );
  }

  const today = startOfDay(new Date());
  const ytdStart = startOfYear(today);
  const monthStart = startOfMonth(today);

  // ── Time-period subsets (grouped by delivery date for correct OTIF) ──────
  const dispatchedYTD = orders.filter(o => o.status === "Dispatched" && !(o as any).noDeliveryDate && inPeriod(o.deliveryDate, ytdStart, today));
  const dispatchedMonth = orders.filter(o => o.status === "Dispatched" && !(o as any).noDeliveryDate && inPeriod(o.deliveryDate, monthStart, today));

  const unitsYTD = dispatchedYTD.reduce((s, o) => s + (o.dispatchedQuantity || 0), 0);
  const unitsMonth = dispatchedMonth.reduce((s, o) => s + (o.dispatchedQuantity || 0), 0);

  const otifYTD = otifPct(dispatchedYTD);
  const otifMonth = otifPct(dispatchedMonth);

  const turnaroundYTD = avgTurnaround(dispatchedYTD);
  const turnaroundMonth = avgTurnaround(dispatchedMonth);

  // ── Snapshot KPIs (always today) ────────────────────────────────────────
  const openOrders = orders.filter(o => o.status !== "Cancelled" && o.status !== "Dispatched");
  const overdueOrders = orders.filter(o => {
    if (o.status === "Cancelled" || o.status === "Dispatched") return false;
    if ((o as any).noDeliveryDate || !o.deliveryDate) return false;
    return isBefore(new Date(o.deliveryDate), today) && o.balance > 0;
  });

  // ── Order type split (all orders) ───────────────────────────────────────
  const orderTypeSplit = ORDER_TYPES.map(type => ({
    type,
    total: orders.filter(o => (o as any).orderType === type).length,
    active: orders.filter(o => (o as any).orderType === type && o.status !== "Cancelled" && o.status !== "Dispatched").length,
    dispatched: orders.filter(o => (o as any).orderType === type && o.status === "Dispatched").length,
  }));

  // ── Charts ───────────────────────────────────────────────────────────────
  const clientDataMap = orders.reduce((acc, order) => {
    if (!acc[order.client]) acc[order.client] = 0;
    acc[order.client]++;
    return acc;
  }, {} as Record<string, number>);

  const barChartData = Object.entries(clientDataMap)
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);

  const orderTypePieData = orderTypeSplit
    .filter(t => t.total > 0)
    .map(t => ({ name: t.type, value: t.total, color: ORDER_TYPE_COLORS[t.type] }));

  const LATE_REASON_COLOURS = [
    "#90a6c3","#d99306","#ef4444","#28a19b","#475569",
    "#8fa5c3","#f9ad16","#29a39d","#7c95b8","#64748b",
  ];

  const otifFmt = (v: number | null) => v === null ? "—" : `${v}%`;
  const daysFmt = (v: number | null) => v === null ? "—" : `${v}d`;

  // -- Performance summary by client --
  const clientKey = (s: string) => (s || "").toLowerCase().replace(/[^a-z]/g, "");
  const isSelClient = (o: any) => clientKey(o.client).startsWith(clientKey(selClient));
  const clientOrders = orders.filter(isSelClient);
  const cDispYTD = dispatchedYTD.filter(isSelClient);
  const cDispMonth = dispatchedMonth.filter(isSelClient);
  const cUnitsYTD = cDispYTD.reduce((s, o) => s + (o.dispatchedQuantity || 0), 0);
  const cUnitsMonth = cDispMonth.reduce((s, o) => s + (o.dispatchedQuantity || 0), 0);
  const cOpen = openOrders.filter(isSelClient);
  const cOverdue = overdueOrders.filter(isSelClient);
  // Open orders with a required delivery date from today up to 7 days ahead
  const in7 = new Date(today.getTime() + 7 * 24 * 60 * 60 * 1000);
  const dueNext7 = openOrders.filter(o => !(o as any).noDeliveryDate && inPeriod(o.deliveryDate, today, in7));
  const cDueNext7 = dueNext7.filter(isSelClient);
  // Next 3 open orders by required delivery date (today onwards), and how many are already past due
  const openWithDate = pathItems.filter((x) => x.o.status !== "Dispatched" && x.o.status !== "Cancelled" && x.o.deliveryDate && !x.o.noDeliveryDate);
  const nextDue = openWithDate
    .filter((x) => parseISO(x.o.deliveryDate) >= today)
    .sort((a, b) => String(a.o.deliveryDate).localeCompare(String(b.o.deliveryDate)))
    .slice(0, 3);
  const pastDue = openWithDate.filter((x) => parseISO(x.o.deliveryDate) < today).length;

  return (
    <div className="space-y-8">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-3xl font-display font-semibold text-foreground">Dashboard Overview {new Date().getFullYear()}</h2>
          <p className="text-muted-foreground mt-1">Key performance indicators and order tracking.</p>
        </div>
        <div className="flex flex-col items-end gap-2 shrink-0">
          <Button
            variant="outline"
            size="sm"
            onClick={() => downloadCSV(orders)}
            disabled={orders.length === 0}
            data-testid="button-download-csv"
            className="gap-2"
          >
            <Download className="h-4 w-4" />
            Export CSV
          </Button>
          <div className="text-right text-xs text-muted-foreground space-y-0.5">
            <p><span className="font-semibold text-foreground">YTD:</span> {format(ytdStart, "MMM d, yyyy")} – Today</p>
            <p><span className="font-semibold text-foreground">This Month:</span> {format(monthStart, "MMM d")} – Today</p>
          </div>
        </div>
      </div>
      {/* Next 3 orders due */}
      <Card className="border-l-4 border-l-primary shadow-sm" data-testid="card-next-due">
        <CardHeader className="flex flex-row items-center justify-between pb-2 pt-4 px-4">
          <CardTitle className="text-sm font-semibold">Next 3 orders due</CardTitle>
          <CalendarClock className="h-5 w-5 text-primary" />
        </CardHeader>
        <CardContent className="px-4 pb-4">
          {nextDue.length === 0 ? (
            <p className="text-sm text-muted-foreground">No open orders with an upcoming delivery date.</p>
          ) : (
            <div className="grid gap-3 md:grid-cols-3">
              {nextDue.map((x) => {
                const o = x.o;
                const days = differenceInDays(parseISO(o.deliveryDate), today);
                const p = predPill(x.pred);
                return (
                  <Link key={x.id} href={"/critical-path?order=" + x.id} className="block rounded-lg border bg-card p-3 transition-colors hover:bg-muted/40" data-testid={"next-due-" + x.id}>
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-semibold">{o.orderNo}</span>
                      <span className="whitespace-nowrap text-xs font-medium">{format(parseISO(o.deliveryDate), "d MMM yyyy")}</span>
                    </div>
                    <div className="truncate text-sm" title={o.styleName}>{o.styleName}</div>
                    <div className="truncate text-xs text-muted-foreground">{o.client} | {o.colour} | {Number(o.orderedQuantity || 0).toLocaleString()} units</div>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <span className={"badge-status badge-" + String(o.status || "").toLowerCase().replace(/\s+/g, "-")}>{o.status}</span>
                      <span className={"rounded px-2 py-0.5 text-[11px] font-semibold " + p.cls}>{p.text}</span>
                    </div>
                    <div className="mt-1.5 text-[11px] text-muted-foreground">{days === 0 ? "Due today" : "Due in " + days + " day" + (days === 1 ? "" : "s")}</div>
                  </Link>
                );
              })}
            </div>
          )}
          {pastDue > 0 && (
            <p className="mt-3 text-xs text-red-700">
              {pastDue} open order{pastDue === 1 ? " is" : "s are"} already past the delivery date and not dispatched. See Overdue Orders below.
            </p>
          )}
        </CardContent>
      </Card>

      {/* KPI Cards — time-period based */}
      <div>
        <h3 className="text-xs text-muted-foreground font-semibold mb-3">Performance KPIs</h3>
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          <KpiDualCard
            title="Orders Dispatched"
            icon={<CheckCircle2 className="h-5 w-5 text-green-500" />}
            borderColor=""
            ytdValue={dispatchedYTD.length}
            monthValue={dispatchedMonth.length}
            testId="stat-dispatched"
          />
          <KpiDualCard
            title="Units Dispatched"
            icon={<Boxes className="h-5 w-5 text-green-500" />}
            borderColor=""
            ytdValue={unitsYTD.toLocaleString()}
            monthValue={unitsMonth.toLocaleString()}
            testId="stat-units"
          />
          <KpiDualCard
            title="OTIF %"
            icon={<TrendingUp className="h-5 w-5 text-primary" />}
            borderColor=""
            ytdValue={otifFmt(otifYTD)}
            monthValue={otifFmt(otifMonth)}
            ytdSub={dispatchedYTD.filter(o => !(o as any).noDeliveryDate).length ? `${dispatchedYTD.filter(o => o.isOnTimeFull && !(o as any).noDeliveryDate).length} of ${dispatchedYTD.filter(o => !(o as any).noDeliveryDate).length}` : "no dispatches"}
            monthSub={dispatchedMonth.filter(o => !(o as any).noDeliveryDate).length ? `${dispatchedMonth.filter(o => o.isOnTimeFull && !(o as any).noDeliveryDate).length} of ${dispatchedMonth.filter(o => !(o as any).noDeliveryDate).length}` : "no dispatches"}
            ytdClass={otifYTD !== null ? (otifYTD >= 80 ? "text-green-600" : otifYTD >= 60 ? "text-amber-600" : "text-destructive") : "text-muted-foreground"}
            monthClass={otifMonth !== null ? (otifMonth >= 80 ? "text-green-600" : otifMonth >= 60 ? "text-amber-600" : "text-destructive") : "text-muted-foreground"}
            testId="stat-otif"
          />
          <KpiDualCard
            title="Avg Turnaround"
            icon={<CheckCircle2 className="h-5 w-5 text-slate-500" />}
            borderColor=""
            ytdValue={daysFmt(turnaroundYTD)}
            monthValue={daysFmt(turnaroundMonth)}
            ytdSub="mat. delivery → dispatch"
            monthSub="mat. delivery → dispatch"
            testId="stat-turnaround"
          />
        </div>
      </div>

      <OtifGraphs />

      {/* Snapshot KPIs */}
      <div>
        <h3 className="text-xs text-muted-foreground font-semibold mb-3">Current Pipeline — as of today</h3>
        <div className="grid gap-4 md:grid-cols-3">
          <TileLink href="/orders?tab=active" label="Open orders">
            <Card className=" shadow-sm">
              <CardHeader className="flex flex-row items-center justify-between pb-2 pt-4 px-4">
                <CardTitle className="text-sm font-medium text-muted-foreground">Open Orders</CardTitle>
                <PackageOpen className="h-5 w-5 text-green-400" />
              </CardHeader>
              <CardContent className="px-4 pb-4">
                <div className="text-3xl font-semibold font-display" data-testid="stat-open-orders">{openOrders.length}</div>
                <p className="text-xs text-muted-foreground mt-1">In production pipeline right now</p>
              </CardContent>
            </Card>
          </TileLink>

          <TileLink href="/orders?tab=late" label="Overdue orders">
            <Card className=" shadow-sm">
              <CardHeader className="flex flex-row items-center justify-between pb-2 pt-4 px-4">
                <CardTitle className="text-sm font-medium text-muted-foreground">Overdue Orders</CardTitle>
                <AlertTriangle className="h-5 w-5 text-red-500" />
              </CardHeader>
              <CardContent className="px-4 pb-4">
                <div className="text-3xl font-semibold font-display text-red-600 dark:text-red-400" data-testid="stat-overdue-orders">{overdueOrders.length}</div>
                <p className="text-xs text-muted-foreground mt-1">Delivery date passed with outstanding balance</p>
              </CardContent>
            </Card>
          </TileLink>
          <TileLink href="/orders?tab=active&next7=1" label="Orders due in the next 7 days">
            <Card className=" shadow-sm">
              <CardHeader className="flex flex-row items-center justify-between pb-2 pt-4 px-4">
                <CardTitle className="text-sm font-medium text-muted-foreground">Orders Due in Next 7 Days</CardTitle>
                <CalendarClock className="h-5 w-5 text-amber-500" />
              </CardHeader>
              <CardContent className="px-4 pb-4">
                <div className="text-3xl font-semibold font-display text-amber-600 dark:text-amber-400" data-testid="stat-due-7-days">{ns.total}</div>
                <p className="text-xs text-muted-foreground mt-1">{ns.onTime} on time | {ns.late} tracking late | {ns.delivered} delivered</p>
              </CardContent>
            </Card>
          </TileLink>
        </div>
      </div>
      {/* Performance Summary by Client */}
      <div>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <h3 className="text-xs text-muted-foreground font-semibold">Performance Summary by Client</h3>
          <Select value={selClient} onValueChange={setSelectedClient}>
            <SelectTrigger className="w-48" data-testid="select-client"><SelectValue placeholder="Select client" /></SelectTrigger>
            <SelectContent>
              {CLIENTS.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        {clientOrders.length === 0 ? (
          <Card><CardContent className="py-8 text-center text-sm text-muted-foreground">No orders captured for {selClient} yet.</CardContent></Card>
        ) : (
          <div className="space-y-4">
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
              <KpiDualCard title="Orders Dispatched" icon={<CheckCircle2 className="h-5 w-5 text-green-500" />} borderColor="" ytdValue={cDispYTD.length} monthValue={cDispMonth.length} testId="client-stat-dispatched" />
              <KpiDualCard title="Units Dispatched" icon={<Boxes className="h-5 w-5 text-green-500" />} borderColor="" ytdValue={cUnitsYTD.toLocaleString()} monthValue={cUnitsMonth.toLocaleString()} testId="client-stat-units" />
              <KpiDualCard title="OTIF %" icon={<TrendingUp className="h-5 w-5 text-primary" />} borderColor="" ytdValue={otifFmt(otifPct(cDispYTD))} monthValue={otifFmt(otifPct(cDispMonth))} testId="client-stat-otif" />
              <KpiDualCard title="Avg Turnaround" icon={<PackageOpen className="h-5 w-5 text-slate-500" />} borderColor="" ytdValue={daysFmt(avgTurnaround(cDispYTD))} monthValue={daysFmt(avgTurnaround(cDispMonth))} testId="client-stat-turnaround" />
            </div>
            <div className="grid gap-4 md:grid-cols-3">
              <TileLink href={"/orders?tab=active&client=" + encodeURIComponent(selClient)} label={"Open orders for " + selClient}><Card className=""><CardHeader className="pb-2 px-4 pt-4"><CardTitle className="text-sm font-medium text-muted-foreground">Open Orders</CardTitle></CardHeader><CardContent className="px-4 pb-4"><div className="text-3xl font-semibold font-display">{cOpen.length}</div></CardContent></Card></TileLink>
              <TileLink href={"/orders?tab=late&client=" + encodeURIComponent(selClient)} label={"Overdue orders for " + selClient}><Card className=""><CardHeader className="pb-2 px-4 pt-4"><CardTitle className="text-sm font-medium text-muted-foreground">Overdue Orders</CardTitle></CardHeader><CardContent className="px-4 pb-4"><div className="text-3xl font-semibold font-display text-red-600 dark:text-red-400">{cOverdue.length}</div></CardContent></Card></TileLink>
              <TileLink href={"/orders?tab=active&next7=1&client=" + encodeURIComponent(selClient)} label={"Orders due in the next 7 days for " + selClient}>
                <Card className=" shadow-sm">
                  <CardHeader className="flex flex-row items-center justify-between pb-2 pt-4 px-4">
                    <CardTitle className="text-sm font-medium text-muted-foreground">Orders Due in Next 7 Days</CardTitle>
                    <CalendarClock className="h-5 w-5 text-amber-500" />
                  </CardHeader>
                  <CardContent className="px-4 pb-4">
                    <div className="text-3xl font-semibold font-display text-amber-600 dark:text-amber-400" data-testid="client-stat-due-7-days">{cDueNext7.length}</div>
                    <p className="text-xs text-muted-foreground mt-1">Required delivery date within the next 7 days</p>
                  </CardContent>
                </Card>
              </TileLink>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
