import { useState } from "react";
import { Btn, Notice, inputCls, useLoad } from "@/components/erp";
import { rootApi, send } from "@/lib/erpApi";

type CallType = { key: string; label: string; forRole: string; source: string; active: boolean };
// One tap from the screen where the problem is seen. The type decides who it is for; the note says what is wrong. `lineId`, `orderId`, `machineId` are filled by the screen that knows them.
export function RaiseCall({ lineId = "", orderId, machineId = "", stationId = "", link = "", types, compact = false, onRaised }: { lineId?: string; orderId?: number | string | null; machineId?: string; stationId?: string; link?: string; types?: string[]; compact?: boolean; onRaised?: () => void }) {
  const t = useLoad<CallType[]>(() => rootApi("/calls/types"), []);
  const [open, setOpen] = useState(false);
  const [type, setType] = useState(""); const [note, setNote] = useState(""); const [err, setErr] = useState(""); const [msg, setMsg] = useState("");
  const list = (t.data || []).filter((x) => x.active && x.source === "person" && x.key !== "machine_down" && (!types || types.includes(x.key)));
  const go = async () => {
    setErr(""); setMsg("");
    try { await rootApi("/calls", send("POST", { type, lineId, orderId, machineId, stationId, note, link, by: "" })); setMsg("Raised. The right people can see it now."); setNote(""); setType(""); onRaised && onRaised(); setTimeout(() => { setOpen(false); setMsg(""); }, 1500); } catch (e: any) { setErr(e.message || "Could not raise the call"); }
  };
  if (!open) return <Btn kind="plain" onClick={() => setOpen(true)} data-testid="raise-call-open" className={compact ? "!px-2 !py-1 text-xs" : ""}>Raise a call</Btn>;
  return (
    <div className="rounded border border-amber-300 bg-amber-50 p-3" data-testid="raise-call">
      <div className="mb-2 flex items-center justify-between"><span className="text-sm font-medium">Raise a call</span><button className="text-xs underline" onClick={() => setOpen(false)}>Close</button></div>
      {err && <Notice>{err}</Notice>}{msg && <Notice kind="ok">{msg}</Notice>}
      <div className="mb-2 flex flex-wrap gap-1">
        {list.map((x) => <button key={x.key} onClick={() => setType(x.key)} data-testid={"call-type-" + x.key} className={"rounded-full border px-3 py-1.5 text-sm " + (type === x.key ? "border-primary bg-primary text-primary-foreground" : "border-gray-300 bg-white")}>{x.label}</button>)}
      </div>
      <input className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What is wrong? (a few words)" aria-label="What is wrong" data-testid="call-note" />
      <div className="mt-2"><Btn disabled={!type} onClick={go} data-testid="call-send">Send</Btn></div>
    </div>
  );
}
