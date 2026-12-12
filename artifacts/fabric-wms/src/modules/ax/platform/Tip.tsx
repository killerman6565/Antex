import { useEffect, useId, useRef, useState } from "react";

/** A small "i" next to a field. Tap it (or press Enter) to read the tip; Escape or tapping away closes it. Usage: <label>Tare <Tip text="The weight of the empty spool." /></label> */
export function Tip({ text, label = "More about this field" }: { text: string; label?: string }) {
  const [open, setOpen] = useState(false); const id = useId(); const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", away); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", esc); };
  }, [open]);
  return (
    <span ref={box} className="relative ml-1 inline-block align-middle">
      <button type="button" aria-label={label} aria-expanded={open} aria-describedby={open ? id : undefined} onClick={() => setOpen((o) => !o)}
        className="inline-flex h-6 w-6 min-h-0 min-w-0 items-center justify-center rounded-full p-0 border border-gray-400 text-xs font-semibold italic leading-none text-gray-600 hover:bg-gray-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">i</button>
      {open && <span id={id} role="note" className="absolute left-0 top-6 z-40 w-56 rounded-md border border-gray-300 bg-white p-2 text-xs font-normal normal-case not-italic text-gray-800 shadow-lg">{text}</span>}
    </span>
  );
}
