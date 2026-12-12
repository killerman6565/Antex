import { useEffect, useState } from "react";
import { api } from "@/modules/robot/lib/api";
import { parseBundleScan } from "@/lib/bundlePrint";
import { qualityApi, send } from "@/lib/erpApi";

// The examining table: scan a bundle that has come off the line and say how many are perfect and how many rejected, and why. The reasons are the quality system's defect list.
const btn = "min-h-[52px] rounded-lg px-5 text-lg font-semibold active:opacity-80";
export default function ExaminingStation({ who }: { who: string }) {
  const [raw, setRaw] = useState(""); const [b, setB] = useState<any>(null); const [rej, setRej] = useState("0"); const [reason, setReason] = useState(""); const [sev, setSev] = useState("Minor");
  const [names, setNames] = useState<string[]>([]); const [msg, setMsg] = useState(""); const [err, setErr] = useState("");
  useEffect(() => { qualityApi<any>("/defect-names").then((d) => setNames(d.names || [])).catch(() => undefined); }, []);
  const scan = async () => {
    setErr(""); setMsg(""); setB(null); const p = parseBundleScan(raw); setRaw("");
    if (!p || !p.runId) { setErr("Scan the whole ticket."); return; }
    try { const run = await api<any>("/bundles/" + p.runId); const x = run.bundles.find((y: any) => y.no === p.no); if (!x) { setErr("Bundle " + String(p.no).padStart(3, "0") + " is not in that run."); return; } setB({ runId: p.runId, no: p.no, qty: x.qty, size: x.size, order: run.run.orderNo, done: !!x.offLine }); setRej(String(x.rejects || 0)); setReason(""); } catch (e: any) { setErr(e.message); }
  };
  const save = async () => {
    setErr(""); setMsg(""); const r = Number(rej || 0);
    try {
      await api("/bundles/" + b.runId + "/scan", { method: "POST", body: JSON.stringify({ no: b.no, event: "off", rejects: r, perfects: b.qty - r, examiner: who }) });
      if (r > 0) await qualityApi("/bundle-rejects", send("POST", { runId: b.runId, bundleNo: b.no, qty: r, reason, severity: sev, stage: "examining", operator: who }));
      setMsg("Bundle " + String(b.no).padStart(3, "0") + " examined: " + (b.qty - r) + " perfect, " + r + " rejected."); setB(null);
    } catch (e: any) { setErr(e.message); }
  };
  return (
    <div className="space-y-3">
      <input aria-label="Scan a bundle ticket" autoFocus className="h-14 w-full rounded-lg border-2 border-gray-300 px-3 text-xl" placeholder="Scan the bundle ticket" value={raw} onChange={(e) => setRaw(e.target.value)} onKeyDown={(e) => e.key === "Enter" && scan()} />
      {msg && <div className="rounded border border-green-300 bg-green-50 p-3 text-lg text-green-800" data-testid="kiosk-ok">{msg}</div>}
      {err && <div className="rounded border border-red-300 bg-red-50 p-3 text-lg text-red-800" data-testid="kiosk-error">{err}</div>}
      {b && <div className="rounded-lg border-2 border-primary bg-white p-4" data-testid="examine-panel">
        <div className="mb-3 text-xl">{b.order} · bundle {String(b.no).padStart(3, "0")} · size {b.size} · {b.qty} garments{b.done ? " (already examined, this replaces it)" : ""}</div>
        <div className="flex flex-wrap items-center gap-3"><label>Rejected<input aria-label="Rejected garments" inputMode="numeric" className="ml-2 h-14 w-28 rounded border-2 border-gray-300 text-center text-2xl" value={rej} onChange={(e) => setRej(e.target.value.replace(/[^0-9]/g, ""))} /></label>
          {Number(rej) > 0 && <><select aria-label="Reject reason" className="h-14 rounded border border-gray-300 px-2 text-lg" value={reason} onChange={(e) => setReason(e.target.value)}><option value="">Why</option>{names.map((n) => <option key={n}>{n}</option>)}</select>
            <select aria-label="Severity" className="h-14 rounded border border-gray-300 px-2 text-lg" value={sev} onChange={(e) => setSev(e.target.value)}>{["Minor", "Major", "Critical"].map((s) => <option key={s}>{s}</option>)}</select></>}
          <button className={btn + " bg-primary text-primary-foreground disabled:opacity-40"} disabled={Number(rej) > b.qty || (Number(rej) > 0 && !reason)} onClick={save}>Save</button></div></div>}
    </div>
  );
}
