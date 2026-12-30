import { useEffect, useState } from "react";
import { axApi } from "../shared";
import { inputCls } from "@/components/erp";

export type Product = { code: string; name: string; dept: string; unit: string; pieceLenCm?: number | null; packaging: string; runRateMpm: number | null; rateSource: string; alias?: string };

// One product search box. The list under it shows code, name and department; picking one fills the line.
// With a customer, the customer's own product codes are searched first and shown with their code (Advanced).
export function ProductBox({ id, code, product, onPick, onCode, autoFocus, customer }: { customer?: string; id: number; code: string; product: Product | null; onPick: (p: Product) => void; onCode: (s: string) => void; autoFocus?: boolean }) {
  const [opts, setOpts] = useState<Product[]>([]); const [open, setOpen] = useState(false); const [i, setI] = useState(0);
  useEffect(() => {
    if (!open || product || code.trim().length < 2) { setOpts([]); return; }
    let live = true;
    const t = setTimeout(async () => {
      try {
        const own = customer ? await axApi<{ alias: string; code: string; name: string; dept: string; unit: string; packaging: string }[]>("/orders/aliases/search?customer=" + encodeURIComponent(customer) + "&q=" + encodeURIComponent(code.trim())) : [];
        const r = await axApi<{ rows: Product[] }>("/products?limit=12&q=" + encodeURIComponent(code.trim()));
        if (live) { setOpts([...own.map((a) => ({ code: a.code, name: a.name, dept: a.dept, unit: a.unit, pieceLenCm: (a as { pieceLenCm?: number | null }).pieceLenCm, packaging: a.packaging, runRateMpm: null, rateSource: "", alias: a.alias })), ...r.rows.filter((p) => !own.some((a) => a.code === p.code))]); setI(0); }
      } catch { if (live) setOpts([]); }
    }, 200);
    return () => { live = false; clearTimeout(t); };
  }, [code, open, product, customer]);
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
          {opts.map((p, n) => <li key={p.code + (p.alias || "")} role="option" aria-selected={n === i} className={"cursor-pointer px-2 py-1.5 text-sm " + (n === i ? "bg-gray-100" : "")} onMouseDown={(e) => { e.preventDefault(); pick(p); }}>{p.alias ? <span className="mr-1 rounded bg-blue-100 px-1 text-xs text-blue-800">their code {p.alias}</span> : null}<span className="font-medium">{p.code}</span> {p.name}<span className="ml-2 text-xs text-gray-500">{p.dept}{p.packaging ? ", " + p.packaging : ""}</span></li>)}
        </ul>
      )}
    </div>
  );
}

