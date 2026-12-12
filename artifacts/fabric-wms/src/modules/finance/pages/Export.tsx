import { useState } from "react";
import { financeApi, send } from "@/lib/erpApi";
import { PageHead, Notice, Table, Btn, Field, inputCls, useLoad, fmtMoney, fmtDate } from "@/components/erp";

// The accounting export: sales or purchases for a date range as a CSV (credit notes negative) that Sage or Xero can import. Marking a range exported stops the same
// documents being sent twice, and an exported invoice can no longer be voided (only credited).
const iso = (n: number) => { const d = new Date(Date.now() + 2 * 3600 * 1000); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export default function Export() {
  const [dir, setDir] = useState("out"); const [from, setFrom] = useState(iso(-31)); const [to, setTo] = useState(iso(0)); const [only, setOnly] = useState(false);
  const lk = useLoad(() => financeApi<any>("/lookups"));
  const [pkgPick, setPkgPick] = useState("");
  const pkg = pkgPick || (lk.data ? lk.data.options.accountingFormat : "generic");
  const qs = "direction=" + dir + "&from=" + from + "&to=" + to + (only ? "&unexported=1" : "") + "&package=" + pkg;
  const prev = useLoad(() => financeApi<any>("/export?preview=1&" + qs), [qs]);
  const d = useLoad(() => financeApi<any>("/export?" + qs), [qs]);
  const [err, setErr] = useState(""); const [ok, setOk] = useState("");
  const mark = async () => { setErr(""); setOk(""); try { const r = await financeApi<any>("/export/mark", send("POST", { direction: dir, from, to })); setOk(r.marked + " documents marked as exported (" + r.ref + ")."); d.reload(); } catch (e: any) { setErr(e.message); } };
  const x = d.data;
  return (
    <div className="p-4 md:p-6">
      <PageHead title="Accounting export" sub="Sales or purchases as a CSV for the accounting package." />
      <Notice>{err || d.err}</Notice><Notice kind="ok">{ok}</Notice>
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <Field label="What"><select aria-label="Direction" className={inputCls + " !w-44"} value={dir} onChange={(e) => setDir(e.target.value)}><option value="out">Sales (invoices out)</option><option value="in">Purchases (bills in)</option></select></Field>
        <Field label="From"><input aria-label="From" type="date" className={inputCls + " !w-40"} value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To"><input aria-label="To" type="date" className={inputCls + " !w-40"} value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        <Field label="For"><select aria-label="Accounting package" className={inputCls + " !w-56"} value={pkg} onChange={(e) => setPkgPick(e.target.value)}>{(lk.data ? lk.data.options.formats : [{ value: "generic", label: "Plain CSV" }]).map((f: any) => <option key={f.value} value={f.value}>{f.label}</option>)}</select></Field>
        <label className="flex items-center gap-1 pb-2 text-sm"><input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} /> Not yet exported only</label>
        <a className="rounded bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground" data-testid="csv-link" href={"/api/finance/export?format=csv&" + qs}>Download the CSV</a>
        <Btn kind="plain" onClick={mark} disabled={!x || x.rows.every((r: any) => r.exported)}>Mark as exported</Btn>
      </div>
      {prev.data && <div className="mb-3 rounded border border-gray-200 bg-gray-50 p-2 text-xs" data-testid="export-columns"><div className="mb-1 font-medium">The file has {prev.data.count} rows with these columns: {prev.data.columns.join(", ")}</div><div className="text-gray-500">The headings follow the package's invoice import template as far as it is known. They have not been tried on a live Sage or Xero company: import one invoice first. The account codes are set in Settings, Business rules.</div></div>}
      {x && <><div className="mb-2 text-sm" data-testid="export-totals">{x.rows.length} documents · net {fmtMoney(x.net)} · VAT {fmtMoney(x.vat)} · gross <b>{fmtMoney(x.gross)}</b></div>
        <Table head={["Date", "Document", "Type", "Account", "Name", "Reference", "Net", "VAT", "Gross", "VAT code", "Exported"]} empty="Nothing in that range.">
          {x.rows.map((r: any) => <tr key={r.id} className="border-t border-gray-100" data-testid="export-row"><td className="p-2 text-xs">{fmtDate(r.date)}</td><td className="p-2 font-medium">{r.docNo}</td><td className="p-2">{r.type}</td><td className="p-2 text-xs">{r.accountCode}</td><td className="p-2">{r.name}</td><td className="p-2 text-xs">{r.reference}</td><td className="p-2 tabular-nums">{fmtMoney(r.net)}</td><td className="p-2 tabular-nums">{fmtMoney(r.vat)}</td><td className="p-2 tabular-nums">{fmtMoney(r.gross)}</td><td className="p-2">{r.vatCode}</td><td className="p-2 text-xs">{r.exported ? "yes" : ""}</td></tr>)}
        </Table></>}
    </div>
  );
}
