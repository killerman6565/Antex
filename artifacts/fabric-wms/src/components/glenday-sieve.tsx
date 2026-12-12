import { useMemo } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Sprout, Info } from "lucide-react";
import type { DispatchLogEntry } from "@/lib/useProducts";

type Bucket = "green" | "yellow" | "red" | "runt";

const BUCKET_META: Record<Bucket, { label: string; badge: string }> = {
  green: { label: "Green - run every cycle", badge: "bg-green-100 text-green-800 border-green-300" },
  yellow: { label: "Yellow - regular repeat", badge: "bg-amber-100 text-amber-800 border-amber-300" },
  red: { label: "Red - occasional", badge: "bg-red-100 text-red-800 border-red-300" },
  runt: { label: "Runt - make to order", badge: "bg-slate-100 text-slate-600 border-slate-300" },
};

function bucketFor(cumulativePct: number): Bucket {
  if (cumulativePct <= 50) return "green";
  if (cumulativePct <= 80) return "yellow";
  if (cumulativePct <= 94) return "red";
  return "runt";
}

interface GlendaySieveProps {
  customer: string;
  log: DispatchLogEntry[];
}

// Ian Glenday's sieve: rank SKUs by cumulative dispatch volume and split them
// into Green (top ~50% of volume), Yellow (next ~30%), Red (next ~14%), and
// Runts (the rest) - so the kanban board can tell which garments deserve a
// dedicated, tightly-run kanban and which are better made to order.
export function GlendaySieve({ customer, log }: GlendaySieveProps) {
  const rows = useMemo(() => {
    const totals = new Map<string, number>();
    for (const entry of log) {
      if (entry.customer !== customer) continue;
      totals.set(entry.garmentType, (totals.get(entry.garmentType) || 0) + entry.qty);
    }
    const sorted = Array.from(totals.entries())
      .map(([garmentType, qty]) => ({ garmentType, qty }))
      .sort((a, b) => b.qty - a.qty);
    const grandTotal = sorted.reduce((s, r) => s + r.qty, 0);
    let running = 0;
    return sorted.map((r) => {
      running += r.qty;
      const cumulativePct = grandTotal > 0 ? (running / grandTotal) * 100 : 0;
      return { ...r, cumulativePct, bucket: bucketFor(cumulativePct) };
    });
  }, [log, customer]);

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-sm font-medium flex items-center gap-2 text-muted-foreground">
          <Sprout className="h-4 w-4" />
          Glenday Sieve - {customer}
        </CardTitle>
        <p className="text-xs text-muted-foreground flex items-start gap-1.5">
          <Info className="h-3.5 w-3.5 shrink-0 mt-0.5" />
          Ranks {customer}'s garments by how much has actually been dispatched, so you can see which ones earn a tight, dedicated kanban and which are better left as runts.
        </p>
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground py-4">
            No dispatch history for {customer} yet. This fills in as boxes are issued from the kanban board above.
          </p>
        ) : (
          <div className="space-y-1.5">
            <div className="grid grid-cols-12 gap-2 text-[11px] font-semibold text-muted-foreground px-2 pb-1">
              <div className="col-span-5">Garment</div>
              <div className="col-span-2 text-right">Dispatched</div>
              <div className="col-span-2 text-right">Cumulative</div>
              <div className="col-span-3">Class</div>
            </div>
            {rows.map((r) => (
              <div key={r.garmentType} className="grid grid-cols-12 gap-2 items-center px-2 py-1.5 rounded-md odd:bg-muted/30">
                <div className="col-span-5 text-sm">{r.garmentType}</div>
                <div className="col-span-2 text-right font-mono text-sm">{r.qty}</div>
                <div className="col-span-2 text-right font-mono text-xs text-muted-foreground">{r.cumulativePct.toFixed(0)}%</div>
                <div className="col-span-3">
                  <Badge variant="outline" className={`text-[11px] ${BUCKET_META[r.bucket].badge}`}>
                    {BUCKET_META[r.bucket].label}
                  </Badge>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
