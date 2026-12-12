import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { useCustomers } from "@/lib/useCustomers";
import { useProducts } from "@/lib/useProducts";
import { productsForCustomerName, matchProductForOrder } from "@/lib/productMatch";
import { useFabricTypes } from "@/lib/useFabricTypes";
import { JobIssueDialog } from "@/components/job-issue-dialog";
import { JobCloseDialog } from "@/components/job-close-dialog";
import { printJobCard } from "@/lib/orderForms";
import { apiJson, fmtM, fmtDate, EXCESS_LABELS, type Job } from "@/lib/jobTypes";
import { ClipboardList, Plus, Printer, Scissors, CheckCircle2, Trash2, Loader2 } from "lucide-react";

type LineForm = { type: string; role: string; rating: string; requiredMetres: string; markers: { metres: string; lays: string; bodies: string }[] };
const emptyLine = (): LineForm => ({ type: "", role: "Body", rating: "", requiredMetres: "", markers: [{ metres: "", lays: "", bodies: "" }, { metres: "", lays: "", bodies: "" }, { metres: "", lays: "", bodies: "" }] });
const selectClass = "h-9 w-full rounded-md border border-input bg-background px-2 text-sm";
const lbl = "text-xs text-muted-foreground mb-1 block";

const STATUS_STYLE: Record<string, string> = {
  DRAFT: "bg-slate-100 text-slate-700 border-slate-200",
  ISSUED: "bg-blue-100 text-blue-800 border-blue-200",
  CLOSED: "bg-green-100 text-green-800 border-green-200",
};

type Prefill = { orderId: string; orderNo: string; customer: string; units: string; deliveryDate: string; garmentType: string; styleName: string };

