import { useState, useEffect, useMemo } from "react";
import { OfflineBanner } from "@/components/OfflineBanner";
import { NavTabs } from "@/components/NavTabs";
import { SETTINGS_INDEX } from "@/shell/settingsIndex";
import { CommandPalette, type PaletteItem } from "@/components/CommandPalette";
import { useCallsCount } from "@/components/CallsBell";
import { Link, useLocation } from "wouter";
import { useWho, useSignOut } from "@/lib/session";
import { DEMO_MODE } from "@/lib/demo";
import { useGetDashboardMetrics, getGetDashboardMetricsQueryKey } from "@workspace/api-client-react";
import {
  LayoutDashboard, Tablet, Package, PackagePlus, Scissors, LogOut,
  ClipboardCheck, BarChart3, History, Settings, SlidersHorizontal as Sliders, Menu, X, Truck, ClipboardList, Tv, ShieldAlert, Tag, Palette, ChevronDown, LayoutGrid, ArrowLeft, Home, ScanLine, Bell, Search,
} from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { InstallApp } from "@/components/install-app";
import { HelpButton } from "@/components/help-button";
import { ModuleDashboard } from "@/components/ModuleDashboard";

// The modules that have a dashboard (see api-server/src/mgmt/dash.ts). Management shows the health check itself; Reports, Costing and Production Robot already open on their own boards.
// Modules whose first page is already a dashboard of its own: the strip above it shows only the weekly chart and what needs attention, so the same number is not on screen twice.
const OVERVIEW_FIRST = new Set(["om", "finance", "quality", "mms"]);
const DASH_MODULES = new Set(["om", "sales", "styles", "purchasing", "mms", "trims", "cutting", "quality", "maintenance", "fg", "finance", "people"]);
import { DisplaySize } from "@/components/display-size";
import { BirthdayCallout } from "@/components/birthday-callout";
import { CallsBell } from "@/components/CallsBell";
import { usePermissions, usePerms } from "@/lib/permissions";
import { MODULES, DEPT_GROUPS, visibleModules } from "@/shell/modules";
import { OM_HUBS } from "@/modules/om/hubs";
import { COSTING_HUBS } from "@/modules/costing/hubs";
import { STYLES_HUBS } from "@/modules/styles/hubs";
import { SALES_HUBS } from "@/modules/sales/hubs";
import { PEOPLE_HUBS } from "@/modules/people/hubs";
import { PURCHASING_HUBS } from "@/modules/purchasing/hubs";
import { TRIMS_HUBS } from "@/modules/trims/hubs";
import { CUTTING_HUBS } from "@/modules/cutting/hubs";
import { QUALITY_HUBS } from "@/modules/quality/hubs";
import { MAINTENANCE_HUBS } from "@/modules/maintenance/hubs";
import { PLANNING_HUBS } from "@/modules/planning/hubs";
import { CALLS_HUBS } from "@/modules/calls/hubs";
import { DAILY_HUBS } from "@/modules/daily/hubs";
import { FG_HUBS } from "@/modules/fg/hubs";
import { FINANCE_HUBS } from "@/modules/finance/hubs";
import { REPORTS_HUBS } from "@/modules/reports/hubs";
import { MGMT_HUBS } from "@/modules/mgmt/hubs";
import { ROBOT_HUBS } from "@/modules/robot/hubs";

const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

type NavIcon = React.ComponentType<{ size?: number; strokeWidth?: number }>;
type NavLeaf = { href: string; label: string; icon: NavIcon };
type NavHub = { key: string; label: string; icon: NavIcon; href?: string; also?: string[]; items?: NavLeaf[] };

