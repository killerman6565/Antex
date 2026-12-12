import { useState } from "react";
import { JobLink } from "@/components/JobLink";
import { Link, useLocation } from "wouter";
import { purchasingApi } from "@/lib/erpApi";
import { SortSelect } from "@/components/SortSelect";
import { PageHead, Btn, Notice, Table, Badge, useLoad, fmtMoney, fmtDate, inputCls } from "@/components/erp";

// Every purchase order, filtered. A past-due order that is still waiting for stock is flagged.
const STATUSES = ["", "not_approved", "issued", "part_received", "received", "closed", "cancelled"];
const KINDS = ["", "material", "trim", "product", "service"];
const KIND_LABEL: Record<string, string> = { material: "Fabric", trim: "Trims", product: "Production (PPO)", service: "Service" };

export default function PoList() {
  const [, go] = useLocation();
  const [status, setStatus] = useState(""); const [kind, setKind] = useState(""); const [vendorId, setVendorId] = useState(""); const [q, setQ] = useState("");
  const qs = new URLSearchParams({ ...(status && { status }), ...(kind && { kind }), ...(vendorId && { vendorId }), ...(q && { q }) }).toString();
  const list = useLoad(() => purchasingApi<any[]>("/pos" + (qs ? "?" + qs : "")), [qs]);
  const vendors = useLoad(() => purchasingApi<any[]>("/vendors"));
  // Orders still waiting for goods first, soonest due on top; received and closed ones last. Changeable.
  const [sort, setSort] = useState("soonest");
  const ordered = [...(list.data || [])].sort((a: any, b: any) => { const done = (x: any) => (["received", "closed", "cancelled"].includes(x.status) ? 1 : 0); if (sort === "newest") return String(b.poDate || "").localeCompare(String(a.poDate || "")) || String(b.poNo).localeCompare(String(a.poNo)); if (sort === "biggest") return Number(b.totals && b.totals.total) - Number(a.totals && a.totals.total); return done(a) - done(b) || String(a.due || "9999").localeCompare(String(b.due || "9999")); });
  const rows = ordered;
  const exportCsv = () => {
    const head = ["PO", "Kind", "Vendor", "Job", "Date", "Due", "Status", "Received %", "Total"];
    const lines = [head.join(",")].concat(rows.map((r) => [r.poNo, r.kind, JSON.stringify(r.vendorName), r.orderNo, r.poDate, r.due || "", r.status, r.receivedPct, r.totals.total].join(",")));
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" })); a.download = "purchase-orders.csv"; a.click();
  };
  return (
    <div className="p-4 md:p-6">
      <PageHead title="Purchase orders" sub="Fabric, trims and production orders. Approve, issue, receive.">
        <Btn kind="plain" onClick={exportCsv}>Export CSV</Btn>
        <Btn onClick={() => go("/pos/new")}>New purchase order</Btn>
      </PageHead>
      <Notice>{list.err}</Notice>
      <div className="mb-3 flex flex-wrap gap-2" data-testid="po-filters">
        <SortSelect value={sort} onChange={setSort} options={[{ value: "soonest", label: "Soonest due first" }, { value: "newest", label: "Newest raised first" }, { value: "biggest", label: "Biggest first" }]} />
        <select aria-label="Status" className={inputCls + " !w-auto"} value={status} onChange={(e) => setStatus(e.target.value)}>{STATUSES.map((s) => <option key={s} value={s}>{s ? s.replace("_", " ") : "Any status"}</option>)}</select>
        <select aria-label="Kind" className={inputCls + " !w-auto"} value={kind} onChange={(e) => setKind(e.target.value)}>{KINDS.map((s) => <option key={s} value={s}>{s ? KIND_LABEL[s] : "Any kind"}</option>)}</select>
        <select aria-label="Vendor" className={inputCls + " !w-auto"} value={vendorId} onChange={(e) => setVendorId(e.target.value)}><option value="">Any vendor</option>{(vendors.data || []).map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select>
        <input aria-label="Search" placeholder="Search PO or vendor" className={inputCls + " !w-56"} value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <Table head={["PO", "Kind", "Vendor", "Job", "Date", "Due", "Status", "Received", "Total (incl. VAT)"]} empty="No purchase orders match.">
        {rows.map((r) => (
          <tr key={r.id} className="border-t border-gray-100 hover:bg-gray-50">
            <td className="p-2 font-medium"><Link href={"/pos/" + r.id} className="text-primary underline">{r.poNo}</Link>{r.revision > 0 && <span className="ml-1 text-xs text-gray-500">rev {r.revision}</span>}</td>
            <td className="p-2">{KIND_LABEL[r.kind] || r.kind}</td><td className="p-2">{r.vendorName}</td><td className="p-2"><JobLink id={r.orderId} no={r.orderNo} /></td>
            <td className="p-2 tabular-nums">{fmtDate(r.poDate)}</td>
            <td className={"p-2 tabular-nums " + (r.pastDue ? "font-semibold text-red-700" : "")}>{fmtDate(r.due)}{r.pastDue ? " (past due)" : ""}</td>
            <td className="p-2"><Badge value={r.status} /></td><td className="p-2 tabular-nums">{r.receivedPct}%</td><td className="p-2 tabular-nums">{fmtMoney(r.totals.total)}</td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
