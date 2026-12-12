import { useState } from "react";
import { Minus, Plus, ZoomIn } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { SCALE_MAX, SCALE_MIN, SCALE_STEP, getScale, setScale } from "@/lib/displaySize";

// Makes everything in the app larger or smaller on this computer or tablet, for screens that are zoomed in or out by the system. Kept on
// the device. Anyone can use it, so it sits in the top bar and not in Settings.
export function DisplaySize() {
  const [pct, setPct] = useState(getScale());
  const change = (to: number) => setPct(setScale(to));
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-xs font-medium text-white/90 transition-colors hover:bg-white/10 hover:text-white"
          aria-label="Screen size"
          title="Make everything larger or smaller"
        >
          <ZoomIn size={16} />
          <span className="hidden lg:inline">{pct}%</span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 text-sm">
        <div className="mb-2 font-semibold">Screen size</div>
        <p className="mb-3 text-xs text-muted-foreground">Makes everything in the app larger or smaller on this device only. Use it if the screen looks too big or too small.</p>
        <div className="flex items-center justify-between gap-2">
          <button type="button" className="rounded border p-2 hover:bg-muted disabled:opacity-40" disabled={pct <= SCALE_MIN} onClick={() => change(pct - SCALE_STEP)} aria-label="Smaller"><Minus size={16} /></button>
          <div className="text-lg font-semibold">{pct}%</div>
          <button type="button" className="rounded border p-2 hover:bg-muted disabled:opacity-40" disabled={pct >= SCALE_MAX} onClick={() => change(pct + SCALE_STEP)} aria-label="Larger"><Plus size={16} /></button>
        </div>
        <button type="button" className="mt-3 w-full rounded border px-2 py-1.5 text-xs hover:bg-muted disabled:opacity-40" disabled={pct === 100} onClick={() => change(100)}>Back to normal (100%)</button>
      </PopoverContent>
    </Popover>
  );
}
