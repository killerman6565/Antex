import { useEffect, useState } from "react";
import { axApi } from "../shared";
import { inputCls } from "@/components/erp";

export type Product = { code: string; name: string; dept: string; unit: string; packaging: string; runRateMpm: number | null; rateSource: string };

// One product search box. The list under it shows code, name and department; picking one fills the line.
export function ProductBox({ id, code, product, onPick, onCode, autoFocus }: { id: number; code: string; product: Product | null; onPick: (p: Product) => void; onCode: (s: string) => void; autoFocus?: boolean }) {
  const [opts, setOpts] = useState<Product[]>([]); const [open, setOpen] = useState(false); const [i, setI] = useState(0);
  useEffect(() => {
    if (!open || product || code.trim().length < 2) { setOpts([]); return; }
    let live = true;
    const t = setTimeout(() => axApi<{ rows: Product[] }>("/products?limit=12&q=" + encodeURIComponent(code.trim())).then((r) => { if (live) { setOpts(r.rows); setI(0); } }).catch(() => { if (live) setOpts([]); }), 200);
    return () => { live = false; clearTimeout(t); };
  }, [code, open, product]);
  const pick = (p: Product) => { onPick(p); setOpen(false); };
  return (
    <div className="relative">
      <input data-line={id} data-role="product" autoFocus={autoFocus} className={inputCls} role="combobox" aria-expanded={open && opts.length > 0} aria-label="Product code or description" placeholder="Type a code or words, e.g. 25mm twill white" value={product ? product.code + "  " + product.name : code}
        onChange={(e) => { setOpen(true); onCode(e.target.value); }} onFocus={(e) => { if (product) e.target.select(); setOpen(true); }} onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (!open || !opts.length) return;
          if (e.key === "ArrowDown") { e.preventDefault(); setI((x) => Math.min(opts.length - 1, x + 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setI((x) => Math.max(0, x - 1)); }
          else if (e.key === "Enter") { e.preventDefault(); pick(opts[i]); }
          else if (e.key === "Escape") { e.stopPropagation(); setOpen(false); }
        }} />
      {open && opts.length > 0 && (
        <ul className="absolute z-20 mt-1 max-h-64 w-full min-w-[22rem] overflow-auto rounded border border-gray-300 bg-white shadow-lg" role="listbox">
          {opts.map((p, n) => <li key={p.code} role="option" aria-selected={n === i} className={"cursor-pointer px-2 py-1.5 text-sm " + (n === i ? "bg-gray-100" : "")} onMouseDown={(e) => { e.preventDefault(); pick(p); }}><span className="font-medium">{p.code}</span> {p.name}<span className="ml-2 text-xs text-gray-500">{p.dept}{p.packaging ? ", " + p.packaging : ""}</span></li>)}
        </ul>
      )}
    </div>
  );
}

