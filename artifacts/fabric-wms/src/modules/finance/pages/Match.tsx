import { useState } from "react";
import { Link } from "wouter";
import { financeApi, send } from "@/lib/erpApi";
import { PageHead, Notice, Table, Btn, Card, Field, Badge, inputCls, useLoad, fmtMoney, fmtDate } from "@/components/erp";

// The matching queue: every bill waiting for a decision. Matched ones are approved in one click; disputed ones show why they were held and are approved only with a note,
// or matched again once a late goods received note or contractor return has been captured. The tolerances are set here.
export default function Match() {
  const list = useLoad(() => financeApi<any[]>("/invoices?direction=in"));
  const lk = useLoad(() => financeApi<any>("/lookups"));
  const [note, setNote] = useState<Record<number, string>>({}); const [err, setErr] = useState(""); const [ok, setOk] = useState("");
  const [tol, setTol] = useState<{ priceTolerancePct: string; qtyTolerancePct: string } | null>(null);
  const run = async (fn: () => Promise<any>, msg: string) => { setErr(""); setOk(""); try { await fn(); setOk(msg); list.reload(); } catch (e: any) { setErr(e.message); } };
  const queue = (list.data || []).filter((b) => ["matched", "disputed"].includes(b.status) && ["vendor", "contractor"].includes(b.kind));
  const T = tol || (lk.data ? { priceTolerancePct: String(lk.data.settings.priceTolerancePct), qtyTolerancePct: String(lk.data.settings.qtyTolerancePct) } : null);
  return (
    <div className="p-4 md:p-6">
      <PageHead title="Match and approve" sub="Bills waiting for a decision before they can be paid." />
      <Notice>{err || list.err}</Notice><Notice kind="ok">{ok}</Notice>
      {T && <Card title="Tolerance" className="mb-4"><div className="flex flex-wrap items-end gap-3">
        <Field label="Price may be over by (%)"><input aria-label="Price tolerance" type="number" min={0} max={50} step="0.1" className={inputCls + " !w-28"} value={T.priceTolerancePct} onChange={(e) => setTol({ ...T, priceTolerancePct: e.target.value })} /></Field>
        <Field label="Quantity may be over by (%)"><input aria-label="Quantity tolerance" type="number" min={0} max={50} step="0.1" className={inputCls + " !w-28"} value={T.qtyTolerancePct} onChange={(e) => setTol({ ...T, qtyTolerancePct: e.target.value })} /></Field>
        <Btn kind="plain" onClick={() => run(async () => { await financeApi("/settings", send("PUT", { priceTolerancePct: Number(T.priceTolerancePct), qtyTolerancePct: Number(T.qtyTolerancePct) })); lk.reload(); setTol(null); }, "Tolerance saved. Use Match again on a held bill to apply it.")}>Save</Btn></div></Card>}
      <Table head={["Bill", "Supplier", "Their invoice", "Total", "Status", "Why held", "Note to approve", ""]} empty="Nothing is waiting. Every bill is approved or paid.">
        {queue.map((b) => (
          <tr key={b.id} className="border-t border-gray-100 align-top" data-testid="match-row">
            <td className="p-2 font-medium"><Link href={"/invoices/" + b.id} className="text-primary underline">{b.invNo}</Link></td><td className="p-2">{b.counterparty}</td><td className="p-2 text-xs">{b.reference}<div className="text-gray-500">{fmtDate(b.date)}</div></td><td className="p-2 tabular-nums">{fmtMoney(b.total)}</td><td className="p-2"><Badge value={b.status} /></td>
            <td className="p-2 text-xs text-red-700">{b.disputeReason}<div className="text-gray-600">{b.disputeNote}</div></td>
            <td className="p-2"><input aria-label={"Note " + b.invNo} className={inputCls + " !w-60"} placeholder={b.status === "disputed" ? "Why pay anyway" : "Optional"} value={note[b.id] || ""} onChange={(e) => setNote({ ...note, [b.id]: e.target.value })} /></td>
            <td className="p-2 whitespace-nowrap"><Btn onClick={() => run(() => financeApi("/invoices/" + b.id + "/approve", send("POST", { note: note[b.id] || "" })), b.invNo + " approved.")} disabled={b.status === "disputed" && !note[b.id]}>Approve</Btn> <Btn kind="plain" onClick={() => run(() => financeApi("/invoices/" + b.id + "/rematch", send("POST", {})), b.invNo + " matched again.")}>Match again</Btn></td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
