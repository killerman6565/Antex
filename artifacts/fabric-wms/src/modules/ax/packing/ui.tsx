import { useEffect, useRef, type ReactNode } from "react";

/** A dialog that takes focus, keeps Tab inside it and closes on Escape. */
export function Dialog({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>("input,select,button")?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); onClose(); return; }
      if (e.key !== "Tab" || !ref.current) return;
      const f = Array.from(ref.current.querySelectorAll<HTMLElement>("input,select,textarea,button:not([disabled])"));
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("keydown", key); prev?.focus(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-3">
      <div ref={ref} role="dialog" aria-modal="true" aria-label={title} className="max-h-full w-full max-w-lg overflow-auto rounded-lg bg-white p-4 shadow-xl">
        <h2 className="mb-2 text-xl font-display font-semibold">{title}</h2>
        {children}
      </div>
    </div>
  );
}

/** Big touch buttons for a weight or a number. The box can also be typed in on a desktop. */
export function NumPad({ value, onChange, label, unit }: { value: string; onChange: (v: string) => void; label: string; unit: string }) {
  const add = (k: string) => { if (k === ".") { if (!value.includes(".")) onChange(value ? value + "." : "0."); return; } if (value.length < 8) onChange(value + k); };
  const key = "h-14 rounded-lg border border-gray-300 bg-white text-2xl font-semibold hover:bg-gray-50 active:bg-gray-100";
  return (
    <div>
      <label className="block text-sm font-medium text-gray-600" htmlFor="numpad-box">{label}</label>
      <div className="mb-2 flex items-center gap-2">
        {/* inputMode none keeps the tablet keyboard away; the pad below does the typing there */}
        <input id="numpad-box" inputMode="none" value={value} onChange={(e) => onChange(e.target.value.replace(/[^0-9.]/g, "").slice(0, 8))} className="h-14 w-full rounded-lg border-2 border-gray-300 px-3 text-right text-3xl font-semibold focus:border-primary focus:outline-none" />
        <span className="w-8 text-lg text-gray-500">{unit}</span>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0"].map((k) => <button key={k} type="button" className={key} onClick={() => add(k)}>{k}</button>)}
        <button type="button" className={key} aria-label="Delete the last digit" onClick={() => onChange(value.slice(0, -1))}>&#9003;</button>
        <button type="button" className="col-span-3 h-12 rounded-lg border border-gray-300 bg-white text-base hover:bg-gray-50" onClick={() => onChange("")}>Clear</button>
      </div>
    </div>
  );
}
