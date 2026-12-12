import { useEffect, useState } from "react";
import { api } from "@/modules/robot/lib/api";
import { PageHead, Notice, Table, Card, Btn, Field, inputCls, fmtDate } from "@/components/erp";

// Line changes: when a line stops one job and starts another, how long it took and when the line got back up to speed.
// The minutes lost also appear as a Style changeover stoppage in End of shift. The median per line feeds the delivery prediction.
type Row = { id: number; lineId: string; day: string; fromOrderNo: string; toOrderNo: string; fromOrderId: string; toOrderId: string; actualStart: string; firstBundleOff: string; reached70At: string; minutesLost: number; note: string };
const today = () => new Date(Date.now() + 2 * 3600 * 1000).toISOString().slice(0, 10);

export default function LineChanges() {
  const [cfg, setCfg] = useState<any>(null);
  const [orders, setOrders] = useState<any[]>([]);
  const [data, setData] = useState<{ rows: Row[]; perLine: { lineId: string; changes: number; medianMinutes: number }[] } | null>(null);
  const [err, setErr] = useState(""); const [ok, setOk] = useState("");
  const [f, setF] = useState({ lineId: "", day: today(), fromOrderId: "", toOrderId: "", actualStart: "", firstBundleOff: "", reached70At: "", minutesLost: "", note: "" });
  const load = () => api("/line-changes").then(setData).catch((e) => setErr(e.message));
  useEffect(() => {
    api("/config").then((c) => { setCfg(c); setF((x) => ({ ...x, lineId: x.lineId || (c.lines[0] ? c.lines[0].id : "") })); }).catch((e) => setErr(e.message));
    fetch("/api/om/orders?scope=recent").then((r) => (r.ok ? r.json() : [])).then((o) => setOrders(Array.isArray(o) ? o : [])).catch(() => undefined);
    load();
  }, []);
  const lineName = (id: string) => (cfg && cfg.lines.find((l: any) => l.id === id) || { name: id }).name;
  const set = (k: string, v: string) => setF((x) => ({ ...x, [k]: v }));
  const save = async () => {
    setErr(""); setOk("");
    try {
      await api("/line-changes", { method: "POST", body: JSON.stringify({ ...f, minutesLost: f.minutesLost === "" ? 0 : Number(f.minutesLost) }) });
      setOk("Saved. The lost minutes are in End of shift as a Style changeover stoppage.");
      setF((x) => ({ ...x, fromOrderId: "", toOrderId: "", actualStart: "", firstBundleOff: "", reached70At: "", minutesLost: "", note: "" }));
      load();
    } catch (e: any) { setErr(e.message); }
  };
  const remove = async (id: number) => { try { await api("/line-changes/" + id, { method: "DELETE" }); load(); } catch (e: any) { setErr(e.message); } };
  const jobOpt = (o: any) => <option key={o.id} value={String(o.id)}>{o.orderNo || o.order_no} {o.styleName || o.style_name || ""}</option>;
  return (
    <div className="p-4 md:p-6">
      <PageHead title="Line changes" sub="What it costs to move a line from one job to the next." />
      <Notice>{err}</Notice><Notice kind="ok">{ok}</Notice>
      {data && data.perLine.length > 0 && (
        <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4" data-testid="change-medians">
          {data.perLine.map((p) => <Card key={p.lineId}><div className="text-xs  text-gray-500">{lineName(p.lineId)}</div><div className="text-2xl font-semibold">{p.medianMinutes} min</div><div className="text-xs text-gray-500">median over {p.changes} changes</div></Card>)}
        </div>
      )}
      <Card title="Record a change" className="mb-4">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Field label="Line"><select aria-label="Line" className={inputCls} value={f.lineId} onChange={(e) => set("lineId", e.target.value)}>{cfg && cfg.lines.map((l: any) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>
          <Field label="Day"><input aria-label="Day" type="date" className={inputCls} value={f.day} onChange={(e) => set("day", e.target.value)} /></Field>
          <Field label="From job"><select aria-label="From job" className={inputCls} value={f.fromOrderId} onChange={(e) => set("fromOrderId", e.target.value)}><option value="">(none)</option>{orders.map(jobOpt)}</select></Field>
          <Field label="To job"><select aria-label="To job" className={inputCls} value={f.toOrderId} onChange={(e) => set("toOrderId", e.target.value)}><option value="">Choose</option>{orders.map(jobOpt)}</select></Field>
          <Field label="Started at"><input aria-label="Started at" type="time" className={inputCls} value={f.actualStart} onChange={(e) => set("actualStart", e.target.value)} /></Field>
          <Field label="First bundle off"><input aria-label="First bundle off" type="time" className={inputCls} value={f.firstBundleOff} onChange={(e) => set("firstBundleOff", e.target.value)} /></Field>
          <Field label="Back to 70% at"><input aria-label="Back to 70% at" type="time" className={inputCls} value={f.reached70At} onChange={(e) => set("reached70At", e.target.value)} /></Field>
          <Field label="Minutes lost"><input aria-label="Minutes lost" type="number" min={0} className={inputCls} value={f.minutesLost} onChange={(e) => set("minutesLost", e.target.value)} /></Field>
          <Field label="Note" className="col-span-2 md:col-span-4"><input aria-label="Note" className={inputCls} value={f.note} onChange={(e) => set("note", e.target.value)} /></Field>
        </div>
        <div className="mt-3"><Btn onClick={save} disabled={!f.lineId || !f.toOrderId}>Save change</Btn></div>
      </Card>
      <Table head={["Day", "Line", "From", "To", "Started", "First bundle", "At 70%", "Minutes lost", "Note", ""]} empty="No line changes recorded yet.">
        {(data ? data.rows : []).map((r) => (
          <tr key={r.id} className="border-t border-gray-100">
            <td className="p-2 tabular-nums">{fmtDate(r.day)}</td><td className="p-2">{lineName(r.lineId)}</td><td className="p-2">{r.fromOrderNo}</td><td className="p-2">{r.toOrderNo}</td>
            <td className="p-2 tabular-nums">{r.actualStart}</td><td className="p-2 tabular-nums">{r.firstBundleOff}</td><td className="p-2 tabular-nums">{r.reached70At}</td>
            <td className="p-2 tabular-nums font-semibold">{r.minutesLost}</td><td className="p-2 text-xs text-gray-600">{r.note}</td>
            <td className="p-2"><button className="text-xs text-red-700 underline" onClick={() => remove(r.id)}>Remove</button></td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