function NewJobCard({ onCreated, onCancel, prefill }: { onCreated: () => void; onCancel: () => void; prefill?: Prefill | null }) {
  const { toast } = useToast();
  const { customers } = useCustomers();
  const { products } = useProducts();
  const { fabricTypes } = useFabricTypes();
  // Created from an Order Management order: the order number, customer, units and delivery date come across,
  // and the product is found by customer and garment type.
  const matched = prefill ? matchProductForOrder(products, prefill.customer, prefill.garmentType) : undefined;
  const [simple, setSimple] = useState(false);
  const [orderId] = useState(prefill ? prefill.orderId : "");
  const [orderNo, setOrderNo] = useState(prefill ? prefill.orderNo : "");
  const [jobNo, setJobNo] = useState("");
  const [customer, setCustomer] = useState(prefill ? prefill.customer : "");
  const [productId, setProductId] = useState(matched ? matched.id : "");
  const [patternStyle, setPatternStyle] = useState(matched ? matched.garmentType : prefill ? prefill.styleName || prefill.garmentType : "");
  const [deliveryDate, setDeliveryDate] = useState(prefill ? prefill.deliveryDate : "");
  const [units, setUnits] = useState(prefill ? prefill.units : "");
  const [createdBy, setCreatedBy] = useState("");
  const [lines, setLines] = useState<LineForm[]>([
    matched ? { ...emptyLine(), type: matched.fabricType || "", rating: matched.yieldMetres > 0 ? String(matched.yieldMetres) : "" } : emptyLine(),
  ]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  // Products may arrive after the form opens. Pick the matching one once, if nothing was chosen.
  useEffect(() => {
    if (prefill && matched && !productId) pickProduct(matched.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [matched ? matched.id : ""]);

  const custProducts = productsForCustomerName(products, customer);
  const unitsNum = parseFloat(units) || 0;

  function pickProduct(id: string) {
    setProductId(id);
    const p = products.find((x) => x.id === id);
    if (!p) return;
    setPatternStyle(p.garmentType);
    setLines((ls) => ls.map((l, i) => (i === 0 ? { ...l, type: p.fabricType || l.type, rating: p.yieldMetres > 0 ? String(p.yieldMetres) : l.rating } : l)));
  }

  function setLine(i: number, patch: Partial<LineForm>) {
    setLines((ls) => ls.map((l, k) => (k === i ? { ...l, ...patch } : l)));
  }
  function setMarker(i: number, m: number, patch: Partial<{ metres: string; lays: string; bodies: string }>) {
    setLines((ls) => ls.map((l, k) => (k === i ? { ...l, markers: l.markers.map((x, j) => (j === m ? { ...x, ...patch } : x)) } : l)));
  }

  function calc(l: LineForm) {
    const markersTotal = l.markers.reduce((s, m) => s + (parseFloat(m.metres) || 0), 0);
    const theo = unitsNum * (parseFloat(l.rating) || 0);
    // Simple mode: the metres typed are the requirement, markers are ignored.
    const req = simple ? parseFloat(l.requiredMetres) || 0 : markersTotal > 0 ? markersTotal : parseFloat(l.requiredMetres) || theo;
    return { markersTotal, theo, req };
  }

  async function submit() {
    setSaving(true);
    setError("");
    try {
      await apiJson("/api/jobs", {
        method: "POST",
        body: {
          orderNo, orderId, jobNo, customer, productId, patternStyle, deliveryDate, unitsRequired: units, createdBy,
          lines: lines.map((l) => ({
            type: l.type, role: l.role, rating: l.rating, requiredMetres: l.requiredMetres,
            markers: simple ? [] : l.markers.map((m, k) => ({ label: "ABC"[k], metres: m.metres, lays: m.lays, bodies: m.bodies })),
          })),
        },
      });
      toast({ title: "Job created" });
      onCreated();
    } catch (e: any) {
      setError(e.message);
    }
    setSaving(false);
  }

  const valid = orderNo.trim() !== "" && unitsNum > 0 && lines.every((l) => l.type !== "" && calc(l).req > 0);

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-sm font-medium flex items-center gap-2 text-muted-foreground">
          <ClipboardList className="h-4 w-4" /> New job{prefill ? " from order " + prefill.orderNo : ""}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={simple} onChange={(e) => setSimple(e.target.checked)} /> Simple mode (total metres only, no markers, lays or bodies)</label>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div><label className={lbl}>Order number (PO, required)</label><Input className="h-9" value={orderNo} onChange={(e) => setOrderNo(e.target.value)} /></div>
          <div><label className={lbl}>Job card number (optional)</label><Input className="h-9" placeholder="Auto" value={jobNo} onChange={(e) => setJobNo(e.target.value)} /></div>
          <div>
            <label className={lbl}>Customer</label>
            <select className={selectClass} value={customer} onChange={(e) => { setCustomer(e.target.value); setProductId(""); }}>
              <option value="">Select…</option>
              {customers.map((c) => <option key={c} value={c}>{c}</option>)}
              {customer && !customers.includes(customer) ? <option value={customer}>{customer}</option> : null}
            </select>
          </div>
          <div>
            <label className={lbl}>Product</label>
            <select className={selectClass} value={productId} onChange={(e) => pickProduct(e.target.value)}>
              <option value="">Select…</option>
              {custProducts.map((p) => <option key={p.id} value={p.id}>{p.garmentType}</option>)}
            </select>
          </div>
          <div className="md:col-span-2"><label className={lbl}>Pattern style</label><Input className="h-9" value={patternStyle} onChange={(e) => setPatternStyle(e.target.value)} /></div>
          <div><label className={lbl}>Delivery date</label><Input className="h-9" type="date" value={deliveryDate} onChange={(e) => setDeliveryDate(e.target.value)} /></div>
          <div><label className={lbl}>Total units required</label><Input className="h-9" type="number" value={units} onChange={(e) => setUnits(e.target.value)} /></div>
        </div>

        {lines.map((l, i) => {
          const c = calc(l);
          return (
            <div key={i} className="rounded-md border p-3 space-y-3">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div className="md:col-span-2">
                  <label className={lbl}>Fabric {lines.length > 1 ? i + 1 : ""}</label>
                  <select className={selectClass} value={l.type} onChange={(e) => setLine(i, { type: e.target.value })}>
                    <option value="">Select…</option>
                    {fabricTypes.map((t) => <option key={t} value={t}>{t}</option>)}
                  </select>
                </div>
                <div><label className={lbl}>Role</label><Input className="h-9" value={l.role} onChange={(e) => setLine(i, { role: e.target.value })} /></div>
                <div><label className={lbl}>Rating (m per unit)</label><Input className="h-9" type="number" step="0.01" value={l.rating} onChange={(e) => setLine(i, { rating: e.target.value })} /></div>
              </div>
              {simple ? (
                <div className="flex items-center gap-2 text-sm">
                  <label className="text-xs text-muted-foreground">Total metres required</label>
                  <Input className="h-9 w-32" type="number" step="0.01" value={l.requiredMetres} onChange={(e) => setLine(i, { requiredMetres: e.target.value })} />
                </div>
              ) : (<div>
                <label className={lbl}>Markers (metres, lays and bodies from the marker sheet)</label>
                <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
                  {l.markers.map((m, k) => {
                    // Bodies = garments cut from one lay. Left blank it is worked out as lay length / rating, and the lay sheet says so.
                    const rate = parseFloat(l.rating) || 0, mt = parseFloat(m.metres) || 0, ly = parseInt(m.lays, 10) || 0;
                    const est = rate > 0 && mt > 0 && ly > 0 ? String(Math.max(1, Math.round(mt / ly / rate))) : "";
                    return (
                      <div key={k} className="flex items-center gap-1">
                        <span className="text-xs font-semibold w-4">{"ABC"[k]}</span>
                        <Input className="h-9" type="number" step="0.01" placeholder="Metres" value={m.metres} onChange={(e) => setMarker(i, k, { metres: e.target.value })} />
                        <Input className="h-9 w-20" type="number" placeholder="Lays" value={m.lays} onChange={(e) => setMarker(i, k, { lays: e.target.value })} />
                        <Input className="h-9 w-24" type="number" placeholder={est ? "Bodies " + est : "Bodies"} title="Garments cut from one lay. Leave blank to use the estimate (lay length divided by the rating)." value={m.bodies} onChange={(e) => setMarker(i, k, { bodies: e.target.value })} />
                      </div>
                    );
                  })}
                </div>
              </div>)}
              <div className="flex flex-wrap items-center gap-4 text-xs">
                {!simple && c.markersTotal === 0 && (
                  <div className="flex items-center gap-2">
                    <span className="text-muted-foreground">No markers? Metres needed:</span>
                    <Input className="h-8 w-28" type="number" step="0.01" placeholder={c.theo > 0 ? String(Math.round(c.theo * 100) / 100) : "Metres"} value={l.requiredMetres} onChange={(e) => setLine(i, { requiredMetres: e.target.value })} />
                  </div>
                )}
                <span>Theoretical {fmtM(c.theo)}</span>
                <span className="font-semibold">Required {fmtM(c.req)}</span>
                {lines.length > 1 && (
                  <button type="button" className="ml-auto text-muted-foreground hover:text-destructive" onClick={() => setLines((ls) => ls.filter((_, k) => k !== i))}>
                    Remove fabric
                  </button>
                )}
              </div>
            </div>
          );
        })}
        <Button type="button" size="sm" variant="outline" onClick={() => setLines((ls) => [...ls, { ...emptyLine(), role: "Contrast" }])}>
          <Plus className="h-3.5 w-3.5 mr-1" /> Add another fabric
        </Button>

        <div className="flex flex-wrap items-center gap-3 pt-2 border-t">
          <Input className="h-9 w-56" placeholder="Created by (your name)" value={createdBy} onChange={(e) => setCreatedBy(e.target.value)} />
          <div className="ml-auto flex gap-2">
            <Button variant="outline" onClick={onCancel}>Cancel</Button>
            <Button disabled={!valid || saving} onClick={submit}>{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : "Create job"}</Button>
          </div>
        </div>
        {error && <div className="text-sm text-destructive">{error}</div>}
      </CardContent>
    </Card>
  );
}

function pct(a: number, b: number): string {
  if (!b) return "";
  const v = ((a - b) / b) * 100;
  return (v >= 0 ? "+" : "") + v.toFixed(1) + "%";
}

// Orders in Order Management that have no job yet. Read only: the order is not changed here.
function WaitingOrders({ jobs, onCreate }: { jobs: Job[]; onCreate: (p: Prefill) => void }) {
  const { data: orders = [] } = useQuery<any[]>({
    queryKey: ["/api/om/orders"],
    queryFn: () => fetch("/api/om/orders?scope=recent").then((r) => (r.ok ? r.json() : [])).catch(() => []),
  });
  const [all, setAll] = useState(false);
  const linked = (o: any) => jobs.some((j) => (j.orderId && String(j.orderId) === String(o.id)) || (!j.orderId && j.orderNo && j.orderNo === o.orderNo));
  const iso = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : "");
  const waiting = (Array.isArray(orders) ? orders : [])
    .filter((o) => !/dispatched|cancel/i.test(String(o.status || "")) && !linked(o))
    // Orders that go on a line soonest come first (production start from the plan), then by delivery date.
    .sort((a, b) => (iso(a.productionStartDate) || iso(a.deliveryDate) || "9999").localeCompare(iso(b.productionStartDate) || iso(b.deliveryDate) || "9999"));
  if (!waiting.length) return null;
  const shownList = all ? waiting : waiting.slice(0, 8);
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground">Orders waiting for fabric ({waiting.length})</CardTitle>
        <p className="text-xs text-muted-foreground">Open orders from Order Management with no job yet, earliest delivery first.</p>
      </CardHeader>
      <CardContent className="space-y-1">
        {shownList.map((o) => (
          <div key={o.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md border px-3 py-2 text-sm">
            <span className="font-mono font-semibold">{o.orderNo || "No PO"}</span>
            <span>{o.client}</span>
            <span className="text-muted-foreground">{o.styleName}{o.garmentType ? " · " + o.garmentType : ""}</span>
            <span className="text-xs text-muted-foreground">{Number(o.orderedQuantity) || 0} units · due {fmtDate(iso(o.deliveryDate)) || "-"}{iso(o.productionStartDate) ? " · on a line " + fmtDate(iso(o.productionStartDate)) : ""}</span>
            <Button
              size="sm"
              variant="outline"
              className="ml-auto"
              onClick={() => onCreate({ orderId: String(o.id), orderNo: String(o.orderNo || ""), customer: String(o.client || ""), units: String(Number(o.orderedQuantity) || ""), deliveryDate: iso(o.deliveryDate), garmentType: String(o.garmentType || ""), styleName: String(o.styleName || "") })}
            >
              Create job from order
            </Button>
          </div>
        ))}
        {waiting.length > 8 && (
          <button type="button" className="text-xs underline text-muted-foreground" onClick={() => setAll((v) => !v)}>{all ? "Show fewer" : "Show all " + waiting.length}</button>
        )}
      </CardContent>
    </Card>
  );
}

export default function Jobs() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { data: jobs = [], isLoading } = useQuery<Job[]>({ queryKey: ["/api/jobs"], queryFn: () => apiJson("/api/jobs") });
  const [showNew, setShowNew] = useState(false);
  const [prefill, setPrefill] = useState<Prefill | null>(null);
  const [issueJob, setIssueJob] = useState<Job | null>(null);
  const [closeJob, setCloseJob] = useState<Job | null>(null);
  const [filter, setFilter] = useState<"OPEN" | "CLOSED" | "ALL">("OPEN");

  function refresh() {
    qc.invalidateQueries();
  }

  async function remove(job: Job) {
    if (!window.confirm("Delete job " + job.jobNo + "? This cannot be undone.")) return;
    try {
      await apiJson("/api/jobs/" + job.id, { method: "DELETE" });
      refresh();
    } catch (e: any) {
      toast({ title: "Could not delete", description: e.message, variant: "destructive" });
    }
  }

  const shown = jobs.filter((j) => (filter === "ALL" ? true : filter === "CLOSED" ? j.status === "CLOSED" : j.status !== "CLOSED"));

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Issue by cut sheet</h1>
          <p className="text-muted-foreground text-sm">Create the job, let the system pick the rolls, issue them, then close out with what was used and returned.</p>
        </div>
        {!showNew && (
          <Button onClick={() => { setPrefill(null); setShowNew(true); }}><Plus className="h-4 w-4 mr-1" /> New job</Button>
        )}
      </div>

      {showNew && <NewJobCard key={prefill ? prefill.orderId : "blank"} prefill={prefill} onCancel={() => { setShowNew(false); setPrefill(null); }} onCreated={() => { setShowNew(false); setPrefill(null); refresh(); }} />}

      {!showNew && <WaitingOrders jobs={jobs} onCreate={(p) => { setPrefill(p); setShowNew(true); window.scrollTo({ top: 0, behavior: "smooth" }); }} />}

      <div className="flex gap-2">
        {(["OPEN", "CLOSED", "ALL"] as const).map((f) => (
          <Button key={f} size="sm" variant={filter === f ? "default" : "outline"} onClick={() => setFilter(f)}>
            {f === "OPEN" ? "Open" : f === "CLOSED" ? "Closed" : "All"}
          </Button>
        ))}
      </div>

      {isLoading && <div className="text-sm text-muted-foreground">Loading…</div>}
      {!isLoading && shown.length === 0 && (
        <Card><CardContent className="py-10 text-center text-sm text-muted-foreground">No jobs here yet.</CardContent></Card>
      )}

      {shown.map((job) => (
        <Card key={job.id}>
          <CardContent className="py-4 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono font-semibold">{job.jobNo}</span>
              <Badge className={"border " + STATUS_STYLE[job.status]}>{job.status === "DRAFT" ? "Not issued" : job.status === "ISSUED" ? "With cutting" : "Closed"}</Badge>
              <span className="text-sm">Order {job.orderNo}</span>
              <span className="text-sm text-muted-foreground">{job.customer} · {job.patternStyle}</span>
              <span className="ml-auto text-xs text-muted-foreground">{job.unitsRequired} units · due {fmtDate(job.deliveryDate) || "-"}</span>
            </div>

            <div className="text-xs text-muted-foreground space-y-0.5">
              {job.lines.map((l, i) => (
                <div key={i}>{l.role}: {l.type}, need {fmtM(l.requiredMetres)}{l.actualMetres != null ? ", used " + fmtM(l.actualMetres) : ""}</div>
              ))}
            </div>

            {job.status !== "DRAFT" && job.excess && (
              <div className="text-xs">
                Excess {fmtM(job.plannedExcessMetres || 0)}: {EXCESS_LABELS[job.excess.decision] || job.excess.decision}
                {job.excess.decision === "CUT_EXTRA" ? " (" + job.excess.extraUnits + " units)" : ""}, approved by {job.excess.approvedBy}{job.excess.customerApproval ? ", customer approval: " + job.excess.customerApproval : ""}
              </div>
            )}

            {job.status === "CLOSED" && job.reconciliation && (
              <div className="rounded-md bg-muted/40 px-3 py-2 text-xs grid grid-cols-2 md:grid-cols-4 gap-2">
                <div><div className="text-muted-foreground">Theoretical</div><div className="font-mono">{fmtM(job.reconciliation.theoretical)}</div></div>
                <div><div className="text-muted-foreground">Planned (markers)</div><div className="font-mono">{fmtM(job.reconciliation.planned)} {pct(job.reconciliation.planned, job.reconciliation.theoretical)}</div></div>
                <div><div className="text-muted-foreground">Actually used</div><div className="font-mono">{fmtM(job.reconciliation.used)} {pct(job.reconciliation.used, job.reconciliation.planned)}</div></div>
                <div><div className="text-muted-foreground">Unaccounted</div><div className={"font-mono " + (Math.abs(job.reconciliation.unaccounted) > 0.5 ? "text-amber-700 font-semibold" : "")}>{fmtM(job.reconciliation.unaccounted)}</div></div>
                <div className="col-span-2 md:col-span-4 text-muted-foreground">
                  Issued {fmtM(job.reconciliation.issued)}, returned {fmtM(job.reconciliation.returned)}. Units cut {job.actualUnitsCut || 0} of {job.unitsRequired}.
                </div>
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              {job.status === "DRAFT" && (
                <>
                  <Button size="sm" onClick={() => setIssueJob(job)}><Scissors className="h-3.5 w-3.5 mr-1" /> Find rolls and issue</Button>
                  <Button size="sm" variant="ghost" onClick={() => remove(job)}><Trash2 className="h-3.5 w-3.5 mr-1" /> Delete</Button>
                </>
              )}
              {job.status === "ISSUED" && (
                <Button size="sm" onClick={() => setCloseJob(job)}><CheckCircle2 className="h-3.5 w-3.5 mr-1" /> Close out</Button>
              )}
              <Button size="sm" variant="outline" onClick={() => printJobCard({ jobNo: String((job as any).jobNo || ""), orderNo: String((job as any).orderNo || ""), customer: String((job as any).customer || ""), deliveryDate: String((job as any).deliveryDate || ""), styleName: String((job as any).patternStyle || ""), units: (job as any).unitsRequired, allSteps: true, workInProgress: (job as any).status !== "CLOSED" })}><Printer className="h-3.5 w-3.5 mr-1" /> Print job card</Button>
            </div>
          </CardContent>
        </Card>
      ))}

      {issueJob && <JobIssueDialog job={issueJob} onClose={() => setIssueJob(null)} onDone={() => { setIssueJob(null); toast({ title: "Issued to cutting room" }); refresh(); }} />}
      {closeJob && <JobCloseDialog job={closeJob} onClose={() => setCloseJob(null)} onDone={() => { setCloseJob(null); toast({ title: "Job closed" }); refresh(); }} />}
    </div>
  );
}
