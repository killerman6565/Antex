import { useEffect, useMemo, useRef, useState } from "react";
import { Search } from "lucide-react";
import { navigate } from "wouter/use-browser-location";
import { omApi } from "@/lib/erpApi";

// Press Ctrl-K (or the search box in the menu) and type a page name: modules and every page inside them, found by any part of the name.
export type PaletteItem = { label: string; group: string; path: string };


// Finding a page without needing its exact name. Each word typed is matched against the page's name and the words that people use for it (the alias list), as a whole word, the start of a word,
// part of a word, or a close spelling (a letter missing, added, wrong or swapped). Pages that match every word come first; if none do, the pages that match some words are shown as the closest.
const ALIASES: [RegExp, string][] = [
  [/invoic/i, "invoice invoices bill billing payment debtors creditors statement credit note money finance accounts receivable payable"], [/roll call|people/i, "attendance absent absence present who is in staff operators skills employees"],
  [/fabric store|mms/i, "stock rolls fabric cloth material store warehouse receive deliveries"], [/jobs at risk|late/i, "late delayed behind overdue risk predicted problem"], [/critical path/i, "steps milestones tna time and action overdue"],
  [/purchas/i, "buy buying po purchase order supplier suppliers vendor vendors"], [/quality/i, "defects rejects inspection audit aql dhu faults"], [/maintenance/i, "machines machine repairs repair breakdown breakdowns mechanic service"],
  [/trims/i, "buttons zips thread labels accessories"], [/cutting/i, "cut cutter lay lays bundles recut"], [/costing/i, "cost price quote quotes proposal margin minute rate"], [/sales/i, "customer customers orders enquiry enquiries"],
  [/styles?/i, "garment garments tech pack bom colour size samples"], [/production|robot/i, "line lines board scores hourly efficiency sewing output"], [/planning board/i, "plan schedule gantt capacity load"], [/value chain/i, "stages pipeline where are my jobs stuck progress flow"],
  [/management|health check/i, "overview kpi dashboard performance owner"], [/ai assistant/i, "chat ask question ai gpt claude"], [/backups?/i, "backup restore download copy data safe"], [/job flow/i, "value chain kanban board stages stuck delivered handover move"], [/minute rate/i, "cost per minute smv overhead rate costing cmt factory cost"], [/utilities/i, "electricity water power carbon energy meter waste"],
  [/safety/i, "incident accident injury near miss needle"], [/calls/i, "problem alert escalate raise help"], [/product stock|fg/i, "finished goods despatch dispatch shipping shipment carton pack"], [/settings/i, "setup configure options admin"], [/backups?/i, "backup restore download copy data safe settings"], [/business rules/i, "rules limits prices bonus portal settings"], [/reason lists/i, "reasons late lost time defects absence"],
  [/reports/i, "report export csv analysis"], [/daily/i, "meeting board standup huddle improvement ideas walk"], [/order management|om/i, "jobs orders job order"],
];
const norm = (t: string) => t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
function close(a: string, b: string, max: number): boolean {
  if (Math.abs(a.length - b.length) > max) return false;
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]); for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) { d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1); }
  return d[a.length][b.length] <= max;
}
const wordScore = (w: string, words: string[], text: string): number => {
  if (words.includes(w)) return 4; if (words.some((x) => x.startsWith(w))) return 3; if (w.length >= 3 && text.includes(w)) return 2;
  const tol = w.length >= 8 ? 2 : w.length >= 4 ? 1 : 0; if (tol && words.some((x) => close(w, x, tol) || (x.length > w.length && (close(w, x.slice(0, w.length), tol) || close(w, x.slice(0, w.length + 1), tol))))) return 1; return 0;
};
export function rank(query: string, items: PaletteItem[]): PaletteItem[] {
  const qw = norm(query).split(" ").filter(Boolean);
  if (!qw.length) return items.filter((i) => i.group === "Module").slice(0, 12);
  const scored = items.map((i) => {
    const alias = ALIASES.filter(([re]) => re.test(i.label)).map(([, w]) => w).join(" ");
    const labelWords = norm(i.label).split(" "), groupText = norm(i.group), allWords = norm(i.label + " " + i.group + " " + alias).split(" "), text = norm(i.label + " " + i.group + " " + alias);
    let total = 0, hit = 0;
    for (const w of qw) { const own = wordScore(w, labelWords, norm(i.label)); const s = Math.max(own ? own + 1 : 0, wordScore(w, allWords, text)); if (s) hit++; total += s; }
    if (norm(i.label).startsWith(qw.join(" "))) total += 3;
    // The page whose own name is what was typed comes first.
    if (qw.every((w) => labelWords.includes(w))) total += 8;
    return { i, total, hit, mod: i.group === "Module" ? 1 : 0 };
  });
  const all = scored.filter((x) => x.hit === qw.length).sort((a, b) => b.total - a.total || b.mod - a.mod).map((x) => x.i);
  if (all.length) return all.slice(0, 12);
  return scored.filter((x) => x.hit > 0).sort((a, b) => b.hit - a.hit || b.total - a.total).map((x) => x.i).slice(0, 8);
}

