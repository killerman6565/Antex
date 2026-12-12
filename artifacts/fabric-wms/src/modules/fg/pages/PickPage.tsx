import { useRef, useState } from "react";
import { Link } from "wouter";
import { fgApi, send } from "@/lib/erpApi";
import { PageHead, Notice, Table, Btn, Card, Field, Badge, inputCls, useLoad } from "@/components/erp";
import { printPickList, printCartonLabel } from "@/lib/fgForms";

// One pick, in two steps. Pick: confirm what came out of each bin. Pack: scan each SKU's barcode into an open carton (the screen refuses a SKU that is not on the
// pick or more than was picked), close the carton with its weight and print the label. Closed cartons go on a shipment.
export default function PickPage({ id }: { id: string }) {
  const pk = useLoad(() => fgApi<any>("/picks/" + id), [id]);
  const [qty, setQty] = useState<Record<string, string>>({}); const [err, setErr] = useState(""); const [ok, setOk] = useState("");
  const [cart, setCart] = useState<number | null>(null); const [scan, setScan] = useState(""); const [n, setN] = useState("1"); const [kg, setKg] = useState("");
  const [log, setLog] = useState<string[]>([]); const inp = useRef<HTMLInputElement>(null);
  const p = pk.data;
  const run = async (fn: () => Promise<any>, msg?: string) => { setErr(""); setOk(""); try { const r = await fn(); if (msg) setOk(msg); pk.reload(); return r; } catch (e: any) { setErr(e.message); } };
  const pickAll = () => run(() => fgApi("/picks/" + id + "/pick", send("POST", { all: true })), "Everything picked.");
  const pickSome = () => run(() => fgApi("/picks/" + id + "/pick", send("POST", { lines: p.lines.map((l: any) => ({ lineId: l.id, qtyPicked: Number(qty[l.id] ?? l.qtyPicked) })) })), "Pick saved.");
  const newCarton = async () => { const c = await run(() => fgApi<any>("/picks/" + id + "/cartons", send("POST", {}))); if (c) { setCart(c.id); setLog([]); setTimeout(() => inp.current?.focus(), 50); } };
  const doScan = async () => {
    if (!cart || !scan) return;
    const code = scan; setScan("");
    const r = await run(() => fgApi<any>("/cartons/" + cart + "/scan", send("POST", { barcode: code, qty: Number(n || 1) })));
    if (r) setLog((x) => [r.skuCode + " +" + r.added + " (" + r.packedOnPick + " of " + r.picked + " packed)", ...x].slice(0, 8));
    inp.current?.focus();
  };
  const closeCarton = async (cid: number) => { const r = await run(() => fgApi("/cartons/" + cid + "/close", send("POST", { weightKg: kg ? Number(kg) : undefined })), "Carton closed."); if (r) { setCart(null); setKg(""); } };
  const label = async (cid: number) => { try { printCartonLabel(await fgApi<any>("/cartons/" + cid)); } catch (e: any) { setErr(e.message); } };
  if (!p) return <div className="p-6 text-sm">{pk.err || "Loading..."}</div>;
  const totalPick = p.lines.reduce((a: number, l: any) => a + l.qtyPick, 0), totalDone = p.lines.reduce((a: number, l: any) => a + l.qtyPicked, 0);
  const packedOf = (skuId: string) => (p.packed.find((x: any) => x.skuId === skuId) || { qty: 0 }).qty;
  const shipped = p.status === "shipped";
  return (
    <div className="p-4 md:p-6">
      <PageHead title={p.pickNo + " · " + p.customer} sub={"Sales order " + p.soNo + " · PO " + p.customerPo}>
        <Badge value={p.status} /><Btn kind="plain" onClick={() => printPickList(p)}>Print pick list</Btn><Link href="/picks" className="text-sm text-primary underline">All picks</Link>
      </PageHead>
      <Notice>{err || pk.err}</Notice><Notice kind="ok">{ok}</Notice>
      <h2 className="mb-1 text-sm font-semibold">1. Pick ({totalDone} of {totalPick})</h2>
      <Table head={["Bin", "SKU", "Colour", "Size", "To pick", "Picked", "Packed", "Shipped"]}>
        {p.lines.map((l: any) => (
          <tr key={l.id} className="border-t border-gray-100" data-testid="pick-line"><td className="p-2 font-medium">{l.location || <span className="text-amber-700">no stock</span>}</td><td className="p-2">{l.skuCode}</td><td className="p-2">{l.colour}</td><td className="p-2">{l.size}</td><td className="p-2 tabular-nums">{l.qtyPick}</td>
            <td className="p-2"><input aria-label={"Picked " + l.skuCode + " " + l.location} type="number" min={0} max={l.qtyPick} disabled={shipped} className={inputCls + " !w-20"} value={qty[l.id] ?? String(l.qtyPicked)} onChange={(e) => setQty({ ...qty, [l.id]: e.target.value })} /></td>
            <td className="p-2 tabular-nums">{packedOf(l.skuId)}</td><td className="p-2 tabular-nums">{l.qtyShipped}</td></tr>
        ))}
      </Table>
      {!shipped && <div className="mt-2 flex gap-2"><Btn onClick={pickAll}>Everything picked</Btn><Btn kind="plain" onClick={pickSome}>Save the counts</Btn></div>}
      {!shipped && totalDone > 0 && <>
        <h2 className="mb-1 mt-6 text-sm font-semibold">2. Pack</h2>
        <Card className="mb-3">
          {!cart ? <Btn onClick={newCarton}>Open a new carton</Btn> : <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <Field label="Scan the SKU barcode" className="md:col-span-2"><input ref={inp} aria-label="Scan barcode" className={inputCls} value={scan} onChange={(e) => setScan(e.target.value)} onKeyDown={(e) => e.key === "Enter" && doScan()} autoFocus /></Field>
              <Field label="Quantity"><input aria-label="Scan quantity" type="number" min={1} className={inputCls} value={n} onChange={(e) => setN(e.target.value)} /></Field>
              <div className="flex items-end"><Btn onClick={doScan} disabled={!scan}>Add to carton</Btn></div>
            </div>
            <ul className="text-xs text-gray-600" data-testid="scan-log">{log.map((l, i) => <li key={i}>{l}</li>)}</ul>
            <div className="flex items-end gap-3"><Field label="Weight (kg)"><input aria-label="Carton weight" type="number" min={0} className={inputCls + " !w-28"} value={kg} onChange={(e) => setKg(e.target.value)} /></Field><Btn onClick={() => closeCarton(cart)}>Close the carton</Btn></div>
          </div>}
        </Card>
      </>}
      <h2 className="mb-1 mt-4 text-sm font-semibold">Cartons ({p.cartons.length})</h2>
      <Table head={["Carton", "Barcode", "Units", "Weight", "Closed", "On shipment", ""]} empty="No cartons yet.">
        {p.cartons.map((c: any) => <tr key={c.id} className="border-t border-gray-100" data-testid="carton-row"><td className="p-2 font-medium">{c.cartonNo}</td><td className="p-2 text-xs">{c.barcode}</td><td className="p-2 tabular-nums">{c.units}</td><td className="p-2">{c.weightKg ?? ""}</td><td className="p-2">{c.closed ? "Yes" : <button className="text-primary underline" onClick={() => setCart(c.id)}>Open, keep packing</button>}</td><td className="p-2 text-xs">{c.shipmentId ? <Link href={"/shipments/" + c.shipmentId} className="text-primary underline">View</Link> : ""}</td><td className="p-2 text-xs"><button className="text-primary underline" onClick={() => label(c.id)}>Print label</button></td></tr>)}
      </Table>
    </div>
  );
}
