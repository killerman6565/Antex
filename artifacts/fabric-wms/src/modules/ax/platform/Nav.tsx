import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { axApi, usePoll } from "../shared";
import { ModeToggle } from "../mode";
import { GROUPS, PHONE_BAR, type NavGroup } from "./navData";

// Small counts shown on the menu: new inbox requests and open quality holds. They never block the menu: a failed call just shows no badge.
export function useBadges(): Record<string, number> {
  const { data } = usePoll(async () => {
    const [inbox, quality] = await Promise.all([axApi<any>("/inbox?status=new").catch(() => null), axApi<any>("/quality/overview").catch(() => null)]);
    const holds = quality && (quality.openHolds ?? quality.holds?.open ?? quality.counts?.held ?? (Array.isArray(quality.holds) ? quality.holds.length : undefined));
    return { "/inbox": Number(inbox?.counts?.new) || 0, "/quality": Number(holds) || 0 };
  }, 60000, []);
  return data || {};
}
const Badge = ({ n, what }: { n?: number; what: string }) => (n ? <span className="ml-1.5 inline-flex min-w-[1.25rem] items-center justify-center rounded-full bg-red-600 px-1 text-xs font-semibold text-white" aria-label={n + " " + what}>{n > 99 ? "99+" : n}</span> : null);
const WHAT: Record<string, string> = { "/inbox": "new order requests", "/quality": "open holds" };
const groupCount = (g: NavGroup, b: Record<string, number>) => g.items.reduce((s, i) => s + (b[i.to] || 0), 0);

/** Desktop: a top bar of groups. A group with more than one page opens a menu: Enter or Down opens it, arrows move, Escape closes, Left and Right move between groups. */
export function TopNav({ isAdmin, badges }: { isAdmin: boolean; badges: Record<string, number> }) {
  const [loc] = useLocation(); const [open, setOpen] = useState(""); const root = useRef<HTMLElement>(null);
  const groups = GROUPS.filter((g) => !g.admin || isAdmin);
  useEffect(() => { setOpen(""); }, [loc]);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => { if (root.current && !root.current.contains(e.target as Node)) setOpen(""); };
    document.addEventListener("pointerdown", away); return () => document.removeEventListener("pointerdown", away);
  }, [open]);
  const tops = () => Array.from(root.current?.querySelectorAll<HTMLElement>("[data-top]") || []);
  const items = (k: string) => Array.from(root.current?.querySelectorAll<HTMLElement>('[data-menu="' + k + '"] [role=menuitem]') || []);
  const onTopKey = (e: React.KeyboardEvent, g: NavGroup) => {
    const t = tops(), i = t.indexOf(e.currentTarget as HTMLElement);
    if (e.key === "ArrowRight") { e.preventDefault(); t[(i + 1) % t.length]?.focus(); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); t[(i - 1 + t.length) % t.length]?.focus(); }
    else if (g.items.length > 1 && (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ")) { e.preventDefault(); setOpen(g.key); setTimeout(() => items(g.key)[0]?.focus(), 0); }
    else if (e.key === "Escape") setOpen("");
  };
  const onItemKey = (e: React.KeyboardEvent, g: NavGroup) => {
    const it = items(g.key), i = it.indexOf(e.currentTarget as HTMLElement);
    if (e.key === "ArrowDown") { e.preventDefault(); it[(i + 1) % it.length]?.focus(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); it[(i - 1 + it.length) % it.length]?.focus(); }
    else if (e.key === "Escape") { e.preventDefault(); setOpen(""); tops().find((x) => x.dataset.top === g.key)?.focus(); }
    else if (e.key === "Home") { e.preventDefault(); it[0]?.focus(); } else if (e.key === "End") { e.preventDefault(); it[it.length - 1]?.focus(); }
  };
  const base = "inline-flex min-h-[44px] items-center rounded-md px-2.5 text-sm font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary ";
  return (
    <nav ref={root} aria-label="Main" className="hidden min-w-0 flex-1 flex-wrap items-center gap-0.5 md:flex">
      {groups.map((g) => {
        const active = g.items.some((i) => i.match.test(loc)); const n = groupCount(g, badges); const cls = base + (active ? "bg-primary text-white" : "text-gray-700 hover:bg-gray-100");
        if (g.items.length === 1) return <Link key={g.key} href={g.items[0].to} data-top={g.key} onKeyDown={(e) => onTopKey(e, g)} aria-current={active ? "page" : undefined} className={cls}>{g.label}<Badge n={n} what={WHAT[g.items[0].to] || "waiting"} /></Link>;
        return (
          <div key={g.key} className="relative">
            <button type="button" data-top={g.key} aria-haspopup="menu" aria-expanded={open === g.key} onClick={() => setOpen(open === g.key ? "" : g.key)} onKeyDown={(e) => onTopKey(e, g)} className={cls}>
              {g.label}<span aria-hidden className="ml-1 text-xs">&#9662;</span>{n ? <span className="ml-1.5 h-2 w-2 rounded-full bg-red-600" role="img" aria-label={n + " waiting"} /> : null}
            </button>
            {open === g.key && (
              <div role="menu" data-menu={g.key} aria-label={g.label} className="absolute left-0 top-full z-40 mt-1 min-w-[12rem] rounded-md border border-gray-200 bg-white py-1 shadow-lg">
                {g.items.map((i) => <Link key={i.to} href={i.to} role="menuitem" onKeyDown={(e) => onItemKey(e, g)} aria-current={i.match.test(loc) ? "page" : undefined}
                  className={"flex min-h-[44px] items-center justify-between px-3 text-sm hover:bg-gray-100 focus-visible:bg-gray-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary " + (i.match.test(loc) ? "font-semibold text-primary" : "text-gray-800")}>{i.label}<Badge n={badges[i.to]} what={WHAT[i.to] || "waiting"} /></Link>)}
              </div>
            )}
          </div>
        );
      })}
    </nav>
  );
}

