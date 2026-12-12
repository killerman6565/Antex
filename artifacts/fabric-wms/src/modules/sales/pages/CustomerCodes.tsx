import { useState } from "react";
import { salesApi, send } from "@/lib/erpApi";
import { PageHead, Notice, Table, Btn, Card, Field, inputCls, useLoad } from "@/components/erp";

// What a customer calls our styles, colours and sizes. The sales order import uses these to read their files.
export default function CustomerCodes() {
  const custs = useLoad(() => salesApi<any[]>("/customers"));
  const [cid, setCid] = useState("");
  const list = useLoad(() => (cid ? salesApi<any[]>("/customers/" + cid + "/xrefs") : Promise.resolve([])), [cid]);
  const [f, setF] = useState({ kind: "SIZE", ourValue: "", theirValue: "" }); const [err, setErr] = useState("");
  const add = async () => { setErr(""); try { await salesApi("/customers/" + cid + "/xrefs", send("POST", f)); setF({ ...f, ourValue: "", theirValue: "" }); list.reload(); } catch (e: any) { setErr(e.message); } };
  const del = async (x: number) => { setErr(""); try { await salesApi("/customers/" + cid + "/xrefs/" + x, send("DELETE")); list.reload(); } catch (e: any) { setErr(e.message); } };
  return (
    <div className="p-4 md:p-6">
      <PageHead title="Customer codes" sub="Their size, colour and style codes next to ours." />
      <Notice>{err || list.err}</Notice>
      <Field label="Customer" className="mb-3 w-72"><select aria-label="Customer" className={inputCls} value={cid} onChange={(e) => setCid(e.target.value)}><option value="">Choose</option>{(custs.data || []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
      {cid && <>
        <Card title="Add a code" className="mb-4"><div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Field label="Kind"><select aria-label="Kind" className={inputCls} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{["SIZE", "COLOUR", "STYLE"].map((k) => <option key={k}>{k}</option>)}</select></Field>
          <Field label="Ours"><input aria-label="Ours" className={inputCls} value={f.ourValue} onChange={(e) => setF({ ...f, ourValue: e.target.value })} /></Field>
          <Field label="Theirs"><input aria-label="Theirs" className={inputCls} value={f.theirValue} onChange={(e) => setF({ ...f, theirValue: e.target.value })} /></Field>
          <div className="flex items-end"><Btn onClick={add} disabled={!f.ourValue || !f.theirValue}>Add</Btn></div></div></Card>
        <Table head={["Kind", "Ours", "Theirs", ""]} empty="No codes for this customer yet.">
          {(list.data || []).map((x) => <tr key={x.id} className="border-t border-gray-100" data-testid="xref-row"><td className="p-2">{x.kind}</td><td className="p-2">{x.ourValue}</td><td className="p-2">{x.theirValue}</td><td className="p-2 text-xs"><button className="text-primary underline" onClick={() => del(x.id)}>Remove</button></td></tr>)}
        </Table>
      </>}
    </div>
  );
}
