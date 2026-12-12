import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import CutCapacity from "@/components/cut-capacity";
import {
  useGetRecentActivity, getGetRecentActivityQueryKey,
  useGetRollsByFabric, getGetRollsByFabricQueryKey
} from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { Box, TriangleAlert, Activity, TrendingDown, Layers, AlertTriangle, BadgeDollarSign, Info, Settings } from "lucide-react";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell, Legend, LabelList, PieChart, Pie } from "recharts";
import { formatDate } from "@/lib/utils";
import { usePricing } from "@/lib/usePricing";
import { useMinThresholds } from "@/lib/useMinThresholds";
import { useProducts } from "@/lib/useProducts";
import { useFabricCatalogue, typeName } from "@/lib/useFabricCatalogue";
import { BinUtilisationCard } from "@/components/bin-utilisation-card";
import { Link } from "wouter";

export default function Dashboard() {
  const { data: metrics, isLoading: isMetricsLoading } = useQuery<any>({
    queryKey: ["/api/dashboard/metrics"],
    queryFn: () => fetch("/api/dashboard/metrics").then(r => r.json()),
  });

  const { data: activity, isLoading: isActivityLoading } = useGetRecentActivity({ limit: 10 }, {
    query: { queryKey: getGetRecentActivityQueryKey({ limit: 10 }) }
  });

  const { data: byFabric, isLoading: isFabricLoading } = useGetRollsByFabric({
    query: { queryKey: getGetRollsByFabricQueryKey() }
  });

  const { data: qualityIssues, isLoading: isQualityLoading } = useQuery<any[]>({
    queryKey: ["dashboard", "quality-issues"],
    queryFn: () => fetch("/api/dashboard/quality-issues").then((r) => r.json()),
  });

  const { data: byLocationType, isLoading: isLocationTypeLoading } = useQuery<{ location: string; type: string; metres: number }[]>({
    queryKey: ["dashboard", "by-location-type"],
    queryFn: () => fetch("/api/dashboard/by-location-type").then((r) => r.json()),
  });

  const { flatPrices: prices } = usePricing();
  const { thresholds } = useMinThresholds();
  const { products } = useProducts();
  const { catalogue } = useFabricCatalogue();
  const { data: aged } = useQuery<{ days: number; rolls: number; metres: number; value: number; types: { type: string; rolls: number; metres: number; value: number; oldestDays: number }[] }>({
    queryKey: ["dashboard", "aged-stock"],
    queryFn: () => fetch("/api/dashboard/aged-stock?days=90").then((r) => r.json()),
  });

  const [showAllLowFabrics, setShowAllLowFabrics] = useState(false)
  const [holdingView, setHoldingView] = useState<"value" | "metres">("value")
  const fmtMetres = (m: number) => new Intl.NumberFormat("en-ZA", { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(m) + " m";

  const hasAnyThreshold = Object.values(thresholds).some(v => v > 0);
  const thresholdsParam = useMemo(() => JSON.stringify(thresholds), [thresholds]);
  const pricesParam = useMemo(() => JSON.stringify(prices), [prices]);

  const { data: lowFabricsData, isLoading: isLowFabricsLoading } = useQuery<{ count: number; types: { type: string; remain: number; minThreshold: number; locs: string }[] }>({
    queryKey: ["/api/dashboard/low-fabrics", thresholdsParam],
    queryFn: () =>
      fetch(`/api/dashboard/low-fabrics?thresholds=${encodeURIComponent(thresholdsParam)}`).then(r => r.json()),
    enabled: hasAnyThreshold,
  });

  const holdingByFabricType = (() => {
    if (!Array.isArray(byLocationType)) return [];
    const typeMap = new Map<string, number>();
    for (const row of byLocationType) {
      const price = prices[row.type] || 0;
      const value = row.metres * price;
      typeMap.set(row.type, (typeMap.get(row.type) || 0) + value);
    }
    return Array.from(typeMap.entries())
      .map(([type, value]) => ({ type, value }))
      .sort((a, b) => b.value - a.value);
  })()

  const metresByType: Record<string, number> = {}
  if (Array.isArray(byLocationType)) for (const row of byLocationType) metresByType[row.type] = (metresByType[row.type] || 0) + row.metres
  const totalHoldingMetres = Object.values(metresByType).reduce((a, b) => a + b, 0)
  const categoryByType: Record<string, string> = {}
  for (const p of products as any[]) {
    const cat = p.garmentCategory
    if (!cat) continue
    const qual = (catalogue as any[]).find((q: any) => q.quality === p.quality && !q.archived)
    const typesOf: string[] = qual ? (qual.colours || []).filter((c: any) => !c.archived).map((c: any) => typeName(qual, c)) : (p.fabricType ? [p.fabricType] : [])
    for (const ty of typesOf) if (!categoryByType[ty]) categoryByType[ty] = cat
  }
  const isGarmentTypeLoading = !Array.isArray(byLocationType)
  const garmentMap = new Map<string, { metres: number; value: number }>()
  if (Array.isArray(byLocationType)) {
    for (const row of byLocationType) {
      const key = categoryByType[row.type] || "Not assigned"
      const cur = garmentMap.get(key) || { metres: 0, value: 0 }
      garmentMap.set(key, { metres: cur.metres + row.metres, value: cur.value + row.metres * (prices[row.type] || 0) })
    }
  }
  const garmentTotalMetres = Array.from(garmentMap.values()).reduce((s, e) => s + e.metres, 0)
  const byGarmentType = Array.from(garmentMap.entries())
    .map(([garmentType, e]) => ({ garmentType, metres: e.metres, value: e.value, pct: garmentTotalMetres > 0 ? Math.round((e.metres / garmentTotalMetres) * 1000) / 10 : 0 }))
    .sort((a, b) => b.metres - a.metres)
  const totalHoldingValue = holdingByFabricType.reduce((s, r) => s + r.value, 0);
  const anyPricesSet = Object.values(prices).some((p) => p > 0);


  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">Dashboard</h1>
          <p className="text-muted-foreground text-sm">Real-time inventory overview.</p>
        </div>
      </div>

      {/* Fabric Holding Value by Fabric Type */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between">
            <CardTitle className="text-sm font-medium flex items-center gap-2">
              <BadgeDollarSign className="h-4 w-4 text-green-700" />
              Fabric Holding Value by Fabric Type
            </CardTitle>
            <div className="inline-flex rounded-md border p-0.5 text-xs" role="group" aria-label="Show holding as">
              <button type="button" onClick={() => setHoldingView("value")} className={"rounded px-3 py-1 font-medium " + (holdingView === "value" ? "bg-green-700 text-white" : "text-muted-foreground hover:bg-muted")}>Rand</button>
              <button type="button" onClick={() => setHoldingView("metres")} className={"rounded px-3 py-1 font-medium " + (holdingView === "metres" ? "bg-green-700 text-white" : "text-muted-foreground hover:bg-muted")}>Metres</button>
            </div>
            {!anyPricesSet && (
              <Link href="/pricing">
                <span className="text-xs text-muted-foreground hover:text-foreground flex items-center gap-1 cursor-pointer underline-offset-2 hover:underline">
                  <Info className="h-3 w-3" />
                  Set fabric prices to see values
                </span>
              </Link>
            )}
          </div>
        </CardHeader>
        <CardContent>
          {isLocationTypeLoading ? (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {[0, 1, 2].map((i) => <Skeleton key={i} className="h-20 w-full" />)}
            </div>
          ) : !anyPricesSet ? (
            <div className="flex flex-col items-center justify-center h-20 text-muted-foreground text-sm gap-1">
              <p>No fabric prices configured yet.</p>
              <p className="text-xs">Go to the <Link href="/pricing"><span className="underline cursor-pointer">Settings</span></Link> tab to set price per metre for each fabric type.</p>
            </div>
          ) : (
            <div className="space-y-4">
              {holdingByFabricType.length > 0 && (
                <div className="rounded-lg border bg-slate-50 border-slate-200 px-4 py-3 flex flex-col gap-1">
                  <div className="text-xs font-medium text-muted-foreground">Total Holding</div>
                  <div className="text-3xl font-semibold tracking-tight font-mono text-slate-800">
                    {holdingView === "metres" ? fmtMetres(totalHoldingMetres) : new Intl.NumberFormat("en-ZA", { style: "currency", currency: "ZAR", minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(totalHoldingValue)}
                  </div>
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                {holdingByFabricType.map(({ type, value }) => (
                  <div key={type} className="rounded-lg border bg-muted/20 px-4 py-3 flex flex-col gap-1">
                    <div className="text-xs font-medium text-muted-foreground flex items-center gap-2">
                      <Layers className="h-3 w-3" />
                      {type}
                    </div>
                    <div className="text-2xl font-semibold tracking-tight font-mono">
                      {holdingView === "metres" ? fmtMetres(metresByType[type] || 0) : new Intl.NumberFormat("en-ZA", { style: "currency", currency: "ZAR", minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(value)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Garment Type Breakdown */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium flex items-center gap-2">
              <Layers className="h-4 w-4 text-slate-500" />
              Stock by Garment Type
            </CardTitle>
          </CardHeader>
          <CardContent>
            {isGarmentTypeLoading ? (
              <Skeleton className="w-full h-[200px]" />
            ) : !byGarmentType || byGarmentType.length === 0 ? (
              <div className="h-[200px] flex flex-col items-center justify-center text-muted-foreground text-sm gap-2">
                <Layers className="h-8 w-8 opacity-20" />
                <p>No garment types assigned yet.</p>
                <p className="text-xs">Assign garment types when receiving fabric.</p>
              </div>
            ) : (
              <div className="flex items-center gap-4">
                <PieChart width={180} height={180}>
                  <Pie
                    data={byGarmentType}
                    dataKey="metres"
                    nameKey="garmentType"
                    cx="50%"
                    cy="50%"
                    innerRadius={50}
                    outerRadius={80}
                    strokeWidth={1}
                  >
                    {byGarmentType.map((entry, index) => {
                      const GARMENT_COLORS = ["#0f766e","#d97706","#64748b","#0d9488","#334155","#f59e0b","#475569","#94a3b8"];
                      return <Cell key={entry.garmentType} fill={GARMENT_COLORS[index % GARMENT_COLORS.length]} />;
                    })}
                  </Pie>
                  <Tooltip
                    formatter={(value: any, _name: any, props: any) => [
                      `${Number(value).toFixed(1)} m (${props.payload.pct}%)`,
                      props.payload.garmentType,
                    ]}
                  />
                </PieChart>
                <div className="flex-1 space-y-1.5">
                  {byGarmentType.map((entry, index) => {
                    const GARMENT_COLORS = ["#0f766e","#d97706","#64748b","#0d9488","#334155","#f59e0b","#475569","#94a3b8"];
                    return (
                      <div key={entry.garmentType} className="flex items-center gap-2 text-xs">
                        <div className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: GARMENT_COLORS[index % GARMENT_COLORS.length] }} />
                        <span className="flex-1 truncate text-muted-foreground">{entry.garmentType}</span>
                        <span className="font-mono font-medium">{entry.metres.toFixed(1)} m</span>
                        <span className="text-muted-foreground w-10 text-right">{entry.pct}%</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium flex items-center gap-2">
              <BadgeDollarSign className="h-4 w-4 text-green-700" />
              Value by Garment Type
            </CardTitle>
          </CardHeader>
          <CardContent>
            {isGarmentTypeLoading ? (
              <Skeleton className="w-full h-[200px]" />
            ) : !byGarmentType || byGarmentType.length === 0 || !anyPricesSet ? (
              <div className="h-[200px] flex flex-col items-center justify-center text-muted-foreground text-sm gap-2">
                <BadgeDollarSign className="h-8 w-8 opacity-20" />
                <p>{!anyPricesSet ? "Set fabric prices to see values." : "No garment types assigned yet."}</p>
                {!anyPricesSet && (
                  <Link href="/pricing"><span className="text-xs text-primary underline cursor-pointer">Go to Settings tab</span></Link>
                )}
              </div>
            ) : (
              <div className="space-y-2 pt-1">
                {[...byGarmentType].sort((a, b) => b.value - a.value).map((entry, index) => {
                  const GARMENT_COLORS = ["#0f766e","#d97706","#64748b","#0d9488","#334155","#f59e0b","#475569","#94a3b8"];
                  const maxVal = [...byGarmentType].sort((a, b) => b.value - a.value)[0]?.value || 1;
                  return (
                    <div key={entry.garmentType} className="space-y-0.5">
                      <div className="flex justify-between items-baseline text-xs">
                        <span className="text-muted-foreground">{entry.garmentType}</span>
                        <span className="font-mono font-semibold">
                          {new Intl.NumberFormat("en-ZA", { style: "currency", currency: "ZAR", minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(entry.value)}
                        </span>
                      </div>
                      <div className="h-1.5 bg-muted rounded-full overflow-hidden">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${(entry.value / maxVal) * 100}%`,
                            backgroundColor: GARMENT_COLORS[index % GARMENT_COLORS.length],
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Cut capacity by product: the same component as Costing's Stock capacity page, so the two always look alike */}
      <CutCapacity />

      {/* Metrics Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <MetricCard
          title="Depleted Fabrics"
          value={metrics?.depletedRolls}
          subtitle="Rolls at zero balance"
          icon={<Box className="h-4 w-4 text-destructive" />}
          loading={isMetricsLoading}
        />
        <MetricCard
          title="Low Fabrics"
          value={hasAnyThreshold ? (lowFabricsData?.count ?? (isLowFabricsLoading ? undefined : 0)) : "—"}
          subtitle={
            hasAnyThreshold
              ? "Rolls below their minimum level"
              : "Set minimums in Settings tab"
          }
          icon={<TrendingDown className="h-4 w-4 text-amber-500" />}
          loading={isLowFabricsLoading && hasAnyThreshold}
          action={
            !hasAnyThreshold ? (
              <Link href="/pricing">
                <span className="p-1 rounded hover:bg-muted/60 transition-colors text-muted-foreground hover:text-foreground cursor-pointer" title="Configure minimum levels">
                  <Settings className="h-3.5 w-3.5" />
                </span>
              </Link>
            ) : undefined
          }
        />
        <MetricCard
          title="Open Discrepancies"
          value={metrics?.openDiscrepancies}
          subtitle="Awaiting resolution"
          icon={<TriangleAlert className="h-4 w-4 text-amber-500" />}
          loading={isMetricsLoading}
        />
      </div>

      {/* Storage utilisation */}
      <BinUtilisationCard />

      {/* Aged Stock */}
      {aged && aged.rolls > 0 && (
        <Card className="border-amber-200 dark:border-amber-800">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-medium flex items-center gap-2 text-amber-700 dark:text-amber-400">
              <Layers className="h-4 w-4" />
              Aged Stock (on hand more than {aged.days} days)
              <Badge className="ml-auto bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400 border border-amber-200 dark:border-amber-800 font-semibold">
                {aged.rolls} roll{aged.rolls !== 1 ? "s" : ""} · {aged.metres.toLocaleString("en-ZA")} m
              </Badge>
            </CardTitle>
            <div className="text-2xl font-semibold tracking-tight font-mono">
              {new Intl.NumberFormat("en-ZA", { style: "currency", currency: "ZAR", minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(aged.value)}
              <span className="ml-2 text-xs font-normal text-muted-foreground">tied up</span>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            <div className="divide-y">
              {aged.types.map((t) => (
                <div key={t.type} className="px-4 py-2.5 flex items-center gap-4 text-sm">
                  <span className="flex-1 font-medium">{t.type}</span>
                  <span className="text-xs text-muted-foreground">{t.rolls} roll{t.rolls !== 1 ? "s" : ""}</span>
                  <span className="font-mono text-xs">{t.metres.toLocaleString("en-ZA")} m</span>
                  <span className="text-xs text-muted-foreground w-24 text-right">oldest {t.oldestDays} d</span>
                  <span className="font-mono font-semibold w-24 text-right">
                    {new Intl.NumberFormat("en-ZA", { style: "currency", currency: "ZAR", minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(t.value)}
                  </span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Low Fabrics Detail — only shown when thresholds configured and rolls are low */}
      {hasAnyThreshold && !isLowFabricsLoading && lowFabricsData && lowFabricsData.count > 0 && (
        <Card className="border-amber-300 dark:border-amber-700 alert-pulse-amber">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-medium flex items-center gap-2 text-amber-700 dark:text-amber-400">
              <TrendingDown className="h-4 w-4" />
              Fabric Types Below Minimum Level
              <Badge className="ml-auto bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400 border border-amber-200 dark:border-amber-800 font-semibold">
                {lowFabricsData.count} type{lowFabricsData.count !== 1 ? "s" : ""}
              </Badge>
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <div className="divide-y">
              {(showAllLowFabrics ? lowFabricsData.types : lowFabricsData.types.slice(0, 8)).map(row => {
                const pct = row.minThreshold > 0 ? Math.round((row.remain / row.minThreshold) * 100) : 0;
                return (
                  <div key={row.type} className="px-4 py-3 flex items-center gap-4 hover:bg-muted/20">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-sm">{row.type}</span>
                        {row.locs && <span className="text-xs text-muted-foreground">{row.locs}</span>}
                      </div>
                      <div className="mt-1.5 flex items-center gap-3">
                        <div className="flex-1 bg-muted rounded-full h-1.5 overflow-hidden">
                          <div
                            className="h-full bg-amber-500 rounded-full"
                            style={{ width: `${Math.min(pct, 100)}%` }}
                          />
                        </div>
                        <span className="text-xs text-muted-foreground shrink-0">{pct}%</span>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono font-semibold text-sm text-amber-700 dark:text-amber-400">{row.remain.toFixed(1)} m</div>
                      <div className="text-xs text-muted-foreground">min {row.minThreshold.toLocaleString()} m</div>
                    </div>
                    {row.locs && <Badge variant="outline" className="text-xs shrink-0 text-muted-foreground">{row.locs}</Badge>}
                  </div>
                );
              })}
            </div>
            {lowFabricsData.types.length > 8 && (
              <div className="px-4 py-2.5 border-t">
                <button
                  onClick={() => setShowAllLowFabrics(v => !v)}
                  className="text-xs font-medium text-amber-700 dark:text-amber-400 hover:underline"
                >
                  {showAllLowFabrics ? "Show less" : `See ${lowFabricsData.types.length - 8} more…`}
                </button>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Prompt to configure thresholds if none set */}
      {!hasAnyThreshold && (
        <div className="rounded-lg border border-dashed border-amber-200 dark:border-amber-800 bg-amber-50/50 dark:bg-amber-900/10 px-4 py-3 flex items-center gap-3 text-sm">
          <TrendingDown className="h-4 w-4 text-amber-500 shrink-0" />
          <span className="text-muted-foreground">
            No minimum stock levels configured.{" "}
            <Link href="/pricing">
              <span className="text-primary underline cursor-pointer font-medium">Go to Settings tab</span>
            </Link>
            {" "}to set minimum metres per fabric type.
          </span>
        </div>
      )}

      {/* Quality Issues Chart */}
      <Card>
        <CardHeader>
          <CardTitle className="text-sm font-medium flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-500" />
            Quality Write-Offs Over Time
          </CardTitle>
        </CardHeader>
        <CardContent>
          {isQualityLoading ? (
            <Skeleton className="w-full h-[220px]" />
          ) : !qualityIssues || qualityIssues.length === 0 ? (
            <div className="h-[220px] flex flex-col items-center justify-center text-muted-foreground text-sm gap-2">
              <AlertTriangle className="h-8 w-8 opacity-20" />
              <p>No quality write-offs recorded yet.</p>
              <p className="text-xs">Write-offs will appear here when a return with "Shading Issue", "Fabric Flaw", or "Remnant" is submitted.</p>
            </div>
          ) : (() => {
            const hasPrices = anyPricesSet;
            const computeValue = (byType: Record<string, number>) =>
              Object.entries(byType).reduce((sum, [type, m]) => sum + m * (prices[type] || 0), 0);

            const chartData = qualityIssues.map((row: any) => {
              const mByR: Record<string, Record<string, number>> = row.metresByTypeByReason || {};
              const sv = parseFloat(computeValue(mByR["Shading Issue"] || {}).toFixed(2));
              const fv = parseFloat(computeValue(mByR["Fabric Flaw"] || {}).toFixed(2));
              const rv = parseFloat(computeValue(mByR["Remnant"] || {}).toFixed(2));
              return { ...row, shadingValue: sv, flawValue: fv, remnantValue: rv };
            });

            const fmtRand = (v: number) =>
              v >= 1000 ? `R${(v / 1000).toFixed(1)}k` : `R${v.toFixed(0)}`;

            const fmtRandFull = (v: number) =>
              `R${v.toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

            const CustomTooltip = ({ active, payload, label }: any) => {
              if (!active || !payload?.length) return null;
              const COLOURS: Record<string, string> = { "Shading Issue": "#f59e0b", "Fabric Flaw": "#ef4444", Remnant: "#8b5cf6" };
              const VALUE_KEYS: Record<string, string> = { "Shading Issue": "shadingValue", "Fabric Flaw": "flawValue", Remnant: "remnantValue" };
              return (
                <div style={{ backgroundColor: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: "var(--radius)", padding: "8px 12px", fontSize: 12 }}>
                  <p style={{ fontWeight: 600, marginBottom: 4 }}>{label}</p>
                  {payload.filter((e: any) => e.value > 0).map((entry: any) => {
                    const valKey = VALUE_KEYS[entry.name];
                    const randVal = valKey ? entry.payload[valKey] : 0;
                    return (
                      <div key={entry.name} style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 2 }}>
                        <span style={{ width: 10, height: 10, borderRadius: 2, backgroundColor: COLOURS[entry.name] || entry.fill, flexShrink: 0 }} />
                        <span>{entry.name}: <strong>{entry.value.toFixed(1)}m</strong>
                          {hasPrices && randVal > 0 && <span style={{ color: "#16a34a" }}> — {fmtRandFull(randVal)}</span>}
                        </span>
                      </div>
                    );
                  })}
                </div>
              );
            };

            return (
              <div className="h-[260px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData} margin={{ top: 24, right: 10, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                    <XAxis dataKey="month" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: "hsl(var(--muted-foreground))" }} />
                    <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: "hsl(var(--muted-foreground))" }} unit="m" />
                    <Tooltip cursor={{ fill: "hsl(var(--muted))" }} content={<CustomTooltip />} />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar dataKey="Shading Issue" fill="#f59e0b" radius={[4, 4, 0, 0]}>
                      <LabelList dataKey="shadingValue" position="top" formatter={(v: number) => hasPrices && v > 0 ? fmtRand(v) : ""} style={{ fontSize: 10, fill: "#92400e", fontWeight: 600 }} />
                    </Bar>
                    <Bar dataKey="Fabric Flaw" fill="#ef4444" radius={[4, 4, 0, 0]}>
                      <LabelList dataKey="flawValue" position="top" formatter={(v: number) => hasPrices && v > 0 ? fmtRand(v) : ""} style={{ fontSize: 10, fill: "#991b1b", fontWeight: 600 }} />
                    </Bar>
                    <Bar dataKey="Remnant" fill="#8b5cf6" radius={[4, 4, 0, 0]}>
                      <LabelList dataKey="remnantValue" position="top" formatter={(v: number) => hasPrices && v > 0 ? fmtRand(v) : ""} style={{ fontSize: 10, fill: "#5b21b6", fontWeight: 600 }} />
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
                {hasPrices && chartData.every((r: any) => r.shadingValue === 0 && r.flawValue === 0 && r.remnantValue === 0) && (
                  <p className="text-xs text-muted-foreground text-center -mt-1">Fabric prices not matched — check the Settings tab to see rand value loss.</p>
                )}
              </div>
            );
          })()}
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Main Charts Area */}
        <div className="lg:col-span-2 space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-sm font-medium flex items-center gap-2">
                <Layers className="h-4 w-4" />
                Rolls by Fabric Type
              </CardTitle>
            </CardHeader>
            <CardContent>
              {isFabricLoading ? (
                <Skeleton className="w-full h-[250px]" />
              ) : (
                <div className="h-[250px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={byFabric || []} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                      <XAxis dataKey="type" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: "hsl(var(--muted-foreground))" }} />
                      <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: "hsl(var(--muted-foreground))" }} />
                      <Tooltip
                        cursor={{ fill: "hsl(var(--muted))" }}
                        contentStyle={{ backgroundColor: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: "var(--radius)" }}
                      />
                      <Bar dataKey="rollCount" radius={[4, 4, 0, 0]} fill="#d97706" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-sm font-medium flex items-center gap-2">
                <Layers className="h-4 w-4" />
                Top Fabric Types (by active metres)
              </CardTitle>
            </CardHeader>
            <CardContent>
              {isFabricLoading ? (
                <Skeleton className="w-full h-[300px]" />
              ) : (
                <div className="h-[300px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={(byFabric || []).slice(0, 10)} layout="vertical" margin={{ top: 0, right: 10, left: 40, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="hsl(var(--border))" />
                      <XAxis type="number" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: "hsl(var(--muted-foreground))" }} />
                      <YAxis dataKey="type" type="category" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: "hsl(var(--foreground))" }} width={100} />
                      <Tooltip
                        cursor={{ fill: "hsl(var(--muted))" }}
                        contentStyle={{ backgroundColor: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: "var(--radius)" }}
                      />
                      <Bar dataKey="remainMetres" fill="#d97706" radius={[0, 4, 4, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Activity Feed */}
        <div>
          <Card className="h-full flex flex-col">
            <CardHeader>
              <CardTitle className="text-sm font-medium flex items-center gap-2">
                <Activity className="h-4 w-4" />
                Recent Activity
              </CardTitle>
            </CardHeader>
            <CardContent className="flex-1 overflow-auto">
              {isActivityLoading ? (
                <div className="space-y-4">
                  {[...Array(5)].map((_, i) => (
                    <div key={i} className="flex gap-3">
                      <Skeleton className="h-2 w-2 mt-2 rounded-full" />
                      <div className="space-y-2 flex-1">
                        <Skeleton className="h-4 w-full" />
                        <Skeleton className="h-3 w-2/3" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : activity?.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-40 text-center text-muted-foreground">
                  <Activity className="h-8 w-8 mb-2 opacity-20" />
                  <p className="text-sm">No recent activity</p>
                </div>
              ) : (
                <div className="space-y-6 relative before:absolute before:inset-0 before:ml-1 before:-translate-x-px md:before:mx-auto md:before:translate-x-0 before:h-full before:w-0.5 before:bg-border">
                  {activity?.map((item) => (
                    <div key={item.id} className="relative flex items-start gap-4">
                      <div className="absolute left-0 mt-1.5 h-2.5 w-2.5 rounded-full ring-4 ring-card" />
                      <div className="ml-6 flex-1 bg-muted/30 rounded-md p-3 border border-border/50">
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-sm font-medium">{item.rollId}</span>
                          <span className="text-xs text-muted-foreground">
                            {formatDate(item.date)}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 text-sm">
                          <Badge variant="outline" className="text-[11px]  h-5 font-mono">
                            {item.type}
                          </Badge>
                          <span className="text-muted-foreground">
                            {item.qty > 0 ? `+${item.qty}` : item.qty}m
                          </span>
                        </div>
                        {item.operator && (
                          <div className="text-xs text-muted-foreground mt-2">
                            by {item.operator}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

function MetricCard({ title, value, subtitle, icon, loading, action }: any) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground">{title}</CardTitle>
        <div className="flex items-center gap-1">
          {action}
          {icon}
        </div>
      </CardHeader>
      <CardContent>
        {loading ? (
          <Skeleton className="h-8 w-24 mb-1" />
        ) : (
          <div className="text-2xl font-semibold tracking-tight">{value ?? "-"}</div>
        )}
        <p className="text-xs text-muted-foreground mt-1">{subtitle}</p>
      </CardContent>
    </Card>
  );
}
