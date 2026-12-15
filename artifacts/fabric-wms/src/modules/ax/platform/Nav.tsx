import { useEffect, useRef, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { axApi, usePoll } from "../shared";
import { ModeToggle } from "../mode";
import { GROUPS, PHONE_BAR } from "./navData";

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

/** Desktop: the same left menu as the other BMA systems. Every group is always open, so nothing hides behind a click. */
export function SideNav({ isAdmin, badges }: { isAdmin: boolean; badges: Record<string, number> }) {
  const [loc] = useLocation();
  const groups = GROUPS.filter((g) => !g.admin || isAdmin);
  const row = "mb-0.5 flex min-h-[40px] w-full items-center gap-2 rounded-lg px-2.5 text-[13px] font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary ";
  const on = { background: "rgba(0,102,0,0.08)", color: "#006600" }, off = { color: "var(--ink-3, #3a4a42)" };
  return (
    <nav aria-label="Main" className="px-3 pb-6 pt-3">
      {groups.map((g) => (
        <div key={g.key} className={g.key === "today" ? "" : "mt-3"}>
          {g.items.length > 1 ? <div className="mb-1 px-2 text-[11px] font-semibold" style={{ color: "var(--ink-4, #5f6e66)" }}>{g.label}</div> : null}
          {g.items.map((i) => { const active = i.match.test(loc); return (
            <Link key={i.to} href={i.to} aria-current={active ? "page" : undefined} className={row + (active ? "font-semibold" : "hover:bg-gray-50")} style={active ? on : off}>
              <span className="min-w-0 flex-1 truncate">{i.label}</span><Badge n={badges[i.to]} what={WHAT[i.to] || "waiting"} />
            </Link>); })}
        </div>
      ))}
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
