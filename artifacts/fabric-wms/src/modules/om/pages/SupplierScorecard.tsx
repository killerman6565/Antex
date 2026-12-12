import { useState, useMemo } from "react";
import { useOrders } from "@/modules/om/hooks/use-orders";
import { format, parseISO } from "date-fns";
import { Download, Award, AlertTriangle, Package, FileText, CheckSquare, Square, Star } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { MATERIAL_REASONS, TRIM_REASONS } from "@/modules/om/lib/lateReasons";

const MATERIAL_ISSUE_REASONS = MATERIAL_REASONS;
const TRIM_ISSUE_REASONS = TRIM_REASONS;

function hasMaterialIssue(o: any) {
  return MATERIAL_ISSUE_REASONS.includes(o.lateReason || "");
}
function hasTrimIssue(o: any) {
  return o.trimsOnTime === false || TRIM_ISSUE_REASONS.includes(o.lateReason || "");
}
function scoreLabel(score: number) {
  if (score >= 90) return { label: "Excellent ★",       color: "#25948e", bg: "#f1fcfb", border: "#c2f0ee" };
  if (score >= 80) return { label: "Needs improvement ⚠", color: "#d99306", bg: "#fef8eb", border: "#fcd68b" };
  return { label: "Poor performance",  color: "#dc2626", bg: "#fef2f2", border: "#fecaca" };
}

