import { stockApi } from "@/lib/erpApi";
import { PageHead, Notice, Table, Card, useLoad, fmtMoney } from "@/components/erp";

// Stock value by item at weighted average cost. Finance permission.
export default function Valuation() {
  const v = useLoad(() => stockApi<any>("/valuation"));
  const d = v.data;
  return (
    <div className="mx-auto max-w-6xl p-4 md:p-6">
      <PageHead title="Stock valuation" sub="What is on hand times the average price it was bought at (the standard cost where no price is known)." />
      <Notice>{v.err}</Notice>
      {d && (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4" data-testid="valuation-tiles">
            <Card><div className="text-xs  text-gray-500">Total value</div><div className="text-2xl font-semibold" data-testid="valuation-total">{fmtMoney(d.total)}</div></Card>
            {Object.entries(d.byKind as Record<string, number>).map(([k, n]) => <Card key={k}><div className="text-xs  text-gray-500">{k}</div><div className="text-xl font-semibold">{fmtMoney(n)}</div></Card>)}
          </div>
          {d.uncosted > 0 && <Notice>{d.uncosted} item(s) on hand have no price and no standard cost, so they count as nothing here.</Notice>}
          <Table head={["Item", "Kind", "On hand", "In quarantine", "Average cost", "Cost from", "Value"]} empty="Nothing in stock.">
            {d.rows.map((r: any) => (
              <tr key={r.itemId} className="border-t border-gray-100">
                <td className="p-2 font-medium">{r.name}</td><td className="p-2">{r.kind}</td><td className="p-2 tabular-nums">{r.onHand.toLocaleString("en-ZA")} {r.uom}</td><td className="p-2 tabular-nums">{r.inQuarantine ? r.inQuarantine.toLocaleString("en-ZA") : ""}</td>
                <td className="p-2 tabular-nums">{r.avgCost.toLocaleString("en-ZA", { minimumFractionDigits: 2 })}</td><td className={"p-2 " + (r.costSource === "none" ? "text-red-700" : "")}>{r.costSource}</td><td className="p-2 tabular-nums">{fmtMoney(r.value)}</td>
              </tr>
            ))}
          </Table>
        </>
      )}
    </div>
  );
}
