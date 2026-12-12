import { useMemo, useState } from "react";
import { useLocation } from "wouter";
import { Plus, Printer, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/modules/om/contexts/AuthContext";
import { useConfig } from "@/modules/om/hooks/use-config";
import { useOrders } from "@/modules/om/hooks/use-orders";
import { qFetch, useQualityActions, type QualityAction } from "@/modules/om/hooks/use-quality";
import { RaiseNcDialog } from "./NcRegister";
import { printInspection } from "@/lib/qmsPrint";
import {
  AQL_CHOICES, FORMS, dmy, fieldCls, formDef, iso, newAql, smallField, stageOfCp, useInspections, useReasonCodes, useRecords, useRefreshQms,
  type Aql, type CheckItem, type Defect, type FormDef, type Inspection,
} from "./qmsApi";

const PACKING_ROLES = ["Packer", "First checker", "Final checker", "Team leader"];
const PACKING_ITEMS = ["Packing list from the merchandiser available", "Size ratio correct", "Carton marks and labels correct", "Units per carton correct", "Final checker opened a random box and checked everything"];
const DISPOSITIONS = ["Hold", "Rework", "Release with concession", "Reject"];

const resultCls = (r: string) => (r === "Pass" ? "bg-green-50 text-green-800" : r === "Hold" ? "bg-amber-100 text-amber-900" : "bg-red-50 text-red-800");

function lastInspector(): string {
  try { return window.localStorage.getItem("qms-inspector") || ""; } catch { return ""; }
}
function rememberInspector(name: string) {
  try { window.localStorage.setItem("qms-inspector", name); } catch { /* storage can be blocked */ }
}

export function blankInspection(def: FormDef, checklist?: { key: string; name: string; cp: string; items: string }, prefill?: Partial<Inspection>): Inspection {
  const items = def.type === "packing" ? PACKING_ITEMS : checklist ? checklist.items.split("\n").map((s) => s.trim()).filter(Boolean) : [];
  return { ...baseInspection(def, checklist, items), ...(prefill || {}) };
}

function baseInspection(def: FormDef, checklist: { key: string; name: string; cp: string; items: string } | undefined, items: string[]): Inspection {
  return {
    form: def.key, formName: checklist ? checklist.name : def.name, checklistKey: checklist ? checklist.key : undefined, cp: checklist ? checklist.cp : def.cp, day: iso(new Date()),
    orderId: "", orderNo: "", client: "", style: "", line: "", operation: "", checked: 0, defective: 0, defects: [], checklist: items.map((item) => ({ item, result: "ok" as const })),
    aql: def.type === "aql" ? newAql(0) : undefined, signatures: def.type === "packing" ? PACKING_ROLES.map((role) => ({ role, name: "" })) : [], result: "Pass", disposition: "", notes: "", inspector: lastInspector(),
  };
}

// What the numbers say. The inspector can change the result.
export function autoResult(d: Inspection): Inspection["result"] {
  const def = formDef(d.form);
  if (def?.type === "aql" && d.aql) {
    const crit = d.defects.some((x) => x.severity === "Critical" && x.qty > 0);
    return !crit && d.aql.majors <= d.aql.acMajor && d.aql.minors <= d.aql.acMinor && d.aql.sample > 0 ? "Pass" : "Fail";
  }
  if (def?.type === "checklist" || def?.type === "packing") return d.checklist.some((c) => c.result === "fail") ? "Fail" : "Pass";
  return d.defective > 0 ? "Fail" : "Pass";
}

export function withTotals(d: Inspection): Inspection {
  const defective = d.defects.reduce((s, x) => s + (Number(x.qty) || 0), 0);
  let next: Inspection = { ...d, defective: formDef(d.form)?.type === "tally" ? defective : d.defective };
  if (d.aql) {
    const majors = d.defects.filter((x) => x.severity !== "Minor").reduce((s, x) => s + (Number(x.qty) || 0), 0);
    const minors = d.defects.filter((x) => x.severity === "Minor").reduce((s, x) => s + (Number(x.qty) || 0), 0);
    next = { ...next, defective: majors + minors, aql: { ...d.aql, majors, minors } };
  }
  return next;
}

export function Inspections() {
  const { data: list = [], isLoading } = useInspections(365);
  const { data: checklists = [] } = useRecords("checklists");
  const { user } = useAuth();
  const [open, setOpen] = useState<Inspection | null>(null);
  const [formFilter, setFormFilter] = useState("");
  const [resultFilter, setResultFilter] = useState("");
  const [picker, setPicker] = useState(false);

  const { data: actions = [] } = useQualityActions();
  const [, goTo] = useLocation();
  const [raising, setRaising] = useState(false);

  // Inspections and non-conformances in one list, newest first. A non-conformance is red so it stands out; it opens its own page.
  type Row = { kind: "insp"; day: string; x: Inspection } | { kind: "nc"; day: string; a: QualityAction };
  const shown = useMemo<Row[]>(() => {
    const insp: Row[] = list.filter((x) => (!formFilter || x.form === formFilter) && (!resultFilter || x.result === resultFilter)).map((x) => ({ kind: "insp", day: x.day, x }));
    const ncs: Row[] = formFilter || resultFilter ? [] : actions.map((a) => ({ kind: "nc", day: a.sourceDate || a.createdAt.slice(0, 10), a }));
    const ncOnly: Row[] = formFilter === "nc" ? actions.map((a) => ({ kind: "nc", day: a.sourceDate || a.createdAt.slice(0, 10), a })) : [];
    return (formFilter === "nc" ? ncOnly : [...insp, ...ncs]).sort((p, q) => String(q.day).localeCompare(String(p.day)));
  }, [list, actions, formFilter, resultFilter]);
  const start = (def: FormDef, cl?: any) => { setPicker(false); setOpen(blankInspection(def, cl)); };

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        One record for every check and audit, whichever form it is. The results feed the quality dashboard: pass rates, defects by reason code and failed lots. A failed check raises a non-conformance in one tap. Fill a form in on a tablet, or print it, write on the printout and type it in afterwards.
      </p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {FORMS.map((f) => (
          <button key={f.key} type="button" onClick={() => (f.type === "checklist" ? setPicker(true) : start(f))} className="rounded-lg border bg-card p-3 text-left transition hover:border-[#8c1a1a] hover:shadow-sm">
            <div className="flex items-center justify-between text-sm font-semibold">{f.name}<Plus className="h-4 w-4 text-[#8c1a1a]" /></div>
            <div className="mt-1 text-xs text-muted-foreground">{f.blurb}</div>
          </button>
        ))}
        {/* Where the grid has a gap: a failure that did not come from a form */}
        <button type="button" onClick={() => setRaising(true)} className="rounded-lg border border-red-300 bg-red-50 p-3 text-left transition hover:border-red-600 hover:shadow-sm">
          <div className="flex items-center justify-between text-sm font-semibold text-red-800">Raise a non-conformance<Plus className="h-4 w-4 text-red-700" /></div>
          <div className="mt-1 text-xs text-red-900/80">Something seen on the floor, a complaint or an audit finding. It goes in the list below in red.</div>
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-2 text-base font-semibold">Recent inspections and non-conformances</h2>
        <select className="h-9 rounded-md border border-input bg-background px-2 text-sm" value={formFilter} onChange={(e) => setFormFilter(e.target.value)}>
          <option value="">Everything</option>
          <option value="nc">Non-conformances only</option>
          {FORMS.map((f) => <option key={f.key} value={f.key}>{f.name}</option>)}
        </select>
        <select className="h-9 rounded-md border border-input bg-background px-2 text-sm" value={resultFilter} onChange={(e) => setResultFilter(e.target.value)}>
          <option value="">Any result</option>
          <option>Pass</option><option>Fail</option><option>Hold</option>
        </select>
        <span className="text-xs text-muted-foreground">{shown.length} shown</span>
      </div>
      <div className="overflow-x-auto rounded border bg-card">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left text-xs  text-muted-foreground">
            <tr><th className="p-2">Date</th><th className="p-2">Form</th><th className="p-2">Order</th><th className="p-2">Line</th><th className="p-2">Checked</th><th className="p-2">Result</th><th className="p-2">By</th><th className="p-2">NC</th></tr>
          </thead>
          <tbody>
            {shown.map((row) => row.kind === "nc" ? (
              <tr key={"nc" + row.a.id} className={"cursor-pointer border-t " + (row.a.status === "open" ? "bg-red-50 hover:bg-red-100" : "bg-red-50/40 hover:bg-red-50")} onClick={() => goTo("/quality/actions/" + row.a.id)}>
                <td className="p-2 whitespace-nowrap">{dmy(row.day)}</td>
                <td className="p-2 font-medium text-red-800">Non-conformance</td>
                <td className="p-2">{row.a.orderNo || "-"}{row.a.client ? <span className="text-muted-foreground"> | {row.a.client}</span> : null}</td>
                <td className="p-2">{row.a.stage || "-"}</td>
                <td className="p-2">{(row.a.reasonCode || row.a.problem || "").slice(0, 60)}{row.a.qtyAffected ? " (" + row.a.qtyAffected + ")" : ""}</td>
                <td className="p-2"><span className={"rounded px-2 py-0.5 text-xs font-medium " + (row.a.status === "open" ? "bg-red-600 text-white" : "bg-gray-200 text-gray-700")}>{row.a.status === "open" ? "Open" : "Closed"}</span></td>
                <td className="p-2">{row.a.owner || "-"}</td>
                <td className="p-2">#{row.a.id}</td>
              </tr>
            ) : ((x) => (
              <tr key={x.id} className="cursor-pointer border-t hover:bg-muted/40" onClick={() => setOpen(x)}>
                <td className="p-2 whitespace-nowrap">{dmy(x.day)}</td>
                <td className="p-2">{x.formName}</td>
                <td className="p-2">{x.orderNo || "-"}{x.client ? <span className="text-muted-foreground"> | {x.client}</span> : null}</td>
                <td className="p-2">{x.line || "-"}</td>
                <td className="p-2">{x.aql ? "sample " + x.aql.sample + " of " + x.aql.lot : x.form === "checklist" || x.form === "packing" ? (x.checklist || []).filter((c) => c.result === "fail").length + " failed of " + (x.checklist || []).length : (x.checked || 0) + " (" + (x.defective || 0) + " defects)"}</td>
                <td className="p-2"><span className={"rounded px-2 py-0.5 text-xs font-medium " + resultCls(x.result)}>{x.result}</span></td>
                <td className="p-2">{x.inspector || x.createdBy || "-"}</td>
                <td className="p-2">{x.ncId ? "#" + x.ncId : ""}</td>
              </tr>
            ))(row.x))}
            {!isLoading && shown.length === 0 && <tr><td colSpan={8} className="p-4 text-center text-muted-foreground">No inspections yet. Pick a form above.</td></tr>}
          </tbody>
        </table>
      </div>

      <Dialog open={picker} onOpenChange={setPicker}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Which tick-sheet or audit?</DialogTitle>
            <DialogDescription>The sheets and their items are kept in Settings, Quality, so the factory can match them to its own paper sheets.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            {checklists.map((c) => (
              <button key={c.id} type="button" className="block w-full rounded border p-2 text-left text-sm hover:border-[#8c1a1a]" onClick={() => start(formDef("checklist") as FormDef, { key: c.key, name: c.name, cp: c.cp, items: c.items })}>
                <b>{c.name}</b>
              </button>
            ))}
            {checklists.length === 0 && <div className="text-sm text-muted-foreground">No tick-sheets yet. Add them under Lists.</div>}
          </div>
        </DialogContent>
      </Dialog>

      <RaiseNcDialog open={raising} onOpenChange={setRaising} />
      {open && <InspectionDialog key={open.id || "new"} initial={open} isAdmin={user?.role === "admin"} onClose={() => setOpen(null)} />}
    </div>
  );
}

