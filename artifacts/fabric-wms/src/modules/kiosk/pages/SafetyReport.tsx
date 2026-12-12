import { useState } from "react";
import { Link } from "wouter";
import { KioskShell } from "@/modules/kiosk/KioskModule";
import { queueingFetch } from "@/lib/offlineQueue";

const AREAS = ["Sewing hall", "Cutting room", "Finishing", "Packing", "Stores", "Despatch", "Outside"];
// Report a safety problem from any tablet: big buttons, three taps and a few words. A supervisor investigates it later.
export default function SafetyReport() {
  const [kind, setKind] = useState("near_miss"); const [area, setArea] = useState(""); const [text, setText] = useState(""); const [msg, setMsg] = useState(""); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true); setErr(""); setMsg("");
    try {
      const r = await queueingFetch("/api/safety/incidents", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, severity: kind === "incident" ? "first_aid" : "none", area, description: text, by: "Station tablet" }) });
      const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || "Could not send the report");
      setMsg(j.queued ? "Thank you. There is no signal, so the report is saved on this tablet and will be sent when the signal returns." : "Thank you. " + j.number + " has been sent to your supervisor."); setText(""); setArea("");
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  const big = "min-h-[56px] rounded-lg border-2 px-4 text-lg font-medium ";
  return (
    <KioskShell title="Report a safety problem">
      <div className="mb-3"><Link href="/" className="text-sm underline">Back</Link></div>
      {msg && <p className="mb-3 rounded bg-green-50 p-3 text-green-900" role="status" data-testid="safety-thanks">{msg}</p>}{err && <p className="mb-3 rounded bg-red-50 p-3 text-red-800" role="alert">{err}</p>}
      <div className="mb-4 grid grid-cols-2 gap-3"><button className={big + (kind === "near_miss" ? "border-primary bg-primary text-primary-foreground" : "border-gray-300 bg-white")} onClick={() => setKind("near_miss")} data-testid="kiosk-near">Nearly happened</button><button className={big + (kind === "incident" ? "border-red-600 bg-red-600 text-white" : "border-gray-300 bg-white")} onClick={() => setKind("incident")} data-testid="kiosk-hurt">Someone was hurt</button></div>
      <div className="mb-4 flex flex-wrap gap-2">{AREAS.map((a) => <button key={a} onClick={() => setArea(a)} className={"min-h-[48px] rounded-full border px-4 text-base " + (area === a ? "border-primary bg-primary text-primary-foreground" : "border-gray-300 bg-white")}>{a}</button>)}</div>
      <textarea className="mb-4 w-full rounded border border-gray-300 p-3 text-lg" rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder="What happened? A few words are enough." aria-label="What happened" data-testid="kiosk-safety-text" />
      <button disabled={busy || !text.trim()} onClick={send} className={big + "w-full border-primary bg-primary text-primary-foreground disabled:opacity-50"} data-testid="kiosk-safety-send">Send</button>
    </KioskShell>
  );
}