export function CommandPalette({ items, open, onClose }: { items: PaletteItem[]; open: boolean; onClose: () => void }) {
  const [q, setQ] = useState(""); const [sel, setSel] = useState(0); const input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (open) { setTimeout(() => input.current?.focus(), 0); } else { setQ(""); setSel(0); } }, [open]);
  // Anything typed that has a digit in it is also searched as an order number (the server matches order number, customer, style and PO). Each order found opens its critical path.
  // The search waits a moment after typing stops and asks for at most 8 orders, so it stays light on a large order book.
  const [orders, setOrders] = useState<{ id: string; label: string }[]>([]); const [searched, setSearched] = useState("");
  useEffect(() => {
    const t = q.trim();
    if (!open || t.length < 2) { setOrders([]); setSearched(""); return; }
    let live = true;
    const timer = setTimeout(() => {
      omApi<any[]>("/orders?limit=8&q=" + encodeURIComponent(t)).then((rows) => {
        if (!live) return;
        setOrders((Array.isArray(rows) ? rows : []).slice(0, 8).map((o) => ({ id: String(o.id), label: [o.orderNo, o.client, o.styleName].filter(Boolean).join("  ") + (o.status ? "  (" + o.status + ")" : "") })));
        setSearched(t);
      }).catch(() => { if (live) { setOrders([]); setSearched(t); } });
    }, 250);
    return () => { live = false; clearTimeout(timer); };
  }, [q, open]);
  const found = useMemo(() => {
    const base = rank(q, items); const t = q.trim();
    const jobs = orders.map((o) => ({ label: o.label, group: "Order", path: "/om/critical-path?order=" + encodeURIComponent(o.id) } as PaletteItem));
    // If the search found nothing and the text looks like a full order number (for example HW-26-1049), still offer to open that job by number.
    if (!jobs.length && searched === t && /^[A-Za-z]{1,6}[- ]?\d[\w-]{2,}$/.test(t)) { const no = t.toUpperCase().replace(/ /g, "-"); jobs.push({ label: "Open job " + no, group: "Jobs", path: "/om/jobs/no/" + encodeURIComponent(no) }); }
    // A number (an order number, a PO) is most likely an order, so the orders lead. A word is most likely a page, so the pages lead and the orders follow.
    return /\d/.test(t) ? [...jobs, ...base] : [...base.slice(0, 6), ...jobs, ...base.slice(6)];
  }, [q, items, orders, searched]);
  useEffect(() => { setSel(0); }, [q]);
  if (!open) return null;
  const go = (i: PaletteItem | undefined) => {
    if (!i) return; onClose();
    const base = import.meta.env.BASE_URL.replace(/\/$/, "");
    // Already on the critical path page: the page does not reload for a new query, so tell it which order to show.
    const m = /^\/om\/critical-path\?order=(.+)$/.exec(i.path);
    if (m && window.location.pathname.replace(/\/$/, "") === base + "/om/critical-path") { window.history.replaceState(null, "", base + i.path); window.dispatchEvent(new CustomEvent("cp-open-order", { detail: decodeURIComponent(m[1]) })); return; }
    navigate(base + i.path);
  };
  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center bg-black/40 p-4 pt-[12vh]" onMouseDown={onClose} role="dialog" aria-label="Find a page" data-testid="palette">
      <div className="w-full max-w-lg overflow-hidden rounded-lg bg-white shadow-lg" onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 border-b border-gray-200 px-3"><Search size={16} className="text-gray-400" />
          <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a page or an order: a page name, an order number, a customer or a style" aria-label="Find a page" className="min-h-[48px] w-full bg-transparent text-sm outline-none" data-testid="palette-input"
            onKeyDown={(e) => { if (e.key === "ArrowDown") { e.preventDefault(); setSel((n) => Math.min(found.length - 1, n + 1)); } else if (e.key === "ArrowUp") { e.preventDefault(); setSel((n) => Math.max(0, n - 1)); } else if (e.key === "Enter") go(found[sel]); else if (e.key === "Escape") onClose(); }} /></div>
        <ul className="max-h-[50vh] overflow-y-auto py-1" role="listbox">
          {found.map((i, n) => <li key={i.path + i.label} role="option" aria-selected={n === sel}><button type="button" onMouseEnter={() => setSel(n)} onClick={() => go(i)} className={"flex min-h-[44px] w-full items-center justify-between px-3 text-left text-sm " + (n === sel ? "bg-green-50" : "")} data-testid="palette-row"><span>{i.label}</span><span className="text-xs text-gray-500">{i.group}</span></button></li>)}
          {found.length === 0 && <li className="px-3 py-4 text-sm text-gray-500">Nothing matches. Try one word, for example invoices, stock or late.</li>}
        </ul>
      </div>
    </div>
  );
}
