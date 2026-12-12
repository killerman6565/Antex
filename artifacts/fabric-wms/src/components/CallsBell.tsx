import { useEffect, useState } from "react";
import { Link } from "wouter";
import { Bell } from "lucide-react";
import { visibleInterval } from "@/lib/visibleInterval";

// The count of open calls in the top bar. Red when some have not been answered in time. Refreshes every 30 seconds while the tab is shown.
export function useCallsCount() {
  const [c, setC] = useState<{ open: number; escalated: number } | null>(null);
  useEffect(() => {
    let live = true;
    const load = () => fetch("/api/calls/count").then((r) => (r.ok ? r.json() : null)).then((j) => { if (live && j) setC({ open: j.open, escalated: j.escalated }); }).catch(() => undefined);
    load();
    const t = visibleInterval(load, 30000);
    return () => { live = false; window.clearInterval(t); };
  }, []);
  return c;
}
export function CallsBell() {
  const c = useCallsCount();
  if (!c) return null;
  return (
    <Link href="~/calls" aria-label={c.open + " open calls"} title={c.open + " open calls" + (c.escalated ? ", " + c.escalated + " not answered in time" : "")} data-testid="calls-bell" className="relative inline-flex items-center rounded-md p-1.5 text-white/90 hover:bg-white/10 hover:text-white">
      <Bell size={18} />
      {c.open > 0 && <span className={"absolute -right-0.5 -top-0.5 min-w-[16px] rounded-full px-1 text-center text-[11px] font-semibold leading-4 " + (c.escalated ? "bg-red-600 text-white" : "bg-amber-400 text-black")}>{c.open}</span>}
    </Link>
  );
}
