import { useEffect, useState } from "react";
import { tvApi } from "../lib/api";
import { visibleInterval } from "@/lib/visibleInterval";

// Open calls on the board and the TV: one chip per call that belongs to a line, with how long it has been waiting. Nothing shows when there are none.
type C = { lineId: string; label: string; ageMinutes: number; waiting: boolean };
export function CallsStrip({ tvKey, lines }: { tvKey?: string; lines: { id: string; name: string }[] }) {
  const [calls, setCalls] = useState<C[]>([]);
  useEffect(() => {
    let live = true;
    const load = () => (tvKey ? tvApi<{ calls: C[] }>("/calls", tvKey) : fetch("/api/calls/count").then((r) => (r.ok ? r.json() : { lines: [] })).then((j: any) => ({ calls: (j.lines || []).flatMap((l: any) => (l.calls || []).map((c: any) => ({ lineId: l.id, label: c.type, ageMinutes: c.ageMinutes, waiting: c.status === "raised" }))) })))
      .then((j) => { if (live) setCalls(j.calls || []); }).catch(() => undefined);
    load();
    const t = visibleInterval(load, 20000);
    return () => { live = false; window.clearInterval(t); };
  }, [tvKey]);
  if (!calls.length) return null;
  const name = (id: string) => (lines.find((l) => l.id === id) || { name: id }).name;
  return (
    <div className="mb-3 flex flex-wrap gap-2" data-testid="calls-strip">
      {calls.map((c, i) => <span key={i} className={"rounded-full px-3 py-1 text-sm font-medium " + (c.waiting && c.ageMinutes > 10 ? "bg-red-600 text-white" : "bg-amber-200 text-amber-950")}>{name(c.lineId)}: {c.label} ({c.ageMinutes} min{c.waiting ? ", not answered" : ""})</span>)}
    </div>
  );
}