// 7 hubs. A hub with href is a direct link; a hub with items is a drop-down.
const HUBS: NavHub[] = [
  { key: "dashboard", label: "Dashboard", icon: LayoutDashboard, href: "/" }, // stores report
  { key: "receiving", label: "Receive", icon: PackagePlus, href: "/expected", also: ["/receive"] },
  {
    key: "issuing", label: "Issuing", icon: Scissors,
    items: [
      { href: "/jobs", label: "Issue by cut sheet", icon: ClipboardList },
      { href: "/issue", label: "Issue / Return", icon: Scissors },
    ],
  },
  {
    key: "stock", label: "Stock", icon: Package,
    items: [
      { href: "/stock", label: "Stock", icon: Package },
      { href: "/bin-cards", label: "Bin Cards", icon: Tag },
      { href: "/dye-lots", label: "Dye Lots", icon: Palette },
      { href: "/quarantine", label: "Quarantine", icon: ShieldAlert },
      { href: "/stocktake", label: "Stock Take", icon: ClipboardCheck },
      { href: "/items", label: "Items", icon: Tag },
      { href: "/ledger", label: "Stock ledger", icon: History },
      { href: "/adjustments", label: "Adjustments", icon: ClipboardCheck },
      { href: "/transfers", label: "Warehouse transfers", icon: Truck },
      { href: "/rtv", label: "Returns to vendor", icon: Scissors },
      { href: "/sell", label: "Sell material", icon: Package },
    ],
  },
  { key: "dispatch", label: "eKanban", icon: Truck, href: "/dispatch" },
  { key: "tablet", label: "Store tablet", icon: Tablet, href: "~/kiosk?kind=store" },
  {
    key: "insights", label: "Insights", icon: BarChart3,
    items: [
      { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
      { href: "/scorecard", label: "Scorecard", icon: BarChart3 },
      { href: "/history", label: "History", icon: History },
      { href: "/valuation", label: "Valuation", icon: BarChart3 },
      { href: "/reconciliation", label: "Ledger reconciliation", icon: ClipboardCheck },
    ],
  },
  { key: "settings", label: "Settings", icon: Settings, href: "/pricing" },
  { key: "users", label: "User Management", icon: Settings, href: "/users" },
];

const ALL_LEAVES: NavLeaf[] = HUBS.flatMap(h =>
  h.items ? h.items : [{ href: h.href as string, label: h.label, icon: h.icon }]
);

// The page in each module that holds that module's own settings. They get a pointer to the central Settings.
const SETTINGS_PAGES: Record<string, string[]> = {
  mms: ["/pricing"],
  om: ["/admin/control-panel"],
  costing: ["/settings"],
  robot: ["/settings"],
};

function hubContains(hub: NavHub, location: string): boolean {
  if ((hub.also ?? []).includes(location)) return true;
  if (hub.href) return hub.href === location;
  // A page under a leaf (/a3/12 under /a3) keeps its hub open
  return (hub.items ?? []).some(i => i.href === location || (i.href.length > 1 && location.startsWith(i.href + "/")));
}

// Bottom nav shows the 5 most-used pages on mobile
const NAV_BOTTOM = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/stock", label: "Stock", icon: Package },
  { href: "/receive",label: "Receive", icon: PackagePlus },
  { href: "/issue", label: "Issue", icon: Scissors },
  { href: "/stocktake", label: "Take", icon: ClipboardCheck },
];

function NavBadge({ count, color = "bg-red-500" }: { count: number; color?: string }) {
  if (count <= 0) return null;
  return (
    <span className={"ml-auto min-w-[18px] h-[18px] px-1 rounded-full " + color + " text-white text-[11px] font-semibold flex items-center justify-center leading-none shrink-0"}>
      {count > 99 ? "99+" : count}
    </span>
  );
}

