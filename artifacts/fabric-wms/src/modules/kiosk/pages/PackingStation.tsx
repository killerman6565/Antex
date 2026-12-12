import { useEffect, useRef, useState } from "react";
import { fgApi, send } from "@/lib/erpApi";

// The packing station: pick the order being packed, open a carton, scan each garment's SKU barcode into it, close it with its weight. The screen refuses a SKU that is not on the
// pick or more than was picked.
const btn = "min-h-[52px] rounded-lg px-5 text-lg font-semibold active:opacity-80";
export default function PackingStation({ who }: { who: string }) {
  void who;
  const [picks, setPicks] = useState<any[]>([]); const [pickId, setPickId] = useState(""); const [pick, setPick] = useState<any>(null); const [cart, setCart] = useState<number | null>(null);
  const [scan, setScan] = useState(""); const [kg, setKg] = useState(""); const [log, setLog] = useState<string[]>([]); const [err, setErr] = useState(""); const [msg, setMsg] = useState(""); const inp = useRef<HTMLInputElement>(null);
  useEffect(() => { fgApi<any[]>("/picks").then((l) => setPicks(l.filter((p) => ["picked", "unpicked"].includes(p.status) || p.status === "packed"))).catch((e) => setErr(e.message)); }, []);
  const load = (id: string) => fgApi<any>("/picks/" + id).then(setPick).catch((e) => setErr(e.message));
  useEffect(() => { if (pickId) { load(pickId); setCart(null); setLog([]); } }, [pickId]);
  const run = async (fn: () => Promise<any>) => { setErr(""); setMsg(""); try { return await fn(); } catch (e: any) { setErr(e.message); } };
  const open = async () => { const c = await run(() => fgApi<any>("/picks/" + pickId + "/cartons", send("POST", {}))); if (c) { setCart(c.id); setLog([]); setTimeout(() => inp.current && inp.current.focus(), 50); await load(pickId); } };
  const doScan = async () => { const code = scan; setScan(""); if (!cart || !code) return; const r = await run(() => fgApi<any>("/cartons/" + cart + "/scan", send("POST", { barcode: code, qty: 1 }))); if (r) setLog((x) => [r.skuCode + " (" + r.packedOnPick + " of " + r.picked + " packed)", ...x].slice(0, 6)); if (inp.current) inp.current.focus(); };
  const close = async () => { const r = await run(() => fgApi("/cartons/" + cart + "/close", send("POST", { weightKg: kg ? Number(kg) : undefined }))); if (r) { setMsg("Carton closed."); setCart(null); setKg(""); await load(pickId); } };
  return (
    <div className="space-y-3">
      <select aria-label="Order being packed" className="h-14 w-full rounded-lg border-2 border-gray-300 px-3 text-lg" value={pickId} onChange={(e) => setPickId(e.target.value)}><option value="">Which order are you packing</option>{picks.map((p) => <option key={p.id} value={p.id}>{p.pickNo} · {p.soNo} · {p.customer}</option>)}</select>
      {msg && <div className="rounded border border-green-300 bg-green-50 p-3 text-lg text-green-800" data-testid="kiosk-ok">{msg}</div>}
      {err && <div className="rounded border border-red-300 bg-red-50 p-3 text-lg text-red-800" data-testid="kiosk-error">{err}</div>}
      {pick && <>
        <div className="rounded-lg border border-gray-200 bg-white p-3 text-lg" data-testid="pack-summary">Picked {pick.lines.reduce((a: number, l: any) => a + l.qtyPicked, 0)}, packed {pick.packed.reduce((a: number, x: any) => a + x.qty, 0)}, cartons {pick.cartons.length}</div>
        {!cart ? <button className={btn + " bg-primary text-primary-foreground"} onClick={open} data-testid="open-carton">Open a new carton</button> : <div className="space-y-3 rounded-lg border-2 border-primary bg-white p-4">
          <input ref={inp} aria-label="Scan the garment barcode" autoFocus className="h-14 w-full rounded-lg border-2 border-gray-300 px-3 text-xl" placeholder="Scan the garment" value={scan} onChange={(e) => setScan(e.target.value)} onKeyDown={(e) => e.key === "Enter" && doScan()} />
          <ul className="text-lg" data-testid="scan-log">{log.map((l, i) => <li key={i}>{l}</li>)}</ul>
          <div className="flex items-end gap-3"><label>Weight (kg)<input aria-label="Carton weight" inputMode="decimal" className="ml-2 h-12 w-28 rounded border-2 border-gray-300 text-center text-xl" value={kg} onChange={(e) => setKg(e.target.value)} /></label><button className={btn + " bg-gray-800 text-white"} onClick={close}>Close the carton</button></div></div>}
      </>}
    </div>
  );
}
