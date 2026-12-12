import { useEffect, useState } from "react";
import { Link } from "wouter";
import { api } from "../lib/api";

// What came off a line on a day, from the bundle scans (BMA demo). It shows nothing when no bundle run tied to the line was scanned off that
// day. On End of shift it can fill the units checked and the rejects; on the hourly scores page it is a cross-check against what was typed.
// The server reads the day in South African time, the same as the scores.

type Day = { bundles: number; perfects: number; rejects: number; units: number; byHour: Record<string, number>; runs: string[] };

export default function BundleScans(props: { lineId: string; date: string; onUse?: (d: { checked: number; rejected: number }) => void; typedTotal?: number }) {
  const [d, setD] = useState<Day | null>(null);
  useEffect(() => {
    let live = true;
    setD(null);
    if (!props.lineId) return;
    api<Day>("/bundles/day?line=" + encodeURIComponent(props.lineId) + "&day=" + props.date)
      .then((x) => live && setD(x))
      .catch(() => undefined);
    return () => { live = false; };
  }, [props.lineId, props.date]);

  if (!d || d.bundles === 0) return null;
  const hours = Object.keys(d.byHour).map(Number).sort((a, b) => a - b);
  const off = props.typedTotal !== undefined && props.typedTotal > 0 && Math.abs(props.typedTotal - d.perfects) > Math.max(10, d.perfects * 0.1);
  return (
    <div className="mb-3 rounded border border-green-200 bg-green-50 p-2 text-xs text-green-900">
      <div>
        Bundle scans for this line: <b>{d.bundles}</b> {d.bundles === 1 ? "bundle" : "bundles"} off the line ({d.runs.map((r, i) => <span key={r}>{i ? ", " : ""}<Link href={"/bundles/" + r.slice(1)} className="underline">{r}</Link></span>)}), <b>{d.perfects.toLocaleString("en-ZA")}</b> good and <b>{d.rejects.toLocaleString("en-ZA")}</b> rejects.
        {props.onUse && <button type="button" className="ml-2 rounded border border-green-700 px-2 py-0.5 text-green-900 hover:bg-green-100" onClick={() => props.onUse!({ checked: d.units, rejected: d.rejects })}>Use these counts</button>}
      </div>
      {hours.length > 0 && <div className="mt-1 text-green-800">Good units by hour off the line: {hours.map((h) => String(h).padStart(2, "0") + "h " + d.byHour[String(h)]).join(", ")}</div>}
      {off && <div className="mt-1 text-amber-800">The hourly scores add up to {props.typedTotal!.toLocaleString("en-ZA")}, the scans to {d.perfects.toLocaleString("en-ZA")} good units. They need not match (bundles come off after the work is done), but a big gap is worth asking about.</div>}
    </div>
  );
}