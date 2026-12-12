import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Warehouse, TriangleAlert } from "lucide-react";
import { Link } from "wouter";
import { useBins, type BinInfo } from "@/lib/useBins";

function cellClass(b: BinInfo): string {
  if (b.rolls === 0) return "bg-muted/40 text-muted-foreground";
  if (b.pct > 100) return "bg-red-300 text-red-950 font-semibold";
  if (b.pct >= 90) return "bg-amber-300 text-amber-950";
  if (b.pct >= 50) return "bg-green-300 text-green-950";
  return "bg-green-100 text-green-900";
}

export function BinUtilisationCard() {
  const { data } = useBins();
  if (!data || data.totals.capacity === 0) return null;
  const { layout, bins, totals, incoming, projected, unassigned, virtual } = data;
  const levels = Array.from({ length: layout.levels }, (_, i) => layout.levels - i);
  const receiving = virtual.find((v) => v.name === "RECEIVING");

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-sm font-medium flex items-center gap-2">
          <Warehouse className="h-4 w-4 text-primary" /> Storage utilisation
          <span className="ml-auto text-xs font-normal text-muted-foreground">
            <Link href="/pricing"><span className="underline cursor-pointer">Bin layout in Settings</span></Link>
          </span>
        </CardTitle>
        <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
          <div className="text-3xl font-semibold tracking-tight font-mono">{totals.pct}%</div>
          <div className="text-sm text-muted-foreground">{totals.rolls} of {totals.capacity.toLocaleString("en-GB")} roll spaces used in {totals.bins} bins</div>
          {incoming.rolls > 0 && (
            <div className={"text-sm " + (projected.overBy > 0 ? "text-red-700 font-semibold" : "text-muted-foreground")}>
              With {incoming.rolls} rolls on the way: {projected.pct}%{projected.overBy > 0 ? " (" + projected.overBy + " rolls too many)" : ""}
            </div>
          )}
        </div>
        <div className="h-2 rounded-full bg-muted overflow-hidden">
          <div className="h-full bg-green-500" style={{ width: Math.min(100, totals.pct) + "%" }} />
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap gap-2 text-xs">
          {receiving && receiving.rolls > 0 && <Badge variant="outline">{receiving.rolls} rolls in Receiving, to be put away</Badge>}
          {totals.overBins > 0 && <Badge variant="outline" className="border-red-300 text-red-800">{totals.overBins} bin{totals.overBins === 1 ? "" : "s"} over capacity</Badge>}
          {unassigned.rolls > 0 && (
            <Badge variant="outline" className="border-amber-300 text-amber-800 flex items-center gap-1">
              <TriangleAlert className="h-3 w-3" /> {unassigned.rolls} rolls without a valid bin{unassigned.locations.length ? " (" + unassigned.locations.slice(0, 4).join(", ") + (unassigned.locations.length > 4 ? "…" : "") + ")" : ""}
            </Badge>
          )}
        </div>

        <div className="space-y-3 overflow-x-auto">
          {layout.rows.map((row) => (
            <div key={row} className="flex items-start gap-2">
              <div className="w-6 pt-1 text-sm font-semibold">{row}</div>
              <div className="grid gap-1 flex-1" style={{ gridTemplateColumns: "repeat(" + layout.racks + ", minmax(2.5rem, 1fr))" }}>
                {Array.from({ length: layout.racks }, (_, i) => i + 1).map((rack) => (
                  <div key={rack} className="space-y-1">
                    {levels.map((lvl) => {
                      const b = bins.find((x) => x.row === row && x.rack === rack && x.level === lvl);
                      if (!b) return null;
                      return (
                        <div key={lvl} title={b.name + ": " + b.rolls + " of " + b.capacity + " rolls, " + b.metres + " m"} className={"h-7 rounded text-[11px] flex items-center justify-center " + cellClass(b)}>
                          {b.pct > 100 ? "! " : ""}{b.rolls}
                        </div>
                      );
                    })}
                    <div className="text-center text-[11px] text-muted-foreground">{rack}</div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap gap-3 text-[11px] text-muted-foreground">
          <span>Top of each column is the highest level, bottom is the floor.</span>
          <span>Empty</span><span className="px-1 rounded bg-green-100 text-green-900">under 50%</span><span className="px-1 rounded bg-green-300 text-green-950">50 to 89%</span><span className="px-1 rounded bg-amber-300 text-amber-950">90 to 100%</span><span className="px-1 rounded bg-red-300 text-red-950">! over</span>
        </div>
      </CardContent>
    </Card>
  );
}
