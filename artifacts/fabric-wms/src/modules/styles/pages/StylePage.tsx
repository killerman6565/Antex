import Bulletin from "@/modules/styles/pages/Bulletin";
import { useEffect, useState } from "react";
import { JobLink } from "@/components/JobLink";
import { useParams, Link } from "wouter";
import { plmApi, send } from "@/lib/erpApi";
import { printTechPack } from "@/lib/techPack";
import { PageHead, Btn, Card, Notice, Field, inputCls, Table, Badge, useLoad, STATUS_LABEL, fmtDate, fmtMoney } from "@/components/erp";

const TABS = ["Details", "Colours and sizes", "Bill of materials", "Operations", "Measurements", "Samples", "Jobs"] as const;
type Tab = (typeof TABS)[number];
const STATUSES = ["development", "sampling", "fit_approved", "sealed", "adopted", "dropped"];

export default function StylePage() {
  const { id } = useParams<{ id: string }>();
  const style = useLoad(() => plmApi("/styles/" + id), [id]);
  const org = useLoad(() => plmApi("/organisation"));
  const [tab, setTab] = useState<Tab>("Details");
  const [msg, setMsg] = useState("");
  const [ok, setOk] = useState("");
  const s = style.data;

  // Every save returns the whole style, so the page just takes it.
  const run = async (fn: () => Promise<any>, done = "Saved.") => {
    setMsg(""); setOk("");
    try { const r = await fn(); if (r && r.id) style.setData(r); setOk(done); setTimeout(() => setOk(""), 2500); }
    catch (e: any) { setMsg(e.message); }
  };

  if (style.err) return <div className="p-4 md:p-6"><Notice>{style.err}</Notice><Link href="/" className="text-sm underline">Back to styles</Link></div>;
  if (!s) return <div className="p-4 text-sm text-gray-500 md:p-6">Loading</div>;

  return (
    <div className="p-4 md:p-6">
      <PageHead title={s.styleNo + (s.name && s.name !== s.styleNo ? ": " + s.name : "")} sub={s.customer.name + (s.seasonName ? " · " + s.seasonName : "")}>
        <Badge value={s.status} />
        <select className={inputCls + " !w-auto"} value={s.status} onChange={(e) => run(() => plmApi("/styles/" + s.id, send("PUT", { status: e.target.value })), "Status changed.")}>
          {STATUSES.map((x) => <option key={x} value={x}>{STATUS_LABEL[x]}</option>)}
        </select>
        <Btn kind="plain" onClick={() => { if (!printTechPack(s)) setMsg("The print window was blocked. Allow pop-ups for this site and try again."); }}>Print tech pack</Btn>
      </PageHead>
      <Notice>{msg}</Notice>
      <Notice kind="ok">{ok}</Notice>

      <div className="mb-4 flex flex-wrap gap-1 border-b border-gray-200">
        {TABS.map((t) => (
          <button key={t} onClick={() => setTab(t)} className={"-mb-px border-b-2 px-3 py-2 text-sm " + (tab === t ? "border-primary font-semibold text-primary" : "border-transparent text-gray-600 hover:text-gray-900")}>{t}</button>
        ))}
      </div>

      {tab === "Details" && <Details s={s} org={org.data} run={run} />}
      {tab === "Colours and sizes" && <Colours s={s} run={run} />}
      {tab === "Bill of materials" && <Bom s={s} run={run} />}
      {tab === "Operations" && <Bulletin styleId={s.id} onSaved={() => style.reload()} />}
      {tab === "Measurements" && <Spec s={s} run={run} />}
      {tab === "Samples" && <Samples s={s} run={run} />}
      {tab === "Jobs" && (
        <Table head={["Job", "Customer", "Colour", "Units", "Delivery", "Status"]} empty="No jobs for this style yet.">
          {s.jobs.map((j: any) => (
            <tr key={j.id} className="border-t border-gray-100"><td className="p-2 font-medium"><JobLink id={j.id} no={j.orderNo} /></td><td className="p-2">{j.client}</td><td className="p-2">{j.colour}</td><td className="p-2">{j.ordered}</td><td className="p-2">{j.deliveryDate}</td><td className="p-2">{j.status}</td></tr>
          ))}
        </Table>
      )}
    </div>
  );
}

type Run = (fn: () => Promise<any>, done?: string) => Promise<void>;

