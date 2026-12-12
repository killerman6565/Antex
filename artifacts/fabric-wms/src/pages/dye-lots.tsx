import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Camera } from "lucide-react";
import { uploadPhoto } from "@/lib/uploadPhoto";
import { useLotCards, saveLotCard, type LotCard } from "@/components/lot-cards";
import { AuthenticatedAssetLink, AuthenticatedImage } from "@/components/authenticated-asset";

function fmt(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  const p = (n: number) => (n < 10 ? "0" + n : String(n));
  return p(d.getDate()) + "/" + p(d.getMonth() + 1) + "/" + d.getFullYear();
}

export default function DyeLots() {
  const qc = useQueryClient();
  const { data: cards = [], isLoading } = useLotCards();
  const [fabric, setFabric] = useState("ALL");
  const [supplier, setSupplier] = useState("ALL");
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const fabrics = Array.from(new Set(cards.map((c) => c.type))).sort();
  const suppliers = Array.from(new Set(cards.map((c) => c.supplier))).sort();
  const shown = cards.filter((c) => (fabric === "ALL" || c.type === fabric) && (supplier === "ALL" || c.supplier === supplier));
  const groups: Record<string, LotCard[]> = {};
  shown.forEach((c) => {
    const g = c.type + (c.supplier ? " | " + c.supplier : "");
    if (!groups[g]) groups[g] = [];
    groups[g].push(c);
  });

  async function replace(c: LotCard, file: File | undefined) {
    if (!file) return;
    setBusy(c.key);
    setMsg(null);
    try {
      const path = await uploadPhoto(file);
      await saveLotCard({ supplier: c.supplier, type: c.type, lot: c.lot, photoPath: path, deliveryRef: c.deliveryRef });
      await qc.invalidateQueries({ queryKey: ["lot-cards"] });
    } catch (e: any) {
      setMsg(e.message || "Upload failed");
    }
    setBusy(null);
  }

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Dye lots</h1>
        <p className="text-sm text-muted-foreground">
          A swatch photo for every dye lot received, grouped by fabric and supplier, newest first. Use it to see whether a supplier's shade keeps drifting, and as evidence in a claim. Cards are added when a delivery is received.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <select className="h-9 rounded-md border border-input bg-background px-2 text-sm" value={fabric} onChange={(e) => setFabric(e.target.value)}>
          <option value="ALL">All fabrics</option>
          {fabrics.map((f) => (<option key={f} value={f}>{f}</option>))}
        </select>
        <select className="h-9 rounded-md border border-input bg-background px-2 text-sm" value={supplier} onChange={(e) => setSupplier(e.target.value)}>
          <option value="ALL">All suppliers</option>
          {suppliers.map((s) => (<option key={s} value={s}>{s || "No supplier"}</option>))}
        </select>
      </div>
      {msg ? <div className="text-sm text-red-600">{msg}</div> : null}
      {isLoading ? <div className="text-sm text-muted-foreground">Loading</div> : null}
      {!isLoading && shown.length === 0 ? (
        <Card><CardContent className="py-8 text-center text-sm text-muted-foreground">No dye lot cards yet. Open a delivery under Expected Deliveries, press Receive, and add a swatch photo for each dye lot.</CardContent></Card>
      ) : null}
      {Object.keys(groups).sort().map((g) => (
        <Card key={g}>
          <CardHeader className="pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">{g}</CardTitle></CardHeader>
          <CardContent>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {groups[g].map((c) => (
                <div key={c.key} className="rounded-md border p-2 space-y-1">
                  <div className="aspect-square w-full rounded bg-muted flex items-center justify-center overflow-hidden">
                    {c.photoPath ? (
                      <AuthenticatedAssetLink path={c.photoPath} target="_blank" rel="noreferrer">
                        <AuthenticatedImage path={c.photoPath} alt="Dye lot swatch" className="h-full w-full object-cover" />
                      </AuthenticatedAssetLink>
                    ) : (
                      <Camera className="h-8 w-8 text-muted-foreground" />
                    )}
                  </div>
                  <div className="text-sm font-medium">Dye lot {c.lot}</div>
                  <div className="text-xs text-muted-foreground">{fmt(c.date)}{c.deliveryRef ? " | " + c.deliveryRef : ""}</div>
                  {c.note ? <div className="text-xs">{c.note}</div> : null}
                  <label className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border px-2 text-xs hover:bg-muted">
                    <Camera className="h-3 w-3" />{busy === c.key ? "Uploading" : c.photoPath ? "Replace photo" : "Add photo"}
                    <input type="file" accept="image/*" capture="environment" className="hidden" disabled={busy === c.key} onChange={(e) => { replace(c, e.target.files ? e.target.files[0] : undefined); e.target.value = ""; }} />
                  </label>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
