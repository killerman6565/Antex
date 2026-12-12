import { useState } from "react";
import { Link } from "wouter";
import { PageHead, Table, Notice, Card, Btn, Field, inputCls, useLoad, fmtDate } from "@/components/erp";
import { rootApi, send } from "@/lib/erpApi";

const UTILS = ["electricity", "water", "gas", "diesel", "coal", "steam", "other"];
// One place to set up meters, enter readings (or a period's usage from a bill), enter waste, and check the carbon factors.
export default function UtilityCapture() {
  const meters = useLoad<any[]>(() => rootApi("/utilities/meters"), []); const rd = useLoad<any[]>(() => rootApi("/utilities/readings"), []); const fac = useLoad<any[]>(() => rootApi("/utilities/factors"), []);
  const [err, setErr] = useState(""); const [msg, setMsg] = useState("");
  const [m, setM] = useState({ name: "", utility: "electricity", unit: "kWh", area: "", parentId: "" });
  const [r, setR] = useState({ meterId: "", mode: "reading", reading: "", usage: "", periodStart: "", periodEnd: new Date().toISOString().slice(0, 10), cost: "", replaced: false, note: "" });
  const [w, setW] = useState({ month: new Date().toISOString().slice(0, 7), stream: "Fabric off-cuts", kg: "", disposal: "sold", amount: "" });
  const [ed, setEd] = useState<Record<string, { kgPerUnit: string; source: string; asOf: string }>>({});
  const run = async (fn: () => Promise<unknown>, ok: string, then?: () => void) => { setErr(""); setMsg(""); try { await fn(); setMsg(ok); then && then(); } catch (e: any) { setErr(e.message); } };
  return (
    <div className="p-4 md:p-6" data-testid="utility-capture">
      <PageHead title="Enter readings and waste" sub="Set up a meter once, then enter a reading. If you have the supplier's bill, capture it under Invoicing, Bills in, allocated to a utility: it fills the usage and cost here for you."><Link href="/utilities" className="text-sm text-primary underline">Back to the figures</Link> <Link href="~/finance/bills" className="ml-3 text-sm text-primary underline" data-testid="capture-bill-link">Capture a bill</Link></PageHead>
      <Notice>{err}</Notice>{msg && <Notice kind="ok">{msg}</Notice>}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Add a meter"><div className="grid gap-2 sm:grid-cols-2">
          <Field label="Name"><input className={inputCls} value={m.name} onChange={(e) => setM({ ...m, name: e.target.value })} aria-label="Meter name" data-testid="meter-name" /></Field>
          <Field label="Utility"><select className={inputCls} value={m.utility} onChange={(e) => setM({ ...m, utility: e.target.value, parentId: "" })} aria-label="Utility">{UTILS.map((k) => <option key={k}>{k}</option>)}</select></Field>
          <Field label="Unit"><input className={inputCls} value={m.unit} onChange={(e) => setM({ ...m, unit: e.target.value })} aria-label="Unit" /></Field>
          <Field label="Area it serves (optional)"><input className={inputCls} value={m.area} onChange={(e) => setM({ ...m, area: e.target.value })} aria-label="Area" /></Field>
          <Field label="Sub-meter under"><select className={inputCls} value={m.parentId} onChange={(e) => setM({ ...m, parentId: e.target.value })} aria-label="Under main meter"><option value="">Main meter</option>{(meters.data || []).filter((x) => x.main && x.utility === m.utility).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field></div>
          <div className="mt-2"><Btn disabled={!m.name.trim()} onClick={() => run(() => rootApi("/utilities/meters", send("POST", { ...m, parentId: m.parentId ? Number(m.parentId) : null })), "Meter added.", () => { setM({ ...m, name: "" }); meters.reload(); })} data-testid="meter-add">Add meter</Btn></div></Card>
        <Card title="Enter a reading or a bill"><div className="grid gap-2 sm:grid-cols-2">
          <Field label="Meter"><select className={inputCls} value={r.meterId} onChange={(e) => setR({ ...r, meterId: e.target.value })} aria-label="Meter" data-testid="reading-meter"><option value="">Choose</option>{(meters.data || []).map((x) => <option key={x.id} value={x.id}>{x.name} ({x.unit})</option>)}</select></Field>
          <Field label="I have"><select className={inputCls} value={r.mode} onChange={(e) => setR({ ...r, mode: e.target.value })} aria-label="Mode"><option value="reading">A meter reading</option><option value="usage">The usage for a period</option></select></Field>
          {r.mode === "reading" ? <Field label="Reading"><input className={inputCls} value={r.reading} onChange={(e) => setR({ ...r, reading: e.target.value })} aria-label="Reading" data-testid="reading-value" /></Field> : <><Field label="Usage"><input className={inputCls} value={r.usage} onChange={(e) => setR({ ...r, usage: e.target.value })} aria-label="Usage" data-testid="reading-usage" /></Field><Field label="Period starts"><input type="date" className={inputCls} value={r.periodStart} onChange={(e) => setR({ ...r, periodStart: e.target.value })} aria-label="Period starts" /></Field></>}
          <Field label={r.mode === "reading" ? "Read on" : "Period ends"}><input type="date" className={inputCls} value={r.periodEnd} onChange={(e) => setR({ ...r, periodEnd: e.target.value })} aria-label="Period ends" /></Field>
          <Field label="Cost from the bill (rand)"><input className={inputCls} value={r.cost} onChange={(e) => setR({ ...r, cost: e.target.value })} aria-label="Cost" /></Field>
          {r.mode === "reading" && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={r.replaced} onChange={(e) => setR({ ...r, replaced: e.target.checked })} />Meter replaced</label>}</div>
          <div className="mt-2"><Btn disabled={!r.meterId} onClick={() => run(() => rootApi("/utilities/readings", send("POST", { meterId: Number(r.meterId), reading: r.mode === "reading" ? r.reading : null, usage: r.mode === "usage" ? r.usage : null, periodStart: r.periodStart, periodEnd: r.periodEnd, cost: r.cost === "" ? null : r.cost, replaced: r.replaced })), "Saved.", () => { rd.reload(); setR({ ...r, reading: "", usage: "", cost: "", replaced: false }); })} data-testid="reading-save">Save</Btn></div></Card>
      </div>
      <Card title="Waste" className="mt-4"><div className="grid gap-2 sm:grid-cols-5">
        <Field label="Month"><input className={inputCls} value={w.month} onChange={(e) => setW({ ...w, month: e.target.value })} aria-label="Waste month" /></Field>
        <Field label="Stream"><input className={inputCls} value={w.stream} onChange={(e) => setW({ ...w, stream: e.target.value })} aria-label="Stream" /></Field>
        <Field label="Weight (kg)"><input className={inputCls} value={w.kg} onChange={(e) => setW({ ...w, kg: e.target.value })} aria-label="Weight" data-testid="waste-kg" /></Field>
        <Field label="Where it went"><select className={inputCls} value={w.disposal} onChange={(e) => setW({ ...w, disposal: e.target.value })} aria-label="Disposal"><option value="sold">Sold</option><option value="recycled">Recycled</option><option value="dumped">Dumped</option></select></Field>
        <Field label="Rand (in if sold, cost if dumped)"><input className={inputCls} value={w.amount} onChange={(e) => setW({ ...w, amount: e.target.value })} aria-label="Waste rand" /></Field></div>
        <div className="mt-2"><Btn disabled={!w.kg} onClick={() => run(() => rootApi("/utilities/waste", send("POST", w)), "Waste saved.", () => setW({ ...w, kg: "", amount: "" }))} data-testid="waste-save">Save</Btn></div></Card>
      <Card title="Carbon factors" className="mt-4"><p className="mb-2 text-xs text-gray-600">Kilograms of carbon dioxide equivalent for each unit used. They start as placeholders. Replace each with a published figure, say where it came from and the date, then mark it checked. Until then the figures are flagged.</p>
        <Table head={["Utility", "kg per unit", "Source", "As of", "Checked", ""]}>{(fac.data || []).map((f) => { const e = ed[f.utility] || { kgPerUnit: String(f.kgPerUnit), source: f.source, asOf: f.asOf }; const set = (p: Partial<typeof e>) => setEd({ ...ed, [f.utility]: { ...e, ...p } });
          return <tr key={f.utility} className="border-t border-gray-100" data-testid="factor-row"><td className="p-2">{f.utility} ({f.unit})</td><td className="p-2"><input className={inputCls + " !w-24"} value={e.kgPerUnit} onChange={(ev) => set({ kgPerUnit: ev.target.value })} aria-label={f.utility + " factor"} /></td><td className="p-2"><input className={inputCls} value={e.source} onChange={(ev) => set({ source: ev.target.value })} aria-label={f.utility + " source"} /></td><td className="p-2"><input type="date" className={inputCls + " !w-36"} value={e.asOf} onChange={(ev) => set({ asOf: ev.target.value })} aria-label={f.utility + " date"} /></td><td className="p-2">{f.checked ? <span className="rounded bg-green-100 px-2 py-0.5 text-xs text-green-800">Checked</span> : <span className="rounded bg-amber-100 px-2 py-0.5 text-xs text-amber-800">Placeholder</span>}</td>
            <td className="p-2 text-xs"><Btn kind="plain" className="!px-2 !py-0.5 text-xs" onClick={() => run(() => rootApi("/utilities/factors/" + f.utility, send("PUT", { kgPerUnit: Number(e.kgPerUnit), source: e.source, asOf: e.asOf, checked: true })), f.utility + " marked as checked.", () => fac.reload())}>Save as checked</Btn></td></tr>; })}</Table></Card>
      <Card title="Recent readings" className="mt-4"><Table head={["Meter", "Period", "Reading", "Usage", "Cost", "By"]} empty="No readings yet.">{(rd.data || []).slice(0, 15).map((x) => <tr key={x.id} className="border-t border-gray-100"><td className="p-2">{x.meter}</td><td className="p-2 text-xs">{fmtDate(x.from)} to {fmtDate(x.to)}</td><td className="p-2">{x.reading ?? ""}</td><td className="p-2">{x.usage} {x.unit}</td><td className="p-2">{x.cost === null ? "" : x.cost}</td><td className="p-2 text-xs">{x.by}</td></tr>)}</Table></Card>
    </div>
  );
}
