import { Link } from "wouter";
import { financeApi } from "@/lib/erpApi";
import { PageHead, Notice, Card, useLoad, fmtMoney } from "@/components/erp";

// The finance clerk's morning view: what is owed to us and by us, what is waiting for a decision, and what still has to be invoiced.
export default function Overview() {
  const sum = useLoad(() => financeApi<any>("/summary"));
  const s = sum.data;
  const tile = (title: string, value: string, sub: string, href: string, testid: string, warn = false) => (
    <Link href={href} className="block"><Card title={title}><div data-testid={testid} className={"text-2xl font-semibold tabular-nums " + (warn ? "text-red-700" : "")}>{value}</div><div className="text-xs text-gray-500">{sub}</div></Card></Link>
  );
  return (
    <div className="p-4 md:p-6">
      <PageHead title="Invoicing" sub="Invoices out and in, matching, payments, and what is owed." />
      <Notice>{sum.err}</Notice>
      {s && <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {tile("Owed to us", fmtMoney(s.arTotal), "all unpaid customer invoices", "/ar", "tile-ar")}
        {tile("Owed to us over 60 days late", fmtMoney(s.arOver60), "chase these first", "/ar", "tile-ar60", s.arOver60 > 0)}
        {tile("We owe", fmtMoney(s.apTotal), fmtMoney(s.apDisputed) + " of it is disputed", "/ap", "tile-ap")}
        {tile("To invoice", String(s.toInvoice), "shipments with no invoice yet", "/invoices", "tile-toinvoice", s.toInvoice > 0)}
        {tile("Bills to approve", String(s.billsAwaitingApproval), "matched and waiting", "/match", "tile-approve")}
        {tile("Disputed bills", String(s.disputedBills), fmtMoney(s.disputedValue) + " held", "/match", "tile-disputed", s.disputedBills > 0)}
        {tile("Bills due this week", String(s.billsDueThisWeek), fmtMoney(s.billsDueValue), "/bills", "tile-due")}
      </div>}
    </div>
  );
}
