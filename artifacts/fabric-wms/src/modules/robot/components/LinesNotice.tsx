import { useEffect, useState } from "react";
import { Link } from "wouter";
import { emptyRef, fetchRef } from "@/lib/ref";

// For administrators only. The Production Robot kept its own list of lines (three by default) until Settings was made the only list
// (Settings, Production robot or Lines: "Make Settings the only list"). While that has not been done, a line added in Settings does not appear on the
// board, on the tablets or in Start your lines. This says so, with the numbers, and where to press the button. It disappears once it is done.
export function LinesNotice({ robotLines }: { robotLines: number }) {
  const [state, setState] = useState<{ unified: boolean; settingsLines: number } | null>(null);
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const r = await fetch("/api/ref/unify", { credentials: "include" });
        if (!r.ok) return; // not an administrator, or not available: say nothing
        const j = await r.json();
        const ref = await fetchRef().catch(() => emptyRef());
        if (live) setState({ unified: !!j.unified, settingsLines: ref.lines.filter((l) => l.active !== false).length });
      } catch { /* nothing to show */ }
    })();
    return () => { live = false; };
  }, []);
  if (!state || state.unified) return null;
  return (
    <div className="mb-3 rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" data-testid="lines-notice">
      <div className="font-semibold">The lines here are not connected to Settings yet</div>
      <div className="mt-1">
        This board shows {robotLines} {robotLines === 1 ? "line" : "lines"}, but Settings lists {state.settingsLines}. The Production Robot still keeps its own list of lines, so a line added in Settings does not show here, on the line tablets or in Start your lines.
        One press in Settings joins them (a backup is saved first and it can be undone):{" "}
        <Link href="~/settings#lines" className="underline">open Settings, Lines</Link>.
      </div>
    </div>
  );
}
