import { useState } from "react";
import { JobLink } from "@/components/JobLink";
import { cuttingApi, rootApi, send } from "@/lib/erpApi";
import { PageHead, Notice, Table, Btn, Card, Field, inputCls, useLoad, fmtMoney } from "@/components/erp";

// Recuts: garments cut again, why, and what it cost. Reasons come from Settings, Reason lists (kind recut).
export default function Recuts() {
  const [from, setFrom] = useState(""); const [to, setTo] = useState("");
  const list = useLoad(() => cuttingApi<any>("/recuts?" + new URLSearchParams({ ...(from && { from }), ...(to && { to }) }).toString()), [from, to]);
  const reasons = useLoad(() => rootApi<any>("/reasons?kind=recut"));
  const sheets = useLoad(() => cuttingApi<any[]>("/sheets"));
  const [f, setF] = useState({ cutSheetId: "", size: "", qty: "", reasonId: "", foundAt: "cutting", fabricM: "", minutes: "", note: "" });
  const [err, setErr] = useState(""); const [ok, setOk] = useState("");
  const save = async () => {
    setErr(""); setOk("");
    try { const r = await cuttingApi<any>("/recuts", send("POST", { ...f, cutSheetId: f.cutSheetId ? Number(f.cutSheetId) : null, qty: Number(f.qty), fabricM: Number(f.fabricM || 0), minutes: Number(f.minutes || 0) })); setOk("Recut logged. Cost " + fmtMoney(r.cost) + "."); setF({ ...f, size: "", qty: "", fabricM: "", minutes: "", note: "" }); list.reload(); } catch (e: any) { setErr(e.message); }
  };
  const d = list.data; const max = d ? Math.max(1, ...d.byReason.map((r: any) => r.cost)) : 1;
  return (
    <div className="p-4 md:p-6">
      <PageHead title="Recuts" sub="Garments cut again, by reason, with the cost." />
      <Notice>{err || list.err}</Notice><Notice kind="ok">{ok}</Notice>
      <Card title="Log a recut" className="mb-4">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Field label="Cut sheet"><select aria-label="Cut sheet" className={inputCls} value={f.cutSheetId} onChange={(e) => setF({ ...f, cutSheetId: e.target.value })}><option value="">Choose</option>{(sheets.data || []).filter((s: any) => s.status !== "DRAFT" || s.orderId).map((s: any) => <option key={s.id} value={s.id}>{s.jobNo} · {s.orderNo}</option>)}</select></Field>
          <Field label="Size"><input aria-label="Size" className={inputCls} value={f.size} onChange={(e) => setF({ ...f, size: e.target.value })} /></Field>
          <Field label="Garments"><input aria-label="Garments" type="number" min={1} className={inputCls} value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} /></Field>
          <Field label="Reason"><select aria-label="Reason" className={inputCls} value={f.reasonId} onChange={(e) => setF({ ...f, reasonId: e.target.value })}><option value="">Choose</option>{(reasons.data ? reasons.data.reasons : []).map((r: any) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></Field>
          <Field label="Found at"><select aria-label="Found at" className={inputCls} value={f.foundAt} onChange={(e) => setF({ ...f, foundAt: e.target.value })}>{["cutting", "sewing", "examining"].map((s) => <option key={s}>{s}</option>)}</select></Field>
          <Field label="Fabric used (m)"><input aria-label="Fabric used" type="number" min={0} step="0.1" className={inputCls} value={f.fabricM} onChange={(e) => setF({ ...f, fabricM: e.target.value })} /></Field>
          <Field label="Minutes"><input aria-label="Minutes" type="number" min={0} className={inputCls} value={f.minutes} onChange={(e) => setF({ ...f, minutes: e.target.value })} /></Field>
          <Field label="Note"><input aria-label="Note" className={inputCls} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
        </div>
        <div className="mt-3"><Btn onClick={save} disabled={!f.cutSheetId || !f.qty || !f.reasonId}>Log recut</Btn></div>
      </Card>
      <div className="mb-3 flex gap-2"><input aria-label="From" type="date" className={inputCls + " !w-40"} value={from} onChange={(e) => setFrom(e.target.value)} /><input aria-label="To" type="date" className={inputCls + " !w-40"} value={to} onChange={(e) => setTo(e.target.value)} /></div>
      {d && (
        <div className="mb-4 rounded border border-gray-200 bg-white p-3" data-testid="recut-pareto">
          <div className="mb-2 text-sm font-semibold">Cost by reason · {d.totalQty} garments · {fmtMoney(d.totalCost)}</div>
          {d.byReason.length === 0 && <div className="text-sm text-gray-500">No recuts in this period.</div>}
          {d.byReason.map((r: any) => (
            <div key={r.reason} className="mb-1.5 flex items-center gap-2 text-xs"><span className="w-48 truncate">{r.reason}</span><div className="h-3 flex-1 overflow-hidden rounded bg-gray-100"><div className="h-full bg-primary" style={{ width: (r.cost / max) * 100 + "%" }} /></div><span className="w-40 text-right tabular-nums">{r.qty} garments · {fmtMoney(r.cost)}</span></div>
          ))}
        </div>
      )}
      <Table head={["Date", "Cut sheet", "Job", "Size", "Garments", "Reason", "Found at", "Fabric m", "Minutes", "Cost", "Note"]} empty="No recuts logged.">
        {(d ? d.rows : []).map((r: any) => <tr key={r.id} className="border-t border-gray-100" data-testid="recut-row"><td className="p-2 tabular-nums">{String(r.at).slice(0, 10)}</td><td className="p-2">{r.jobNo}</td><td className="p-2"><JobLink id={r.orderId} no={r.orderNo} /></td><td className="p-2">{r.size}</td><td className="p-2 tabular-nums">{r.qty}</td><td className="p-2">{r.reason}</td><td className="p-2">{r.foundAt}</td><td className="p-2 tabular-nums">{r.fabricM}</td><td className="p-2 tabular-nums">{r.minutes}</td><td className="p-2 tabular-nums">{fmtMoney(r.cost)}</td><td className="p-2 text-xs text-gray-600">{r.note}</td></tr>)}
      </Table>
    </div>
  );
}
