import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { useCustomers } from "@/lib/useCustomers";
import { useFabricCatalogue } from "@/lib/useFabricCatalogue";
import { useFabricTypes } from "@/lib/useFabricTypes";
import { buildImportTemplate, downloadBytes, parseImportFile, type ImportResult } from "@/lib/importTemplate";
import { DeliveryReceiveDialog } from "@/components/delivery-receive-dialog";
import { ManualDeliveryDialog } from "@/components/manual-delivery-dialog";
import { apiJson, fmtM } from "@/lib/jobTypes";
import type { Delivery } from "@/lib/deliveryTypes";
import { Link } from "wouter";
import { Download, Upload, Truck, PackageCheck, XCircle, Loader2, TriangleAlert, PackagePlus, Trash2, Plus } from "lucide-react";
import { usePermissions } from "@/lib/permissions";

const STATUS_STYLE: Record<string, string> = {
  EXPECTED: "bg-blue-100 text-blue-800 border-blue-200",
  RECEIVED: "bg-green-100 text-green-800 border-green-200",
  CANCELLED: "bg-slate-100 text-slate-600 border-slate-200",
};
const STATUS_LABEL: Record<string, string> = { EXPECTED: "Expected", RECEIVED: "Received", CANCELLED: "Cancelled" };

function groupPreview(res: ImportResult) {
  const map = new Map<string, { supplier: string; dn: string; po: string; date: string; customer: string; rolls: number; metres: number }>();
  for (const r of res.rows) {
    const key = [r.supplier, r.dn, r.po, r.expectedDate, r.customer].join("||");
    if (!map.has(key)) map.set(key, { supplier: r.supplier, dn: r.dn, po: r.po, date: r.expectedDate, customer: r.customer, rolls: 0, metres: 0 });
    const g = map.get(key)!;
    g.rolls++;
    g.metres += r.metres;
  }
  return Array.from(map.values());
}