function generateReport(
  selectedSuppliers: string[],
  supplierRows: any[],
  monthOrders: any[],
  monthDisplayLabel: string,
  logoUrl: string
) {
  const today = format(new Date(), "d MMMM yyyy");

  const suppliersHtml = selectedSuppliers.map((supplier, idx) => {
    const row = supplierRows.find((r: any) => r.supplier === supplier);
    if (!row) return "";
    const orders = (monthOrders as any[]).filter(o => o.client === supplier);
    const sl = scoreLabel(row.score);
    const isLast = idx === selectedSuppliers.length - 1;

    const ordersRows = orders.map((o: any, i: number) => {
      const matIssue = hasMaterialIssue(o);
      const trimIss = hasTrimIssue(o);
      const rowBg = i % 2 === 0 ? "#ffffff" : "#f9fafc";
      return `
        <tr style="background:${rowBg};">
          <td style="padding:6px 10px;border-bottom:1px solid #f2f4f8;color:#141b25;font-size:12px;">${o.orderNo || "—"}</td>
          <td style="padding:6px 10px;border-bottom:1px solid #f2f4f8;color:#334155;font-size:12px;">${o.styleName || "—"}</td>
          <td style="padding:6px 10px;border-bottom:1px solid #f2f4f8;color:#334155;font-size:12px;">${o.colour || "—"}</td>
          <td style="padding:6px 10px;border-bottom:1px solid #f2f4f8;color:#334155;font-size:12px;text-align:center;">${o.deliveryDate || "—"}</td>
          <td style="padding:6px 10px;border-bottom:1px solid #f2f4f8;text-align:center;font-size:12px;color:${matIssue ? "#d99306" : "#94a3b8"};">${matIssue ? (o.lateReason || "Issue") : "—"}</td>
          <td style="padding:6px 10px;border-bottom:1px solid #f2f4f8;text-align:center;font-size:12px;color:${trimIss ? "#dc2626" : "#94a3b8"};">${trimIss ? "Yes" : "—"}</td>
        </tr>`;
    }).join("");

    return `
      <div style="page-break-after:${isLast ? "avoid" : "always"};padding:40px 48px;">
        <!-- Header -->
        <div style="display:flex;align-items:center;justify-content:space-between;border-bottom:3px solid #141b25;padding-bottom:18px;margin-bottom:28px;">
          <div style="display:flex;align-items:center;gap:14px;">
            <div>
              <div style="font-size:20px;font-weight:800;color:#141b25;letter-spacing:-0.3px;">ORDER MANAGEMENT</div>
              <div style="font-size:12px;color:#64748b;margin-top:2px;">Supplier Scorecard — ${monthDisplayLabel}</div>
            </div>
          </div>
          <div style="text-align:right;">
            <div style="font-size:11px;color:#94a3b8;">Generated: ${today}</div>
          </div>
        </div>

        <!-- Supplier name -->
        <div style="margin-bottom:22px;">
          <div style="font-size:11px;font-weight:600;color:#64748b;text-transform:uppercase;letter-spacing:0.08em;margin-bottom:4px;">Supplier</div>
          <div style="font-size:24px;font-weight:800;color:#141b25;">${supplier}</div>
        </div>

        <!-- KPI row -->
        <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-bottom:20px;">
          <div style="background:#f9fafc;border:1px solid #e2e8f0;border-radius:10px;padding:16px;">
            <div style="font-size:10px;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:0.07em;margin-bottom:6px;">Total Orders</div>
            <div style="font-size:30px;font-weight:800;color:#141b25;line-height:1;">${row.total}</div>
            <div style="font-size:11px;color:#94a3b8;margin-top:4px;">for this period</div>
          </div>
          <div style="background:#fff9ed;border:1px solid #fde2ab;border-radius:10px;padding:16px;">
            <div style="font-size:10px;font-weight:700;color:#9a3412;text-transform:uppercase;letter-spacing:0.07em;margin-bottom:6px;">Material Issues</div>
            <div style="font-size:30px;font-weight:800;color:#c2410c;line-height:1;">${row.materialIssues}</div>
            <div style="font-size:11px;color:#c2410c;margin-top:4px;">delay, shortage or reject</div>
          </div>
          <div style="background:#fef2f2;border:1px solid #fecaca;border-radius:10px;padding:16px;">
            <div style="font-size:10px;font-weight:700;color:#991b1b;text-transform:uppercase;letter-spacing:0.07em;margin-bottom:6px;">Trim Issues</div>
            <div style="font-size:30px;font-weight:800;color:#dc2626;line-height:1;">${row.trimIssues}</div>
            <div style="font-size:11px;color:#dc2626;margin-top:4px;">late or short delivery</div>
          </div>
        </div>

        <!-- Score banner -->
        <div style="background:${sl.bg};border:1.5px solid ${sl.border};border-radius:10px;padding:16px 22px;margin-bottom:28px;">
          <div style="font-size:10px;font-weight:700;color:${sl.color};text-transform:uppercase;letter-spacing:0.07em;margin-bottom:6px;">Overall Supplier Reliability</div>
          <div style="font-size:48px;font-weight:900;color:${sl.color};line-height:1;">${row.score}%</div>
        </div>

        <!-- Order breakdown -->
        <div style="font-size:11px;font-weight:700;color:#141b25;text-transform:uppercase;letter-spacing:0.08em;margin-bottom:10px;">Order Breakdown</div>
        <table style="width:100%;border-collapse:collapse;">
          <thead>
            <tr style="background:#f2f4f8;">
              <th style="text-align:left;padding:8px 10px;font-size:10px;font-weight:700;color:#475569;text-transform:uppercase;letter-spacing:0.05em;border-bottom:1px solid #e2e8f0;">Order No</th>
              <th style="text-align:left;padding:8px 10px;font-size:10px;font-weight:700;color:#475569;text-transform:uppercase;letter-spacing:0.05em;border-bottom:1px solid #e2e8f0;">Style</th>
              <th style="text-align:left;padding:8px 10px;font-size:10px;font-weight:700;color:#475569;text-transform:uppercase;letter-spacing:0.05em;border-bottom:1px solid #e2e8f0;">Colour</th>
              <th style="text-align:center;padding:8px 10px;font-size:10px;font-weight:700;color:#475569;text-transform:uppercase;letter-spacing:0.05em;border-bottom:1px solid #e2e8f0;">Delivery Date</th>
              <th style="text-align:center;padding:8px 10px;font-size:10px;font-weight:700;color:#475569;text-transform:uppercase;letter-spacing:0.05em;border-bottom:1px solid #e2e8f0;">Material Issue</th>
              <th style="text-align:center;padding:8px 10px;font-size:10px;font-weight:700;color:#475569;text-transform:uppercase;letter-spacing:0.05em;border-bottom:1px solid #e2e8f0;">Trim Issue</th>
            </tr>
          </thead>
          <tbody>${ordersRows}</tbody>
        </table>

        <!-- Footer -->
        <div style="margin-top:32px;padding-top:14px;border-top:1px solid #e2e8f0;display:flex;justify-content:space-between;align-items:center;">
          <div style="font-size:10px;color:#94a3b8;">ORDER MANAGEMENT — Confidential</div>
          <div style="font-size:10px;color:#94a3b8;">${monthDisplayLabel} Scorecard</div>
        </div>
      </div>`;
  }).join("");

  const html = `<!DOCTYPE html>
<html><head>
  <meta charset="UTF-8"/>
  <title>Supplier Scorecard — ${monthDisplayLabel}</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; background: #fff; color: #141b25; }
    @media print {
      @page { margin: 0; size: A4; }
      body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    }
  </style>
</head><body>${suppliersHtml}</body></html>`;

  const win = window.open("", "_blank", "width=900,height=700");
  if (!win) return;
  win.document.write(html);
  win.document.close();
  win.focus();
  setTimeout(() => win.print(), 600);
}

