import { useState } from "react";
import { PageHead, Table, Notice, Card, Btn, Field, inputCls, useLoad, fmtDate } from "@/components/erp";
import { rootApi, send } from "@/lib/erpApi";

const ACTION: Record<string, string> = { issued: "Issued", returned_whole: "Returned whole", broken_found: "Broken, all pieces found", broken_missing: "Broken, piece missing" };
// Needles and blades handed out and handed back, kept for customers who require it. A broken needle with a piece missing is a near miss and raises a call, so the garments are checked.
export default function Needles() {
  const d = useLoad<any>(() => rootApi("/safety/needles?days=30"), []); const cfg = useLoad<any>(() => rootApi("/robot/config"), []);
  const [f, setF] = useState({ lineId: "", item: "needle", action: "issued", qty: "1", operatorName: "", note: "" }); const [err, setErr] = useState(""); const [msg, setMsg] = useState("");
  const save = async () => { setErr(""); setMsg(""); try { const r = await rootApi("/safety/needles", send("POST", { ...f, qty: Number(f.qty) })); setMsg(r.incident ? "Recorded. " + r.incident + " opened as a near miss." : "Recorded."); d.reload(); } catch (e: any) { setErr(e.message); } };
  const x = d.data; const lines: any[] = (cfg.data && cfg.data.lines) || []; const lname = (id: string) => (lines.find((l) => l.id === id) || {}).name || id;
  return (
    <div className="p-4 md:p-6" data-testid="needles-page">
      <PageHead title="Needle and blade control" sub="Every needle and blade issued, and how it came back. Last 30 days." />
      <Notice>{err || d.err}</Notice>{msg && <Notice kind="ok">{msg}</Notice>}
      {x && <div className="mb-4 grid gap-3 sm:grid-cols-4">{[["Issued", x.issued], ["Returned whole", x.returnedWhole], ["Broken, all found", x.brokenFound], ["Broken, piece missing", x.brokenMissing]].map(([l, v]) => <Card key={String(l)} title={String(l)}><div className={"text-2xl font-semibold " + (l === "Broken, piece missing" && Number(v) > 0 ? "text-red-700" : "")}>{v}</div></Card>)}</div>}
      <Card title="Record one" className="mb-4"><div className="grid gap-2 md:grid-cols-6">
        <Field label="Line"><select className={inputCls} value={f.lineId} onChange={(e) => setF({ ...f, lineId: e.target.value })} aria-label="Line"><option value="">Any</option>{lines.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>
        <Field label="What"><select className={inputCls} value={f.item} onChange={(e) => setF({ ...f, item: e.target.value })} aria-label="Item">{["needle", "blade", "other"].map((k) => <option key={k}>{k}</option>)}</select></Field>
        <Field label="What happened"><select className={inputCls} value={f.action} onChange={(e) => setF({ ...f, action: e.target.value })} aria-label="Action">{Object.entries(ACTION).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label="How many"><input className={inputCls} value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value.replace(/\D/g, "") })} aria-label="How many" /></Field>
        <Field label="Operator"><input className={inputCls} value={f.operatorName} onChange={(e) => setF({ ...f, operatorName: e.target.value })} aria-label="Operator" /></Field>
        <Field label="Note"><input className={inputCls} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} aria-label="Note" /></Field></div>
        <div className="mt-2"><Btn onClick={save} data-testid="needle-save">Record</Btn></div></Card>
      <Table head={["Date", "Line", "What", "What happened", "Number", "Operator", "Note"]} empty="Nothing recorded.">
        {(x ? x.rows : []).slice(0, 80).map((r: any) => <tr key={r.id} className={"border-t border-gray-100 " + (r.action === "broken_missing" ? "bg-red-50" : "")}><td className="p-2 text-xs">{fmtDate(r.day)}</td><td className="p-2 text-xs">{r.lineId ? lname(r.lineId) : ""}</td><td className="p-2 text-xs">{r.item}</td><td className="p-2 text-xs">{ACTION[r.action]}</td><td className="p-2">{r.qty}</td><td className="p-2 text-xs">{r.operator}</td><td className="p-2 text-xs">{r.note}</td></tr>)}
      </Table>
    </div>
  );
}