export default function Expected() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { catalogue } = useFabricCatalogue();
  const { customers } = useCustomers();
  const { fabricTypes } = useFabricTypes();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [parsed, setParsed] = useState<{ name: string; result: ImportResult } | null>(null);
  const [parsing, setParsing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [serverProblems, setServerProblems] = useState<string[]>([]);
  const [receiving, setReceiving] = useState<Delivery | null>(null);
  const [manual, setManual] = useState(false);
  const [filter, setFilter] = useState<"EXPECTED" | "RECEIVED" | "ALL">("EXPECTED");

  const { data: deliveries = [], isLoading } = useQuery<Delivery[]>({ queryKey: ["/api/deliveries"], queryFn: () => apiJson("/api/deliveries") });

  function refresh() {
    qc.invalidateQueries();
  }

  function downloadTemplate() {
    downloadBytes(buildImportTemplate(catalogue, customers), "BMA_delivery_import_template.xlsx");
  }

  async function onFile(file: File | undefined) {
    if (!file) return;
    setParsing(true);
    setServerProblems([]);
    try {
      const result = await parseImportFile(file, fabricTypes);
      setParsed({ name: file.name, result });
    } catch (e: any) {
      setParsed(null);
      toast({ title: "Could not read the file", description: e.message, variant: "destructive" });
    }
    setParsing(false);
    if (fileRef.current) fileRef.current.value = "";
  }

  async function doImport() {
    if (!parsed) return;
    setImporting(true);
    setServerProblems([]);
    try {
      const nf = parsed.result.newFabrics || [];
      if (nf.length) {
        const next: any[] = JSON.parse(JSON.stringify(catalogue));
        const mkCode = (text: string, used: Set<string>, minLen: number): string => {
          const base = text.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
          let n = minLen;
          let code = base.slice(0, n);
          while (used.has(code) && n < base.length) { n++; code = base.slice(0, n); }
          const root = code;
          let k = 1;
          while (used.has(code)) { code = root + k; k++; }
          used.add(code);
          return code;
        };
        const usedQ = new Set<string>(next.map((x: any) => String(x.code || "").toUpperCase()));
        for (const f of nf) {
          let q = next.find((x: any) => String(x.quality).toLowerCase() === f.quality.toLowerCase());
          if (!q) {
            q = { id: "q_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6), quality: f.quality, code: mkCode(f.quality, usedQ, 2), cat: "knit", customer: "", composition: "", supplier: "", archived: false, colours: [] };
            next.push(q);
          }
          const have = (q.colours || []).some((c: any) => String(c.colour).toLowerCase() === f.colour.toLowerCase());
          if (!have) {
            const usedC = new Set<string>((q.colours || []).map((c: any) => String(c.code || "").toUpperCase()));
            q.colours = (q.colours || []).concat([{ colour: f.colour, code: mkCode(f.colour, usedC, 2), archived: false }]);
          }
        }
        await apiJson("/api/settings/fabric-catalogue", { method: "POST", body: next });
        qc.invalidateQueries();
      }
      const out = await apiJson("/api/deliveries/import", { method: "POST", body: { rows: parsed.result.rows } });
      toast({ title: "Imported", description: out.created.length + " expected deliver" + (out.created.length === 1 ? "y" : "ies") + " created" });
      setParsed(null);
      refresh();
    } catch (e: any) {
      setServerProblems([e.message]);
    }
    setImporting(false);
  }

  async function cancel(d: Delivery) {
    const reason = window.prompt("Cancel " + d.ref + " (" + d.supplier + " DN " + (d.dn || "-") + ")? Reason:");
    if (reason === null) return;
    try {
      await apiJson("/api/deliveries/" + d.id + "/cancel", { method: "POST", body: { reason } });
      refresh();
    } catch (e: any) {
      toast({ title: "Could not cancel", description: e.message, variant: "destructive" });
    }
  }

  const { isAdmin } = usePermissions();

  // Administrator only: remove a delivery that was loaded or received by mistake, or was test data.
  async function removeDelivery(d: Delivery) {
    try {
      const info = await apiJson("/api/deliveries/" + d.id + "/delete-preview");
      const msg =
        "Delete " + d.ref + " (" + d.supplier + ", DN " + (d.dn || "-") + ")?\n\n" +
        (d.status === "RECEIVED"
          ? "It was received, so this removes " + info.rolls + " roll" + (info.rolls === 1 ? "" : "s") + " from stock, with their history." + (info.issuedKept ? "\n" + info.issuedKept + " roll(s) that have already been issued from are kept." : "")
          : "It has not been received, so no stock is affected.") +
        "\n\nThis cannot be undone.";
      if (!window.confirm(msg)) return;
      await apiJson("/api/deliveries/" + d.id, { method: "DELETE" });
      toast({ title: d.ref + " deleted" });
      refresh();
    } catch (e: any) {
      toast({ title: "Could not delete", description: e.message, variant: "destructive" });
    }
  }

  const groups = parsed ? groupPreview(parsed.result) : [];
  const shown = deliveries.filter((d) => (filter === "ALL" ? true : d.status === filter));

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Receive</h1>
          <p className="text-muted-foreground text-sm">Load a packing list before the truck arrives, then tick rolls off when they are offloaded. Missing and extra rolls feed the supplier scorecard.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button className="gap-2" onClick={() => setManual(true)}><Plus className="h-4 w-4" /> Add manually</Button>
          <Link href="/receive">
            <Button variant="outline" className="gap-2"><PackagePlus className="h-4 w-4" /> Receive unexpected delivery</Button>
          </Link>
        </div>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-medium flex items-center gap-2 text-muted-foreground"><Upload className="h-4 w-4" /> Import a packing list</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-xs text-muted-foreground">
            Copy the supplier's packing list into the BMA template (one row per roll), save it, and upload it here. If any row has a problem nothing is imported, so a delivery is never loaded half-way.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={downloadTemplate}><Download className="h-4 w-4 mr-1" /> Download template</Button>
            <Button onClick={() => fileRef.current?.click()} disabled={parsing}>{parsing ? <Loader2 className="h-4 w-4 animate-spin" /> : <><Upload className="h-4 w-4 mr-1" /> Upload filled template</>}</Button>
            <input ref={fileRef} type="file" accept=".xlsx" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
          </div>

          {parsed && (
            <div className="rounded-md border p-3 space-y-3">
              <div className="text-sm font-semibold">{parsed.name}: {parsed.result.rows.length} rolls read</div>
              {(parsed.result.newFabrics || []).length > 0 && (
                <div className="rounded-md border border-amber-300 bg-amber-50 p-2 text-xs space-y-1">
                  <div className="font-semibold text-amber-900">{(parsed.result.newFabrics || []).length} new fabric type(s) not on the list yet. They are added automatically when you import.</div>
                  <div>{(parsed.result.newFabrics || []).map((f) => f.quality + " " + f.colour).join(", ")}</div>
                </div>
              )}
              {parsed.result.problems.length > 0 ? (
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-sm text-destructive font-semibold"><TriangleAlert className="h-4 w-4" /> Fix these in the file and upload it again</div>
                  <div className="max-h-48 overflow-y-auto text-xs space-y-0.5">
                    {parsed.result.problems.slice(0, 100).map((p, i) => <div key={i}>{p.row > 0 ? "Row " + p.row + ": " : ""}{p.error}</div>)}
                    {parsed.result.problems.length > 100 && <div>…and {parsed.result.problems.length - 100} more</div>}
                  </div>
                </div>
              ) : (
                <>
                  <table className="w-full text-xs">
                    <thead><tr className="text-left text-muted-foreground"><th className="py-1">Supplier</th><th>DN</th><th>PO</th><th>Expected</th><th>Customer</th><th className="text-right">Rolls</th><th className="text-right">Metres</th></tr></thead>
                    <tbody>
                      {groups.map((g, i) => (
                        <tr key={i} className="border-t"><td className="py-1">{g.supplier}</td><td>{g.dn || "-"}</td><td>{g.po || "-"}</td><td>{g.date || "-"}</td><td>{g.customer || "-"}</td><td className="text-right">{g.rolls}</td><td className="text-right font-mono">{fmtM(g.metres)}</td></tr>
                      ))}
                    </tbody>
                  </table>
                  <div className="flex gap-2">
                    <Button onClick={doImport} disabled={importing}>{importing ? <Loader2 className="h-4 w-4 animate-spin" /> : "Import " + groups.length + " deliver" + (groups.length === 1 ? "y" : "ies")}</Button>
                    <Button variant="outline" onClick={() => setParsed(null)}>Discard</Button>
                  </div>
                </>
              )}
              {serverProblems.map((p, i) => <div key={i} className="text-sm text-destructive">{p}</div>)}
              {parsed.result.problems.length > 0 && <Button variant="outline" size="sm" onClick={() => setParsed(null)}>Discard</Button>}
            </div>
          )}
        </CardContent>
      </Card>

      <div className="flex gap-2">
        {(["EXPECTED", "RECEIVED", "ALL"] as const).map((f) => (
          <Button key={f} size="sm" variant={filter === f ? "default" : "outline"} onClick={() => setFilter(f)}>{f === "EXPECTED" ? "Expected" : f === "RECEIVED" ? "Received" : "All"}</Button>
        ))}
      </div>

      {isLoading && <div className="text-sm text-muted-foreground">Loading…</div>}
      {!isLoading && shown.length === 0 && <Card><CardContent className="py-10 text-center text-sm text-muted-foreground">Nothing here yet.</CardContent></Card>}

      {shown.map((d) => {
        const total = d.rolls.reduce((s, r) => s + r.metres, 0);
        const arrived = d.rolls.filter((r) => r.state === "ARRIVED");
        const missing = d.rolls.filter((r) => r.state === "MISSING");
        const counted = arrived.reduce((s, r) => s + (r.actualMetres || 0), 0) + d.extras.reduce((s, e) => s + e.metres, 0);
        return (
          <Card key={d.id}>
            <CardContent className="py-4 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <Truck className="h-4 w-4 text-muted-foreground" />
                <span className="font-mono font-semibold">{d.ref}</span>
                <Badge className={"border " + STATUS_STYLE[d.status]}>{STATUS_LABEL[d.status]}</Badge>
                <span className="text-sm font-medium">{d.supplier}</span>
                <span className="text-sm text-muted-foreground">DN {d.dn || "-"} · PO {d.po || "-"}</span>
                <span className="ml-auto text-xs text-muted-foreground">{d.customer || "no customer"} · due {d.expectedDate || "-"}</span>
              </div>
              <div className="text-xs text-muted-foreground">{d.rolls.length} rolls · {fmtM(total)} on the packing list</div>
              {d.status === "RECEIVED" && (
                <div className="rounded-md bg-muted/40 px-3 py-2 text-xs flex flex-wrap gap-x-6 gap-y-1">
                  <span>Arrived {arrived.length} of {d.rolls.length}</span>
                  <span className={missing.length ? "text-red-700 font-semibold" : ""}>Missing {missing.length}</span>
                  <span>Extra {d.extras.length}</span>
                  <span>Counted {fmtM(counted)} vs {fmtM(total)}</span>
                  <span className="ml-auto text-muted-foreground">{d.receivedBy} · {d.receivedAt ? new Date(d.receivedAt).toLocaleDateString("en-GB") : ""}</span>
                </div>
              )}
              {d.status === "CANCELLED" && d.cancelReason && <div className="text-xs text-muted-foreground">Cancelled: {d.cancelReason}</div>}
              {d.status === "EXPECTED" && (
                <div className="flex gap-2">
                  <Button size="sm" onClick={() => setReceiving(d)}><PackageCheck className="h-3.5 w-3.5 mr-1" /> Receive</Button>
                  <Button size="sm" variant="ghost" onClick={() => cancel(d)}><XCircle className="h-3.5 w-3.5 mr-1" /> Cancel</Button>
                </div>
              )}
              {isAdmin && (
                <div>
                  <Button size="sm" variant="ghost" className="text-muted-foreground hover:text-destructive" title="Delete this delivery (administrator)" onClick={() => removeDelivery(d)}><Trash2 className="h-3.5 w-3.5 mr-1" /> Delete</Button>
                </div>
              )}
            </CardContent>
          </Card>
        );
      })}

      {manual && <ManualDeliveryDialog onClose={() => setManual(false)} onDone={() => { setManual(false); toast({ title: "Expected delivery created" }); refresh(); }} />}
      {receiving && <DeliveryReceiveDialog delivery={receiving} onClose={() => setReceiving(null)} onDone={() => { setReceiving(null); toast({ title: "Delivery received" }); refresh(); }} />}
    </div>
  );
}
