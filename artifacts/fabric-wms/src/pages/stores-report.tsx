import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { apiJson, fmtM, fmtDate } from "@/lib/jobTypes";
import type { WeeklyReport } from "@/lib/reportTypes";
import { FileText, Printer, TriangleAlert, Loader2, Tv } from "lucide-react";
import { Link } from "wouter";
import { LOGO_URL } from "@/lib/brand";

const PRESETS: { value: string; label: string; days?: number }[] = [
  { value: "7", label: "Last 7 days", days: 7 },
  { value: "14", label: "Last 14 days", days: 14 },
  { value: "30", label: "Last 30 days", days: 30 },
  { value: "custom", label: "Custom dates" },
];

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <Card>
      <CardContent className="py-3">
        <div className="text-xs text-muted-foreground">{label}</div>
        <div className="text-xl font-semibold font-mono tracking-tight">{value}</div>
        {sub && <div className="text-[11px] text-muted-foreground">{sub}</div>}
      </CardContent>
    </Card>
  );
}

export default function StoresReport() {
  const [preset, setPreset] = useState("7");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  const qs = preset === "custom" ? (from && to ? "from=" + from + "&to=" + to : "") : "days=" + preset;
  const { data, isLoading, error } = useQuery<WeeklyReport>({
    queryKey: ["/api/reports/weekly", qs],
    queryFn: () => apiJson("/api/reports/weekly" + (qs ? "?" + qs : "")),
    enabled: preset !== "custom" || (!!from && !!to),
  });

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      <div className="hidden print:flex items-center justify-between border-b border-black pb-2">
        <img src={LOGO_URL} alt="BMA" className="h-10" onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }} />
        <div className="text-sm font-semibold">BMA Stores Report</div>
      </div>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2"><FileText className="h-6 w-6" /> Stores Report</h1>
          <p className="text-muted-foreground text-sm">Fabric movements, open jobs and housekeeping for the stores. Metres, rolls and dates only.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <Link href="/tv">
            <button type="button" className="h-9 inline-flex items-center gap-2 rounded-md border border-input bg-background px-3 text-sm font-medium hover:bg-muted"><Tv className="h-4 w-4" /> TV mode</button>
          </Link>
          <select className="h-9 rounded-md border border-input bg-background px-2 text-sm" value={preset} onChange={(e) => setPreset(e.target.value)}>
            {PRESETS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
          </select>
          {preset === "custom" && (
            <>
              <Input className="h-9 w-40" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
              <Input className="h-9 w-40" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
            </>
          )}
          <Button variant="outline" size="sm" onClick={() => window.print()}><Printer className="h-4 w-4 mr-1" /> Print</Button>
        </div>
      </div>

      {isLoading && <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Building the report…</div>}
      {error && <div className="text-sm text-destructive">Could not load the report.</div>}
      {preset === "custom" && (!from || !to) && <div className="text-sm text-muted-foreground">Pick a start and end date.</div>}

      {data && (
        <>
          <div className="text-sm text-muted-foreground">{fmtDate(data.period.from)} to {fmtDate(data.period.to)} ({data.period.days} day{data.period.days === 1 ? "" : "s"})</div>

          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
            <Tile label="Received" value={fmtM(data.totals.received)} />
            <Tile label="Issued to cutting" value={fmtM(data.totals.issued)} />
            <Tile label="Returned to stock" value={fmtM(data.totals.returned)} />
            <Tile label="Remnants made" value={fmtM(data.totals.remnants)} />
            <Tile label="Written off" value={fmtM(data.totals.writtenOff)} />
            <Tile label="On hand now" value={fmtM(data.totals.onHandMetres)} sub={data.totals.onHandRolls + " rolls"} />
          </div>

          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">By fabric</CardTitle></CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-muted-foreground border-b">
                    <th className="px-4 py-2">Fabric</th><th className="px-2 text-right">On hand</th><th className="px-2 text-right">Received</th><th className="px-2 text-right">Issued</th>
                    <th className="px-2 text-right">Returned</th><th className="px-2 text-right">Remnants</th><th className="px-2 text-right">Written off</th><th className="px-4 text-right">Oldest roll</th>
                  </tr>
                </thead>
                <tbody>
                  {data.fabrics.map((f) => (
                    <tr key={f.type} className="border-b last:border-0">
                      <td className="px-4 py-2 font-medium">
                        {f.type}
                        {f.low && <Badge variant="outline" className="ml-2 text-[11px] border-amber-400 text-amber-800"><TriangleAlert className="h-3 w-3 mr-0.5" />below minimum ({fmtM(f.minimum)})</Badge>}
                      </td>
                      <td className="px-2 text-right font-mono">{fmtM(f.onHandMetres)} <span className="text-xs text-muted-foreground">({f.onHandRolls})</span></td>
                      <td className="px-2 text-right font-mono">{f.received ? fmtM(f.received) : "-"}</td>
                      <td className="px-2 text-right font-mono">{f.issued ? fmtM(f.issued) : "-"}</td>
                      <td className="px-2 text-right font-mono">{f.returned ? fmtM(f.returned) : "-"}</td>
                      <td className="px-2 text-right font-mono">{f.remnants ? fmtM(f.remnants) : "-"}</td>
                      <td className="px-2 text-right font-mono">{f.writtenOff ? fmtM(f.writtenOff) : "-"}</td>
                      <td className="px-4 text-right text-xs text-muted-foreground">{f.onHandRolls ? f.oldestDays + " days" : "-"}</td>
                    </tr>
                  ))}
                  {data.fabrics.length === 0 && <tr><td colSpan={8} className="px-4 py-8 text-center text-muted-foreground">No fabric on hand and no movements in this period.</td></tr>}
                </tbody>
              </table>
            </CardContent>
          </Card>

          <div className="grid lg:grid-cols-2 gap-6 print:block print:space-y-4">
            <Card className="print:break-before-page print:break-inside-avoid">
              <CardHeader className="pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">Jobs</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                <div className="text-xs text-muted-foreground flex flex-wrap gap-x-5 gap-y-1">
                  <span>Issued this period: <b>{data.jobs.issuedInPeriod}</b></span>
                  <span>Closed this period: <b>{data.jobs.closedInPeriod}</b></span>
                  <span>Waiting to be issued: <b>{data.jobs.notIssued}</b></span>
                  <span>Unaccounted fabric on closed jobs: <b>{fmtM(data.jobs.unaccountedMetres)}</b></span>
                </div>
                {data.jobs.withCutting.length === 0 ? <div className="text-sm text-muted-foreground">No fabric is out with the cutting room.</div> : (
                  <table className="w-full text-xs">
                    <thead><tr className="text-left text-muted-foreground"><th className="py-1">Job</th><th>Order</th><th>Product</th><th className="text-right">Out</th><th className="text-right">Days</th></tr></thead>
                    <tbody>
                      {data.jobs.withCutting.map((j) => (
                        <tr key={j.jobNo} className="border-t">
                          <td className="py-1 font-mono">{j.jobNo}</td><td>{j.orderNo}</td><td>{j.product}</td>
                          <td className="text-right font-mono">{fmtM(j.issuedMetres)}</td>
                          <td className={"text-right " + (j.daysOut > 5 ? "font-semibold text-amber-700" : "")}>{j.daysOut}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">Deliveries</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                <div className="text-xs text-muted-foreground flex flex-wrap gap-x-5 gap-y-1">
                  <span>Received this period: <b>{data.deliveries.receivedInPeriod}</b></span>
                  <span>Rolls missing: <b>{data.deliveries.missingRolls}</b></span>
                  <span>Extra rolls: <b>{data.deliveries.extraRolls}</b></span>
                </div>
                {data.deliveries.expected.length === 0 ? <div className="text-sm text-muted-foreground">No deliveries expected.</div> : (
                  <table className="w-full text-xs">
                    <thead><tr className="text-left text-muted-foreground"><th className="py-1">Supplier</th><th>DN</th><th>Due</th><th className="text-right">Rolls</th><th className="text-right">Metres</th></tr></thead>
                    <tbody>
                      {data.deliveries.expected.map((d) => (
                        <tr key={d.ref} className="border-t"><td className="py-1">{d.supplier}</td><td>{d.dn || "-"}</td><td>{d.expectedDate || "-"}</td><td className="text-right">{d.rolls}</td><td className="text-right font-mono">{fmtM(d.metres)}</td></tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">Housekeeping</CardTitle></CardHeader>
            <CardContent className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 text-sm">
              <div><div className="text-xs text-muted-foreground">Rolls without a valid bin</div><div className={"text-lg font-semibold font-mono " + (data.housekeeping.rollsWithoutBin > 0 ? "text-amber-700" : "")}>{data.housekeeping.rollsWithoutBin}</div></div>
              <div><div className="text-xs text-muted-foreground">Rolls waiting in Receiving</div><div className="text-lg font-semibold font-mono">{data.housekeeping.rollsInReceiving}</div></div>
              <div><div className="text-xs text-muted-foreground">Rolls older than 90 days</div><div className="text-lg font-semibold font-mono">{data.housekeeping.agedRolls}</div><div className="text-[11px] text-muted-foreground">{fmtM(data.housekeeping.agedMetres)}</div></div>
              <div>
                <div className="text-xs text-muted-foreground">Last stocktake</div>
                {data.stocktake ? (
                  <>
                    <div className="text-lg font-semibold font-mono">{fmtDate(data.stocktake.date)}</div>
                    <div className="text-[11px] text-muted-foreground">{data.stocktake.rollsCounted} rolls counted, net {data.stocktake.net > 0 ? "+" : ""}{fmtM(data.stocktake.net)}, {data.stocktake.rollsWithVariance} with a difference</div>
                  </>
                ) : <div className="text-sm text-muted-foreground">No stocktake recorded</div>}
              </div>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
