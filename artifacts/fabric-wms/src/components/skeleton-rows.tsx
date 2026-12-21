import { Skeleton } from "@/components/ui/skeleton";

// Grey stand-ins for what is on its way (UI rule 49): the shape of the answer shows at once, so a wait of a second or two feels like the page filling in, not like an empty page.
// SkeletonRows goes inside a <tbody> (the shared Table does it when it is given loading). SkeletonBlock stands where a dashboard's tiles and chart will be.
export function SkeletonRows({ rows = 5, cols = 4 }: { rows?: number; cols?: number }) {
  return (
    <>
      {Array.from({ length: rows }, (_, r) => (
        <tr key={r} aria-hidden="true" data-testid="skeleton-row">
          {Array.from({ length: cols }, (_, c) => <td key={c} className="p-2"><Skeleton className={"h-4 " + (c === 0 ? "w-3/4" : c % 2 ? "w-1/2" : "w-2/3")} /></td>)}
        </tr>
      ))}
    </>
  );
}

export function SkeletonBlock({ tiles = 4, chart = true, chartHeight = 180 }: { tiles?: number; chart?: boolean; chartHeight?: number }) {
  return (
    <div role="status" data-testid="skeleton-block">
      <span className="sr-only">Loading</span>
      {tiles > 0 && <div className="grid gap-2" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))" }}>{Array.from({ length: tiles }, (_, i) => <Skeleton key={i} className="h-[68px] rounded" />)}</div>}
      {chart && <Skeleton className={(tiles > 0 ? "mt-3 " : "") + "w-full rounded"} style={{ height: chartHeight }} />}
    </div>
  );
}