export default function SupplierScorecard() {
  const { data: allOrders = [], isLoading } = useOrders();
  const [selectedMonth, setSelectedMonth] = useState<string>("current");
  const [selectedSuppliers, setSelectedSuppliers] = useState<Set<string>>(new Set());

  const currentMonth = format(new Date(), "yyyy-MM");

  const availableMonths = useMemo(() => {
    const months = new Set<string>();
    for (const o of allOrders as any[]) {
      if (o.deliveryDate) {
        try { months.add(format(parseISO(o.deliveryDate), "yyyy-MM")); } catch {}
      }
    }
    return Array.from(months).sort().reverse();
  }, [allOrders]);

  const resolvedMonth = selectedMonth === "current" ? currentMonth : selectedMonth;

  const monthDisplayLabel = resolvedMonth === "all"
    ? "All Time"
    : (() => { try { return format(parseISO(`${resolvedMonth}-01`), "MMMM yyyy"); } catch { return resolvedMonth; } })();

  const monthOrders = useMemo(() => {
    if (resolvedMonth === "all") return (allOrders as any[]).filter(o => o.deliveryDate);
    return (allOrders as any[]).filter(o => {
      if (!o.deliveryDate) return false;
      try { return format(parseISO(o.deliveryDate), "yyyy-MM") === resolvedMonth; }
      catch { return false; }
    });
  }, [allOrders, resolvedMonth]);

  const supplierRows = useMemo(() => {
    const map: Record<string, {
      total: number; onTime: number; materialIssues: number;
      trimIssues: number; problemOrders: Set<number>;
    }> = {};

    const completedOrders = (monthOrders as any[]).filter(o => o.status === "Dispatched");

    for (const o of completedOrders) {
      if (!map[o.client]) map[o.client] = { total: 0, onTime: 0, materialIssues: 0, trimIssues: 0, problemOrders: new Set() };
      const s = map[o.client];
      s.total++;
      if (o.isOnTimeFull && !o.noDeliveryDate) s.onTime++;
      if (hasMaterialIssue(o)) { s.materialIssues++; s.problemOrders.add(o.id); }
      if (hasTrimIssue(o)) { s.trimIssues++; s.problemOrders.add(o.id); }
    }

    return Object.entries(map).map(([supplier, d]) => {
      const clean = d.total - d.problemOrders.size;
      const score = d.total > 0 ? Math.round((clean / d.total) * 100) : 100;
      const otifPct = d.total > 0 ? Math.round((d.onTime / d.total) * 100) : 0;
      return { supplier, total: d.total, onTime: d.onTime, otifPct, materialIssues: d.materialIssues, trimIssues: d.trimIssues, score };
    }).sort((a, b) => b.total - a.total);
  }, [monthOrders]);

  const totals = useMemo(() => ({
    orders: monthOrders.length,
    suppliers: supplierRows.length,
    materialIssues: supplierRows.reduce((s, r) => s + r.materialIssues, 0),
    trimIssues: supplierRows.reduce((s, r) => s + r.trimIssues, 0),
  }), [monthOrders, supplierRows]);

  function toggleSupplier(supplier: string) {
    setSelectedSuppliers(prev => {
      const next = new Set(prev);
      if (next.has(supplier)) next.delete(supplier); else next.add(supplier);
      return next;
    });
  }
  function selectAll() { setSelectedSuppliers(new Set(supplierRows.map(r => r.supplier))); }
  function clearAll() { setSelectedSuppliers(new Set()); }

  async function handleGenerateReport() {
    const ordered = supplierRows.filter(r => selectedSuppliers.has(r.supplier)).map(r => r.supplier);
    const logoDataUrl = "";
    generateReport(ordered, supplierRows, monthOrders, monthDisplayLabel, logoDataUrl);
  }

  function handleExport() {
    const headers = ["Supplier", "Month", "Total Orders", "On Time", "OTIF %", "Material Issues", "Trim Issues", "Score %"];
    const rows = supplierRows.map(r => [
      r.supplier, monthDisplayLabel, r.total, r.onTime, `${r.otifPct}%`, r.materialIssues, r.trimIssues, `${r.score}%`,
    ]);
    const csv = [headers.join(","), ...rows.map(r => r.map((c: any) => `"${c}"`).join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `supplier-scorecard-${resolvedMonth}.csv`;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  const scoreBadge = (score: number) => {
    if (score >= 90) return "bg-green-50 border-green-200 text-green-700";
    if (score >= 80) return "bg-amber-50 border-amber-200 text-amber-700";
    return "bg-red-50 border-red-200 text-red-700";
  };

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-10 w-64" />
        <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
          {[1,2,3].map(i => <Skeleton key={i} className="h-24 rounded-xl" />)}
        </div>
        <Skeleton className="h-64 rounded-xl" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-semibold text-foreground">Supplier Scorecard</h1>
          <p className="text-muted-foreground mt-1 text-sm">
            Select suppliers and generate a printable scorecard report
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0 flex-wrap justify-end">
          <Select value={selectedMonth} onValueChange={v => { setSelectedMonth(v); setSelectedSuppliers(new Set()); }}>
            <SelectTrigger className="w-48" data-testid="select-scorecard-month">
              <SelectValue placeholder="Select month" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="current">Current Month</SelectItem>
              <SelectItem value="all">All Time</SelectItem>
              {availableMonths.map(m => (
                <SelectItem key={m} value={m}>
                  {(() => { try { return format(parseISO(`${m}-01`), "MMMM yyyy"); } catch { return m; } })()}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button variant="outline" size="sm" onClick={handleExport} disabled={supplierRows.length === 0} data-testid="button-export-scorecard" className="gap-2">
            <Download className="w-4 h-4" />
            Export CSV
          </Button>
        </div>
      </div>

      {/* Period + selection controls */}
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold text-foreground">Period:</span>
          <span className="text-sm text-muted-foreground bg-secondary/50 px-3 py-1 rounded-full border border-border/50">{monthDisplayLabel}</span>
        </div>
        {supplierRows.length > 0 && (
          <div className="flex items-center gap-3">
            <button onClick={selectAll} className="text-xs font-medium text-primary hover:underline flex items-center gap-1" data-testid="button-select-all">
              <CheckSquare className="w-3.5 h-3.5" /> Select all
            </button>
            <button onClick={clearAll} className="text-xs font-medium text-muted-foreground hover:underline flex items-center gap-1" data-testid="button-clear-all">
              <Square className="w-3.5 h-3.5" /> Clear
            </button>
            <Button
              onClick={handleGenerateReport}
              disabled={selectedSuppliers.size === 0}
              data-testid="button-generate-report"
              className="gap-2"
              size="sm"
            >
              <FileText className="w-4 h-4" />
              Generate Report{selectedSuppliers.size > 0 ? ` (${selectedSuppliers.size})` : ""}
            </Button>
          </div>
        )}
      </div>

      {/* KPI summary */}
      <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
        <Card className="shadow-sm border-border/50">
          <CardContent className="p-5">
            <div className="flex items-center gap-2 mb-2">
              <Package className="w-4 h-4 text-primary" />
              <span className="text-xs font-semibold text-muted-foreground">Total Orders</span>
            </div>
            <div className="text-3xl font-display font-semibold text-foreground">{totals.orders}</div>
            <div className="text-xs text-muted-foreground mt-1">{totals.suppliers} supplier{totals.suppliers !== 1 ? "s" : ""}</div>
          </CardContent>
        </Card>

        <Card className="shadow-sm border-border/50">
          <CardContent className="p-5">
            <div className="flex items-center gap-2 mb-2">
              <AlertTriangle className="w-4 h-4 text-amber-500" />
              <span className="text-xs font-semibold text-muted-foreground">Material Issues</span>
            </div>
            <div className="text-3xl font-display font-semibold text-amber-600">{totals.materialIssues}</div>
            <div className="text-xs text-muted-foreground mt-1">Delay, shortage or reject</div>
          </CardContent>
        </Card>

        <Card className="shadow-sm border-border/50">
          <CardContent className="p-5">
            <div className="flex items-center gap-2 mb-2">
              <AlertTriangle className="w-4 h-4 text-red-500" />
              <span className="text-xs font-semibold text-muted-foreground">Trim Issues</span>
            </div>
            <div className="text-3xl font-display font-semibold text-red-600">{totals.trimIssues}</div>
            <div className="text-xs text-muted-foreground mt-1">Late or short delivery</div>
          </CardContent>
        </Card>
      </div>

      {/* Scorecard table with checkboxes */}
      {supplierRows.length === 0 ? (
        <Card className="shadow-sm border-border/50">
          <CardContent className="py-16 flex flex-col items-center gap-3 text-muted-foreground">
            <Award className="w-10 h-10 opacity-20" />
            <p className="font-medium text-base">No orders found for this period</p>
            <p className="text-sm">Select a different month, or check that orders have delivery dates entered.</p>
          </CardContent>
        </Card>
      ) : (
        <Card className="shadow-sm border-border/50">
          <CardHeader className="border-b border-border/50 pb-4">
            <div className="flex items-center justify-between">
              <CardTitle className="font-display text-base">Scorecard — {monthDisplayLabel}</CardTitle>
              {selectedSuppliers.size > 0 && (
                <span className="text-xs text-muted-foreground">{selectedSuppliers.size} supplier{selectedSuppliers.size > 1 ? "s" : ""} selected</span>
              )}
            </div>
          </CardHeader>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-secondary/50 text-secondary-foreground font-medium  text-xs">
                <tr>
                  <th className="px-4 py-3 w-10"></th>
                  <th className="px-4 py-3">Supplier</th>
                  <th className="px-4 py-3 text-right">Orders</th>
                  <th className="px-4 py-3 text-right">On Time</th>
                  <th className="px-4 py-3 text-right">OTIF %</th>
                  <th className="px-4 py-3 text-right">Material Issues</th>
                  <th className="px-4 py-3 text-right">Trim Issues</th>
                  <th className="px-4 py-3 text-center">Score</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {supplierRows.map(row => {
                  const checked = selectedSuppliers.has(row.supplier);
                  return (
                    <tr
                      key={row.supplier}
                      className={`transition-colors cursor-pointer ${checked ? "bg-primary/5" : "hover:bg-muted/20"}`}
                      onClick={() => toggleSupplier(row.supplier)}
                      data-testid={`row-scorecard-${row.supplier}`}
                    >
                      <td className="px-4 py-3">
                        <Checkbox
                          checked={checked}
                          onCheckedChange={() => toggleSupplier(row.supplier)}
                          onClick={e => e.stopPropagation()}
                          data-testid={`checkbox-supplier-${row.supplier}`}
                        />
                      </td>
                      <td className="px-4 py-3 font-semibold text-foreground">{row.supplier}</td>
                      <td className="px-4 py-3 text-right font-medium">{row.total}</td>
                      <td className="px-4 py-3 text-right">{row.onTime}</td>
                      <td className="px-4 py-3 text-right text-muted-foreground">{row.otifPct}%</td>
                      <td className="px-4 py-3 text-right">
                        {row.materialIssues > 0
                          ? <span className="text-amber-600 font-semibold">{row.materialIssues}</span>
                          : <span className="text-muted-foreground">0</span>}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {row.trimIssues > 0
                          ? <span className="text-red-600 font-semibold">{row.trimIssues}</span>
                          : <span className="text-muted-foreground">0</span>}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <span className={`inline-flex items-center justify-center px-3 py-0.5 rounded-full text-xs font-semibold border ${scoreBadge(row.score)}`}>
                          {row.score}%
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="bg-secondary/30 font-semibold text-foreground border-t border-border">
                  <td className="px-4 py-3" colSpan={2}>Total</td>
                  <td className="px-4 py-3 text-right">{totals.orders}</td>
                  <td className="px-4 py-3 text-right">{supplierRows.reduce((s,r) => s + r.onTime, 0)}</td>
                  <td className="px-4 py-3 text-right text-muted-foreground">
                    {totals.orders > 0 ? `${Math.round((supplierRows.reduce((s,r) => s + r.onTime, 0) / totals.orders) * 100)}%` : "—"}
                  </td>
                  <td className="px-4 py-3 text-right text-amber-600">{totals.materialIssues}</td>
                  <td className="px-4 py-3 text-right text-red-600">{totals.trimIssues}</td>
                  <td className="px-4 py-3"></td>
                </tr>
              </tfoot>
            </table>
          </div>
        </Card>
      )}

      {/* Legend */}
      <div className="rounded-xl bg-secondary/20 border border-border/50 p-4 text-xs space-y-2">
        <p className="font-semibold text-foreground text-sm">How the score is calculated</p>
        <p className="text-muted-foreground">
          <span className="font-medium">Score %</span> = orders with no material or trim issues ÷ total orders.
          An order with both a material and trim issue counts as one problem order only.
        </p>
        <div className="flex flex-wrap gap-4 pt-1">
          <span className="font-semibold text-green-600">Green 90–100% — Excellent <Star className="ml-0.5 inline h-3.5 w-3.5 align-[-2px]" strokeWidth={1.75} aria-hidden /></span>
          <span className="font-semibold text-amber-600">Amber 80–89% — Needs improvement <AlertTriangle className="ml-0.5 inline h-3.5 w-3.5 align-[-2px]" strokeWidth={1.75} aria-hidden /></span>
          <span className="font-semibold text-red-600">Below 80% — Poor performance</span>
        </div>
      </div>
    </div>
  );
}
