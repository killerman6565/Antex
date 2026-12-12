import { useState } from "react";
import { Link, useLocation } from "wouter";
import { trimsApi, send } from "@/lib/erpApi";
import { PageHead, Notice, Table, Btn, Card, inputCls, useLoad } from "@/components/erp";
import { ScanBox } from "@/components/scan-box";
import { printRequisition } from "@/lib/trimForms";

// One requisition: issue by scanning the trim label (or choosing a lot, or leaving it to the oldest lot first), return what is not used, close.
export default function RequisitionPage({ id }: { id: string }) {
  const [, go] = useLocation();
  const r = useLoad(() => trimsApi<any>("/requisitions/" + id), [id]);
  const cons = useLoad(() => (r.data && r.data.orderId ? trimsApi<any>("/consumption?orderId=" + r.data.orderId) : Promise.resolve(null)), [r.data && r.data.id, r.data && r.data.status, r.data && r.data.lines.map((l: any) => l.qtyIssued + "/" + l.qtyReturned).join()]);
  const [qty, setQty] = useState<Record<number, string>>({}); const [lot, setLot] = useState<Record<number, string>>({}); const [over, setOver] = useState(false);
  const [err, setErr] = useState(""); const [ok, setOk] = useState("");
  const d = r.data;
  const act = async (fn: () => Promise<any>, msg: string) => { setErr(""); setOk(""); try { const x = await fn(); setOk(typeof msg === "string" ? msg : ""); setQty({}); r.reload(); return x; } catch (e: any) { setErr(e.message); } };
  const issue = () => act(() => trimsApi("/requisitions/" + id + "/issue", send("POST", { allowOver: over, lines: d.lines.filter((l: any) => Number(qty[l.id]) > 0).map((l: any) => ({ lineId: l.id, qty: Number(qty[l.id]), lotId: lot[l.id] ? Number(lot[l.id]) : undefined })) })), "Issued.");
  const scan = async (barcode: string) => {
    setErr(""); setOk("");
    try {
      const l = await trimsApi<any>("/lots/by-barcode/" + encodeURIComponent(barcode));
      const line = d.lines.find((x: any) => x.itemId === l.itemId);
      if (!line) { setErr("That label is for " + l.itemName + ", which is not on this requisition."); return; }
      setLot({ ...lot, [line.id]: String(l.id) }); setQty({ ...qty, [line.id]: String(Math.min(line.outstanding || l.balance, l.balance)) }); setOk("Label " + l.barcode + " chosen for " + l.itemName + ". Check the quantity, then Issue.");
    } catch (e: any) { setErr(e.message); }
  };
  const ret = async (l: any) => { const a = window.prompt("How many " + l.itemName + " are coming back?", String(l.net)); if (a === null || a === "") return; await act(() => trimsApi("/requisitions/" + id + "/return", send("POST", { lineId: l.id, qty: Number(a), reason: "Not used" })), "Returned to stock."); };
  if (r.err) return <div className="p-6"><Notice>{r.err}</Notice><Link href="/requisitions" className="text-primary underline">Back</Link></div>;
  if (!d) return <div className="p-6 text-sm text-gray-500">Loading...</div>;
  const closed = d.status === "closed";
  return (
    <div className="p-4 md:p-6">
      <PageHead title={d.reqNo} sub={d.orderNo + " · " + d.customer + " · " + d.style + (d.toLocation ? " · to " + d.toLocation : "")}>
        <Btn kind="plain" onClick={() => printRequisition(d)}>Print</Btn>
        {!closed && <Btn kind="plain" onClick={() => act(() => trimsApi("/requisitions/" + id + "/close", send("POST", {})), "Closed.")}>Close</Btn>}
        {d.lines.every((l: any) => l.qtyIssued === 0) && <Btn kind="danger" onClick={() => { if (window.confirm("Delete this requisition?")) act(() => trimsApi("/requisitions/" + id, send("DELETE")), "Deleted.").then(() => go("/requisitions")); }}>Delete</Btn>}
      </PageHead>
      <Notice>{err}</Notice><Notice kind="ok">{ok}</Notice>
      {!closed && <div className="mb-3 max-w-xl"><div className="mb-1 text-xs font-medium  text-gray-500">Scan a trim label</div><ScanBox onScan={scan} placeholder="Scan the trim label or type its barcode" /></div>}
      <Table head={["Trim", "Required", "Issued", "Returned", "Outstanding", "Lot", "Issue now"]}>
        {d.lines.map((l: any) => (
          <tr key={l.id} className="border-t border-gray-100" data-testid="req-issue-line">
            <td className="p-2 font-medium">{l.itemName}<div className="text-xs text-gray-500">{l.itemCode}</div></td><td className="p-2 tabular-nums">{l.qtyRequired.toLocaleString("en-ZA")} {l.uom}</td>
            <td className="p-2 tabular-nums">{l.qtyIssued.toLocaleString("en-ZA")}</td><td className="p-2 tabular-nums">{l.qtyReturned ? l.qtyReturned.toLocaleString("en-ZA") : ""}{l.net > 0 && !closed && <button className="ml-2 text-xs text-primary underline" onClick={() => ret(l)}>Return</button>}</td>
            <td className={"p-2 tabular-nums " + (l.outstanding > 0 ? "font-semibold" : "text-green-700")}>{l.outstanding.toLocaleString("en-ZA")}</td>
            <td className="p-2"><select aria-label={"Lot for " + l.itemName} disabled={closed} className={inputCls + " !w-56"} value={lot[l.id] || ""} onChange={(e) => setLot({ ...lot, [l.id]: e.target.value })}><option value="">Oldest first</option>{l.lots.map((x: any) => <option key={x.id} value={x.id}>{x.barcode} · {x.balance} left{x.location ? " · " + x.location : ""}</option>)}</select></td>
            <td className="p-2"><input aria-label={"Issue " + l.itemName} type="number" min={0} disabled={closed} className={inputCls + " !w-28"} value={qty[l.id] || ""} onChange={(e) => setQty({ ...qty, [l.id]: e.target.value })} /></td>
          </tr>
        ))}
      </Table>
      {!closed && <div className="mt-3 flex flex-wrap items-center gap-4"><Btn onClick={issue} disabled={!d.lines.some((l: any) => Number(qty[l.id]) > 0)}>Issue</Btn><label className="text-sm text-gray-600"><input type="checkbox" checked={over} onChange={(e) => setOver(e.target.checked)} /> Issue more than asked</label></div>}
      {cons.data && cons.data.rows.length > 0 && (
        <Card title="Issued against the bill of materials (whole job)" className="mt-5">
          <Table head={["Trim", "Bill of materials", "Issued", "Returned", "Net", "Over or under"]}>
            {cons.data.rows.map((c: any) => <tr key={c.itemId} className="border-t border-gray-100"><td className="p-2">{c.item}</td><td className="p-2 tabular-nums">{c.bom ?? "not on BOM"}</td><td className="p-2 tabular-nums">{c.issued}</td><td className="p-2 tabular-nums">{c.returned}</td><td className="p-2 tabular-nums">{c.net}</td><td className={"p-2 tabular-nums " + (c.variance > 0 ? "text-red-700" : "")}>{c.variance === null ? "" : (c.variance > 0 ? "+" : "") + c.variance + " (" + c.variancePct + "%)"}</td></tr>)}
          </Table>
        </Card>
      )}
    </div>
  );
}
