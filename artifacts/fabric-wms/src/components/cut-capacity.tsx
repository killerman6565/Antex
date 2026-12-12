import { useQuery } from "@tanstack/react-query";
import { CapacityEmailButton, type CapacityRow } from "@/components/capacity-email";
import { useGetRollsByFabric, getGetRollsByFabricQueryKey } from "@workspace/api-client-react";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useProducts } from "@/lib/useProducts";
import { useFabricCatalogue, typeName } from "@/lib/useFabricCatalogue";

// Cut Capacity by Product: shown on the MMS dashboard and on Costing, Stock capacity. One component, so the two screens always match. It uses the app's main colour.
export default function CutCapacity() {
  const { data: expectedDeliveries } = useQuery<any[]>({
    queryKey: ["dash-expected"],
    queryFn: async () => {
      const r = await fetch("/api/deliveries");
      const j = await r.json();
      return Array.isArray(j) ? j : [];
    },
    refetchInterval: 30000,
  });
  const incoming: { type: string; metres: number; date: string }[] = [];
  const capacityRows: CapacityRow[] = [];
  (expectedDeliveries || []).filter((d: any) => d.status === "EXPECTED").forEach((d: any) => {
    (d.rolls || []).forEach((r: any) => {
      if (r.state === "EXPECTED") incoming.push({ type: String(r.type || ""), metres: Number(r.metres) || 0, date: String(d.expectedDate || "") });
    });
  });
  const { data: byFabric, isLoading: isFabricLoading } = useGetRollsByFabric({
    query: { queryKey: getGetRollsByFabricQueryKey() }
  });

  const { products } = useProducts();
  const { catalogue } = useFabricCatalogue();

  return (
    <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-muted-foreground">Cut Capacity by Product</h2>
          <CapacityEmailButton rows={capacityRows} />
        </div>
        <p className="text-xs text-muted-foreground">How many of each customer's garment could be cut right now, from that garment's specific fabric on hand - set fabric and yield per product in Settings.</p>
        {products.length === 0 ? (
          <Card>
            <CardContent className="py-8 text-center text-sm text-muted-foreground">
              No products set up yet. Add customers and products in Settings to see cut capacity here.
            </CardContent>
          </Card>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            {products.map((product) => {
              const qual = catalogue.find((q) => q.quality === product.quality && !q.archived);
                const colourStock = qual ? (qual.colours || []).filter((c) => !c.archived).map((c) => ({ colour: c.colour, metres: byFabric?.find((f: any) => f.type === typeName(qual, c))?.remainMetres ?? 0 })) : [];
                const fabricStock = qual ? colourStock.reduce((a, c) => a + c.metres, 0) : (byFabric?.find((f: any) => f.type === product.fabricType)?.remainMetres ?? 0);
              const units = (qual || product.fabricType) && product.yieldMetres > 0 ? Math.floor(fabricStock / product.yieldMetres) : null;
              const incomingM = incoming.reduce((a, r) => a + (qual ? (r.type.toLowerCase().indexOf(String(qual.quality).toLowerCase() + " ") === 0 ? r.metres : 0) : (r.type === product.fabricType ? r.metres : 0)), 0);
              const incomingUnits = product.yieldMetres > 0 && incomingM > 0 ? Math.floor(incomingM / product.yieldMetres) : 0;
              const matchesFabric = (r: { type: string }) => qual ? r.type.toLowerCase().indexOf(String(qual.quality).toLowerCase() + " ") === 0 : r.type === product.fabricType;
              capacityRows.push({ id: String(product.id), customer: String(product.customer || ""), garment: String(product.garmentType || ""), units: units == null ? 0 : Number(units), incomingUnits, yieldM: Number(product.yieldMetres) || 0, dates: incoming.filter(matchesFabric).map((r) => r.date).filter(Boolean) });
              return (
                <Card key={product.id} className="flex flex-col items-center justify-center py-5 gap-2 border-primary/20 bg-primary/5">
                  <GarmentIcon type={(product as any).garmentCategory || product.garmentType} className="h-10 w-10 text-primary" strokeWidth={1.5} />
                  <div className="text-center">
                    <div className="text-2xl font-semibold font-mono tracking-tight">
                      {isFabricLoading ? (
                        <Skeleton className="h-7 w-16 mx-auto" />
                      ) : units !== null ? (
                        units.toLocaleString("en-ZA")
                      ) : (
                        <span className="text-muted-foreground text-base">—</span>
                      )}
                    </div>
                    <div className="text-xs text-muted-foreground mt-0.5">{product.garmentType}</div>
                    <div className="text-[11px] text-muted-foreground">{product.customer}</div>
                  {incomingUnits > 0 && (
                    <div className="mt-1 text-[11px] font-semibold text-primary">+{incomingUnits.toLocaleString("en-GB")} when deliveries arrive</div>
                  )}
                  {qual && colourStock.length > 1 && product.yieldMetres > 0 && (
                    <div className="mt-1 text-[11px] text-muted-foreground leading-tight">
                      {colourStock.map((c) => c.colour + " " + Math.floor(c.metres / product.yieldMetres).toLocaleString("en-ZA")).join(" · ")}
                    </div>
                  )}
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </div>
  );
}

function GarmentIcon({ type, className, strokeWidth = 1.6 }: { type: string; className?: string; strokeWidth?: number }) {
  const props = { className, strokeWidth, fill: "none", stroke: "currentColor", strokeLinecap: "round" as const, strokeLinejoin: "round" as const }
  const t = (type || "").toLowerCase()

  // Matched by keyword rather than exact name, so "Workwear Shirt", "Formal Shirt" and
  // "T-Shirt" all resolve the same as "Shirt" - garment names are free text on Products,
  // so this has to cope with whatever gets typed rather than a fixed list.
  if (t.includes("legging")) {
    return (
      <svg viewBox="0 0 24 24" {...props}>
        <path d="M9 3h6l1 4-1 1v12a1 1 0 01-2 0V11h-2v9a1 1 0 01-2 0V8l-1-1 1-4z"/>
      </svg>
    )
  }
  if (t.includes("golfer") || t.includes("polo")) {
    return (
      <svg viewBox="0 0 24 24" {...props}>
        <path d="M8 3l-3 2-2 4 3 2v10h12V11l3-2-2-4-3-2m-8 0l2 3a2 2 0 004 0l2-3m-8 0c0 2 2 3 4 3s4-1 4-3"/>
      </svg>
    )
  }
  if (t.includes("hoodie") || t.includes("sweat") || t.includes("jersey top")) {
    return (
      <svg viewBox="0 0 24 24" {...props}>
        <path d="M8 3l-4 2-2 5 3 1v10h14V11l3-1-2-5-4-2c0 3-2 5-4 5s-4-2-4-5z"/>
        <path d="M9 16h6"/>
      </svg>
    )
  }

  if (t.includes("skirt")) {
    return (
      <svg viewBox="0 0 24 24" {...props}>
        <path d="M8 3h8l5 18H3L8 3z"/>
        <path d="M8 3h8"/>
      </svg>
    )
  }

  if (t.includes("overall") || t.includes("dungaree") || t.includes("boiler")) {
    return (
      <svg viewBox="0 0 24 24" {...props}>
        <path d="M8 3v6H4l1 4h3v8h3l1-8 1 8h3v-8h3l1-4h-4V3"/>
        <path d="M8 9h8"/>
      </svg>
    )
  }

  if (t.includes("vest") || t.includes("tank") || t.includes("singlet") || t.includes("apron") || t.includes("warmer")) {
    return (
      <svg viewBox="0 0 24 24" {...props}>
        <path d="M8 3v5a4 4 0 008 0V3l3 1v17H5V4l3-1z"/>
      </svg>
    )
  }

  if (t.includes("shirt") || t.includes("tee") || t.includes("top") || t.includes("blouse")) {
    return (
      <svg viewBox="0 0 24 24" {...props}>
        <path d="M8 3l-3 2-2 4 3 2v10h12V11l3-2-2-4-3-2-2 3a2 2 0 01-4 0l-2-3z"/>
      </svg>
    )
  }
  if (t.includes("jacket") || t.includes("coat") || t.includes("blazer")) {
    return (
      <svg viewBox="0 0 24 24" {...props}>
        <path d="M8 3l-4 2-1 5 3 1v10h5V8m5-5l4 2 1 5-3 1v10h-5V8m-2-5l-1 5 1 1v13m0-19l1 5-1 1"/>
      </svg>
    )
  }
  if (t.includes("dress")) {
    return (
      <svg viewBox="0 0 24 24" {...props}>
        <path d="M9 3h6l2 5-3 2v11H10V10L7 8l2-5z"/>
        <path d="M7 8c0 2 2 3 5 3s5-1 5-3"/>
      </svg>
    )
  }
  if (t.includes("boxer") || t.includes("brief") || t.includes("underwear")) {
    return (
      <svg viewBox="0 0 24 24" {...props}>
        <path d="M3 5h18v4l-3 11h-4l-2-7h-2l-2 7H6L3 9V5z"/>
        <path d="M3 5h18"/>
      </svg>
    )
  }
  if (t.includes("swim")) {
    return (
      <svg viewBox="0 0 24 24" {...props}>
        <path d="M4 5h16v3l-2 1v8h-4l-1-6-1 6H8V9l-2-1V5z"/>
        <path d="M4 5h16"/>
      </svg>
    )
  }
  if (t.includes("short")) {
    return (
      <svg viewBox="0 0 24 24" {...props}>
        <path d="M4 4h16v6l-2 1v9h-4l-1-8-1 8H8v-9l-2-1V4z"/>
        <path d="M4 4h16"/>
      </svg>
    )
  }
  if (t.includes("chino") || t.includes("pant") || t.includes("cargo") || t.includes("trouser") || t.includes("slack") || t.includes("jogger") || t.includes("track")) {
    return (
      <svg viewBox="0 0 24 24" {...props}>
        <path d="M5 3h14v4l-1 14h-5l-1-10-1 10H6L5 7V3z"/>
        <path d="M5 7h14"/>
      </svg>
    )
  }

  return (
    <svg viewBox="0 0 24 24" {...props}>
      <path d="M3 7l9-4 9 4-9 4-9-4z"/>
      <path d="M3 12l9 4 9-4"/>
      <path d="M3 17l9 4 9-4"/>
    </svg>
  )
}
