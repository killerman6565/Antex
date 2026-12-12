import { useEffect, useState } from "react";
import { cuttingApi, send } from "@/lib/erpApi";

// The cutting table: the cut sheets waiting, with Start and Finish buttons. Starting needs the cutter's name; finishing ticks the job's cutting step.
const btn = "min-h-[52px] rounded-lg px-5 text-lg font-semibold active:opacity-80";
export default function CuttingStation({ who }: { who: string }) {
  const [rows, setRows] = useState<any[]>([]); const [scan, setScan] = useState(""); const [msg, setMsg] = useState(""); const [err, setErr] = useState("");
  const load = () => cuttingApi<any[]>("/sheets").then((l) => setRows(l.filter((x) => ["DRAFT", "ISSUED"].includes(x.status)))).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []);
  const run = async (id: number, what: "start" | "finish") => { setErr(""); setMsg(""); try { await cuttingApi("/sheets/" + id + "/" + what, send("POST", { cutter: who })); setMsg(what === "start" ? "Cutting started." : "Cutting finished."); await load(); } catch (e: any) { setErr(e.message); } };
  const shown = rows.filter((r) => !scan || String(r.jobNo).toLowerCase().includes(scan.toLowerCase()) || String(r.orderNo).toLowerCase().includes(scan.toLowerCase()));
  return (
    <div className="space-y-3">
      <input aria-label="Scan or type a cut sheet number" autoFocus className="h-14 w-full rounded-lg border-2 border-gray-300 px-3 text-xl" placeholder="Scan or type the cut sheet number (JC-...)" value={scan} onChange={(e) => setScan(e.target.value)} />
      {msg && <div className="rounded border border-green-300 bg-green-50 p-3 text-lg text-green-800" data-testid="kiosk-ok">{msg}</div>}
      {err && <div className="rounded border border-red-300 bg-red-50 p-3 text-lg text-red-800" data-testid="kiosk-error">{err}</div>}
      {shown.map((r) => (
        <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-gray-200 bg-white p-4" data-testid="cut-sheet">
          <div><div className="text-xl font-semibold">{r.jobNo}</div><div className="text-sm text-gray-600">{r.orderNo} · {r.customer} · {r.style} · {r.status === "DRAFT" ? "fabric not issued yet" : "fabric issued"}</div></div>
          <div className="flex gap-2"><button className={btn + " bg-primary text-primary-foreground disabled:opacity-40"} disabled={r.status !== "ISSUED" || !who} onClick={() => run(r.id, "start")}>Start cutting</button><button className={btn + " bg-gray-800 text-white disabled:opacity-40"} disabled={r.status !== "ISSUED"} onClick={() => run(r.id, "finish")}>Finished</button></div>
        </div>))}
      {shown.length === 0 && <p className="text-gray-500">No cut sheets waiting.</p>}
    </div>
  );
}
