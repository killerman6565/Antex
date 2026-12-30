import { say } from "@/lib/words";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "wouter";
import { axApi } from "../shared";
import { menuFor } from "./navData";
import { useMoney } from "../money";

type Hit = { group: string; label: string; path: string };
const pagesFor = (money: boolean): Hit[] => menuFor(true, money).flatMap((g) => g.items.map((i) => ({ group: "Page", label: i.label, path: i.to, words: i.words || "" }))) as any;

/** Ctrl K: pages, then orders, products, machines, people and units found on the server. Arrow keys and Enter; Escape closes. */
export function Finder({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [q, setQ] = useState(""); const [remote, setRemote] = useState<Hit[]>([]); const [busy, setBusy] = useState(false); const [err, setErr] = useState(""); const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null); const [, go] = useLocation();
  useEffect(() => { if (open) { setQ(""); setRemote([]); setErr(""); setSel(0); setTimeout(() => input.current?.focus(), 0); } }, [open]);
  useEffect(() => {
    const t = q.trim(); if (!open || t.length < 2) { setRemote([]); setBusy(false); return; }
    let live = true; setBusy(true);
    const timer = setTimeout(() => { axApi<Hit[]>("/shift/find?q=" + encodeURIComponent(t)).then((r) => { if (live) { setRemote(r); setErr(""); } }).catch((e) => { if (live) setErr(e.message || "The search did not work."); }).finally(() => { if (live) setBusy(false); }); }, 200);
    return () => { live = false; clearTimeout(timer); };
  }, [q, open]);
  const { money } = useMoney();
  const pages = useMemo(() => { const w = q.toLowerCase().split(/\s+/).filter(Boolean); return pagesFor(money).filter((p: any) => !w.length || w.every((x) => (p.label + " " + p.words).toLowerCase().includes(x))).slice(0, 8); }, [q, money]);
  const all = [...pages, ...remote];
  useEffect(() => { setSel(0); }, [q, remote.length]);
  if (!open) return null;
  const pick = (h?: Hit) => { if (!h) return; onClose(); go(h.path); };
  return (
    <div className="fixed inset-0 z-[80] flex items-start justify-center bg-black/40 p-3 pt-[8vh] print:hidden" onMouseDown={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Find" className="w-full max-w-xl overflow-hidden rounded-lg bg-white shadow-xl" onMouseDown={(e) => e.stopPropagation()}>
        <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} aria-label="Find a page, order, product, machine, person or label" role="combobox" aria-expanded aria-controls="finder-list" aria-activedescendant={all[sel] ? "finder-" + sel : undefined}
          placeholder="Find a page, an order (number, PO or customer), a product, machine, person or label" className="min-h-[52px] w-full border-b border-gray-200 px-4 text-base outline-none"
          onKeyDown={(e) => { if (e.key === "ArrowDown") { e.preventDefault(); setSel((n) => Math.min(all.length - 1, n + 1)); } else if (e.key === "ArrowUp") { e.preventDefault(); setSel((n) => Math.max(0, n - 1)); } else if (e.key === "Enter") pick(all[sel]); else if (e.key === "Escape") onClose(); }} />
        <ul id="finder-list" role="listbox" className="max-h-[55vh] overflow-y-auto py-1">
          {all.map((h, n) => (
            <li key={h.group + h.path + h.label} id={"finder-" + n} role="option" aria-selected={n === sel}>
              <button type="button" tabIndex={-1} onMouseEnter={() => setSel(n)} onClick={() => pick(h)} className={"flex min-h-[48px] w-full items-center justify-between gap-3 px-4 text-left text-sm " + (n === sel ? "bg-green-50" : "")}>
                <span className="truncate whitespace-pre">{say(h.label)}</span><span className="shrink-0 text-xs text-gray-600">{say(h.group)}</span>
              </button>
            </li>
          ))}
          {all.length === 0 && !busy && <li className="px-4 py-4 text-sm text-gray-600">{q.trim().length < 2 ? "Type at least two letters." : "Nothing found."}</li>}
        </ul>
        <div className="flex justify-between border-t border-gray-100 px-4 py-2 text-xs text-gray-600" role="status"><span>{busy ? "Searching..." : err || "Up and down to choose, Enter to open, Escape to close"}</span><button type="button" onClick={onClose} className="min-h-[44px] pointer-coarse:min-h-12 px-2 font-medium underline">Close</button></div>
      </div>
    </div>
  );
}
