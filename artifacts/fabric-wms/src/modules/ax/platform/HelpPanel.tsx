import { useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { GLOSSARY, helpFor } from "./helpText";

/** The Help button and its side panel. Full width on a phone. Steps for the page you are on, then the glossary. */
export function HelpButton({ className = "" }: { className?: string }) {
  const [open, setOpen] = useState(false); const [loc] = useLocation(); const [find, setFind] = useState("");
  const close = useRef<HTMLButtonElement>(null); const opener = useRef<HTMLButtonElement>(null);
  const h = helpFor(loc);
  useEffect(() => {
    if (!open) return;
    close.current?.focus();
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", esc); return () => document.removeEventListener("keydown", esc);
  }, [open]);
  useEffect(() => { setOpen(false); }, [loc]);
  const shut = () => { setOpen(false); opener.current?.focus(); };
  const words = GLOSSARY.filter((g) => !find || (g.term + " " + g.meaning).toLowerCase().includes(find.toLowerCase()));
  return (
    <>
      <button ref={opener} type="button" onClick={() => setOpen(true)} aria-label="Help" aria-haspopup="dialog" className={"inline-flex min-h-[44px] pointer-coarse:min-h-12 items-center gap-1 rounded-md border border-gray-300 bg-white px-3 text-sm font-medium text-gray-700 hover:bg-gray-100 " + className}>
        <span aria-hidden className="font-semibold">?</span><span className="hidden sm:inline md:hidden xl:inline"> Help</span>
      </button>
      {open && (
        <div className="fixed inset-0 z-[70] flex justify-end bg-black/30 print:hidden" onMouseDown={shut}>
          <aside role="dialog" aria-modal="true" aria-label="Help" onMouseDown={(e) => e.stopPropagation()} className="flex h-full w-full flex-col overflow-y-auto bg-white p-4 shadow-xl sm:w-[26rem]">
            <div className="flex items-start justify-between gap-2"><h2 className="text-xl font-display font-semibold">Help: {h.title}</h2><button ref={close} type="button" onClick={shut} className="min-h-[44px] pointer-coarse:min-h-12 rounded-md border border-gray-300 px-3 text-sm">Close</button></div>
            <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm">{h.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
            {h.tip && <p className="mt-3 rounded-md bg-green-50 p-2 text-sm text-green-900"><strong>Tip: </strong>{h.tip}</p>}
            <p className="mt-3 text-xs text-gray-600">To find an order, product, machine or person, press Ctrl and K, or use the Find button at the top.</p>
            <h3 className="mt-5 text-sm font-semibold">Words used here</h3>
            <label className="sr-only" htmlFor="gloss-find">Search the word list</label>
            <input id="gloss-find" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Search words" className="mt-1 w-full rounded border border-gray-300 min-h-[44px] pointer-coarse:min-h-12 px-2 py-2 text-sm" />
            <dl className="mt-2 space-y-2 text-sm">{words.map((g) => <div key={g.term}><dt className="font-medium">{g.term}</dt><dd className="text-gray-700">{g.meaning}</dd></div>)}{words.length === 0 && <p className="text-gray-500">No word matches.</p>}</dl>
          </aside>
        </div>
      )}
    </>
  );
}
