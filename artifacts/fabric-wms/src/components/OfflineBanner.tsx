import { useEffect, useState } from "react";
import { pending, failed, subscribe, flush, clearFailed } from "@/lib/offlineQueue";

// Shows when entries are waiting on this tablet for the signal to return, and when one was refused after all. Nothing is shown when everything has been sent.
export function OfflineBanner() {
  const [, tick] = useState(0); const [online, setOnline] = useState(typeof navigator === "undefined" ? true : navigator.onLine);
  useEffect(() => { const u = subscribe(() => tick((n) => n + 1)); const on = () => setOnline(true), off = () => setOnline(false); window.addEventListener("online", on); window.addEventListener("offline", off); return () => { u(); window.removeEventListener("online", on); window.removeEventListener("offline", off); }; }, []);
  const n = pending(), f = failed();
  if (n === 0 && f === 0 && online) return null;
  return (
    <div role="status" className={"no-print flex flex-wrap items-center gap-2 px-4 py-2 text-sm " + (f > 0 ? "bg-red-100 text-red-900" : "bg-amber-100 text-amber-900")} data-testid="offline-banner">
      {!online && <b>No signal.</b>}
      {n > 0 && <span>{n} {n === 1 ? "entry is" : "entries are"} saved on this tablet and will be sent when the signal returns.</span>}
      {n > 0 && online && <button className="min-h-[48px] rounded border border-amber-700 px-4 font-medium" onClick={() => void flush()} data-testid="offline-send-now">Send now</button>}
      {f > 0 && <span>{f} {f === 1 ? "entry was" : "entries were"} refused by the server after waiting. <button className="min-h-[48px] px-3 underline" onClick={clearFailed}>Dismiss</button></span>}
      {!online && n === 0 && <span>You can keep working: scores and reasons are kept on the tablet.</span>}
    </div>
  );
}
