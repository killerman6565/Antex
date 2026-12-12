import { useState, Fragment } from "react";
import { stockApi, rootApi, send } from "@/lib/erpApi";
import { PageHead, Notice, Table, Btn, Card, Field, Badge, inputCls, useLoad, fmtMoney } from "@/components/erp";
import { refOf, printCountSheet } from "@/lib/stockForms";

// Adjustments: a quantity changed, an item revalued, or the differences from a stock take. Nothing moves until someone approves it.
const BADGE: Record<string, string> = { draft: "pending", approved: "received", rejected: "cancelled" };
export default function Adjustments() {
  const list = useLoad(() => stockApi<any[]>("/adjustments"));
  const reasons = useLoad(() => rootApi<any>("/reasons?kind=adjustment"));
  const items = useLoad(() => stockApi<any[]>("/items?kind=fabric"));
  const [err, setErr] = useState(""); const [ok, setOk] = useState(""); const [open, setOpen] = useState<number | null>(null); const [detail, setDetail] = useState<any>(null);
  const act = async (fn: () => Promise<any>, msg: string) => { setErr(""); setOk(""); try { await fn(); setOk(msg); list.reload(); setOpen(null); } catch (e: any) { setErr(e.message); } };
  const [f, setF] = useState({ reasonId: "", note: "", ref: "", counted: "" }); const [lines, setLines] = useState<{ ref: string; counted: string }[]>([]);
  const [cost, setCost] = useState({ itemId: "", newUnitCost: "" });
  const [wh, setWh] = useState("MAIN"); const [sheet, setSheet] = useState<any>(null); const [counts, setCounts] = useState<Record<string, string>>({});
  const makeUnits = () => act(async () => { const ls = []; for (const l of lines) ls.push({ ...(await refOf(l.ref)), counted: Number(l.counted) }); await stockApi("/adjustments", send("POST", { kind: "units", reasonId: f.reasonId, note: f.note, lines: ls })); setLines([]); }, "Adjustment made. It needs approving before stock changes.");
  const makeCost = () => act(() => stockApi("/adjustments", send("POST", { kind: "cost", reasonId: f.reasonId, note: f.note, lines: [{ itemId: cost.itemId, newUnitCost: Number(cost.newUnitCost) }] })), "Revaluation made. It needs approving.");
  const loadSheet = async () => { setErr(""); try { const s = await stockApi<any>("/stocktake-sheet?warehouse=" + wh); setSheet(s); setCounts({}); } catch (e: any) { setErr(e.message); } };
  const makeCount = () => act(async () => {
    const ls = [...sheet.rolls.filter((r: any) => counts[r.rollId] !== undefined && counts[r.rollId] !== "").map((r: any) => ({ rollId: r.rollId, counted: Number(counts[r.rollId]) })), ...sheet.lots.filter((l: any) => counts["lot" + l.lotId] !== undefined && counts["lot" + l.lotId] !== "").map((l: any) => ({ lotId: l.lotId, counted: Number(counts["lot" + l.lotId]) }))];
    await stockApi("/adjustments/stocktake", send("POST", { note: "Stock take " + wh, lines: ls })); setSheet(null);
  }, "Count recorded. Only the differences are on the adjustment; approve it to change stock.");
  const show = async (id: number) => { if (open === id) { setOpen(null); return; } setOpen(id); setDetail(await stockApi("/adjustments/" + id)); };
  return (
    <div className="mx-auto max-w-6xl p-4 md:p-6">
      <PageHead title="Stock adjustments" sub="Change a quantity, revalue an item, or record a stock take. Approval is what changes stock." />
      <Notice>{err || list.err}</Notice><Notice kind="ok">{ok}</Notice>
      <Card title="Quantity or value adjustment" className="mb-4">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Field label="Reason"><select aria-label="Reason" className={inputCls} value={f.reasonId} onChange={(e) => setF({ ...f, reasonId: e.target.value })}><option value="">Choose</option>{(reasons.data ? reasons.data.reasons : []).map((r: any) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></Field>
          <Field label="Note" className="md:col-span-3"><input aria-label="Note" className={inputCls} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
          <Field label="Roll ID or trim label"><input aria-label="Roll or label" className={inputCls} value={f.ref} onChange={(e) => setF({ ...f, ref: e.target.value })} /></Field>
          <Field label="Counted quantity"><input aria-label="Counted" type="number" min={0} className={inputCls} value={f.counted} onChange={(e) => setF({ ...f, counted: e.target.value })} /></Field>
          <div className="flex items-end"><Btn kind="plain" disabled={!f.ref.trim() || f.counted === ""} onClick={() => { setLines([...lines, { ref: f.ref, counted: f.counted }]); setF({ ...f, ref: "", counted: "" }); }}>Add line</Btn></div>
          <div className="flex items-end"><Btn onClick={makeUnits} disabled={!f.reasonId || !lines.length}>Make adjustment</Btn></div>
        </div>
        {lines.length > 0 && <div className="mt-2 text-sm">{lines.map((l, i) => <div key={i}>{l.ref} counted {l.counted}</div>)}</div>}
        <div className="mt-4 grid grid-cols-2 gap-3 border-t border-gray-100 pt-3 md:grid-cols-4">
          <Field label="Revalue a fabric"><select aria-label="Item" className={inputCls} value={cost.itemId} onChange={(e) => setCost({ ...cost, itemId: e.target.value })}><option value="">Choose</option>{(items.data || []).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select></Field>
          <Field label="New unit cost"><input aria-label="New unit cost" type="number" min={0} step="0.01" className={inputCls} value={cost.newUnitCost} onChange={(e) => setCost({ ...cost, newUnitCost: e.target.value })} /></Field>
          <div className="flex items-end"><Btn kind="plain" onClick={makeCost} disabled={!f.reasonId || !cost.itemId || cost.newUnitCost === ""}>Make revaluation</Btn></div>
        </div>
      </Card>
      <Card title="Stock take" className="mb-4">
        <div className="flex flex-wrap items-end gap-3"><Field label="Warehouse"><select aria-label="Warehouse" className={inputCls + " !w-40"} value={wh} onChange={(e) => setWh(e.target.value)}>{["MAIN", "TRIM", "QUAR", "FG"].map((w) => <option key={w}>{w}</option>)}</select></Field><Btn onClick={loadSheet}>Load the count sheet</Btn>{sheet && <Btn kind="plain" onClick={() => printCountSheet(sheet)}>Print the sheet</Btn>}</div>
        {sheet && (
          <div className="mt-3" data-testid="count-sheet">
            <Table head={["Bin", "Roll or label", "Item", "System", "Counted"]} empty="Nothing in this warehouse.">
              {sheet.rolls.map((r: any) => <tr key={r.rollId} className="border-t border-gray-100"><td className="p-2">{r.location}</td><td className="p-2 font-mono text-xs">{r.rollId}</td><td className="p-2">{r.type}</td><td className="p-2 tabular-nums">{r.system}</td><td className="p-1"><input aria-label={"Count " + r.rollId} type="number" min={0} step="0.01" className={inputCls + " !w-24"} value={counts[r.rollId] ?? ""} onChange={(e) => setCounts({ ...counts, [r.rollId]: e.target.value })} /></td></tr>)}
              {sheet.lots.map((l: any) => <tr key={l.lotId} className="border-t border-gray-100"><td className="p-2">{l.location}</td><td className="p-2 font-mono text-xs">{l.barcode}</td><td className="p-2">{l.item}</td><td className="p-2 tabular-nums">{l.system} {l.uom}</td><td className="p-1"><input aria-label={"Count " + l.barcode} type="number" min={0} className={inputCls + " !w-24"} value={counts["lot" + l.lotId] ?? ""} onChange={(e) => setCounts({ ...counts, ["lot" + l.lotId]: e.target.value })} /></td></tr>)}
            </Table>
            <div className="mt-2"><Btn onClick={makeCount} disabled={!Object.values(counts).some((v) => v !== "")}>Record the count</Btn></div>
          </div>
        )}
      </Card>
      <Table head={["Adjustment", "Kind", "Reason", "Lines", "Value change", "By", "Status", ""]} empty="No adjustments yet.">
        {(list.data || []).map((a) => (
          <Fragment key={a.id}>
            <tr className="border-t border-gray-100" data-testid="adj-row">
              <td className="p-2 font-medium"><button className="text-primary underline" onClick={() => show(a.id)}>{a.adjNo}</button></td><td className="p-2">{a.kind}</td><td className="p-2">{a.reason}</td><td className="p-2 tabular-nums">{a.lineCount}</td><td className="p-2 tabular-nums">{fmtMoney(a.valueDiff)}</td><td className="p-2">{a.createdBy}{a.approvedBy ? " / " + a.approvedBy : ""}</td>
              <td className="p-2"><Badge value={BADGE[a.status] || "pending"} /> <span className="text-xs text-gray-500">{a.status}</span></td>
              <td className="p-2 whitespace-nowrap text-xs">{a.status === "draft" && <><button className="mr-2 text-primary underline" onClick={() => act(() => stockApi("/adjustments/" + a.id + "/approve", send("POST", { by: "Approver" })), "Approved. Stock has changed.")}>Approve</button><button className="mr-2 text-primary underline" onClick={() => act(() => stockApi("/adjustments/" + a.id + "/reject", send("POST", {})), "Rejected.")}>Reject</button><button className="text-red-700 underline" onClick={() => act(() => stockApi("/adjustments/" + a.id, send("DELETE")), "Deleted.")}>Delete</button></>}</td>
            </tr>
            {open === a.id && detail && <tr className="bg-gray-50 text-xs"><td colSpan={8} className="p-2">{detail.lines.map((l: any) => <div key={l.id}>{l.itemName} {l.rollId || (l.lotId ? "lot " + l.lotId : "")}: {l.newUnitCost !== null ? "cost " + l.unitCost + " to " + l.newUnitCost : "system " + l.system + ", counted " + l.counted + ", difference " + l.diff}</div>)}{detail.note && <div className="mt-1 text-gray-500">{detail.note}</div>}</td></tr>}
          </Fragment>
        ))}
      </Table>
    </div>
  );
}