// The phone bar: the four things a supervisor does on a phone. Hidden from a tablet upwards.
function PhoneBar({ onMenu }: { onMenu: () => void }) {
  const c = useCallsCount();
  const item = "relative flex min-h-[56px] flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-gray-600";
  return (
    <nav className="phone-bar fixed bottom-0 left-0 right-0 z-40 grid grid-cols-4 border-t border-gray-200 bg-white md:hidden no-print" data-testid="phone-bar" aria-label="Phone shortcuts">
      <Link href="~/" className={item} data-testid="phone-today"><Home size={20} />Today</Link>
      <Link href="~/robot/bundles" className={item} data-testid="phone-scan"><ScanLine size={20} />Scan</Link>
      <Link href="~/calls" className={item} data-testid="phone-calls"><Bell size={20} />Calls{c && c.open > 0 && <span className={"absolute right-[22%] top-1 min-w-[16px] rounded-full px-1 text-center text-[11px] font-semibold leading-4 text-white " + (c.escalated ? "bg-red-600" : "bg-amber-600")}>{c.open}</span>}</Link>
      <button type="button" onClick={onMenu} className={item + " tap-small"} data-testid="phone-menu"><Menu size={20} />Menu</button>
    </nav>
  );
}

export function Layout({ children, moduleKey = "mms" }: { children: React.ReactNode; moduleKey?: string }) {
  const [location] = useLocation();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const who = useWho();
  const signOut = useSignOut();
  const { isAdmin } = usePermissions();
  const { roles: myRoles } = usePerms();
  // Administrators open the central Settings page on the stores tab; everyone else keeps the stores settings page.
  const visibleHubs = HUBS.filter(h => h.key !== "users" && (isAdmin || h.key !== "insights")).map(h => (h.key === "settings" && isAdmin ? { ...h, href: "~/settings#mms" } : h));
  const omHubs = OM_HUBS.filter(h => isAdmin || !h.adminOnly);
  const costingHubs = COSTING_HUBS.filter((h) => isAdmin || !h.adminOnly);
  const robotHubs = ROBOT_HUBS.filter((h) => isAdmin || !h.adminOnly);
  const stylesHubs = STYLES_HUBS.filter((h) => isAdmin || !h.adminOnly);
  const salesHubs = SALES_HUBS.filter((h) => isAdmin || !h.adminOnly);
  const peopleHubs = PEOPLE_HUBS.filter((h) => isAdmin || !h.adminOnly);
  const purchasingHubs = PURCHASING_HUBS.filter((h) => isAdmin || !h.adminOnly);
  const trimsHubs = TRIMS_HUBS.filter((h) => isAdmin || !h.adminOnly);
  const cuttingHubs = CUTTING_HUBS.filter((h) => isAdmin || !h.adminOnly);
  const qualityHubs = QUALITY_HUBS.filter((h) => isAdmin || !h.adminOnly);
  const maintenanceHubs = MAINTENANCE_HUBS.filter((h) => isAdmin || !h.adminOnly);
  const planningHubs = PLANNING_HUBS.filter((h) => isAdmin || !h.adminOnly);
  const callsHubs = CALLS_HUBS.filter((h) => isAdmin || !h.adminOnly);
  const dailyHubs = DAILY_HUBS.filter((h) => isAdmin || !h.adminOnly);
  const fgHubs = FG_HUBS.filter((h) => isAdmin || !h.adminOnly);
  const financeHubs = FINANCE_HUBS.filter((h) => isAdmin || !h.adminOnly);
  const reportsHubs = REPORTS_HUBS.filter((h) => isAdmin || !h.adminOnly);
  const mgmtHubs = MGMT_HUBS.filter((h) => isAdmin || !h.adminOnly);
  const homeHubs: NavHub[] = [
    ...(isAdmin ? [...(DEMO_MODE ? [] : [{ key: "users", label: "User management", icon: Settings as NavIcon, href: "/users" }]), { key: "settings", label: "Settings", icon: Sliders as NavIcon, href: "/settings", also: ["/ref"] }] : []),
  ];
  const HUBS_BY_MODULE: Record<string, NavHub[]> = { home: homeHubs, planning: planningHubs, calls: callsHubs, daily: dailyHubs, purchasing: purchasingHubs, trims: trimsHubs, cutting: cuttingHubs, quality: qualityHubs, maintenance: maintenanceHubs, fg: fgHubs, finance: financeHubs, reports: reportsHubs, mgmt: mgmtHubs, mms: visibleHubs, om: omHubs, costing: costingHubs, robot: robotHubs, styles: stylesHubs, sales: salesHubs, people: peopleHubs };
  const hubs: NavHub[] = HUBS_BY_MODULE[moduleKey] || [];

  const activeHub = hubs.find(h => hubContains(h, location));
  const [openHub, setOpenHub] = useState<string | null>(
    activeHub && activeHub.items ? activeHub.key : null
  );

  // Open the hub that owns the current page whenever the page changes
  useEffect(() => {
    if (activeHub && activeHub.items) setOpenHub(activeHub.key);
  }, [location]);

  const { data: metrics } = useGetDashboardMetrics({
    query: { queryKey: getGetDashboardMetricsQueryKey(), enabled: isAdmin },
  });

  const openDiscrepancies: number = isAdmin ? (metrics as any)?.openDiscrepancies ?? 0 : 0;

  const leaves: { href: string; label: string }[] = moduleKey === "purchasing" ? PURCHASING_HUBS.map((h) => ({ href: h.href as string, label: h.label })) : moduleKey === "trims" ? TRIMS_HUBS.map((h) => ({ href: h.href as string, label: h.label })) : moduleKey === "cutting" ? CUTTING_HUBS.map((h) => ({ href: h.href as string, label: h.label })) : moduleKey === "maintenance" ? MAINTENANCE_HUBS.map((h) => ({ href: h.href as string, label: h.label })) : moduleKey === "fg" ? FG_HUBS.map((h) => ({ href: h.href as string, label: h.label })) : moduleKey === "finance" ? FINANCE_HUBS.map((h) => ({ href: h.href as string, label: h.label })) : moduleKey === "reports" ? REPORTS_HUBS.map((h) => ({ href: h.href as string, label: h.label })) : moduleKey === "mgmt" ? MGMT_HUBS.flatMap((h) => h.items || (h.href ? [{ href: h.href, label: h.label }] : [])) : moduleKey === "quality" ? QUALITY_HUBS.flatMap((h) => h.items || (h.href ? [{ href: h.href, label: h.label }] : [])) : moduleKey === "mms" ? ALL_LEAVES : moduleKey === "om" ? OM_HUBS.flatMap(h => h.items ?? (h.href ? [{ href: h.href, label: h.label }] : [])) : moduleKey === "costing" ? COSTING_HUBS.flatMap((h) => h.items || (h.href ? [{ href: h.href, label: h.label }] : [])) : moduleKey === "robot" ? ROBOT_HUBS.flatMap((h) => h.items || (h.href ? [{ href: h.href, label: h.label }] : [])) : moduleKey === "styles" ? STYLES_HUBS.flatMap((h) => h.items || (h.href ? [{ href: h.href, label: h.label }] : [])) : moduleKey === "sales" ? SALES_HUBS.flatMap((h) => h.items || (h.href ? [{ href: h.href, label: h.label }] : [])) : moduleKey === "planning" ? PLANNING_HUBS.map((h) => ({ href: h.href as string, label: h.label })) : moduleKey === "calls" ? CALLS_HUBS.map((h) => ({ href: h.href as string, label: h.label })) : moduleKey === "daily" ? DAILY_HUBS.map((h) => ({ href: h.href as string, label: h.label })) : moduleKey === "people" ? PEOPLE_HUBS.flatMap((h) => h.items || (h.href ? [{ href: h.href, label: h.label }] : [])) : [];
  const activeLabel = leaves.find(n => n.href === location)?.label ?? MODULES.find(m => m.key === moduleKey)?.label ?? (moduleKey === "home" ? "BMA" : "BMA MMS");

  // Back goes one level up, never through the browser history: a page under another page (/a3/12 under /a3) goes to its parent,
  // a top-level page goes to where the module opens. It does not show on the module's own first page.
  const BACK_OVERRIDES: Record<string, string> = { "mms:/receive": "/expected" };
  const leafHrefs = new Set(leaves.map((l) => l.href));
  const backHref: string | null = (() => {
    // On a module's first page Back goes to Today (it used to disappear there, which made the first page feel like a dead end).
    if (!location || location === "/") return moduleKey === "home" ? null : "~/";
    const over = BACK_OVERRIDES[moduleKey + ":" + location];
    if (over) return over;
    const parts = location.split("/").filter(Boolean);
    while (parts.length > 1) {
      parts.pop();
      const candidate = "/" + parts.join("/");
      if (leafHrefs.has(candidate)) return candidate;
    }
    return "/";
  })();

  const hubBase = "w-full flex items-center gap-2.5 px-2.5 py-2.5 rounded-lg text-[13px] font-medium mb-0.5 transition-colors text-left";
  const activeStyle = { background: "rgba(0,102,0,0.08)", color: "#006600" };
  const idleStyle = { color: "var(--ink-3, #3a4a42)" };

  const deptModules = visibleModules(MODULES, isAdmin, myRoles);
  // Find any page: every module and every page inside it.
  const [paletteOpen, setPaletteOpen] = useState(false);
  const paletteItems: PaletteItem[] = useMemo(() => {
    const out: PaletteItem[] = [{ label: "Today", group: "Module", path: "/" }];
    for (const m of deptModules) {
      out.push({ label: m.label, group: "Module", path: m.base });
      for (const h of HUBS_BY_MODULE[m.key] || []) {
        const full = (href: string) => (href.startsWith("~") ? href.slice(1) : m.base + (href === "/" ? "" : href));
        if (h.href) { if (h.key !== "settings" && h.key !== "users") out.push({ label: h.label, group: m.label, path: full(h.href) }); }
        for (const l of h.items ?? []) out.push({ label: l.label, group: m.label + ", " + h.label, path: full(l.href) });
      }
    }
    if (isAdmin) { out.push({ label: "Settings", group: "Admin", path: "/settings" }); for (const [id, label] of SETTINGS_INDEX) out.push({ label, group: "Settings", path: "/settings#" + id }); }
    return out;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deptModules.length, isAdmin]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPaletteOpen((v) => !v); } };
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k);
  }, []);
  // The department headings open and close, and the menu remembers which are closed. The department you are in is always open.
  // With nothing saved yet, inside a module only that module's department is open, so a first visit is a short menu; on Today every department is open.
  const [closedDepts, setClosedDepts] = useState<string[]>(() => {
    try { const v = localStorage.getItem("bma-menu-closed"); if (v) return JSON.parse(v); } catch { /* not kept */ }
    return moduleKey === "home" ? [] : DEPT_GROUPS.map((g) => g.key);
  });
  const toggleDept = (k: string) => setClosedDepts((c) => { const n = c.includes(k) ? c.filter((x) => x !== k) : [...c, k]; try { localStorage.setItem("bma-menu-closed", JSON.stringify(n)); } catch { /* not kept */ } return n; });
  // The module you are in goes to the top of the menu: when a module opens (or the phone menu opens) the list scrolls so that module's name is the first thing you see.
  useEffect(() => {
    document.querySelectorAll<HTMLElement>("[data-sidebar-scroll]").forEach((box) => {
      const el = box.querySelector<HTMLElement>("[data-active-module]");
      if (el) box.scrollTop += el.getBoundingClientRect().top - box.getBoundingClientRect().top - 8;
    });
  }, [moduleKey, drawerOpen, deptModules.length]);

  const renderHubs = (list: NavHub[]) => list.map(hub => {
          const Icon = hub.icon;
          const hubActive = hubContains(hub, location);

          if (hub.href) {
            return (
              <Link
                key={hub.key}
                href={hub.href}
                onClick={() => setDrawerOpen(false)}
                className={hubBase + (hubActive ? " font-semibold" : " hover:bg-gray-50")}
                style={hubActive ? activeStyle : idleStyle}>
                <Icon size={16} strokeWidth={hubActive ? 2 : 1.7} />
                {hub.label}
              </Link>
            );
          }

          const isOpen = openHub === hub.key;
          return (
            <div key={hub.key}>
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => setOpenHub(isOpen ? null : hub.key)}
                className={hubBase + (hubActive ? " font-semibold" : " hover:bg-gray-50")}
                style={hubActive ? activeStyle : idleStyle}>
                <Icon size={16} strokeWidth={hubActive ? 2 : 1.7} />
                {hub.label}
                <span className="ml-auto flex items-center gap-1.5">
                  {hub.key === "stock" && !isOpen && <NavBadge count={openDiscrepancies} color="bg-red-500" />}
                  <ChevronDown size={14} className={"transition-transform " + (isOpen ? "rotate-180" : "")} />
                </span>
              </button>

              {isOpen && (
                <div className="ml-[18px] mb-1.5 pl-3 border-l"
                  style={{ borderColor: "rgba(12,21,16,0.10)" }}>
                  {(hub.items ?? []).map(leaf => {
                    const leafActive = location === leaf.href || (leaf.href.length > 1 && location.startsWith(leaf.href + "/"));
                    return (
                      <Link
                        key={leaf.href}
                        href={leaf.href}
                        onClick={() => setDrawerOpen(false)}
                        className={"flex items-center gap-2 px-2.5 py-1.5 rounded-md text-[12.5px] mb-0.5 transition-colors " + (leafActive ? "font-semibold" : "hover:bg-gray-50")}
                        style={leafActive
                          ? { color: "#006600", background: "rgba(0,102,0,0.07)" }
                          : { color: "var(--ink-4, #6b7a72)" }
                        }>
                        {leaf.label}
                        {leaf.href === "/stocktake" && <NavBadge count={openDiscrepancies} color="bg-red-500" />}
                      </Link>
                    );
                  })}
                </div>
              )}
            </div>
          );
        });

  const SidebarContent = () => (
    <>
      {/* Brand */}
      <div className="flex items-center gap-3 px-4 py-3 border-b"
        style={{ borderColor: "rgba(12,21,16,0.08)" }}>
        <BrandLogo className="h-8 w-auto" />
        <span className="text-[13px] font-semibold leading-tight" style={{ color: "var(--ink-3, #3a4a42)" }}>{moduleKey === "home" ? null : (MODULES.find((m) => m.key === moduleKey)?.label ?? "BMA")}</span>
      </div>

      {/* Departments: always listed, so any department is one click away from any page. The department you are in opens to show its own pages. */}
      <div className="px-3 pt-3 pb-3">
        <button type="button" onClick={() => { setPaletteOpen(true); setDrawerOpen(false); }} className="mb-2 flex min-h-[40px] w-full items-center gap-2 rounded-lg border border-gray-200 px-2.5 text-left text-[13px] text-gray-500 hover:bg-gray-50" data-testid="menu-search"><Search size={15} />Find a page or order<kbd className="ml-auto rounded border border-gray-200 px-1 text-[11px] text-gray-400">Ctrl K</kbd></button>
        <Link href="~/" onClick={() => setDrawerOpen(false)} className={hubBase + (moduleKey === "home" ? " font-semibold" : " hover:bg-gray-50")} style={moduleKey === "home" ? activeStyle : idleStyle} data-testid="nav-today">
          <LayoutGrid size={16} strokeWidth={moduleKey === "home" ? 2 : 1.7} />
          Today
        </Link>
        {DEPT_GROUPS.map((g) => {
          const list = deptModules.filter((m) => m.dept === g.key);
          if (!list.length) return null;
          const hasActive = list.some((m) => m.key === moduleKey);
          const closed = closedDepts.includes(g.key) && !hasActive;
          return (
            <div key={g.key} className="mt-2" data-testid={"dept-" + g.key}>
              <button type="button" onClick={() => toggleDept(g.key)} aria-expanded={!closed} className="mb-1 flex w-full items-center justify-between rounded px-2 py-1.5 text-left hover:bg-gray-50" data-testid={"dept-toggle-" + g.key}>
                <span className="text-[11px] font-semibold " style={{ color: "var(--ink-4, #5f6e66)" }}>{g.label}</span>
                <ChevronDown size={12} className={"text-gray-400 transition-transform " + (closed ? "-rotate-90" : "")} />
              </button>
              {!closed && list.map((m) => {
                const MIcon = m.icon as any;
                const active = m.key === moduleKey;
                return (
                  <div key={m.key} data-active-module={active ? "true" : undefined}>
                    <Link href={"~" + m.base} onClick={() => setDrawerOpen(false)} className={hubBase + (active ? " font-semibold" : " hover:bg-gray-50")} style={active ? activeStyle : idleStyle} data-testid={"nav-" + m.key}>
                      <MIcon size={16} strokeWidth={active ? 2 : 1.7} />
                      {m.label}
                    </Link>
                  </div>
                );
              })}
            </div>
          );
        })}
        {isAdmin && (
          <div className="mt-3">
            <div className="text-[11px] font-semibold  px-2 mb-1" style={{ color: "var(--ink-4, #5f6e66)" }}>Admin</div>
            {renderHubs(homeHubs.concat(moduleKey === "mms" ? hubs.filter((h) => h.key === "settings") : []).filter((h, i, a) => a.findIndex((x) => x.key === h.key) === i))}
          </div>
        )}
        {/* Room below the last module, so any module can be scrolled right up to the top of the menu. */}
        <div aria-hidden="true" style={{ height: "calc(100vh - 140px)" }} />
      </div>
    </>
  );

  return (
    <div className="min-h-screen flex" style={{ background: "var(--canvas, #f7f8f6)" }}>

      {/* ── Desktop Sidebar (hidden on mobile) ── */}
      <aside data-sidebar-scroll="true" className="w-[240px] shrink-0 flex-col bg-white border-r no-print hidden md:flex sticky top-0 h-screen overflow-y-auto self-start"
        style={{ borderColor: "rgba(12,21,16,0.08)" }}>
        {SidebarContent()}
      </aside>

      {/* ── Mobile Drawer Overlay ── */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-50 md:hidden"
          onClick={() => setDrawerOpen(false)}
          style={{ background: "rgba(0,0,0,0.4)" }}
        >
          <div
            data-sidebar-scroll="true" className="absolute left-0 top-0 h-full w-[260px] bg-white flex flex-col overflow-y-auto"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b"
              style={{ borderColor: "rgba(12,21,16,0.08)" }}>
              <span className="text-sm font-semibold" style={{ color: "var(--ink-1, #0c1510)" }}>Menu</span>
              <button onClick={() => setDrawerOpen(false)} className="p-1 rounded hover:bg-gray-100">
                <X size={18} />
              </button>
            </div>
            {SidebarContent()}
          </div>
        </div>
      )}

      {/* ── Main ── */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top bar */}
        <header className="sticky top-0 z-40 no-print"
          style={{ background: "#006600", borderBottom: "1px solid rgba(255,255,255,0.08)" }}>
          <div className="flex items-center justify-between px-4 md:px-6 h-12">
            <div className="flex items-center gap-3">
              {/* Hamburger — mobile only */}
              <button
                className="md:hidden p-1 rounded text-white/80 hover:text-white hover:bg-white/10 transition-colors"
                onClick={() => setDrawerOpen(true)}
              >
                <Menu size={20} />
              </button>
              {backHref && (
                <Link
                  href={backHref}
                  aria-label="Back one level"
                  title="Back one level"
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-xs font-medium text-white/90 transition-colors hover:bg-white/10 hover:text-white">
                  <ArrowLeft size={16} />
                  <span>Back</span>
                </Link>
              )}
              <div className="text-[14px] font-semibold text-white">{activeLabel}</div>
            </div>
            <div className="flex items-center gap-2 text-white">
              <span className="hidden max-w-[220px] truncate text-xs text-white/80 sm:inline">
                {who?.email || who?.name || "Signed in"}
              </span>
              <CallsBell />
              <BirthdayCallout />
              <div className="hidden sm:block"><DisplaySize /></div>
              <HelpButton moduleKey={moduleKey} location={location} />
              <div className="hidden sm:block"><InstallApp variant="header" /></div>
              {!DEMO_MODE && <button
                type="button"
                onClick={() => signOut({ redirectUrl: basePath || "/" })}
                className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium text-white/90 transition-colors hover:bg-white/10 hover:text-white"
                aria-label="Sign out"
              >
                <LogOut size={14} />
                <span className="hidden sm:inline">Sign out</span>
              </button>}
            </div>
          </div>
          {moduleKey !== "home" && <NavTabs hubs={hubs.filter((h) => h.key !== "settings" && h.key !== "users")} location={location} />}
        </header>

        <OfflineBanner />
        <CommandPalette items={paletteItems} open={paletteOpen} onClose={() => setPaletteOpen(false)} />
        {/* Page content — extra bottom padding on mobile for bottom nav */}
        <main className="flex-1 p-4 md:p-6 overflow-auto pb-20 md:pb-6">
          {isAdmin && moduleKey !== "home" && (SETTINGS_PAGES[moduleKey] || []).indexOf(location) >= 0 && (
            <div className="no-print mb-4 rounded border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700">
              Customers, garment types, lines and operators are managed in{" "}
              <Link href="~/settings" className="font-medium underline" style={{ color: "#006600" }}>Settings</Link>.
            </div>
          )}
          {/* Every department opens on its dashboard: a few numbers with the change on last week, a chart, and what needs attention. Only on the module's first page. */}
          {location === "/" && DASH_MODULES.has(moduleKey) && <ModuleDashboard moduleKey={moduleKey} tiles={!OVERVIEW_FIRST.has(moduleKey)} />}
          {children}
        </main>
      </div>

      {/* ── Phone bar for every module except the stores, which have their own: Today, Scan, Calls, Menu ── */}
      {moduleKey !== "mms" && <PhoneBar onMenu={() => setDrawerOpen(true)} />}

      {/* ── Mobile Bottom Nav ── */}
      {moduleKey === "mms" && (
      <nav className="fixed bottom-0 left-0 right-0 z-40 md:hidden no-print border-t bg-white"
        style={{ borderColor: "rgba(12,21,16,0.10)" }}>
        <div className="grid grid-cols-5 h-14">
          {NAV_BOTTOM.map(({ href, label, icon: Icon }) => {
            const isActive = location === href;
            return (
              <Link
                key={href}
                href={href}
                className="flex flex-col items-center justify-center gap-0.5 h-full transition-colors"
                style={isActive
                  ? { color: "#006600" }
                  : { color: "var(--ink-4, #6b7a72)" }
                }>
                <Icon size={18} strokeWidth={isActive ? 2.2 : 1.6} />
                <span className="text-[11px] font-medium leading-none">{label}</span>
                {href === "/stocktake" && openDiscrepancies > 0 && (
                  <span className="absolute top-1 w-1.5 h-1.5 rounded-full bg-red-500" />
                )}
              </Link>
            );
          })}
        </div>
      </nav>
      )}

    </div>
  );
}
