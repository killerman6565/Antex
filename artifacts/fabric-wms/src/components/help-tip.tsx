import { useRef, useState, type ReactNode } from "react";
import { Info } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

// The one way to explain a field, a column or a term (UI rules 16 and 25). Press or tap it to open the words and press again, press elsewhere or Escape to close; a mouse can also just rest on it
// for a moment. Nothing depends on hover, so a tablet gets the same words. Used by HelpTip (a small "i"), Tip (dotted text, field-tip.tsx) and the headings of Field and Table (erp.tsx).
export function TipPopover({ text, label, className = "", children }: { text: string; label?: string; className?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const pinned = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  const stop = () => { window.clearTimeout(timer.current); };
  return (
    <Popover open={open} onOpenChange={(o) => { pinned.current = o; setOpen(o); }}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={label}
          className={"tap-small " + className}
          onClick={(e) => { e.preventDefault(); e.stopPropagation(); stop(); pinned.current = !(open && pinned.current); setOpen(pinned.current); }}
          onPointerEnter={(e) => { if (e.pointerType === "mouse") { stop(); timer.current = window.setTimeout(() => setOpen(true), 250); } }}
          onPointerLeave={(e) => { if (e.pointerType === "mouse") { stop(); if (!pinned.current) setOpen(false); } }}
        >
          {children}
        </button>
      </PopoverTrigger>
      <PopoverContent side="top" className="w-64 p-2 text-xs font-normal normal-case leading-snug" onOpenAutoFocus={(e) => e.preventDefault()}>{text}</PopoverContent>
    </Popover>
  );
}

// A small "i" beside a field name. The button is 24 px, with a hit area that grows to 48 px on a touch screen.
export function HelpTip({ text, className = "" }: { text: string; className?: string }) {
  return (
    <span className={"inline-flex align-middle " + className}>
      <TipPopover
        text={text}
        label={"Help: " + text}
        className="relative -my-1 ml-1 inline-flex h-6 w-6 items-center justify-center rounded-full text-muted-foreground hover:text-foreground after:absolute after:-inset-1.5 after:content-[''] pointer-coarse:after:-inset-3"
      >
        <Info className="h-4 w-4" aria-hidden="true" />
      </TipPopover>
    </span>
  );
}
