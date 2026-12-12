import { useState } from "react";
import { stockApi, purchasingApi, rootApi, send } from "@/lib/erpApi";
import { PageHead, Notice, Table, Btn, Card, Field, Badge, inputCls, useLoad, fmtMoney } from "@/components/erp";
import { refOf, printRtv } from "@/lib/stockForms";

// Returns to vendor: goods that go back (faulty, wrong shade, not used). A draft takes nothing off stock; sending does. The credit from the vendor is recorded after.
const BADGE: Record<string, string> = { draft: "pending", sent: "issued", credited: "received", closed: "closed" };
export default function Rtv() {
  const list = useLoad(() => stockApi<any[]>("/rtvs"));
  const vendors = useLoad(() => purchasingApi<any[]>("/vendors"));
  const reasons = useLoad(() => rootApi<any>("/reasons?kind=return"));
  const [f, setF] = useState({ vendorId: "", reasonId: "", note: "", ref: "", qty: "" }); const [lines, setLines] = useState<{ ref: string; qty: string }[]>([]);
  const [err, setErr] = useState(""); const [ok, setOk] = useState("");
  const act = async (fn: () => Promise<any>, msg: string) => { setErr(""); setOk(""); try { await fn(); setOk(msg); list.reload(); } catch (e: any) { setErr(e.message); } };
  const create = () => act(async () => {
    const ls = []; for (const l of lines) ls.push({ ...(await refOf(l.ref)), qty: l.qty === "" ? undefined : Number(l.qty) });
    await stockApi("/rtvs", send("POST", { vendorId: f.vendorId, reasonId: f.reasonId, note: f.note, lines: ls })); setLines([]); setF({ ...f, note: "" });
  }, "Return made. Send it when the goods leave.");
  return (
    <div className="mx-auto max-w-6xl p-4 md:p-6">
      <PageHead title="Returns to vendor" sub="Goods going back. Sending takes them off stock; the vendor's credit is recorded afterwards." />
      <Notice>{err || list.err}</Notice><Notice kind="ok">{ok}</Notice>
      <Card title="New return" className="mb-4">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Field label="Vendor"><select aria-label="Vendor" className={inputCls} value={f.vendorId} onChange={(e) => setF({ ...f, vendorId: e.target.value })}><option value="">Choose</option>{(vendors.data || []).map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select></Field>
          <Field label="Reason"><select aria-label="Reason" className={inputCls} value={f.reasonId} onChange={(e) => setF({ ...f, reasonId: e.target.value })}><option value="">Choose</option>{(reasons.data ? reasons.data.reasons : []).map((r: any) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></Field>
          <Field label="Note" className="md:col-span-2"><input aria-label="Note" className={inputCls} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
          <Field label="Roll ID or trim label"><input aria-label="Roll or label" className={inputCls} value={f.ref} onChange={(e) => setF({ ...f, ref: e.target.value })} /></Field>
          <Field label="Quantity (blank for the whole roll)"><input aria-label="Quantity" type="number" min={0} className={inputCls} value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} /></Field>
          <div className="flex items-end"><Btn kind="plain" disabled={!f.ref.trim()} onClick={() => { setLines([...lines, { ref: f.ref, qty: f.qty }]); setF({ ...f, ref: "", qty: "" }); }}>Add to the return</Btn></div>
        </div>
        {lines.length > 0 && <div className="mt-2 text-sm" data-testid="rtv-draft-lines">{lines.map((l, i) => <div key={i}>{l.ref} · {l.qty || "whole roll"} <button className="ml-2 text-xs text-red-700 underline" onClick={() => setLines(lines.filter((_, j) => j !== i))}>remove</button></div>)}</div>}
        <div className="mt-3"><Btn onClick={create} disabled={!f.vendorId || !f.reasonId || !lines.length}>Make the return</Btn></div>
      </Card>
      <Table head={["Return", "Vendor", "Reason", "Lines", "Value", "Status", "Credit", ""]} empty="No returns yet.">
        {(list.data || []).map((r) => (
          <tr key={r.id} className="border-t border-gray-100" data-testid="rtv-row">
            <td className="p-2 font-medium">{r.rtvNo}</td><td className="p-2">{r.vendorName}</td><td className="p-2">{r.reason}</td><td className="p-2 text-xs">{r.lines.map((l: any) => (l.rollId || "lot " + l.lotId) + " x " + l.qty).join(", ")}</td><td className="p-2 tabular-nums">{fmtMoney(r.value)}</td>
            <td className="p-2"><Badge value={BADGE[r.status] || "pending"} /> <span className="text-xs text-gray-500">{r.status}</span></td><td className="p-2 tabular-nums">{r.creditAmount === null ? "" : fmtMoney(r.creditAmount) + (r.creditRef ? " (" + r.creditRef + ")" : "")}</td>
            <td className="p-2 whitespace-nowrap text-xs">
              {r.status === "draft" && <><button className="mr-2 text-primary underline" onClick={() => act(() => stockApi("/rtvs/" + r.id + "/send", send("POST", {})), "Sent. The goods are off stock.")}>Send</button><button className="mr-2 text-red-700 underline" onClick={() => act(() => stockApi("/rtvs/" + r.id, send("DELETE")), "Deleted.")}>Delete</button></>}
              {r.status === "sent" && <button className="mr-2 text-primary underline" onClick={() => { const a = window.prompt("Credit amount from the vendor"); if (a === null || a === "") return; const ref = window.prompt("Credit note number") || ""; act(() => stockApi("/rtvs/" + r.id + "/credit", send("POST", { amount: Number(a), ref })), "Credit recorded."); }}>Record credit</button>}
              {["sent", "credited"].includes(r.status) && <button className="mr-2 text-primary underline" onClick={() => act(() => stockApi("/rtvs/" + r.id + "/close", send("POST", {})), "Closed.")}>Close</button>}
              <button className="text-primary underline" onClick={() => printRtv(r)}>Print</button>
            </td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