function Details({ s, org, run }: { s: any; org: any; run: Run }) {
  const [f, setF] = useState<any>({});
  useEffect(() => {
    setF({ name: s.name, description: s.description, seasonId: s.seasonId, divisionId: s.divisionId, departmentId: s.departmentId, categoryId: s.categoryId, sizeScaleId: s.sizeScaleId, smv: s.smv ?? "", royalty: s.royalty, notes: s.notes, isRepeat: s.isRepeat, revision: s.revision });
  }, [s.id, s.updatedAt]);
  const pick = (label: string, key: string, list: any[] = []) => (
    <Field label={label}>
      <select className={inputCls} value={f[key] || ""} onChange={(e) => setF({ ...f, [key]: e.target.value })}>
        <option value="">None</option>
        {list.filter((x) => x.active !== false || x.id === f[key]).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
      </select>
    </Field>
  );
  return (
    <Card>
      <div className="grid gap-3 md:grid-cols-3">
        <Field label="Name"><input className={inputCls} value={f.name || ""} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        {pick("Season", "seasonId", org?.seasons)}
        {pick("Division", "divisionId", org?.divisions)}
        {pick("Department", "departmentId", org?.departments)}
        {pick("Category", "categoryId", org?.categories)}
        {pick("Size scale", "sizeScaleId", org?.sizeScales)}
        <Field label="SMV (standard minutes per garment)"><input className={inputCls} type="number" step="0.01" min={0} value={f.smv ?? ""} onChange={(e) => setF({ ...f, smv: e.target.value })} /></Field>
        <Field label="Royalty"><input className={inputCls} value={f.royalty || ""} onChange={(e) => setF({ ...f, royalty: e.target.value })} /></Field>
        <Field label="Revision"><input className={inputCls} type="number" min={1} value={f.revision ?? 1} onChange={(e) => setF({ ...f, revision: e.target.value })} /></Field>
        <Field label="Description" className="md:col-span-3"><textarea className={inputCls} rows={2} value={f.description || ""} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        <Field label="Notes" className="md:col-span-3"><textarea className={inputCls} rows={2} value={f.notes || ""} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!f.isRepeat} onChange={(e) => setF({ ...f, isRepeat: e.target.checked })} /> Repeat style (made before)</label>
      </div>
      <div className="mt-4"><Btn onClick={() => run(() => plmApi("/styles/" + s.id, send("PUT", { ...f, smv: f.smv === "" ? null : Number(f.smv), revision: Number(f.revision) || 1 })))}>Save</Btn></div>
    </Card>
  );
}

function Colours({ s, run }: { s: any; run: Run }) {
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const add = () => run(async () => { await plmApi("/styles/" + s.id + "/colourways", send("POST", { code, name })); setCode(""); setName(""); return plmApi("/styles/" + s.id); }, "Colour added.");
  const toggle = (c: any) => run(async () => { await plmApi("/colourways/" + c.id, send("PUT", { active: !c.active })); return plmApi("/styles/" + s.id); });
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="Colours">
        <ul className="mb-3 divide-y divide-gray-100 text-sm">
          {s.colourways.map((c: any) => (
            <li key={c.id} className="flex items-center justify-between py-1.5">
              <span className={c.active ? "" : "text-gray-400 line-through"}><span className="mr-2 rounded bg-gray-100 px-1.5 py-0.5 text-xs">{c.code}</span>{c.name}</span>
              <button className="text-xs text-gray-500 hover:text-gray-900" onClick={() => toggle(c)}>{c.active ? "Switch off" : "Switch on"}</button>
            </li>
          ))}
          {s.colourways.length === 0 && <li className="py-1.5 text-gray-500">No colours yet.</li>}
        </ul>
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Code" className="w-28"><input className={inputCls} value={code} onChange={(e) => setCode(e.target.value)} /></Field>
          <Field label="Name" className="min-w-[8rem] flex-1"><input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Btn onClick={add} disabled={!code.trim()}>Add colour</Btn>
        </div>
      </Card>
      <Card title="Sizes">
        {s.sizeScale ? (
          <>
            <p className="mb-2 text-sm text-gray-600">{s.sizeScale.name}</p>
            <div className="flex flex-wrap gap-2">{s.sizeScale.sizes.map((z: string) => <span key={z} className="rounded border border-gray-300 px-2 py-1 text-sm">{z}</span>)}</div>
            <p className="mt-3 text-xs text-gray-500">Jobs for this style are sized across this scale on the Jobs page.</p>
          </>
        ) : <p className="text-sm text-gray-500">No size scale yet. Choose one on the Details tab.</p>}
      </Card>
    </div>
  );
}

const KINDS = ["fabric", "trim", "outwork", "packaging"];
const blankLine = () => ({ kind: "fabric", description: "", colour: "", consumption: 0, wastagePct: 5, uom: "m", width: "", positionOn: "", instruction: "", unitCost: "" as any });

