import { useState } from "react";
import { Link } from "wouter";
import { financeApi, send } from "@/lib/erpApi";
import { PageHead, Notice, Table, Btn, Card, Field, Badge, inputCls, useLoad, fmtMoney, fmtDate } from "@/components/erp";
import { printInvoice } from "@/lib/financeForms";

// One invoice or bill: its lines (a bill shows what matching expected beside what was charged), payments, credit notes, and the actions that fit its state.
export default function InvoicePage({ id }: { id: string }) {
  const inv = useLoad(() => financeApi<any>("/invoices/" + id), [id]);
  const lk = useLoad(() => financeApi<any>("/lookups"));
  const [err, setErr] = useState(""); const [ok, setOk] = useState("");
  const [pay, setPay] = useState({ amount: "", method: "eft", reference: "" }); const [note, setNote] = useState(""); const [why, setWhy] = useState("");
  const [cr, setCr] = useState<Record<number, string>>({}); const [crWhy, setCrWhy] = useState(""); const [dsp, setDsp] = useState({ reasonId: "", note: "" });
  const run = async (fn: () => Promise<any>, msg: string | ((r: any) => string)) => { setErr(""); setOk(""); try { const r = await fn(); setOk(typeof msg === "function" ? msg(r) : msg); inv.reload(); } catch (e: any) { setErr(e.message); } };
  const i = inv.data;
  if (!i) return <div className="p-6 text-sm">{inv.err || "Loading..."}</div>;
  const out = i.direction === "out", credit = i.kind === "customer_credit" || i.kind === "vendor_credit", bill = !out && !credit;
  const draft = i.status === "draft";
  const foreign = i.currency && i.fxRate && Math.abs(i.fxRate - 1) > 1e-9;
  const canPay = !credit && i.balance > 0.005 && (out ? ["issued", "part_paid"].includes(i.status) : ["approved", "part_paid"].includes(i.status));
  return (
    <div className="p-4 md:p-6">
      <PageHead title={i.invNo + " · " + i.counterparty} sub={(bill ? "Supplier invoice " : "") + (i.reference ? "Reference " + i.reference + " · " : "") + "dated " + fmtDate(i.date) + (credit ? "" : " · due " + fmtDate(i.dueDate))}>
        <Badge value={i.status} />{out && <Btn kind="plain" onClick={() => printInvoice(i)}>Print</Btn>}<Link href={bill ? "/bills" : "/invoices"} className="text-sm text-primary underline">Back to the list</Link>
      </PageHead>
      <Notice>{err || inv.err}</Notice><Notice kind="ok">{ok}</Notice>
      {draft && <Card title="This invoice is a draft" className="mb-4"><div className="flex flex-wrap items-end gap-3"><div className="max-w-xl text-sm text-gray-600">It does not count in the ageing or the accounting export, and cannot be paid, until it is issued. Check the lines, then issue it. The invoice date and the due date are set from the day you issue it.</div><Btn onClick={() => run(() => financeApi("/invoices/" + id + "/finalise", send("POST", {})), "Issued.")}>Issue this invoice</Btn></div></Card>}
      {foreign && <div className="mb-2 text-xs text-gray-600" data-testid="inv-fx">In {i.currency} at {i.fxRate} to the rand: total is about {fmtMoney(i.total * i.fxRate)} in rand.</div>}
      {i.status === "disputed" && <Notice>{"Held: " + i.disputeReason + ". " + i.disputeNote}</Notice>}
      <Table head={bill ? ["Line", "Qty", "Expected", "Price", "Expected price", "VAT", "Amount", "Match"] : ["Line", "Qty", "Price", "VAT", "Amount"]}>
        {i.lines.map((l: any) => bill
          ? <tr key={l.id} className="border-t border-gray-100" data-testid="bill-line"><td className="p-2">{l.description}</td><td className="p-2 tabular-nums">{l.qty}</td><td className="p-2 tabular-nums">{l.expQty ?? ""}</td><td className="p-2 tabular-nums">{l.unitPrice}</td><td className="p-2 tabular-nums">{l.expPrice ?? ""}</td><td className="p-2">{l.vatCode}</td><td className="p-2 tabular-nums">{fmtMoney(l.amount)}</td><td className="p-2 text-xs text-red-700">{l.matchNote}</td></tr>
          : <tr key={l.id} className="border-t border-gray-100" data-testid="inv-line"><td className="p-2">{l.description}</td><td className="p-2 tabular-nums">{l.qty}</td><td className="p-2 tabular-nums">{fmtMoney(l.unitPrice)}</td><td className="p-2">{l.vatCode}</td><td className="p-2 tabular-nums">{fmtMoney(l.amount)}</td>{!credit && !bill && i.status !== "void" && <></>}</tr>)}
      </Table>
      <div className="mt-2 text-right text-sm tabular-nums" data-testid="inv-totals">Subtotal {fmtMoney(i.subtotal)} · VAT {fmtMoney(i.vat)} · <b>Total {fmtMoney(i.total)}</b>{!credit && <> · Paid {fmtMoney(i.paid)} · Credited {fmtMoney(i.credited)} · <b data-testid="inv-balance">Balance {fmtMoney(i.balance)}</b></>}</div>

      {bill && ["matched", "disputed"].includes(i.status) && <Card title={i.status === "matched" ? "Approve for payment" : "Disputed: approve anyway, or send back"} className="mt-4">
        <div className="flex flex-wrap items-end gap-3">
          <Field label={i.status === "disputed" ? "Why pay it anyway (required)" : "Note (optional)"} className="w-96"><input aria-label="Approval note" className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          <Btn onClick={() => run(() => financeApi("/invoices/" + id + "/approve", send("POST", { note })), "Approved for payment.")} disabled={i.status === "disputed" && !note}>Approve</Btn>
          <Btn kind="plain" onClick={() => run(() => financeApi("/invoices/" + id + "/rematch", send("POST", {})), "Matched again.")}>Match again</Btn>
        </div></Card>}
      {bill && ["matched", "approved"].includes(i.status) && <Card title="Hold it: dispute" className="mt-4"><div className="flex flex-wrap items-end gap-3">
        <Field label="Reason"><select aria-label="Dispute reason" className={inputCls + " !w-64"} value={dsp.reasonId} onChange={(e) => setDsp({ ...dsp, reasonId: e.target.value })}><option value="">Choose</option>{(lk.data ? lk.data.disputeReasons : []).map((r: any) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></Field>
        <Field label="Note" className="w-80"><input aria-label="Dispute note" className={inputCls} value={dsp.note} onChange={(e) => setDsp({ ...dsp, note: e.target.value })} /></Field>
        <Btn kind="danger" onClick={() => run(() => financeApi("/invoices/" + id + "/dispute", send("POST", dsp)), "Held as disputed.")} disabled={!dsp.reasonId}>Hold as disputed</Btn></div></Card>}

      {canPay && <Card title="Record a payment" className="mt-4"><div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Field label="Amount"><input aria-label="Payment amount" type="number" min={0} className={inputCls} value={pay.amount} placeholder={String(i.balance)} onChange={(e) => setPay({ ...pay, amount: e.target.value })} /></Field>
        <Field label="Method"><select aria-label="Payment method" className={inputCls} value={pay.method} onChange={(e) => setPay({ ...pay, method: e.target.value })}>{["eft", "cash", "card", "cheque", "other"].map((m) => <option key={m}>{m}</option>)}</select></Field>
        <Field label="Reference"><input aria-label="Payment reference" className={inputCls} value={pay.reference} onChange={(e) => setPay({ ...pay, reference: e.target.value })} /></Field>
        <div className="flex items-end"><Btn onClick={() => run(async () => { await financeApi("/invoices/" + id + "/payments", send("POST", { ...pay, amount: Number(pay.amount || i.balance) })); setPay({ amount: "", method: "eft", reference: "" }); }, "Payment recorded.")}>Record the payment</Btn></div></div></Card>}
      {bill && i.status === "matched" && <div className="mt-2 text-xs text-gray-500">Approve a bill before it can be paid.</div>}

      {!credit && i.status !== "void" && i.balance > 0.005 && <Card title="Credit note" className="mt-4">
        <div className="text-xs text-gray-500 mb-2">Enter how many of each line to credit. The credit reduces the balance of this {out ? "invoice" : "bill"}.</div>
        <div className="flex flex-wrap gap-3">{i.lines.map((l: any) => <Field key={l.id} label={l.description.slice(0, 28)} className="w-40"><input aria-label={"Credit " + l.description} type="number" min={0} max={l.qty} className={inputCls} value={cr[l.id] || ""} onChange={(e) => setCr({ ...cr, [l.id]: e.target.value })} /></Field>)}</div>
        <div className="mt-2 flex items-end gap-3"><Field label="Reason" className="w-96"><input aria-label="Credit reason" className={inputCls} value={crWhy} onChange={(e) => setCrWhy(e.target.value)} /></Field>
          <Btn kind="plain" disabled={!crWhy || !Object.values(cr).some((v) => Number(v) > 0)} onClick={() => run(async () => { const c = await financeApi<any>("/invoices/" + id + "/credit", send("POST", { reason: crWhy, lines: Object.entries(cr).filter(([, v]) => Number(v) > 0).map(([k, v]) => ({ lineId: Number(k), qty: Number(v) })) })); setCr({}); setCrWhy(""); return c; }, (c) => c.invNo + " raised.")}>Raise the credit note</Btn></div></Card>}

      <h2 className="mb-1 mt-5 text-sm font-semibold">Payments</h2>
      <Table head={["Payment", "Date", "Method", "Reference", "Amount"]} empty="No payments yet.">{i.payments.map((p: any) => <tr key={p.id} className="border-t border-gray-100" data-testid="payment-row"><td className="p-2 font-medium">{p.payNo}</td><td className="p-2 text-xs">{fmtDate(p.date)}</td><td className="p-2">{p.method}</td><td className="p-2">{p.reference}</td><td className="p-2 tabular-nums">{fmtMoney(p.amount)}</td></tr>)}</Table>
      {i.credits.length > 0 && <><h2 className="mb-1 mt-5 text-sm font-semibold">Credit notes against this</h2><Table head={["Credit note", "Date", "Total"]}>{i.credits.map((c: any) => <tr key={c.id} className="border-t border-gray-100"><td className="p-2 font-medium"><Link href={"/invoices/" + c.id} className="text-primary underline">{c.invNo}</Link></td><td className="p-2 text-xs">{fmtDate(c.date)}</td><td className="p-2 tabular-nums">{fmtMoney(c.total)}</td></tr>)}</Table></>}

      {i.status !== "void" && !credit && i.payments.length === 0 && i.credits.length === 0 && <div className="mt-5 flex items-end gap-3"><Field label="Void this (say why)" className="w-96"><input aria-label="Void reason" className={inputCls} value={why} onChange={(e) => setWhy(e.target.value)} /></Field><Btn kind="danger" disabled={!why} onClick={() => run(() => financeApi("/invoices/" + id + "/void", send("POST", { reason: why })), "Voided.")}>Void</Btn></div>}
    </div>
  );
}
