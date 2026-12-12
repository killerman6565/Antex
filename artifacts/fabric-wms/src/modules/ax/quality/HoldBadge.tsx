import { useEffect, useState } from "react";
import { holdState, type HoldKind } from "./api";

/** A red banner when something is on quality hold. Give `reason` if you already know it, or `kind` and `id` (the database id) and it asks. Shows nothing when not held. */
export function HoldBadge({ kind, id, reason }: { kind?: HoldKind; id?: number | null; reason?: string | null }) {
  const [r, setR] = useState(reason || "");
  useEffect(() => {
    if (reason !== undefined || !kind || !id) { setR(reason || ""); return; }
    let live = true; holdState(kind, id).then((s) => { if (live) setR(s.held ? s.reason : ""); }).catch(() => undefined);
    return () => { live = false; };
  }, [kind, id, reason]);
  if (!r) return null;
  return <div role="alert" className="flex items-start gap-2 rounded border-2 border-red-600 bg-red-50 px-3 py-2 text-sm font-semibold text-red-900"><span aria-hidden>■</span><span>On quality hold: {r}. It cannot be dispatched, issued or started until a supervisor releases it.</span></div>;
}
export default HoldBadge;