function Bom({ s, run }: { s: any; run: Run }) {
  const bom = (s.boms || []).filter((b: any) => !b.colourwayId).sort((a: any, b: any) => b.version - a.version)[0];
  const [lines, setLines] = useState<any[]>([]);
  useEffect(() => { setLines(bom ? bom.lines.map((l: any) => ({ ...l, unitCost: l.unitCost ?? "" })) : []); }, [s.id, s.updatedAt, bom && bom.id, bom && bom.lines.length]);
  const set = (i: number, k: string, v: any) => setLines(lines.map((l, j) => (j === i ? { ...l, [k]: v } : l)));
  const total = lines.reduce((a, l) => a + (Number(l.consumption) || 0) * (1 + (Number(l.wastagePct) || 0) / 100) * (Number(l.unitCost) || 0), 0);
  const save = () => run(() => plmApi("/styles/" + s.id + "/bom", send("PUT", { lines: lines.map((l) => ({ ...l, consumption: Number(l.consumption) || 0, wastagePct: Number(l.wastagePct) || 0, unitCost: l.unitCost === "" ? "" : Number(l.unitCost) })) })), "Bill of materials saved.");
  const cell = "w-full rounded border border-gray-200 px-1.5 py-1 text-sm";
  return (
    <Card title={bom ? "Version " + bom.version + " (" + bom.status + (bom.approvedBy ? ", approved by " + bom.approvedBy : "") + ")" : "No bill of materials yet"}>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[56rem] text-sm">
          <thead className="text-left text-xs  text-gray-500"><tr><th className="p-1">Type</th><th className="p-1">Item</th><th className="p-1">Colour</th><th className="p-1">Quantity</th><th className="p-1">Unit</th><th className="p-1">Waste %</th><th className="p-1">Cost each</th><th className="p-1"></th></tr></thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={i} className="border-t border-gray-100">
                <td className="p-1"><select className={cell} value={l.kind} onChange={(e) => set(i, "kind", e.target.value)}>{KINDS.map((k) => <option key={k}>{k}</option>)}</select></td>
                <td className="p-1"><input className={cell} value={l.description} onChange={(e) => set(i, "description", e.target.value)} /></td>
                <td className="p-1"><input className={cell} value={l.colour} onChange={(e) => set(i, "colour", e.target.value)} /></td>
                <td className="p-1"><input className={cell + " w-24"} type="number" step="0.01" min={0} value={l.consumption} onChange={(e) => set(i, "consumption", e.target.value)} /></td>
                <td className="p-1"><input className={cell + " w-16"} value={l.uom} onChange={(e) => set(i, "uom", e.target.value)} /></td>
                <td className="p-1"><input className={cell + " w-20"} type="number" min={0} max={100} value={l.wastagePct} onChange={(e) => set(i, "wastagePct", e.target.value)} /></td>
                <td className="p-1"><input className={cell + " w-24"} type="number" step="0.01" min={0} value={l.unitCost} onChange={(e) => set(i, "unitCost", e.target.value)} /></td>
                <td className="p-1 text-right"><button className="text-xs text-red-700" onClick={() => setLines(lines.filter((_, j) => j !== i))}>Remove</button></td>
              </tr>
            ))}
            {lines.length === 0 && <tr><td className="p-2 text-gray-500" colSpan={8}>No lines yet.</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Btn kind="plain" onClick={() => setLines([...lines, blankLine()])}>Add line</Btn>
        <Btn onClick={save}>{bom && bom.status === "approved" ? "Save as new version" : "Save draft"}</Btn>
        {bom && bom.status !== "approved" && <Btn kind="plain" onClick={() => run(() => plmApi("/styles/" + s.id + "/bom/approve", send("POST", { by: "Demo user" })), "Approved.")}>Approve</Btn>}
        <span className="ml-auto text-sm text-gray-600">Material cost per garment (with waste): <b>{fmtMoney(total)}</b></span>
      </div>
      {bom && bom.status === "approved" && <p className="mt-2 text-xs text-gray-500">An approved bill of materials is never changed in place. Saving makes the next version as a draft.</p>}
    </Card>
  );
}

