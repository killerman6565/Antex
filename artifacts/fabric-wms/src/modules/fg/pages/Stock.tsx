import { useState, Fragment } from "react";
import { fgApi } from "@/lib/erpApi";
import { PageHead, Notice, Table, Card, inputCls, useLoad, fmtMoney } from "@/components/erp";

// Finished goods by SKU: firsts, seconds, what is promised to orders and what is free to sell, with the bins. A row opens its ledger.
export default function Stock() {
  const [q, setQ] = useState("");
  const list = useLoad(() => fgApi<any[]>("/stock" + (q ? "?q=" + encodeURIComponent(q) : "")), [q]);
  const rep = useLoad(() => fgApi<any>("/reports/summary"));
  const [open, setOpen] = useState(""); const led = useLoad(() => (open ? fgApi<any[]>("/ledger?skuId=" + open) : Promise.resolve([])), [open]);
  const r = rep.data;
  return (
    <div className="p-4 md:p-6">
      <PageHead title="Finished goods stock" sub="Every SKU in the warehouse, by grade and bin. Free to sell is firsts less what is allocated to orders." />
      <Notice>{list.err || rep.err}</Notice>
      {r && <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-5">
        <Card title="Units on hand"><div className="text-2xl font-semibold tabular-nums">{r.units.toLocaleString("en-ZA")}</div></Card>
        <Card title="Value at cost"><div className="text-2xl font-semibold tabular-nums">{fmtMoney(r.stockValue)}</div>{r.uncostedUnits > 0 && <div className="text-xs text-amber-700">{r.uncostedUnits} units have no cost</div>}</Card>
        <Card title="Free to sell"><div className="text-2xl font-semibold tabular-nums">{r.unallocatedFirsts.toLocaleString("en-ZA")}</div></Card>
        <Card title="Open picks"><div className="text-2xl font-semibold tabular-nums">{r.picksOpen}</div></Card>
        <Card title="Shipped this week"><div className="text-2xl font-semibold tabular-nums">{r.shipmentsThisWeek}</div></Card>
      </div>}
      <input aria-label="Search SKUs" placeholder="Search by SKU code" className={inputCls + " mb-3 !w-64"} value={q} onChange={(e) => setQ(e.target.value)} />
      <Table head={["SKU", "Style", "Colour", "Size", "Firsts", "Seconds", "Allocated", "Free to sell", "Bins", "Last in", "Value"]} empty="No finished goods in stock yet. Receive goods from the line.">
        {(list.data || []).map((s) => (
          <Fragment key={s.skuId}>
            <tr className="cursor-pointer border-t border-gray-100 hover:bg-gray-50" data-testid="fg-stock-row" onClick={() => setOpen(open === s.skuId ? "" : s.skuId)}>
              <td className="p-2 font-medium">{s.skuCode}</td><td className="p-2">{s.style}</td><td className="p-2">{s.colour}</td><td className="p-2">{s.size}</td>
              <td className="p-2 tabular-nums">{s.firsts}</td><td className="p-2 tabular-nums">{s.seconds}</td><td className="p-2 tabular-nums">{s.allocated}</td><td className="p-2 tabular-nums font-semibold">{s.ats}</td>
              <td className="p-2 text-xs">{s.bins.map((b: any) => b.location + (b.grade === "second" ? " (2nd)" : "") + " " + b.qty).join(", ")}</td><td className="p-2 text-xs">{s.lastReceived || ""}</td><td className="p-2 tabular-nums text-xs">{fmtMoney(s.value)}</td>
            </tr>
            {open === s.skuId && <tr className="bg-gray-50"><td colSpan={11} className="p-3">
              <div className="mb-1 text-xs font-semibold  text-gray-500">Movements of {s.skuCode} (barcode {s.barcode})</div>
              <Table head={["When", "Type", "Grade", "Qty", "Bin", "Document", "By"]} empty="No movements.">
                {(led.data || []).map((m) => <tr key={m.id} className="border-t border-gray-100"><td className="p-2 text-xs">{String(m.at).slice(0, 16).replace("T", " ")}</td><td className="p-2">{m.kind}</td><td className="p-2">{m.grade}</td><td className={"p-2 tabular-nums " + (m.qty < 0 ? "text-red-700" : "")}>{m.qty}</td><td className="p-2">{m.location}</td><td className="p-2 text-xs">{m.docId}</td><td className="p-2 text-xs">{m.by}</td></tr>)}
              </Table>
            </td></tr>}
          </Fragment>
        ))}
      </Table>
    </div>
  );
}