export function InspectionDialog({ initial, isAdmin, onClose }: { initial: Inspection; isAdmin: boolean; onClose: () => void }) {
  const def = formDef(initial.form) as FormDef;
  const { toast } = useToast();
  const [, setLocation] = useLocation();
  const refresh = useRefreshQms();
  const reasons = useReasonCodes();
  const { data: orders = [] } = useOrders();
  const { data: cfg } = useConfig();
  const [d, setD] = useState<Inspection>(() => withTotals(initial));
  const [override, setOverride] = useState(!!initial.id);
  const [busy, setBusy] = useState(false);
  const saved = !!d.id;

  const lines = (cfg?.lines || []).filter((l: any) => l.active !== false).map((l: any) => l.name as string);
  const patch = (p: Partial<Inspection>) =>
    setD((cur) => {
      const next = withTotals({ ...cur, ...p });
      return override ? next : { ...next, result: autoResult(next) };
    });
  const setAql = (p: Partial<Aql>) => patch({ aql: { ...(d.aql as Aql), ...p } });
  const replan = (lot: number, majorAql: number, minorAql: number) => {
    const fresh = newAql(lot, majorAql, minorAql);
    patch({ aql: { ...fresh, majors: d.aql ? d.aql.majors : 0, minors: d.aql ? d.aql.minors : 0 } });
  };

  const pickOrder = (v: string) => {
    const o = (orders as any[]).find((x) => String(x.orderNo).toLowerCase() === v.trim().toLowerCase());
    patch(o ? { orderNo: String(o.orderNo), orderId: String(o.id), client: String(o.client || ""), style: String(o.styleName || "") } : { orderNo: v, orderId: "", client: d.client, style: d.style });
  };

  const sigNames = d.signatures.map((s) => s.name.trim().toLowerCase()).filter(Boolean);
  const dupSig = def.type === "packing" && new Set(sigNames).size !== sigNames.length;
  const missingSig = def.type === "packing" && d.signatures.some((s) => !s.name.trim());

  async function save(): Promise<number | null> {
    if (dupSig) { toast({ title: "Four different people", description: "The packer, both checkers and the team leader must be four different people.", variant: "destructive" }); return null; }
    if (missingSig && d.result === "Pass") { toast({ title: "Name all four people", description: "A packing check passes only when all four have signed.", variant: "destructive" }); return null; }
    if (def.type === "tally" && !(d.checked > 0)) { toast({ title: "How many pieces were checked?", variant: "destructive" }); return null; }
    if (def.type === "aql" && !(d.aql && d.aql.lot > 0)) { toast({ title: "Enter the lot size", variant: "destructive" }); return null; }
    setBusy(true);
    try {
      rememberInspector(d.inspector);
      const body: any = { ...d };
      if (d.id) { await qFetch("PUT", "/api/quality/qms/inspections/" + d.id, body); refresh(); setBusy(false); return d.id; }
      const r = await qFetch("POST", "/api/quality/qms/inspections", body);
      setD((cur) => ({ ...cur, id: r.id }));
      refresh();
      setBusy(false);
      return r.id as number;
    } catch (e: any) {
      toast({ title: "Could not save", description: String(e && e.message ? e.message : e), variant: "destructive" });
      setBusy(false);
      return null;
    }
  }

  async function raiseNc() {
    const id = d.id || (await save());
    if (!id) return;
    setBusy(true);
    try {
      const topDefect = [...d.defects].sort((a, b) => b.qty - a.qty)[0];
      const failedItems = d.checklist.filter((c) => c.result === "fail").map((c) => c.item);
      const problem = d.formName + " " + dmy(d.day) + (d.orderNo ? ", order " + d.orderNo : "") + (d.line ? ", " + d.line : "") + ": " +
        (d.aql ? d.aql.majors + " major and " + d.aql.minors + " minor defects in a sample of " + d.aql.sample + " (accept " + d.aql.acMajor + " and " + d.aql.acMinor + ")."
          : failedItems.length ? "failed: " + failedItems.join("; ") + "."
          : d.defective + " of " + d.checked + " pieces had a defect" + (topDefect ? ", mostly " + topDefect.code : "") + ".");
      const r = await qFetch("POST", "/api/quality/actions", {
        orderId: d.orderId, orderNo: d.orderNo, client: d.client, stage: stageOfCp(d.cp), stepKey: "insp:" + id, sourceDate: d.day, problem,
        value: d.aql ? "Sample " + d.aql.sample + " of lot " + d.aql.lot : d.checked ? d.defective + " of " + d.checked + " pieces" : "",
        reasonCode: topDefect ? topDefect.code : "", qtyAffected: d.defective || null, disposition: d.disposition, source: "Inspection", sourceRef: d.formName + " #" + id,
      });
      await qFetch("PUT", "/api/quality/qms/inspections/" + id, { ...d, id: undefined, ncId: r.id });
      refresh();
      toast({ title: r.existing ? "The non-conformance already exists" : "Non-conformance raised", description: "Add the root cause and the corrective action." });
      setLocation("/quality/actions/" + r.id);
    } catch (e: any) {
      toast({ title: "Could not raise it", description: String(e && e.message ? e.message : e), variant: "destructive" });
    }
    setBusy(false);
  }

  async function remove() {
    if (!d.id || !window.confirm("Delete this inspection permanently?")) return;
    try { await qFetch("DELETE", "/api/quality/qms/inspections/" + d.id); refresh(); onClose(); }
    catch (e: any) { toast({ title: "Could not delete", description: String(e && e.message ? e.message : e), variant: "destructive" }); }
  }

  const addDefect = () => patch({ defects: [...d.defects, { code: reasons[0] || "Other", severity: "Minor", qty: 1 }] });
  const setDefect = (i: number, p: Partial<Defect>) => patch({ defects: d.defects.map((x, j) => (j === i ? { ...x, ...p } : x)) });
  const setCheck = (i: number, result: CheckItem["result"]) => patch({ checklist: d.checklist.map((c, j) => (j === i ? { ...c, result } : c)) });
  const setSig = (i: number, name: string) => patch({ signatures: d.signatures.map((s, j) => (j === i ? { ...s, name } : s)) });
  const passRate = d.checked > 0 ? Math.round(((d.checked - d.defective) / d.checked) * 1000) / 10 : null;

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{d.formName}</DialogTitle>
          <DialogDescription>{saved ? "Saved record. You can still correct it." : def.blurb}</DialogDescription>
        </DialogHeader>

        <datalist id="qms-orders">{(orders as any[]).slice(0, 400).map((o) => <option key={o.id} value={String(o.orderNo)}>{String(o.client || "")} {String(o.styleName || "")}</option>)}</datalist>
        <datalist id="qms-lines">{lines.map((l) => <option key={l} value={l} />)}</datalist>

        <div className="grid gap-3 md:grid-cols-3">
          <label className="text-xs font-medium">Date<input type="date" className={fieldCls} value={d.day} onChange={(e) => patch({ day: e.target.value })} /></label>
          <label className="text-xs font-medium">Order number<input className={fieldCls} list="qms-orders" value={d.orderNo} onChange={(e) => pickOrder(e.target.value)} placeholder="type or pick" /></label>
          <label className="text-xs font-medium">Line<input className={fieldCls} list="qms-lines" value={d.line} onChange={(e) => patch({ line: e.target.value })} /></label>
          <label className="text-xs font-medium">Customer<input className={fieldCls} value={d.client} onChange={(e) => patch({ client: e.target.value })} /></label>
          <label className="text-xs font-medium">Style<input className={fieldCls} value={d.style} onChange={(e) => patch({ style: e.target.value })} /></label>
          <label className="text-xs font-medium">Inspector<input className={fieldCls} value={d.inspector} onChange={(e) => patch({ inspector: e.target.value })} /></label>
        </div>

        {def.type === "tally" && (
          <div className="grid gap-3 md:grid-cols-3">
            <label className="text-xs font-medium">Operation or area<input className={fieldCls} value={d.operation || ""} onChange={(e) => patch({ operation: e.target.value })} placeholder="e.g. neck, collar, cover seam" /></label>
            <label className="text-xs font-medium">Pieces checked<input type="number" min={0} className={fieldCls} value={d.checked || ""} onChange={(e) => patch({ checked: Math.max(0, Math.round(Number(e.target.value) || 0)) })} /></label>
            <div className="text-xs font-medium">Pass rate<div className="mt-1 rounded-md border bg-muted/40 px-3 py-2 text-sm">{passRate === null ? "-" : passRate + "%"} <span className="text-muted-foreground">({d.defective} with a defect)</span></div></div>
          </div>
        )}

        {def.type === "aql" && d.aql && (
          <div className="rounded border p-3">
            <div className="grid gap-3 md:grid-cols-4">
              <label className="text-xs font-medium">Lot size (units)<input type="number" min={0} className={fieldCls} value={d.aql.lot || ""} onChange={(e) => replan(Math.max(0, Math.round(Number(e.target.value) || 0)), d.aql!.majorAql, d.aql!.minorAql)} /></label>
              <label className="text-xs font-medium">Major AQL
                <select className={fieldCls} value={d.aql.majorAql} onChange={(e) => replan(d.aql!.lot, Number(e.target.value), d.aql!.minorAql)}>{AQL_CHOICES.map((a) => <option key={a} value={a}>{a}</option>)}</select>
              </label>
              <label className="text-xs font-medium">Minor AQL
                <select className={fieldCls} value={d.aql.minorAql} onChange={(e) => replan(d.aql!.lot, d.aql!.majorAql, Number(e.target.value))}>{AQL_CHOICES.map((a) => <option key={a} value={a}>{a}</option>)}</select>
              </label>
              <div className="text-xs font-medium">Sample size<div className="mt-1 rounded-md border bg-muted/40 px-3 py-2 text-sm font-semibold">{d.aql.sample} <span className="font-normal text-muted-foreground">(code {d.aql.code})</span></div></div>
            </div>
            <div className="mt-2 text-xs text-muted-foreground">
              Accept the lot with up to <b>{d.aql.acMajor}</b> major and <b>{d.aql.acMinor}</b> minor defects. Found: <b>{d.aql.majors}</b> major, <b>{d.aql.minors}</b> minor.
              {" "}Plan: ISO 2859-1, single sampling, normal inspection, general level II. Confirm the level with the customer's QA SOP.
              {" "}<button type="button" className="underline" onClick={() => setOverride((o) => !o)}>{override ? "Let the numbers decide the result" : "I set the numbers or the result myself"}</button>
            </div>
            {override && (
              <div className="mt-2 grid gap-3 md:grid-cols-3">
                <label className="text-xs font-medium">Sample size<input type="number" min={0} className={fieldCls} value={d.aql.sample} onChange={(e) => setAql({ sample: Math.max(0, Math.round(Number(e.target.value) || 0)) })} /></label>
                <label className="text-xs font-medium">Accept up to (major)<input type="number" min={0} className={fieldCls} value={d.aql.acMajor} onChange={(e) => setAql({ acMajor: Math.max(0, Math.round(Number(e.target.value) || 0)) })} /></label>
                <label className="text-xs font-medium">Accept up to (minor)<input type="number" min={0} className={fieldCls} value={d.aql.acMinor} onChange={(e) => setAql({ acMinor: Math.max(0, Math.round(Number(e.target.value) || 0)) })} /></label>
              </div>
            )}
          </div>
        )}

        {(def.type === "tally" || def.type === "aql") && (
          <div>
            <div className="mb-1 flex items-center justify-between">
              <div className="text-sm font-semibold">Defects found</div>
              <Button type="button" size="sm" variant="outline" className="gap-1" onClick={addDefect}><Plus className="h-3.5 w-3.5" /> Add defect</Button>
            </div>
            {d.defects.length === 0 && <div className="rounded border border-dashed p-3 text-center text-sm text-muted-foreground">No defects recorded.</div>}
            {d.defects.map((x, i) => (
              <div key={i} className="mb-1.5 grid grid-cols-[1fr_110px_80px_32px] items-center gap-2">
                <select className={smallField} value={x.code} onChange={(e) => setDefect(i, { code: e.target.value })}>
                  {Array.from(new Set([...reasons, x.code])).map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
                <select className={smallField} value={x.severity} onChange={(e) => setDefect(i, { severity: e.target.value as Defect["severity"] })}>
                  <option>Minor</option><option>Major</option><option>Critical</option>
                </select>
                <input type="number" min={0} className={smallField} value={x.qty} onChange={(e) => setDefect(i, { qty: Math.max(0, Math.round(Number(e.target.value) || 0)) })} />
                <button type="button" aria-label="Remove defect" className="text-muted-foreground hover:text-red-700" onClick={() => patch({ defects: d.defects.filter((_y, j) => j !== i) })}><Trash2 className="h-4 w-4" /></button>
              </div>
            ))}
          </div>
        )}

        {(def.type === "checklist" || def.type === "packing") && (
          <div>
            <div className="mb-1 text-sm font-semibold">Checks</div>
            <div className="divide-y rounded border">
              {d.checklist.map((c, i) => (
                <div key={i} className="flex items-center justify-between gap-3 px-3 py-1.5 text-sm">
                  <span className={c.result === "fail" ? "text-red-700" : ""}>{c.item}</span>
                  <div className="flex shrink-0 gap-1">
                    {([["ok", "OK"], ["fail", "Fail"], ["na", "N/A"]] as const).map(([v, label]) => (
                      <button key={v} type="button" onClick={() => setCheck(i, v)} className={"rounded border px-2 py-0.5 text-xs " + (c.result === v ? (v === "ok" ? "border-green-700 bg-green-700 text-white" : v === "fail" ? "border-red-700 bg-red-700 text-white" : "border-slate-600 bg-slate-600 text-white") : "text-muted-foreground hover:bg-muted")}>{label}</button>
                    ))}
                  </div>
                </div>
              ))}
              {d.checklist.length === 0 && <div className="p-3 text-sm text-muted-foreground">This tick-sheet has no items yet. Add them under Lists.</div>}
            </div>
          </div>
        )}

        {def.type === "packing" && (
          <div>
            <div className="mb-1 text-sm font-semibold">Signatures: four different people</div>
            <div className="grid gap-3 md:grid-cols-2">
              {d.signatures.map((s, i) => (
                <label key={s.role} className="text-xs font-medium">{s.role}<input className={fieldCls} value={s.name} onChange={(e) => setSig(i, e.target.value)} placeholder="name" /></label>
              ))}
            </div>
            {dupSig && <div className="mt-1 text-xs text-red-700">The same person is named twice. The first checker cannot be the packer.</div>}
          </div>
        )}

        <div className="grid gap-3 md:grid-cols-3">
          <label className="text-xs font-medium">Result
            <select className={fieldCls} value={d.result} onChange={(e) => { setOverride(true); setD({ ...d, result: e.target.value as Inspection["result"] }); }}>
              <option>Pass</option><option>Fail</option><option>Hold</option>
            </select>
          </label>
          {d.result !== "Pass" && (
            <label className="text-xs font-medium">What happens to the goods
              <select className={fieldCls} value={d.disposition} onChange={(e) => setD({ ...d, disposition: e.target.value })}>
                <option value="">-</option>{DISPOSITIONS.map((x) => <option key={x}>{x}</option>)}
              </select>
            </label>
          )}
          <label className="text-xs font-medium md:col-span-3">Comments<textarea className={fieldCls} rows={2} value={d.notes} onChange={(e) => setD({ ...d, notes: e.target.value })} /></label>
        </div>
        {d.result !== "Pass" && <div className="text-xs text-muted-foreground">Failed or held goods are labelled and kept apart until the person named in the RACI decides: rework, release with concession, or reject. Raise a non-conformance to record that decision and the cause.</div>}

        <DialogFooter className="gap-2 sm:justify-between">
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" className="gap-1.5" onClick={() => printInspection({ ...d, id: d.id })}><Printer className="h-4 w-4" /> Print</Button>
            {d.result !== "Pass" && !d.ncId && <Button type="button" variant="outline" disabled={busy} onClick={raiseNc}>Raise non-conformance</Button>}
            {d.ncId && <Button type="button" variant="outline" onClick={() => setLocation("/quality/actions/" + d.ncId)}>Open NC #{d.ncId}</Button>}
            {saved && isAdmin && <Button type="button" variant="outline" className="text-red-700" onClick={remove}>Delete</Button>}
          </div>
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={onClose}>Close</Button>
            <Button type="button" disabled={busy} onClick={async () => { const id = await save(); if (id) { toast({ title: "Saved" }); onClose(); } }}>{busy ? "Saving..." : "Save"}</Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
