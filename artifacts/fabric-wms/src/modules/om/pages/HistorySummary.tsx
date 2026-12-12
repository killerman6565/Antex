import { useMemo, useState } from "react";
import { useOrders } from "@/modules/om/hooks/use-orders";
import { format, differenceInDays, parseISO, isValid, isWithinInterval, startOfDay, endOfDay } from "date-fns";
import { Loader2, History, Activity } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { OrderLink } from "@/modules/om/components/orders/OrderLink";

const ORDER_TYPES = ["Stitch", "CMT", "Full Supply"] as const;

interface MonthlyKPI {
  monthKey: string;
  monthLabel: string;
  orderCount: number;
  totalUnits: number;
  otifCount: number;
  otifPct: number;
  avgTurnaround: number;
  byType: Record<string, number>;
}

interface ProductionRow {
  id: string;
  orderNo: string;
  client: string;
  styleName: string;
  colour: string;
  garmentType: string;
  orderType: string;
  dispatchedQuantity: number;
  dispatchedDate: string;
  materialDeliveryDate: string;
  daysInProduction: number;
  avgDailyOutput: number;
}

export default function HistorySummary() {
  const { data: orders = [], isLoading } = useOrders();

  const [prodFrom, setProdFrom] = useState("");
  const [prodTo, setProdTo]     = useState("");
  const [prodLine, setProdLine] = useState("All");

  const garmentLines = useMemo(() => {
    const lines = new Set<string>();
    orders.forEach((o: any) => { if (o.garmentType) lines.add(o.garmentType); });
    return ["All", ...Array.from(lines).sort()];
  }, [orders]);

  const monthlyKPIs = useMemo((): MonthlyKPI[] => {
    const dispatched = orders.filter((o: any) => o.status === "Dispatched" && o.dispatchedDate && o.deliveryDate && !o.noDeliveryDate);

    const groups: Record<string, any[]> = {};
    for (const order of dispatched) {
      const key = format(parseISO(order.deliveryDate), "yyyy-MM");
      if (!groups[key]) groups[key] = [];
      groups[key].push(order);
    }

    return Object.entries(groups)
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([key, monthOrders]) => {
        const onTime = monthOrders.filter((o: any) => o.isOnTimeFull).length;
        const turnaroundDays = monthOrders
          .filter((o: any) => o.materialDeliveryDate)
          .map((o: any) => differenceInDays(parseISO(o.dispatchedDate), parseISO(o.materialDeliveryDate)))
          .filter((d: number) => d >= 0);

        const byType: Record<string, number> = {};
        for (const type of ORDER_TYPES) {
          byType[type] = monthOrders.filter((o: any) => o.orderType === type).length;
        }

        return {
          monthKey: key,
          monthLabel: format(parseISO(key + "-01"), "MMMM yyyy"),
          orderCount: monthOrders.length,
          totalUnits: monthOrders.reduce((s: number, o: any) => s + (o.dispatchedQuantity || 0), 0),
          otifCount: onTime,
          otifPct: monthOrders.length > 0 ? Math.round((onTime / monthOrders.length) * 100) : 0,
          avgTurnaround: turnaroundDays.length > 0
            ? Math.round(turnaroundDays.reduce((a: number, b: number) => a + b, 0) / turnaroundDays.length)
            : 0,
          byType,
        };
      });
  }, [orders]);

  const totals = useMemo(() => {
    const byType: Record<string, number> = {};
    for (const type of ORDER_TYPES) {
      byType[type] = monthlyKPIs.reduce((s, m) => s + (m.byType[type] || 0), 0);
    }
    return {
      orderCount: monthlyKPIs.reduce((s, m) => s + m.orderCount, 0),
      totalUnits: monthlyKPIs.reduce((s, m) => s + m.totalUnits, 0),
      overallOtif: monthlyKPIs.reduce((s, m) => s + m.otifCount, 0),
      avgTurnaround: monthlyKPIs.length > 0
        ? Math.round(monthlyKPIs.reduce((s, m) => s + m.avgTurnaround, 0) / monthlyKPIs.length)
        : 0,
      byType,
    };
  }, [monthlyKPIs]);

  const overallOtifPct = totals.orderCount > 0
    ? Math.round((totals.overallOtif / totals.orderCount) * 100)
    : 0;

  const productionRows = useMemo((): ProductionRow[] => {
    const fromDate = prodFrom ? startOfDay(parseISO(prodFrom)) : null;
    const toDate   = prodTo   ? endOfDay(parseISO(prodTo))     : null;

    return orders
      .filter((o: any) => {
        if (o.status !== "Dispatched") return false;
        if (!o.dispatchedDate) return false;
        const startRaw = o.productionStartDate || o.materialDeliveryDate;
        const endRaw   = o.productionEndDate   || o.dispatchedDate;
        if (!startRaw || !endRaw) return false;
        const start    = parseISO(startRaw);
        const end      = parseISO(endRaw);
        if (!isValid(start) || !isValid(end)) return false;
        if (differenceInDays(end, start) < 0) return false;
        const dispatched = parseISO(o.dispatchedDate);
        if (!isValid(dispatched)) return false;
        if (fromDate && dispatched < fromDate) return false;
        if (toDate   && dispatched > toDate)   return false;
        if (prodLine !== "All" && o.garmentType !== prodLine) return false;
        return true;
      })
      .map((o: any) => {
        const startDate = o.productionStartDate || o.materialDeliveryDate;
        const endDate   = o.productionEndDate   || o.dispatchedDate;
        const days = differenceInDays(parseISO(endDate), parseISO(startDate));
        const qty  = o.dispatchedQuantity || 0;
        return {
          id:                   o.id,
          orderNo:              o.orderNo,
          client:               o.client,
          styleName:            o.styleName,
          colour:               o.colour,
          garmentType:          o.garmentType,
          orderType:            o.orderType,
          dispatchedQuantity:   qty,
          dispatchedDate:       o.dispatchedDate,
          productionStartDate:  startDate,
          productionEndDate:    endDate,
          daysInProduction:     days,
          avgDailyOutput:       days > 0 ? Math.round(qty / days) : qty,
        };
      })
      .sort((a, b) => b.dispatchedDate.localeCompare(a.dispatchedDate));
  }, [orders, prodFrom, prodTo]);

  const prodSummary = useMemo(() => {
    if (!productionRows.length) return { avgDays: 0, avgOutput: 0, totalUnits: 0, count: 0 };
    const count      = productionRows.length;
    const totalUnits = productionRows.reduce((s, r) => s + r.dispatchedQuantity, 0);
    const avgDays    = Math.round(productionRows.reduce((s, r) => s + r.daysInProduction, 0) / count);
    const avgOutput  = Math.round(productionRows.reduce((s, r) => s + r.avgDailyOutput, 0) / count);
    return { avgDays, avgOutput, totalUnits, count };
  }, [productionRows]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-display font-semibold text-foreground">Historical Performance</h1>
        <p className="text-muted-foreground mt-1 text-sm">Monthly KPI history grouped by delivery date. OTIF = dispatched on time &amp; in full vs. orders due that month.</p>
      </div>

      {isLoading ? (
        <div className="p-12 text-center text-muted-foreground">
          <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2" />
          Loading history...
        </div>
      ) : monthlyKPIs.length === 0 ? (
        <div className="rounded-xl border bg-background p-12 text-center">
          <div className="flex flex-col items-center gap-3 text-muted-foreground">
            <History className="w-10 h-10 opacity-30" />
            <p className="font-medium text-base">No dispatch history yet</p>
            <p className="text-sm">KPIs will appear here once orders have been dispatched.</p>
          </div>
        </div>
      ) : (
        <>
          {/* Summary Cards */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="rounded-xl border bg-card p-5 space-y-1">
              <p className="text-xs text-muted-foreground font-semibold">Total Orders</p>
              <p className="text-3xl font-display font-semibold text-foreground" data-testid="stat-total-orders">{totals.orderCount}</p>
              <p className="text-xs text-muted-foreground">all time dispatched</p>
            </div>
            <div className="rounded-xl border bg-card p-5 space-y-1">
              <p className="text-xs text-muted-foreground font-semibold">Total Units</p>
              <p className="text-3xl font-display font-semibold text-foreground" data-testid="stat-total-units">{totals.totalUnits.toLocaleString()}</p>
              <p className="text-xs text-muted-foreground">individual garments</p>
            </div>
            <div className="rounded-xl border bg-card p-5 space-y-1">
              <p className="text-xs text-muted-foreground font-semibold">Overall OTIF</p>
              <p className={`text-3xl font-display font-semibold ${overallOtifPct >= 80 ? "text-green-600" : overallOtifPct >= 60 ? "text-amber-600" : "text-destructive"}`} data-testid="stat-overall-otif">{overallOtifPct}%</p>
              <p className="text-xs text-muted-foreground">{totals.overallOtif} of {totals.orderCount} on time &amp; full</p>
            </div>
            <div className="rounded-xl border bg-card p-5 space-y-1">
              <p className="text-xs text-muted-foreground font-semibold">Avg Turnaround</p>
              <p className="text-3xl font-display font-semibold text-foreground" data-testid="stat-avg-turnaround">{totals.avgTurnaround}</p>
              <p className="text-xs text-muted-foreground">days (mat. delivery → dispatch)</p>
            </div>
          </div>

          {/* Monthly Table */}
          <div className="rounded-xl border overflow-hidden bg-background">
            <div className="overflow-auto max-h-[480px]">
              <table className="w-full text-sm text-left">
                <thead className="bg-secondary/50 text-secondary-foreground font-medium  text-xs">
                  <tr>
                    <th className="px-4 py-3 whitespace-nowrap">Delivery Month</th>
                    <th className="px-4 py-3 text-right whitespace-nowrap">Orders</th>
                    <th className="px-4 py-3 text-right whitespace-nowrap">Units</th>
                    <th className="px-4 py-3 text-right whitespace-nowrap">OTIF %</th>
                    <th className="px-4 py-3 text-right whitespace-nowrap">Avg Days</th>
                    {ORDER_TYPES.map(t => (
                      <th key={t} className="px-4 py-3 text-right whitespace-nowrap">{t}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {monthlyKPIs.map((row) => (
                    <tr key={row.monthKey} className="hover:bg-muted/20 transition-colors" data-testid={`row-history-${row.monthKey}`}>
                      <td className="px-4 py-3 font-semibold text-foreground whitespace-nowrap">{row.monthLabel}</td>
                      <td className="px-4 py-3 text-right font-medium">{row.orderCount}</td>
                      <td className="px-4 py-3 text-right font-medium">{row.totalUnits.toLocaleString()}</td>
                      <td className="px-4 py-3 text-right">
                        <span className={`font-semibold ${row.otifPct >= 80 ? "text-green-600" : row.otifPct >= 60 ? "text-amber-600" : "text-destructive"}`}>
                          {row.otifPct}%
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right font-medium">{row.avgTurnaround}</td>
                      {ORDER_TYPES.map(t => (
                        <td key={t} className="px-4 py-3 text-right text-muted-foreground">
                          {row.byType[t] || 0}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-secondary/30 border-t-2 border-border font-semibold text-sm">
                  <tr>
                    <td className="px-4 py-3 text-foreground">All Time</td>
                    <td className="px-4 py-3 text-right">{totals.orderCount}</td>
                    <td className="px-4 py-3 text-right">{totals.totalUnits.toLocaleString()}</td>
                    <td className={`px-4 py-3 text-right ${overallOtifPct >= 80 ? "text-green-600" : overallOtifPct >= 60 ? "text-amber-600" : "text-destructive"}`}>{overallOtifPct}%</td>
                    <td className="px-4 py-3 text-right">{totals.avgTurnaround}</td>
                    {ORDER_TYPES.map(t => (
                      <td key={t} className="px-4 py-3 text-right">{totals.byType[t] || 0}</td>
                    ))}
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          {/* ── Production Analysis Section ───────────────────────────────── */}
          <div className="space-y-4 pt-2">
            <div className="flex items-center gap-2">
              <Activity className="w-5 h-5 text-primary" />
              <h2 className="text-lg font-display font-semibold text-foreground">Production Analysis</h2>
            </div>
            <p className="text-sm text-muted-foreground -mt-2">
              Days in production (material delivery → dispatch) and average daily output per order.
            </p>

            {/* Filters */}
            <div className="flex flex-wrap items-end gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="prod-from" className="text-xs text-muted-foreground font-semibold">
                  Dispatched from
                </Label>
                <Input
                  id="prod-from"
                  type="date"
                  value={prodFrom}
                  onChange={(e) => setProdFrom(e.target.value)}
                  className="w-44 h-9 text-sm"
                  data-testid="input-prod-from"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="prod-to" className="text-xs text-muted-foreground font-semibold">
                  Dispatched to
                </Label>
                <Input
                  id="prod-to"
                  type="date"
                  value={prodTo}
                  onChange={(e) => setProdTo(e.target.value)}
                  className="w-44 h-9 text-sm"
                  data-testid="input-prod-to"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground font-semibold">
                  Line
                </Label>
                <Select value={prodLine} onValueChange={setProdLine}>
                  <SelectTrigger className="w-44 h-9 text-sm" data-testid="select-prod-line">
                    <SelectValue placeholder="All lines" />
                  </SelectTrigger>
                  <SelectContent>
                    {garmentLines.map((l) => (
                      <SelectItem key={l} value={l}>{l === "All" ? "All lines" : l}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {(prodFrom || prodTo || prodLine !== "All") && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-9 text-muted-foreground hover:text-foreground"
                  onClick={() => { setProdFrom(""); setProdTo(""); setProdLine("All"); }}
                  data-testid="button-clear-prod-filter"
                >
                  Clear filters
                </Button>
              )}
            </div>

            {/* Summary KPI strip */}
            {productionRows.length > 0 && (
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <div className="rounded-xl border bg-card p-4 space-y-0.5">
                  <p className="text-xs text-muted-foreground font-semibold">Orders</p>
                  <p className="text-2xl font-display font-semibold text-foreground" data-testid="prod-stat-count">{prodSummary.count}</p>
                  <p className="text-xs text-muted-foreground">in selected range</p>
                </div>
                <div className="rounded-xl border bg-card p-4 space-y-0.5">
                  <p className="text-xs text-muted-foreground font-semibold">Total Units</p>
                  <p className="text-2xl font-display font-semibold text-foreground" data-testid="prod-stat-units">{prodSummary.totalUnits.toLocaleString()}</p>
                  <p className="text-xs text-muted-foreground">dispatched garments</p>
                </div>
                <div className="rounded-xl border bg-card p-4 space-y-0.5">
                  <p className="text-xs text-muted-foreground font-semibold">Avg Days in Production</p>
                  <p className="text-2xl font-display font-semibold text-foreground" data-testid="prod-stat-avg-days">{prodSummary.avgDays}</p>
                  <p className="text-xs text-muted-foreground">mat. delivery → dispatch</p>
                </div>
                <div className="rounded-xl border bg-card p-4 space-y-0.5">
                  <p className="text-xs text-muted-foreground font-semibold">Avg Daily Output</p>
                  <p className="text-2xl font-display font-semibold text-primary" data-testid="prod-stat-avg-output">{prodSummary.avgOutput.toLocaleString()}</p>
                  <p className="text-xs text-muted-foreground">units / day avg</p>
                </div>
              </div>
            )}

            {/* Per-order table */}
            {productionRows.length === 0 ? (
              <div className="rounded-xl border bg-background p-10 text-center text-muted-foreground text-sm">
                No dispatched orders with material delivery dates in the selected range.
              </div>
            ) : (
              <div className="rounded-xl border overflow-hidden bg-background">
                <div className="overflow-auto max-h-[560px]">
                  <table className="w-full text-sm text-left" data-testid="production-analysis-table">
                    <thead className="bg-secondary/50 text-secondary-foreground font-medium  text-xs">
                      <tr>
                        <th className="px-4 py-3 whitespace-nowrap">Order No</th>
                        <th className="px-4 py-3 whitespace-nowrap">Client</th>
                        <th className="px-4 py-3 whitespace-nowrap">Style</th>
                        <th className="px-4 py-3 whitespace-nowrap">Colour</th>
                        <th className="px-4 py-3 whitespace-nowrap">Type</th>
                        <th className="px-4 py-3 text-right whitespace-nowrap">Prod. Start</th>
                        <th className="px-4 py-3 text-right whitespace-nowrap">Prod. End</th>
                        <th className="px-4 py-3 text-right whitespace-nowrap">Days in Prod.</th>
                        <th className="px-4 py-3 text-right whitespace-nowrap">Qty Dispatched</th>
                        <th className="px-4 py-3 text-right whitespace-nowrap">Avg Daily Output</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {productionRows.map((row) => (
                        <tr
                          key={row.id}
                          className="hover:bg-muted/20 transition-colors"
                          data-testid={`row-prod-${row.id}`}
                        >
                          <td className="px-4 py-3 font-semibold text-foreground whitespace-nowrap"><OrderLink id={row.id}>{row.orderNo}</OrderLink></td>
                          <td className="px-4 py-3 whitespace-nowrap">{row.client}</td>
                          <td className="px-4 py-3 whitespace-nowrap">{row.styleName}</td>
                          <td className="px-4 py-3 whitespace-nowrap text-muted-foreground">{row.colour}</td>
                          <td className="px-4 py-3 whitespace-nowrap text-muted-foreground">{row.orderType}</td>
                          <td className="px-4 py-3 text-right whitespace-nowrap text-muted-foreground">
                            {row.productionStartDate ? format(parseISO(row.productionStartDate), "dd MMM yyyy") : <span className="text-xs">—</span>}
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap text-muted-foreground">
                            {row.productionEndDate ? format(parseISO(row.productionEndDate), "dd MMM yyyy") : <span className="text-xs">—</span>}
                          </td>
                          <td className="px-4 py-3 text-right font-medium">
                            <span className={row.daysInProduction > 30 ? "text-amber-600" : "text-foreground"}>
                              {row.daysInProduction}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right font-medium">{row.dispatchedQuantity.toLocaleString()}</td>
                          <td className="px-4 py-3 text-right font-semibold text-primary">
                            {row.avgDailyOutput.toLocaleString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="bg-secondary/30 border-t-2 border-border font-semibold text-sm">
                      <tr>
                        <td colSpan={7} className="px-4 py-3 text-foreground">
                          {productionRows.length} order{productionRows.length !== 1 ? "s" : ""}
                        </td>
                        <td className="px-4 py-3 text-right">{prodSummary.avgDays} avg</td>
                        <td className="px-4 py-3 text-right">{prodSummary.totalUnits.toLocaleString()}</td>
                        <td className="px-4 py-3 text-right text-primary">{prodSummary.avgOutput.toLocaleString()} avg</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
