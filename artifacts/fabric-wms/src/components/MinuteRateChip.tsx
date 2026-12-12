import { useEffect, useState } from "react";
import { Link } from "wouter";

// The factory minute rate, small, wherever a price or a load is looked at, with a way to its home. Read from the one endpoint every rand value uses.
export function MinuteRateChip({ className = "" }: { className?: string }) {
  const [r, setR] = useState<{ rate: number; measured: { rate: number | null } } | null>(null);
  useEffect(() => { let live = true; fetch("/api/costing/rate").then((x) => (x.ok ? x.json() : null)).then((j) => { if (live && j) setR(j); }).catch(() => undefined); return () => { live = false; }; }, []);
  if (!r || !(r.rate > 0)) return null;
  return <Link href="~/finance/minute-rate" className={"inline-flex items-center gap-1 rounded-full border border-gray-300 bg-white px-3 py-1 text-xs text-gray-700 hover:border-primary " + className} data-testid="minute-rate-chip" title="What a minute of the factory's time costs. Open the factory minute rate.">⏱ Factory minute <b className="tabular-nums">R {r.rate.toFixed(2)}</b>{r.measured && r.measured.rate !== null && <span className="text-gray-500">(measured R {r.measured.rate.toFixed(2)})</span>}</Link>;
}
