import { useState } from "react";
import { JobLink } from "@/components/JobLink";
import { fgApi, omApi, qualityApi, send } from "@/lib/erpApi";
import { PageHead, Notice, Table, Btn, Card, Field, inputCls, useLoad } from "@/components/erp";
import { printReceiptNote } from "@/lib/fgForms";

// Receive finished goods from the line: pick the job, and the screen suggests what the scans passed off the line less what has been received. The clerk counts,
// edits and saves; rejects need a reason. Paper: the goods received note (the same fields are captured from a paper copy).
export default function Receipts() {
  const list = useLoad(() => fgApi<any[]>("/receipts"));
  const jobs = useLoad(() => omApi<any[]>("/orders?scope=recent"));
  const defects = useLoad(() => qualityApi<any>("/defect-names"));
  const [job, setJob] = useState(""); const [rows, setRows] = useState<any[]>([]); const [source, setSource] = useState("examining"); const [by, setBy] = useState(""); const [note, setNote] = useState("");
  const [err, setErr] = useState(""); const [ok, setOk] = useState("");
  const loadJob = async (id: string) => {
    setJob(id); setErr(""); setOk(""); setRows([]);
    if (!id) return;
    try {
      await fgApi("/skus/generate", send("POST", { orderId: Number(id) }));
      const r = await fgApi<any>("/receipts/suggest?orderId=" + id);
      setRows(r.rows.map((x: any) => ({ ...x, f: String(x.suggestedFirsts || ""), s: "", j: String(x.suggestedRejects || ""), reason: "", loc: "" })));
    } catch (e: any) { setErr(e.message); }
  };
  const set = (i: number, k: string, v: string) => setRows(rows.map((r, n) => (n === i ? { ...r, [k]: v } : r)));
  const save = async () => {
    setErr(""); setOk("");
    try {
      const lines = rows.filter((r) => Number(r.f) + Number(r.s) + Number(r.j) > 0).map((r) => ({ skuId: r.skuId, qtyFirsts: Number(r.f || 0), qtySeconds: Number(r.s || 0), qtyRejects: Number(r.j || 0), rejectReasons: Number(r.j) > 0 ? { [r.reason || "Other"]: Number(r.j) } : {}, location: r.loc }));
      const res = await fgApi<any>("/receipts", send("POST", { orderId: Number(job), source, receivedBy: by, note, lines }));
      setOk(res.grnNo + " saved. The stock is on the ledger and the job's packed units are updated."); setRows([]); setJob(""); list.reload();
    } catch (e: any) { setErr(e.message); }
  };
  const view = async (id: number) => { try { printReceiptNote(await fgApi<any>("/receipts/" + id)); } catch (e: any) { setErr(e.message); } };
  const J = (jobs.data || []).filter((o) => !/cancel|dispatched/i.test(o.status));
  const names: string[] = defects.data ? defects.data.names || [] : [];
  return (
    <div className="p-4 md:p-6">
      <PageHead title="Receive from the line" sub="Count what comes off examining or back from a contractor, grade it, and put it in a bin." />
      <Notice>{err || list.err}</Notice><Notice kind="ok">{ok}</Notice>
      <Card title="New receipt" className="mb-4">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Field label="Job" className="md:col-span-2"><select aria-label="Job" className={inputCls} value={job} onChange={(e) => loadJob(e.target.value)}><option value="">Choose a job</option>{J.map((o) => <option key={o.id} value={o.id}>{o.orderNo} · {o.client} · {o.styleName}</option>)}</select></Field>
          <Field label="Source"><select aria-label="Source" className={inputCls} value={source} onChange={(e) => setSource(e.target.value)}><option value="examining">Examining</option><option value="offline">Off-line</option><option value="contractor">Contractor</option></select></Field>
          <Field label="Received by"><input aria-label="Received by" className={inputCls} value={by} onChange={(e) => setBy(e.target.value)} /></Field>
        </div>
        {rows.length > 0 && <div className="mt-3">
          <Table head={["SKU", "Colour", "Size", "Ordered", "Scanned off line", "Already in", "Firsts", "Seconds", "Rejects", "Reject reason", "Bin"]}>
            {rows.map((r, i) => (
              <tr key={r.skuId} className="border-t border-gray-100" data-testid="receipt-row">
                <td className="p-2 text-xs font-medium">{r.skuCode}</td><td className="p-2">{r.colour}</td><td className="p-2">{r.size}</td><td className="p-2 tabular-nums">{r.ordered}</td><td className="p-2 tabular-nums">{r.scannedPerfects}</td><td className="p-2 tabular-nums">{r.received}</td>
                <td className="p-2"><input aria-label={"Firsts " + r.skuCode} type="number" min={0} className={inputCls + " !w-20"} value={r.f} onChange={(e) => set(i, "f", e.target.value)} /></td>
                <td className="p-2"><input aria-label={"Seconds " + r.skuCode} type="number" min={0} className={inputCls + " !w-20"} value={r.s} onChange={(e) => set(i, "s", e.target.value)} /></td>
                <td className="p-2"><input aria-label={"Rejects " + r.skuCode} type="number" min={0} className={inputCls + " !w-20"} value={r.j} onChange={(e) => set(i, "j", e.target.value)} /></td>
                <td className="p-2"><select aria-label={"Reject reason " + r.skuCode} className={inputCls + " !w-36"} value={r.reason} onChange={(e) => set(i, "reason", e.target.value)} disabled={!Number(r.j)}><option value="">Choose</option>{names.map((n) => <option key={n} value={n}>{n}</option>)}</select></td>
                <td className="p-2"><input aria-label={"Bin " + r.skuCode} className={inputCls + " !w-20"} value={r.loc} onChange={(e) => set(i, "loc", e.target.value)} /></td>
              </tr>
            ))}
          </Table>
          <div className="mt-3 flex items-end gap-3"><Field label="Note" className="flex-1"><input aria-label="Note" className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} /></Field><Btn onClick={save} disabled={!rows.some((r) => Number(r.f) + Number(r.s) + Number(r.j) > 0) || rows.some((r) => Number(r.j) > 0 && !r.reason)}>Save the receipt</Btn></div>
        </div>}
      </Card>
      <Table head={["Receipt", "Job", "Source", "Received by", "When", "Firsts", "Seconds", "Rejects", ""]} empty="Nothing received yet.">
        {(list.data || []).map((r) => <tr key={r.id} className="border-t border-gray-100" data-testid="receipt-list-row"><td className="p-2 font-medium">{r.grnNo}</td><td className="p-2"><JobLink id={r.orderId} no={r.orderNo} /></td><td className="p-2">{r.source}</td><td className="p-2">{r.receivedBy}</td><td className="p-2 text-xs">{String(r.at).slice(0, 16).replace("T", " ")}</td><td className="p-2 tabular-nums">{r.firsts}</td><td className="p-2 tabular-nums">{r.seconds}</td><td className="p-2 tabular-nums">{r.rejects}</td><td className="p-2 text-xs"><button className="text-primary underline" onClick={() => view(r.id)}>Print</button></td></tr>)}
      </Table>
    </div>
  );
}
