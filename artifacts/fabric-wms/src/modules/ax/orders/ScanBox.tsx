import { useRef, useState } from "react";
import { useLocation } from "wouter";
import { axApi } from "../shared";

// Scan to open: type or scan any code (unit or box label, job card, order, delivery note, raw material lot, machine) and the right page opens.
// The platform shell mounts this once in the header: <ScanBox />.
export default function ScanBox({ className = "" }: { className?: string }) {
  const [, go] = useLocation();
  const [v, setV] = useState(""); const [msg, setMsg] = useState(""); const [busy, setBusy] = useState(false); const ref = useRef<HTMLInputElement>(null);
  const run = async () => {
    let code = v.trim(); if (!code || busy) return;
    const qm = code.match(/[?&]machine=([^&#]+)/); if (qm) code = decodeURIComponent(qm[1]); setBusy(true); setMsg(""); // a machine QR label holds a /tablet?machine=CODE link
    try { const r = await axApi<{ to: string; title: string }>("/units/find/" + encodeURIComponent(code)); setV(""); go(r.to); setMsg(r.title); setTimeout(() => setMsg(""), 4000); }
    catch (e: any) { setMsg(e.message || "Not found"); }
    finally { setBusy(false); ref.current?.focus(); ref.current?.select(); }
  };
  return (
    <div className={"relative " + className}>
      <label className="sr-only" htmlFor="ax-scanbox">Scan or type a code to open it</label>
      <input id="ax-scanbox" ref={ref} value={v} readOnly={busy} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void run(); }} placeholder="Scan a label or code" autoComplete="off"
        className="w-44 rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm focus:border-primary focus:outline-none" />
      {msg ? <div role="status" className="absolute right-0 top-full z-40 mt-1 w-72 rounded border border-gray-300 bg-white p-2 text-xs shadow">{msg}</div> : null}
    </div>
  );
}