/** Phone and small tablet (under 768 px): five buttons at the bottom, 48 px or taller. */
export function BottomBar({ onMore, badges }: { onMore: () => void; badges: Record<string, number> }) {
  const [loc] = useLocation();
  const cls = "flex min-h-[56px] flex-1 flex-col items-center justify-center text-xs font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary ";
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-40 flex border-t border-gray-200 bg-white pb-[env(safe-area-inset-bottom)] md:hidden print:hidden">
      {PHONE_BAR.map((i) => <Link key={i.to} href={i.to} aria-current={i.match.test(loc) ? "page" : undefined} className={cls + (i.match.test(loc) ? "text-primary" : "text-gray-700")}><span className="relative">{i.label}{i.to === "/orders" && badges["/inbox"] ? <span className="absolute -right-3 -top-1 h-2.5 w-2.5 rounded-full bg-red-600" role="img" aria-label={badges["/inbox"] + " new order requests"} /> : null}</span></Link>)}
      <button type="button" onClick={onMore} aria-haspopup="dialog" className={cls + "text-gray-700"}>More</button>
    </nav>
  );
}

/** The full-screen menu behind More: every group, the Basic and Advanced switch, Help and Find. */
export function MoreSheet({ open, onClose, isAdmin, badges, onFind, extra }: { open: boolean; onClose: () => void; isAdmin: boolean; badges: Record<string, number>; onFind: () => void; extra?: ReactNode }) {
  const [loc] = useLocation(); const close = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (open) close.current?.focus(); }, [open]);
  useEffect(() => { onClose(); }, [loc]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!open) return; const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); }; document.addEventListener("keydown", esc); return () => document.removeEventListener("keydown", esc); }, [open, onClose]);
  if (!open) return null;
  return (
    <div role="dialog" aria-modal="true" aria-label="Menu" className="fixed inset-0 z-[60] overflow-y-auto bg-white p-4 pb-24 md:hidden print:hidden">
      <div className="flex items-center justify-between gap-2"><h2 className="text-lg font-semibold">Menu</h2><button ref={close} type="button" onClick={onClose} className="min-h-[48px] rounded-md border border-gray-300 px-4 text-sm font-medium">Close</button></div>
      <div className="mt-3 flex flex-wrap items-center gap-2"><ModeToggle /><button type="button" onClick={() => { onClose(); onFind(); }} className="min-h-[48px] rounded-md border border-gray-300 px-4 text-sm font-medium">Find an order, product or person</button></div>
      {extra && <div className="mt-3">{extra}</div>}
      {GROUPS.filter((g) => !g.admin || isAdmin).map((g) => (
        <section key={g.key} className="mt-4" aria-label={g.label}>
          <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-600">{g.label}</h3>
          <ul className="mt-1 divide-y divide-gray-100 rounded-md border border-gray-200">
            {g.items.map((i) => <li key={i.to}><Link href={i.to} aria-current={i.match.test(loc) ? "page" : undefined} className={"flex min-h-[48px] items-center justify-between px-3 text-base " + (i.match.test(loc) ? "font-semibold text-primary" : "text-gray-900")}>{i.label}<Badge n={badges[i.to]} what={WHAT[i.to] || "waiting"} /></Link></li>)}
          </ul>
        </section>
      ))}
    </div>
  );
}
