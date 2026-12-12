import { useEffect, useState } from "react";

// What past jobs of this style really used, from after-costing: metres of fabric and minutes of sewing per unit. Shown in the calculator beside the costed figures so the
// next proposal starts from what happened, not from what was hoped.
export function ActualHint({ style, customer }: { style: string; customer: string }) {
  const [d, setD] = useState<any>(null);
  useEffect(() => {
    if (!style || style.length < 3) { setD(null); return; }
    let live = true;
    const t = setTimeout(() => {
      fetch("/api/finance/aftercost/feedback?style=" + encodeURIComponent(style) + "&customer=" + encodeURIComponent(customer || ""))
        .then((r) => (r.ok ? r.json() : null)).then((j) => { if (live) setD(j); }).catch(() => undefined);
    }, 500);
    return () => { live = false; clearTimeout(t); };
  }, [style, customer]);
  if (!d || !d.jobs || d.jobs.length === 0) return null;
  return (
    <div className="mb-3 rounded border border-amber-300 bg-amber-50 p-2 text-sm" data-testid="actual-hint">
      <b>From {d.jobs.length} past job{d.jobs.length === 1 ? "" : "s"} of this style:</b>{" "}
      {d.avgMetresPerUnit !== null && <span>{d.avgMetresPerUnit} m of fabric a unit. </span>}
      {d.avgMinutesPerUnit !== null && <span>{d.avgMinutesPerUnit} minutes of sewing a unit (people at work, not standard minutes). </span>}
      <span className="text-xs text-gray-600">({d.jobs.map((j: any) => j.orderNo).join(", ")})</span>
    </div>
  );
}
