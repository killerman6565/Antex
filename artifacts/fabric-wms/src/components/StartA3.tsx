import { useState } from "react";
import { useLocation } from "wouter";
import { rootApi, send } from "@/lib/erpApi";

// "Start an A3" from the data: on a Pareto bar, a repeat breakdown, a late reason or a defect. The A3 opens with the numbers in it, and the improvement register keeps the measure, so it later shows whether the number moved.
export function StartA3({ title, source, sourceRef, current, metric, baseline, unit, className = "" }: { title: string; source: string; sourceRef: string; current: string; metric?: string; baseline?: number | null; unit?: string; className?: string }) {
  const [, nav] = useLocation();
  const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const go = async () => {
    setBusy(true); setErr("");
    try { const r = await rootApi("/improve/from-data", send("POST", { title, source, sourceRef, current, problem: title + ". " + current, metric, baseline, unit, by: "" })); window.location.assign((import.meta.env.BASE_URL.replace(/\/$/, "") || "") + "/robot/a3/" + r.a3Id); } catch (e: any) { setErr(e.message || "Could not start the A3"); setBusy(false); }
    void nav;
  };
  return <><button type="button" onClick={go} disabled={busy} data-testid="start-a3" className={"rounded border border-gray-300 bg-white px-2 py-0.5 text-xs hover:bg-gray-50 disabled:opacity-50 " + className}>{busy ? "Starting..." : "Start an A3"}</button>{err && <span className="ml-1 text-xs text-red-700">{err}</span>}</>;
}
