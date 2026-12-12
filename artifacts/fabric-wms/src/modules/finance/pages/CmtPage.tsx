import { useState } from "react";
import { Link } from "wouter";
import { financeApi, rootApi, send } from "@/lib/erpApi";
import { PageHead, Notice, Table, Btn, Card, Field, Badge, inputCls, useLoad, fmtMoney, fmtDate } from "@/components/erp";
import { printCmtNote } from "@/lib/financeForms";

// One CMT operation: where the units are by size, the issue and return notes (each prints and carries a signature), the materials out, and the bills against it.
export default function CmtPage({ id }: { id: string }) {
  const op = useLoad(() => financeApi<any>("/cmt/operations/" + id), [id]);
  const lots = useLoad(() => rootApi<any[]>("/trims/stock"));
  const jobUnits = useLoad(() => (op.data ? rootApi<any>("/om/jobs/" + op.data.orderId + "/units") : Promise.resolve(null)), [op.data && op.data.orderId]);
  const [iss, setIss] = useState<Record<string, string>>({}); const [lot, setLot] = useState({ lotId: "", qty: "" }); const [by, setBy] = useState("");
  const [ret, setRet] = useState<Record<string, { p: string; r: string; why: string }>>({}); const [rby, setRby] = useState(""); const [rlot, setRlot] = useState({ lotId: "", qty: "" });
  const [err, setErr] = useState(""); const [ok, setOk] = useState("");
  const run = async (fn: () => Promise<any>, msg: string | ((r: any) => string)) => { setErr(""); setOk(""); try { const r = await fn(); setOk(typeof msg === "function" ? msg(r) : msg); op.reload(); } catch (e: any) { setErr(e.message); } };
  const o = op.data;
  if (!o) return <div className="p-6 text-sm">{op.err || "Loading..."}</div>;
  const sizes: [string, number][] = [];
  if (jobUnits.data) { const m = new Map<string, number>(); for (const cw of jobUnits.data.colourways) for (const u of cw.units) m.set(u.size, (m.get(u.size) || 0) + u.ordered); m.forEach((v, k) => sizes.push([k, v])); }
  const allLots = (lots.data || []).flatMap((i: any) => (i.lots || []).map((l: any) => ({ id: l.id, label: i.name + " · lot " + l.lotNo + " · " + (l.balance ?? l.qty ?? "") + " " + i.uom }))).slice(0, 80);
  const live = !["closed", "cancelled"].includes(o.status);
  const doIssue = () => run(async () => { const m = await financeApi<any>("/cmt/operations/" + id + "/issue", send("POST", { signedBy: by, lines: Object.entries(iss).filter(([, v]) => Number(v) > 0).map(([size, v]) => ({ size, qty: Number(v) })), items: lot.lotId && Number(lot.qty) > 0 ? [{ lotId: Number(lot.lotId), qty: Number(lot.qty) }] : [] })); setIss({}); setLot({ lotId: "", qty: "" }); return m; }, (m) => m.docNo + " issued.");
  const doReturn = () => run(async () => { const m = await financeApi<any>("/cmt/operations/" + id + "/return", send("POST", { signedBy: rby, lines: Object.entries(ret).filter(([, v]) => Number(v.p || 0) + Number(v.r || 0) > 0).map(([size, v]) => ({ size, perfects: Number(v.p || 0), rejects: Number(v.r || 0), rejectReasons: Number(v.r) > 0 ? { [v.why]: Number(v.r) } : {} })), items: rlot.lotId && Number(rlot.qty) > 0 ? [{ lotId: Number(rlot.lotId), qty: Number(rlot.qty) }] : [] })); setRet({}); setRlot({ lotId: "", qty: "" }); return m; }, (m) => m.docNo + " received.");
  const note = async (mid: number) => { try { printCmtNote(await financeApi<any>("/cmt/movements/" + mid)); } catch (e: any) { setErr(e.message); } };
  return (
    <div className="p-4 md:p-6">
      <PageHead title={o.opNo + " · " + o.vendorName} sub={o.orderNo + " " + o.style + " · " + o.operation.replace("_", " ") + " at " + fmtMoney(o.ratePerUnit) + " a unit · agreed " + o.agreedQty}>
        <Badge value={o.status === "part_returned" ? "part_received" : o.status} /><Link href="/cmt" className="text-sm text-primary underline">All operations</Link>
        {live && <Btn kind="plain" onClick={() => run(() => financeApi("/cmt/operations/" + id + "/close", send("POST", {})), "Closed.")}>Close the operation</Btn>}
      </PageHead>
      <Notice>{err || op.err}</Notice><Notice kind="ok">{ok}</Notice>
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-5">
        {([["Sent out", o.issued], ["Back (perfects)", o.perfects], ["Rejects", o.rejects], ["Still at contractor", o.outstanding], ["Left to invoice", o.toInvoice]] as [string, number][]).map(([k, v]) => <Card key={k} title={k}><div className="text-2xl font-semibold tabular-nums" data-testid={"cmt-" + k.toLowerCase().replace(/[^a-z]+/g, "-")}>{v}</div></Card>)}
      </div>
      <Table head={["Size", "Sent", "Perfects back", "Rejects", "Still out"]} empty="Nothing sent yet.">
        {o.sizes.map((s: any) => <tr key={s.size} className="border-t border-gray-100" data-testid="cmt-size"><td className="p-2 font-medium">{s.size}</td><td className="p-2 tabular-nums">{s.issued}</td><td className="p-2 tabular-nums">{s.perfects}</td><td className="p-2 tabular-nums">{s.rejects}</td><td className="p-2 tabular-nums font-semibold">{s.outstanding}</td></tr>)}
      </Table>
      {o.materials.length > 0 && <div className="mt-3"><Table head={["Material", "Lot", "Sent", "Back", "Still out"]}>{o.materials.map((m: any) => <tr key={m.lotId} className="border-t border-gray-100"><td className="p-2">{m.name}</td><td className="p-2 text-xs">{m.lotNo}</td><td className="p-2 tabular-nums">{m.issued}</td><td className="p-2 tabular-nums">{m.returned}</td><td className="p-2 tabular-nums font-semibold">{m.outstanding} {m.uom}</td></tr>)}</Table></div>}

      {live && <div className="mt-5 grid gap-4 md:grid-cols-2">
        <Card title="Issue: send cut work and trims">
          <div className="grid grid-cols-3 gap-2">{sizes.map(([s, n]) => <Field key={s} label={s + " (ordered " + n + ")"}><input aria-label={"Send " + s} type="number" min={0} className={inputCls} value={iss[s] || ""} onChange={(e) => setIss({ ...iss, [s]: e.target.value })} /></Field>)}</div>
          <div className="mt-2 grid grid-cols-3 gap-2"><Field label="Trim lot" className="col-span-2"><select aria-label="Send lot" className={inputCls} value={lot.lotId} onChange={(e) => setLot({ ...lot, lotId: e.target.value })}><option value="">None</option>{allLots.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}</select></Field><Field label="Qty"><input aria-label="Send lot quantity" type="number" min={0} className={inputCls} value={lot.qty} onChange={(e) => setLot({ ...lot, qty: e.target.value })} /></Field></div>
          <div className="mt-2 flex items-end gap-2"><Field label="Released by (signs)" className="flex-1"><input aria-label="Released by" className={inputCls} value={by} onChange={(e) => setBy(e.target.value)} /></Field><Btn onClick={doIssue} disabled={!by || (!Object.values(iss).some((v) => Number(v) > 0) && !(lot.lotId && Number(lot.qty) > 0))}>Issue</Btn></div>
        </Card>
        <Card title="Return: receive garments back">
          <Table head={["Size", "Perfects", "Rejects", "Reject reason"]}>{o.sizes.filter((s: any) => s.outstanding > 0).map((s: any) => { const v = ret[s.size] || { p: "", r: "", why: "" }; const upd = (k: string, x: string) => setRet({ ...ret, [s.size]: { ...v, [k]: x } }); return <tr key={s.size} className="border-t border-gray-100"><td className="p-2">{s.size} <span className="text-xs text-gray-500">({s.outstanding} out)</span></td><td className="p-2"><input aria-label={"Perfects " + s.size} type="number" min={0} className={inputCls + " !w-20"} value={v.p} onChange={(e) => upd("p", e.target.value)} /></td><td className="p-2"><input aria-label={"Rejects " + s.size} type="number" min={0} className={inputCls + " !w-20"} value={v.r} onChange={(e) => upd("r", e.target.value)} /></td><td className="p-2"><input aria-label={"Reason " + s.size} className={inputCls + " !w-32"} value={v.why} disabled={!Number(v.r)} onChange={(e) => upd("why", e.target.value)} /></td></tr>; })}</Table>
          <div className="mt-2 grid grid-cols-3 gap-2"><Field label="Trim lot back" className="col-span-2"><select aria-label="Return lot" className={inputCls} value={rlot.lotId} onChange={(e) => setRlot({ ...rlot, lotId: e.target.value })}><option value="">None</option>{o.materials.filter((m: any) => m.outstanding > 0).map((m: any) => <option key={m.lotId} value={m.lotId}>{m.name} · lot {m.lotNo} · {m.outstanding} out</option>)}</select></Field><Field label="Qty"><input aria-label="Return lot quantity" type="number" min={0} className={inputCls} value={rlot.qty} onChange={(e) => setRlot({ ...rlot, qty: e.target.value })} /></Field></div>
          <div className="mt-2 flex items-end gap-2"><Field label="Received by (signs)" className="flex-1"><input aria-label="Received by" className={inputCls} value={rby} onChange={(e) => setRby(e.target.value)} /></Field><Btn onClick={doReturn} disabled={!rby || Object.values(ret).some((v) => Number(v.r || 0) > 0 && !v.why) || (!Object.values(ret).some((v) => Number(v.p || 0) + Number(v.r || 0) > 0) && !(rlot.lotId && Number(rlot.qty) > 0))}>Receive back</Btn></div>
        </Card>
      </div>}

      <h2 className="mb-1 mt-5 text-sm font-semibold">Notes</h2>
      <Table head={["Note", "When", "Signed", "Units", ""]} empty="No notes yet.">{o.movements.map((m: any) => <tr key={m.id} className="border-t border-gray-100" data-testid="cmt-note"><td className="p-2 font-medium">{m.docNo}</td><td className="p-2 text-xs">{m.at}</td><td className="p-2">{m.signedBy}</td><td className="p-2 tabular-nums">{m.lines.reduce((a: number, l: any) => a + (m.kind === "issue" ? l.qty : l.perfects + l.rejects), 0)}</td><td className="p-2 text-xs"><button className="text-primary underline" onClick={() => note(m.id)}>Print</button></td></tr>)}</Table>
      <h2 className="mb-1 mt-5 text-sm font-semibold">Bills against this operation</h2>
      <Table head={["Bill", "Their invoice", "Date", "Total", "Status"]} empty="None yet. Capture the contractor's invoice under Bills in.">{o.invoices.map((i: any) => <tr key={i.id} className="border-t border-gray-100"><td className="p-2 font-medium"><Link href={"/invoices/" + i.id} className="text-primary underline">{i.invNo}</Link></td><td className="p-2 text-xs">{i.reference}</td><td className="p-2 text-xs">{fmtDate(i.date)}</td><td className="p-2 tabular-nums">{fmtMoney(i.total)}</td><td className="p-2"><Badge value={i.status} /></td></tr>)}</Table>
    </div>
  );
}
