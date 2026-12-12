import { useState } from "react";
import { Link } from "wouter";
import { salesApi, rootApi, send } from "@/lib/erpApi";
import { PageHead, Btn, Notice, Field, inputCls, Table, Badge, useLoad, fmtDate } from "@/components/erp";

// The costing proposals, seen from Sales: enquiry, quoted, accepted or lost. A lost proposal keeps why.
export default function SalesProposals() {
  const list = useLoad(() => salesApi("/proposals"));
  const reasons = useLoad(() => rootApi("/reasons?kind=lost_quote"));
  const [filter, setFilter] = useState("");
  const [lostFor, setLostFor] = useState("");
  const [reasonId, setReasonId] = useState("");
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState("");

  const markLost = async () => {
    setMsg("");
    try { await salesApi("/proposals/" + lostFor + "/lost", send("PUT", { reasonId, note })); setLostFor(""); setReasonId(""); setNote(""); list.reload(); }
    catch (e: any) { setMsg(e.message); }
  };
  const rows = (list.data || []).filter((p: any) => !filter || p.status === filter);
  const counts = (list.data || []).reduce((a: any, p: any) => ({ ...a, [p.status]: (a[p.status] || 0) + 1 }), {});
  const won = (counts.accepted || 0), lost = (counts.lost || 0);

  return (
    <div className="p-4 md:p-6">
      <PageHead title="Enquiries and proposals" sub="Costing proposals with their sales status. Make or change a proposal in Costing.">
        <Link href="~/costing" className="rounded border border-gray-300 bg-white px-3 py-1.5 text-sm hover:bg-gray-50">Open Costing</Link>
      </PageHead>
      <Notice>{list.err || msg}</Notice>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {["", "enquiry", "quoted", "accepted", "lost"].map((s) => (
          <button key={s} onClick={() => setFilter(s)} className={"rounded-full border px-3 py-1 text-sm " + (filter === s ? "border-primary bg-primary text-primary-foreground" : "border-gray-300 bg-white")}>
            {s ? s[0].toUpperCase() + s.slice(1) : "All"}{s ? " (" + (counts[s] || 0) + ")" : ""}
          </button>
        ))}
        <span className="ml-auto text-sm text-gray-600">Win rate on decided proposals: <b>{won + lost ? Math.round((won / (won + lost)) * 100) + "%" : "n/a"}</b></span>
      </div>
      {lostFor && (
        <div className="mb-3 flex flex-wrap items-end gap-2 rounded border border-amber-300 bg-amber-50 p-3">
          <Field label="Why was it lost?">
            <select className={inputCls} value={reasonId} onChange={(e) => setReasonId(e.target.value)}>
              <option value="">Choose a reason</option>
              {(reasons.data?.reasons || []).map((r: any) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
          </Field>
          <Field label="Note (needed for Other)" className="min-w-[14rem] flex-1"><input className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          <Btn onClick={markLost} disabled={!reasonId}>Mark as lost</Btn>
          <Btn kind="plain" onClick={() => setLostFor("")}>Cancel</Btn>
        </div>
      )}
      <Table head={["Customer", "Style", "Colour", "Units", "Status", "Why lost", "Updated", ""]} empty={list.data ? "No proposals." : "Loading"}>
        {rows.map((p: any) => (
          <tr key={p.id} className="border-t border-gray-100">
            <td className="p-2">{p.customer}</td><td className="p-2 font-medium">{p.style}</td><td className="p-2">{p.colour}</td><td className="p-2">{p.units}</td>
            <td className="p-2"><Badge value={p.status} /></td><td className="p-2">{p.lostReason}</td><td className="p-2">{fmtDate(p.updatedAt)}</td>
            <td className="p-2 text-right">{(p.status === "quoted" || p.status === "enquiry") && <button className="text-xs text-red-700" onClick={() => setLostFor(p.id)}>Mark lost</button>}</td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
