import { rootApi } from "@/lib/erpApi";
import { PageHead, Notice, Table, fmtMoney, useLoad } from "@/components/erp";
import { TrendChart } from "@/components/TrendChart";

// The cash conversion cycle, by month: days to get paid, days of stock, days to pay, and the cycle. Worked out the way a balance sheet would.
export default function Cash() {
  const d = useLoad<any>(() => rootApi("/sop/ccc?months=6"), []); const x = d.data;
  const series = (k: string) => (x ? x.months.map((m: any) => (m[k] === null ? 0 : m[k])) : []);
  return (
    <div className="p-4 md:p-6" data-testid="cash-page">
      <PageHead title="Cash cycle" sub="How many days cash is tied up: days to get paid plus days of stock, less days we take to pay. A shorter cycle needs less money to run the factory." />
      <Notice>{d.err}</Notice>
      {x && <>
        <Table head={["Month", "Days to get paid", "Days of stock", "Days to pay", "Cycle (days)", "Receivables", "Stock", "Payables"]}>{x.months.map((m: any) => <tr key={m.month} className="border-t border-gray-100" data-testid="ccc-row"><td className="p-2">{m.month}</td><td className="p-2 tabular-nums">{m.daysToGetPaid ?? ""}</td><td className="p-2 tabular-nums">{m.daysOfStock ?? ""}</td><td className="p-2 tabular-nums">{m.daysToPay ?? ""}</td><td className="p-2 font-semibold tabular-nums">{m.cycleDays ?? ""}</td><td className="p-2 tabular-nums">{fmtMoney(m.receivables)}</td><td className="p-2 tabular-nums">{fmtMoney(m.stock)}</td><td className="p-2 tabular-nums">{fmtMoney(m.payables)}</td></tr>)}</Table>
        <div className="mt-4 max-w-xl rounded border border-gray-200 bg-white p-3"><div className="mb-1 text-xs text-gray-500">Cycle in days, last six months</div><TrendChart weeks={x.months.map((m: any) => m.month)} values={series("cycleDays")} unit="" height={170} label="Cash cycle days" kind="line" trim={false} /></div>
        <p className="mt-2 text-xs text-gray-500">{x.basis}</p>
      </>}
    </div>
  );
}
