import { useEffect, useRef, useState } from "react";
import { axApi, send, ago } from "../shared";

// The bell in the top bar: how many calls for help are open, red when one has gone unanswered past the limit. Click for the list, answer or close from there.
// Polls /calls/open every 20 seconds. No props: the platform shell just mounts <CallsBell />.
export type OpenCall = { id: number; kind: string; label: string; machine: string; dept: string; note: string; raisedBy: string; raisedAt: string; ackBy: string; ackAt: string | null; waitingMin: number; level: number; with: string; escalated: boolean; state: "waiting" | "answered" | "closed" };
type Open = { count: number; waiting: number; red: number; calls: OpenCall[]; limits: { m1: number; m2: number } };

export function useOpenCalls(ms = 20_000) {
  const [data, setData] = useState<Open | null>(null); const [err, setErr] = useState(""); const [n, setN] = useState(0);
  useEffect(() => {
    let live = true, t: number | undefined;
    const run = async () => { try { const d = await axApi<Open>("/calls/open"); if (live) { setData(d); setErr(""); } } catch (e: any) { if (live) setErr(e.message || "No connection."); } if (live) t = window.setTimeout(() => { if (document.hidden) t = window.setTimeout(run, ms); else void run(); }, ms); };
    void run(); return () => { live = false; window.clearTimeout(t); };
  }, [ms, n]);
  return { data, err, reload: () => setN((x) => x + 1) };
}

export default function CallsBell() {
  const { data, err, reload } = useOpenCalls(); const [open, setOpen] = useState(false); const [closing, setClosing] = useState<number | null>(null); const [note, setNote] = useState(""); const [busy, setBusy] = useState(false); const [msg, setMsg] = useState("");
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away); document.addEventListener("keydown", esc); return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]);
  const act = async (id: number, what: "ack" | "close") => {
    setBusy(true); setMsg("");
    try { await axApi("/calls/" + id + "/" + what, send("POST", what === "close" ? { note } : {})); setClosing(null); setNote(""); reload(); } catch (e: any) { setMsg(e.message || "No connection."); reload(); } finally { setBusy(false); }
  };
  const n = data ? data.count : 0, red = data ? data.red : 0;
  return (
    <div className="relative print:hidden" ref={box}>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="true" aria-label={"Calls for help: " + n + " open" + (red ? ", " + red + " overdue" : "")}
        className={"relative inline-flex min-h-[44px] pointer-coarse:min-h-12 items-center gap-1 rounded-md border px-2.5 py-1.5 text-sm font-medium " + (red ? "border-red-600 bg-red-600 text-white" : n ? "border-amber-500 bg-amber-100 text-amber-900" : "border-gray-300 bg-white text-gray-700 hover:bg-gray-100")}>
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" /><path d="M13.7 21a2 2 0 0 1-3.4 0" /></svg>
        <span>Calls</span>{n > 0 && <span className="rounded-full bg-white/90 px-1.5 text-xs font-bold text-gray-900">{n}</span>}
      </button>
      {open && (
        <div role="dialog" aria-label="Calls for help" className="absolute right-0 z-50 mt-1 w-[min(92vw,26rem)] rounded-lg border border-gray-300 bg-white p-2 shadow-lg">
          {err && !data && <div className="p-2 text-sm text-amber-800">Could not load the calls. Trying again.</div>}
          {data && n === 0 && <div className="p-3 text-sm text-gray-600">No open calls.</div>}
          {msg && <div role="alert" className="mb-1 rounded bg-red-50 p-2 text-sm text-red-800">{msg}</div>}
          <ul className="max-h-[60vh] space-y-2 overflow-y-auto">
            {(data?.calls || []).map((c) => (
              <li key={c.id} className={"rounded border-l-4 p-2 text-sm " + (c.state === "answered" ? "border-green-600 bg-green-50" : c.level > 1 ? "border-red-600 bg-red-50" : "border-amber-500 bg-amber-50")}>
                <div className="flex items-start justify-between gap-2"><div className="font-semibold">{c.label}{c.machine ? " · " + c.machine : ""}</div><div className="whitespace-nowrap text-xs text-gray-600">{ago(c.raisedAt)}</div></div>
                {c.note && <div className="text-gray-800">{c.note}</div>}
                <div className="text-xs text-gray-700">{c.state === "answered" ? "Answered by " + c.ackBy : (c.level > 1 ? "▲ Not answered: now with " : "Waiting for ") + c.with}{c.raisedBy ? " · called by " + c.raisedBy : ""}</div>
                {closing === c.id ? (
                  <div className="mt-2 flex flex-wrap items-center gap-2"><label className="sr-only" htmlFor={"cn" + c.id}>Note on closing</label><input id={"cn" + c.id} autoFocus className="min-w-0 flex-1 rounded border border-gray-300 px-2 py-1" placeholder="What was done" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
                    <button type="button" disabled={busy} onClick={() => void act(c.id, "close")} className="rounded bg-primary px-3 py-1.5 font-medium text-primary-foreground disabled:opacity-50">Close call</button><button type="button" onClick={() => setClosing(null)} className="rounded border border-gray-300 px-3 py-1.5">Cancel</button></div>
                ) : (
                  <div className="mt-2 flex gap-2">{c.state === "waiting" && <button type="button" disabled={busy} onClick={() => void act(c.id, "ack")} className="rounded border border-primary px-3 py-1.5 font-medium text-primary disabled:opacity-50">Answer</button>}
                    <button type="button" disabled={busy} onClick={() => { setClosing(c.id); setNote(""); }} className="rounded border border-gray-300 px-3 py-1.5 font-medium">Close</button></div>
                )}
              </li>
            ))}
          </ul>
          {data && <div className="mt-1 px-1 text-xs text-gray-500">A call nobody answers turns red after {data.limits.m1} min and goes to the next person up.</div>}
        </div>
      )}
    </div>
  );
}
