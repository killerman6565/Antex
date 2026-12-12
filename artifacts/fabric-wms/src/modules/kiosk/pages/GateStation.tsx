import { useEffect, useState } from "react";
import { fgApi, send } from "@/lib/erpApi";

// The gate: the shipments waiting to go. The person releasing the goods signs on the tablet; a job held by a failed AQL audit is refused with the reason.
const btn = "min-h-[52px] rounded-lg px-5 text-lg font-semibold active:opacity-80";
export default function GateStation({ who }: { who: string }) {
  const [rows, setRows] = useState<any[]>([]); const [sign, setSign] = useState<Record<number, string>>({}); const [msg, setMsg] = useState(""); const [err, setErr] = useState("");
  const load = () => fgApi<any[]>("/shipments").then((l) => setRows(l.filter((s) => s.status === "planned"))).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []);
  const ship = async (s: any) => { setErr(""); setMsg(""); const name = sign[s.id] || who; try { await fgApi("/shipments/" + s.id + "/ship", send("POST", { signedBy: name, signature: name })); setMsg(s.shipNo + " has gone."); await load(); } catch (e: any) { setErr(s.shipNo + ": " + e.message); } };
  return (
    <div className="space-y-3">
      {msg && <div className="rounded border border-green-300 bg-green-50 p-3 text-lg text-green-800" data-testid="kiosk-ok">{msg}</div>}
      {err && <div className="rounded border border-red-300 bg-red-50 p-3 text-lg text-red-800" data-testid="kiosk-error">{err}</div>}
      {rows.map((s) => (
        <div key={s.id} className="rounded-lg border border-gray-200 bg-white p-4" data-testid="gate-shipment">
          <div className="text-xl font-semibold">{s.shipNo} · {s.customerName}</div>
          <div className="mb-2 text-sm text-gray-600">{s.cartons} cartons, {s.units} units · {s.carrier} {s.vehicleReg}</div>
          <div className="flex flex-wrap items-center gap-3"><input aria-label={"Signature " + s.shipNo} className="h-12 w-64 rounded border-2 border-gray-300 px-3 text-lg" placeholder="Type your name to sign" value={sign[s.id] ?? who} onChange={(e) => setSign({ ...sign, [s.id]: e.target.value })} /><button className={btn + " bg-primary text-primary-foreground disabled:opacity-40"} disabled={!(sign[s.id] ?? who)} onClick={() => ship(s)}>Sign and release</button></div>
        </div>))}
      {rows.length === 0 && <p className="text-gray-500">Nothing is waiting at the gate.</p>}
    </div>
  );
}
