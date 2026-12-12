import { fgApi } from "@/lib/erpApi";
import { PageHead, Notice, Table, Card, useLoad, fmtMoney } from "@/components/erp";

// Finished goods report: stock value and age, and by customer the share of orders shipped on time, in full, and both (OTIF), with the returns rate.
export default function Report() {
  const rep = useLoad(() => fgApi<any>("/reports/summary"));
  const r = rep.data;
  const pct = (n: number | null) => (n === null ? "" : n + "%");
  return (
    <div className="p-4 md:p-6">
      <PageHead title="Finished goods report" sub="Value, age of stock, on time and in full, and returns." />
      <Notice>{rep.err}</Notice>
      {r && <>
        <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">{r.ageBands.map((b: any) => <Card key={b.band} title={"Stock aged " + b.band}><div className="text-2xl font-semibold tabular-nums">{b.units.toLocaleString("en-ZA")}</div></Card>)}</div>
        <div className="mb-2 text-sm">Stock value at cost: <b>{fmtMoney(r.stockValue)}</b></div>
        <h2 className="mb-1 mt-4 text-sm font-semibold">On time and in full, by customer</h2>
        <Table head={["Customer", "Orders shipped", "On time", "In full", "OTIF"]} empty="No orders have shipped yet.">
          {r.otif.map((o: any) => <tr key={o.customer} className="border-t border-gray-100" data-testid="otif-row"><td className="p-2">{o.customer}</td><td className="p-2 tabular-nums">{o.orders}</td><td className="p-2 tabular-nums">{pct(o.onTimePct)}</td><td className="p-2 tabular-nums">{pct(o.inFullPct)}</td><td className="p-2 tabular-nums font-semibold">{pct(o.otifPct)}</td></tr>)}
        </Table>
        <h2 className="mb-1 mt-4 text-sm font-semibold">Returns, by customer</h2>
        <Table head={["Customer", "Units shipped", "Units returned", "Return rate"]}>
          {r.returns.map((o: any) => <tr key={o.customer} className="border-t border-gray-100"><td className="p-2">{o.customer}</td><td className="p-2 tabular-nums">{o.shipped}</td><td className="p-2 tabular-nums">{o.returned}</td><td className="p-2 tabular-nums">{o.ratePct === null ? "" : o.ratePct + "%"}</td></tr>)}
        </Table>
      </>}
    </div>
  );
}
