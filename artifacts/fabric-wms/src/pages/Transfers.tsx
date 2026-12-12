import { useState } from "react";
import { stockApi, send } from "@/lib/erpApi";
import { PageHead, Notice, Table, Btn, Card, Field, inputCls, useLoad } from "@/components/erp";
import { refOf } from "@/lib/stockForms";

// Move rolls or trim lots between warehouses. Part of a trim lot moves as a new lot with its own label.
export default function Transfers() {
  const list = useLoad(() => stockApi<any[]>("/transfers"));
  const wh = useLoad(() => stockApi<any[]>("/warehouses"));
  const [f, setF] = useState({ from: "MAIN", to: "TRIM", note: "", ref: "", qty: "" }); const [lines, setLines] = useState<{ ref: string; qty: string }[]>([]);
  const [err, setErr] = useState(""); const [ok, setOk] = useState("");
  const make = async () => { setErr(""); setOk(""); try { const ls = []; for (const l of lines) ls.push({ ...(await refOf(l.ref)), qty: l.qty === "" ? undefined : Number(l.qty) }); const r = await stockApi<any>("/transfers", send("POST", { from: f.from, to: f.to, note: f.note, lines: ls })); setOk("Moved on " + r.trfNo + "."); setLines([]); list.reload(); } catch (e: any) { setErr(e.message); } };
  const opts = (wh.data || []).map((w) => <option key={w.id} value={w.id}>{w.code} · {w.name}</option>);
  return (
    <div className="mx-auto max-w-5xl p-4 md:p-6">
      <PageHead title="Warehouse transfers" sub="Move stock between the main store, trims store, quarantine and finished goods." />
      <Notice>{err || list.err}</Notice><Notice kind="ok">{ok}</Notice>
      <Card className="mb-4">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Field label="From"><select aria-label="From" className={inputCls} value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })}>{opts}</select></Field>
          <Field label="To"><select aria-label="To" className={inputCls} value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })}>{opts}</select></Field>
          <Field label="Note" className="md:col-span-2"><input aria-label="Note" className={inputCls} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
          <Field label="Roll ID or trim label"><input aria-label="Roll or label" className={inputCls} value={f.ref} onChange={(e) => setF({ ...f, ref: e.target.value })} /></Field>
          <Field label="Quantity (blank for the whole)"><input aria-label="Quantity" type="number" min={0} className={inputCls} value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} /></Field>
          <div className="flex items-end"><Btn kind="plain" disabled={!f.ref.trim()} onClick={() => { setLines([...lines, { ref: f.ref, qty: f.qty }]); setF({ ...f, ref: "", qty: "" }); }}>Add</Btn></div>
          <div className="flex items-end"><Btn onClick={make} disabled={!lines.length}>Move</Btn></div>
        </div>
        {lines.length > 0 && <div className="mt-2 text-sm">{lines.map((l, i) => <div key={i}>{l.ref} · {l.qty || "whole"}</div>)}</div>}
      </Card>
      <Table head={["Transfer", "From", "To", "Lines", "Note", "By", "When"]} empty="No transfers yet.">
        {(list.data || []).map((t) => <tr key={t.id} className="border-t border-gray-100" data-testid="trf-row"><td className="p-2 font-medium">{t.trfNo}</td><td className="p-2">{t.from}</td><td className="p-2">{t.to}</td><td className="p-2 tabular-nums">{t.lines}</td><td className="p-2">{t.note}</td><td className="p-2">{t.createdBy}</td><td className="p-2 tabular-nums text-xs">{String(t.createdAt).slice(0, 16).replace("T", " ")}</td></tr>)}
      </Table>
    </div>
  );
}