function Spec({ s, run }: { s: any; run: Run }) {
  const sizes: string[] = s.sizeScale ? s.sizeScale.sizes : Array.from(new Set((s.specPoints || []).flatMap((p: any) => Object.keys(p.values || {}))));
  const [pts, setPts] = useState<any[]>([]);
  useEffect(() => { setPts(s.specPoints.map((p: any) => ({ ...p, values: { ...p.values } }))); }, [s.id, s.updatedAt, s.specPoints.length]);
  const set = (i: number, k: string, v: any) => setPts(pts.map((p, j) => (j === i ? { ...p, [k]: v } : p)));
  const setVal = (i: number, z: string, v: string) => setPts(pts.map((p, j) => (j === i ? { ...p, values: { ...p.values, [z]: v } } : p)));
  const cell = "w-full rounded border border-gray-200 px-1.5 py-1 text-sm";
  if (!sizes.length && !pts.length) return <Card><p className="text-sm text-gray-500">Choose a size scale on the Details tab first, then add the points of measure here.</p></Card>;
  return (
    <Card title="Points of measure, tolerance and value by size (cm)">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[40rem] text-sm">
          <thead className="text-left text-xs  text-gray-500"><tr><th className="p-1">Code</th><th className="p-1">Point</th><th className="p-1">Tol -</th><th className="p-1">Tol +</th>{sizes.map((z) => <th key={z} className="p-1">{z}</th>)}<th /></tr></thead>
          <tbody>
            {pts.map((p, i) => (
              <tr key={i} className="border-t border-gray-100">
                <td className="p-1"><input className={cell + " w-14"} value={p.code} onChange={(e) => set(i, "code", e.target.value)} /></td>
                <td className="p-1"><input className={cell} value={p.name} onChange={(e) => set(i, "name", e.target.value)} /></td>
                <td className="p-1"><input className={cell + " w-16"} type="number" step="0.1" min={0} value={p.toleranceMinus} onChange={(e) => set(i, "toleranceMinus", e.target.value)} /></td>
                <td className="p-1"><input className={cell + " w-16"} type="number" step="0.1" min={0} value={p.tolerancePlus} onChange={(e) => set(i, "tolerancePlus", e.target.value)} /></td>
                {sizes.map((z) => <td key={z} className="p-1"><input className={cell + " w-16"} type="number" step="0.1" value={p.values[z] ?? ""} onChange={(e) => setVal(i, z, e.target.value)} /></td>)}
                <td className="p-1 text-right"><button className="text-xs text-red-700" onClick={() => setPts(pts.filter((_, j) => j !== i))}>Remove</button></td>
              </tr>
            ))}
            {pts.length === 0 && <tr><td className="p-2 text-gray-500" colSpan={5 + sizes.length}>No points yet.</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="mt-3 flex gap-2">
        <Btn kind="plain" onClick={() => setPts([...pts, { code: "", name: "", toleranceMinus: 1, tolerancePlus: 1, values: {} }])}>Add point</Btn>
        <Btn onClick={() => run(() => plmApi("/styles/" + s.id + "/spec", send("PUT", { points: pts })), "Measurements saved.")}>Save</Btn>
      </div>
      <p className="mt-2 text-xs text-gray-500">These points are the online inspection sheet: Quality measures finished garments against them.</p>
    </Card>
  );
}

function Samples({ s, run }: { s: any; run: Run }) {
  const [kind, setKind] = useState("fit");
  const [requestedAt, setRequestedAt] = useState("");
  const add = () => run(() => plmApi("/styles/" + s.id + "/samples", send("POST", { kind, requestedAt })), "Sample requested.");
  const setOutcome = (x: any, outcome: string) => run(() => plmApi("/samples/" + x.id, send("PUT", { outcome })), "Outcome saved.");
  return (
    <div className="space-y-4">
      <Table head={["Type", "Round", "Requested", "Sent", "Outcome", "Comments"]} empty="No samples yet.">
        {s.samples.map((x: any) => (
          <tr key={x.id} className="border-t border-gray-100">
            <td className="p-2 ">{x.kind}</td><td className="p-2">{x.round}</td><td className="p-2">{fmtDate(x.requestedAt)}</td><td className="p-2">{fmtDate(x.sentAt)}</td>
            <td className="p-2"><select className="rounded border border-gray-300 px-1.5 py-1 text-sm" value={x.outcome} onChange={(e) => setOutcome(x, e.target.value)}>{["pending", "approved", "rejected"].map((o) => <option key={o} value={o}>{STATUS_LABEL[o]}</option>)}</select></td>
            <td className="p-2">{x.comments}</td>
          </tr>
        ))}
      </Table>
      <Card title="Request a sample">
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Type"><select className={inputCls} value={kind} onChange={(e) => setKind(e.target.value)}>{["proto", "fit", "pp", "seal"].map((k) => <option key={k} value={k}>{k.toUpperCase()}</option>)}</select></Field>
          <Field label="Requested on"><input className={inputCls} type="date" value={requestedAt} onChange={(e) => setRequestedAt(e.target.value)} /></Field>
          <Btn onClick={add}>Request sample</Btn>
        </div>
      </Card>
    </div>
  );
}
