import { useState } from "react";
import { Info } from "lucide-react";

// A small "i" beside a field name. On a computer, hover shows the explanation; on a tablet, tap it to show or hide the text.
export function HelpTip({ text, className = "" }: { text: string; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <span className={"inline-flex flex-col align-middle " + className}>
      <button
        type="button"
        title={text}
        aria-label={"Help: " + text}
        aria-expanded={open}
        onClick={(e) => { e.preventDefault(); e.stopPropagation(); setOpen((o) => !o); }}
        className="ml-1 inline-flex h-4 w-4 items-center justify-center rounded-full text-muted-foreground hover:text-foreground"
      >
        <Info className="h-3.5 w-3.5" />
      </button>
      {open && <span className="mt-1 block max-w-xs rounded border bg-muted/40 p-2 text-[11px] font-normal leading-snug text-foreground">{text}</span>}
    </span>
  );
}
