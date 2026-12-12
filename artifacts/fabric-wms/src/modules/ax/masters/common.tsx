import { useState } from "react";

// An estimate is marked "est." wherever it shows, until someone confirms it.
export const Est = ({ title }: { title?: string }) => <span className="ml-1 rounded bg-amber-100 px-1 py-0.5 text-[10px] font-semibold text-amber-800" title={title || "An estimate. Confirm it once it has been checked."}>est.</span>;

/** Runs a save: keeps the button disabled while it runs and keeps the server's message for a Notice. */
export function useSaver() {
  const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const run = async (fn: () => Promise<void>) => { setBusy(true); setErr(""); try { await fn(); } catch (e: any) { setErr(e.message || String(e)); } setBusy(false); };
  return { busy, err, run, setErr };
}
