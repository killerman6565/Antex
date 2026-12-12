import { useState } from "react";
import { stockApi } from "@/lib/erpApi";
import { PageHead, Notice, Table, Btn, inputCls, useLoad } from "@/components/erp";

// The stock ledger: every change in quantity, who made it and what document it belongs to.
const KINDS = ["", "GRV_IN", "ISSUE", "RETURN", "STOCKTAKE", "REMNANT_IN", "REMNANT_OUT", "QUARANTINE_IN", "QUARANTINE_OUT", "WRITE_OFF", "ADJ_UNITS"];
const PAGE = 100;
export default function Ledger() {
  const [kind, setKind] = useState(""); const [q, setQ] = useState(""); const [from, setFrom] = useState(""); const [to, setTo] = useState(""); const [page, setPage] = useState(0);
  const qs = new URLSearchParams({ ...(kind && { kind }), ...(q && { q }), ...(from && { from }), ...(to && { to }), limit: String(PAGE), offset: String(page * PAGE) }).toString();
  const list = useLoad(() => stockApi<any>("/ledger?" + qs), [qs]);
  const d = list.data;
  const csv = () => {
    if (!d) return;
    const lines = ["When,Kind,Item,Roll,Warehouse,Quantity,Unit,Unit cost,Value,Document,Note"].concat(d.rows.map((r: any) => [r.at, r.kind, JSON.stringify(r.itemName || ""), r.rollId, r.warehouseId, r.qty, r.uom, r.unitCost ?? "", r.value ?? "", r.docType + " " + r.docId, JSON.stringify(r.note || "")].join(",")));
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" })); a.download = "stock-ledger.csv"; a.click();
  };
  return (
    <div className="p-4 md:p-6">
      <PageHead title="Stock ledger" sub="Every change in quantity. Receipts add, issues take away; the total for a roll equals its balance."><Btn kind="plain" onClick={csv}>Export this page</Btn></PageHead>
      <Notice>{list.err}</Notice>
      <div className="mb-3 flex flex-wrap gap-2">
        <select aria-label="Kind" className={inputCls + " !w-auto"} value={kind} onChange={(e) => { setKind(e.target.value); setPage(0); }}>{KINDS.map((k) => <option key={k} value={k}>{k || "Any kind"}</option>)}</select>
        <input aria-label="From" type="date" className={inputCls + " !w-40"} value={from} onChange={(e) => { setFrom(e.target.value); setPage(0); }} />
        <input aria-label="To" type="date" className={inputCls + " !w-40"} value={to} onChange={(e) => { setTo(e.target.value); setPage(0); }} />
        <input aria-label="Search" placeholder="Roll, item or note" className={inputCls + " !w-56"} value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} />
      </div>
      <Table head={["When", "Kind", "Item", "Roll or lot", "Warehouse", "Quantity", "Unit cost", "Value", "Document", "Note"]} empty="Nothing posted yet.">
        {(d ? d.rows : []).map((r: any) => (
          <tr key={r.id} className="border-t border-gray-100" data-testid="ledger-row">
            <td className="p-2 whitespace-nowrap tabular-nums text-xs">{String(r.at).slice(0, 16).replace("T", " ")}</td><td className="p-2 text-xs">{r.kind}</td><td className="p-2">{r.itemName}</td><td className="p-2 font-mono text-xs">{r.rollId || (r.lotId ? "lot " + r.lotId : "")}</td>
            <td className="p-2">{r.warehouseId}</td><td className={"p-2 tabular-nums font-medium " + (r.qty < 0 ? "text-red-700" : "text-green-700")}>{r.qty > 0 ? "+" : ""}{r.qty.toLocaleString("en-ZA")} {r.uom}</td>
            <td className="p-2 tabular-nums">{r.unitCost ?? ""}</td><td className="p-2 tabular-nums">{r.value ?? ""}</td><td className="p-2 text-xs">{r.docType} {r.docId}</td><td className="p-2 text-xs text-gray-600" title={r.note}>{String(r.note || "").slice(0, 60)}</td>
          </tr>
        ))}
      </Table>
      {d && (
        <div className="mt-2 flex items-center gap-3 text-sm">
          <Btn kind="plain" disabled={page === 0} onClick={() => setPage(page - 1)}>Newer</Btn>
          <span className="text-gray-600">{d.total ? page * PAGE + 1 : 0} to {Math.min(d.total, (page + 1) * PAGE)} of {d.total}</span>
          <Btn kind="plain" disabled={(page + 1) * PAGE >= d.total} onClick={() => setPage(page + 1)}>Older</Btn>
        </div>
      )}
    </div>
  );
}
