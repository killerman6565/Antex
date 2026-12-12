import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "wouter";
import { ChevronDown } from "lucide-react";

// The sub-pages of the module you are in, as a row of tabs across the top (it scrolls sideways on a phone). A tab that holds several pages opens a short list.
export type TabLeaf = { href: string; label: string };
export type TabHub = { key: string; label: string; href?: string; also?: string[]; items?: TabLeaf[] };

export function hubContains(hub: TabHub, location: string): boolean {
  if ((hub.also ?? []).includes(location)) return true;
  if (hub.href) return hub.href === location || (hub.href.length > 1 && location.startsWith(hub.href + "/"));
  return (hub.items ?? []).some((i) => i.href === location || (i.href.length > 1 && location.startsWith(i.href + "/")));
}

export function NavTabs({ hubs, location }: { hubs: TabHub[]; location: string }) {
  const [open, setOpen] = useState<string | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => { setOpen(null); }, [location]);
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => { const t = e.target as Node; if (box.current && !box.current.contains(t) && !(menu.current && menu.current.contains(t))) setOpen(null); };
    const close = () => setOpen(null);
    window.addEventListener("resize", close); window.addEventListener("scroll", close, true);
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(null); };
    document.addEventListener("mousedown", off); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", off); document.removeEventListener("keydown", esc); window.removeEventListener("resize", close); window.removeEventListener("scroll", close, true); };
  }, [open]);
  // Keep the open page's tab in view on a phone.
  useEffect(() => { box.current?.querySelector<HTMLElement>("[aria-current='page']")?.scrollIntoView({ inline: "center", block: "nearest" }); }, [location]);
  if (hubs.length < 2) return null;
  const base = "relative flex min-h-[40px] shrink-0 items-center gap-1 whitespace-nowrap px-3 text-[13px] font-medium transition-colors";
  return (
    <nav ref={box} className="no-print flex overflow-x-auto border-t border-white/10 bg-[rgba(0,50,0,0.35)] px-2 md:px-4" aria-label="Pages in this module" data-testid="nav-tabs">
      {hubs.map((h) => {
        const active = hubContains(h, location);
        const cls = base + (active ? " text-white" : " text-white/70 hover:text-white");
        const bar = active ? <span className="absolute inset-x-2 bottom-0 h-[3px] rounded-t bg-white" /> : null;
        if (h.href) return <Link key={h.key} href={h.href} className={cls} aria-current={active ? "page" : undefined} data-testid={"tab-" + h.key}>{h.label}{bar}</Link>;
        const isOpen = open === h.key;
        return (
          <div key={h.key} className="relative shrink-0">
            <button type="button" className={cls} aria-expanded={isOpen} aria-current={active ? "page" : undefined} onClick={(e) => { if (isOpen) { setOpen(null); return; } const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); setPos({ left: Math.max(4, Math.min(r.left, window.innerWidth - 224)), top: r.bottom }); setOpen(h.key); }} data-testid={"tab-" + h.key}>{h.label}<ChevronDown size={13} className={isOpen ? "rotate-180" : ""} />{bar}</button>
            {isOpen && pos && createPortal(
              <div ref={menu} style={{ position: "fixed", left: pos.left, top: pos.top }} className="z-[200] min-w-[200px] max-w-[300px] rounded-b-md border border-gray-200 bg-white py-1 shadow-lg" role="menu" data-testid={"tabmenu-" + h.key}>
                {(h.items ?? []).map((l) => <Link key={l.href} href={l.href} role="menuitem" className={"block px-3 py-2 text-[13px] " + (location === l.href || (l.href.length > 1 && location.startsWith(l.href + "/")) ? "bg-green-50 font-semibold text-[#006600]" : "text-gray-700 hover:bg-gray-50")}>{l.label}</Link>)}
              </div>, document.body)}
          </div>
        );
      })}
    </nav>
  );
}
