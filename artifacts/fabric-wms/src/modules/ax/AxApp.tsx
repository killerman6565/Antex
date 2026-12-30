import { setWords, type Words } from "@/lib/words";
import { axApi } from "./shared";
import { Component, Suspense, lazy, useEffect, useState, type ComponentType, type ReactNode } from "react";
import { Link, Route, Switch, Redirect, useLocation } from "wouter";
import { GROUPS } from "./platform/navData";
import { ArrowLeft } from "lucide-react";
import { usePermissions, AdminOnly } from "@/lib/permissions";
import { PageBoundary } from "@/components/error-boundary";
import { PageHead } from "@/components/erp";
import { BRAND_NAME } from "@/lib/brand";
import { AntexLogo } from "./brand/logo";
import NotFound from "@/pages/not-found";
import { WeeklyBackup } from "./backup";
import { ModeProvider, ModeToggle } from "./mode";
import { SideNav, TabRow, BottomBar, MoreSheet, useBadges } from "./platform/Nav";
import { Finder } from "./platform/Finder";
import { HelpButton } from "./platform/HelpPanel";
import { BackupCard } from "./platform/BackupCard";
import { AuditCard } from "./platform/AuditCard";
import { warmFromEvent } from "./prefetch";
import { SkeletonBlock } from "@/components/skeleton-rows";
import { PageSuspense } from "@/components/page-suspense";
import { lazyRetry } from "@/lib/lazyRetry";

// The Antex app: one shell (top bar on a desktop, bottom bar and menu sheet on a phone) and a page for each job. The tablet and the factory-floor screen run full screen without the shell.
const Home = lazyRetry(() => import("./pages/Home"));
const Orders = lazyRetry(() => import("./pages/Orders"));
const OrderNew = lazyRetry(() => import("./pages/OrderNew"));
const OrderDetail = lazyRetry(() => import("./pages/OrderDetail"));
const Inbox = lazyRetry(() => import("./pages/Inbox"));
const Planning = lazyRetry(() => import("./pages/Planning"));
const JobCard = lazyRetry(() => import("./pages/JobCard"));
const Tablet = lazyRetry(() => import("./pages/Tablet"));
const Workshop = lazyRetry(() => import("./pages/Workshop"));
const Tv = lazyRetry(() => import("./pages/Tv"));
const Packing = lazyRetry(() => import("./pages/Packing"));
const Stock = lazyRetry(() => import("./pages/Stock"));
const Dispatch = lazyRetry(() => import("./pages/Dispatch"));
const AgentNote = lazyRetry(() => import("./packing/AgentNote"));
const PlaceCount = lazyRetry(() => import("./packing/PlaceCount"));
const Materials = lazyRetry(() => import("./pages/Materials"));
const Reports = lazyRetry(() => import("./pages/Reports"));
const WeeklySheet = lazyRetry(() => import("./pages/WeeklySheet"));
const Masters = lazyRetry(() => import("./pages/Masters"));
const People = lazyRetry(() => import("./pages/People"));
const Shift = lazyRetry(() => import("./pages/Shift"));
const Morning = lazyRetry(() => import("./pages/Morning"));
const Costing = lazyRetry(() => import("./pages/Costing"));
const Purchasing = lazyRetry(() => import("./pages/Purchasing"));
const Care = lazyRetry(() => import("./pages/Care"));
const Trace = lazyRetry(() => import("./pages/Trace"));
const Quality = lazyRetry(() => import("./pages/Quality"));
const Dashboards = lazyRetry(() => import("./dash/Dashboards"));

// Parts other builders make. import.meta.glob finds them only if the file exists, so a missing one leaves a gap in the header and never breaks the build.
const optional = (found: Record<string, () => Promise<unknown>>) => { const k = Object.keys(found)[0]; return k ? lazy(found[k] as () => Promise<{ default: ComponentType<any> }>) : null; };
const CallsBell = optional(import.meta.glob("./care/CallsBell.tsx"));
const ScanBox = optional(import.meta.glob("./orders/ScanBox.tsx"));
// A part that fails to load or draw must not take the menu down with it.
class Quiet extends Component<{ children: ReactNode }, { bad: boolean }> { state = { bad: false }; static getDerivedStateFromError() { return { bad: true }; } render() { return this.state.bad ? null : this.props.children; } }
const Slot = ({ C, className = "" }: { C: ComponentType<any> | null; className?: string }) => (C ? <Quiet><Suspense fallback={null}><C className={className} /></Suspense></Quiet> : null);

const Loading = () => <div className="p-4 md:p-6"><SkeletonBlock tiles={4} chartHeight={240} /></div>;

function Shell({ children }: { children: ReactNode }) {
  const { isAdmin } = usePermissions(); const badges = useBadges();
  const [loc] = useLocation(); const label = (GROUPS.flatMap((g) => g.items).find((i) => i.match.test(loc)) || { label: BRAND_NAME }).label;
  const [more, setMore] = useState(false); const [finding, setFinding] = useState(false);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setFinding((f) => !f); } };
    document.addEventListener("keydown", key); return () => document.removeEventListener("keydown", key);
  }, []);
  return (
    <div className="flex min-h-screen overflow-x-clip bg-[var(--canvas,#f7f8f6)] text-gray-900 print:min-h-0 print:bg-white" onPointerOver={warmFromEvent} onFocusCapture={warmFromEvent} onTouchStart={warmFromEvent}>
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-[90] focus:rounded focus:bg-white focus:p-2">Skip to the page</a>
      <aside className="sticky top-0 hidden h-screen w-[240px] shrink-0 flex-col self-start overflow-y-auto border-r bg-white md:flex print:hidden" style={{ borderColor: "rgba(12,21,16,0.08)" }}>
        <Link href="/" className="flex h-12 shrink-0 items-center gap-2 border-b px-4" style={{ borderColor: "rgba(12,21,16,0.08)" }} aria-label={BRAND_NAME + " home"}><AntexLogo height={24} colour="#006600" /><span className="text-xs text-gray-600">production</span></Link>
        <SideNav isAdmin={isAdmin} badges={badges} />
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 print:hidden" style={{ background: "#006600" }}>
          <div className="flex min-h-[48px] flex-wrap items-center gap-2 px-3 py-1 md:px-6">
            <Link href="/" className="flex min-h-[44px] pointer-coarse:min-h-12 items-center text-lg font-bold tracking-tight text-white md:hidden" aria-label={BRAND_NAME + " home"}><AntexLogo height={22} colour="#ffffff" /></Link>
            {loc !== "/" && <button type="button" onClick={() => window.history.back()} aria-label="Back one level" title="Back one level" className="hidden items-center gap-1 rounded-md px-2 py-1.5 text-xs font-medium pointer-coarse:min-h-12 text-white/90 transition-colors hover:bg-white/10 hover:text-white md:inline-flex"><ArrowLeft size={16} />Back</button>}
            <span className="hidden text-[14px] font-semibold text-white md:inline">{label}</span>
            <span className="flex-1" />
            <div className="flex flex-wrap items-center gap-2 md:pointer-fine:[&_button]:!min-h-[34px] md:pointer-fine:[&_button]:!py-1 md:pointer-fine:[&_button]:!text-xs md:pointer-fine:[&_input]:!min-h-[34px] md:pointer-fine:[&_input]:!py-1 md:pointer-fine:[&_input]:!text-xs">
              <Slot C={ScanBox} className="hidden md:block" />
              <Slot C={CallsBell} />
              <button type="button" onClick={() => setFinding(true)} aria-label="Find (Ctrl K)" className="inline-flex min-h-[44px] pointer-coarse:min-h-12 items-center gap-1 rounded-md border border-white/30 bg-white px-3 text-sm font-medium text-gray-700 hover:bg-gray-100">Find<kbd className="hidden text-xs text-gray-500 lg:inline">Ctrl K</kbd></button>
              <HelpButton />
              <span className="hidden md:inline"><ModeToggle /></span>
            </div>
          </div>
          <TabRow isAdmin={isAdmin} />
        </header>
        <main id="main" className="min-w-0 flex-1 p-3 pb-24 sm:p-4 md:p-6 md:pb-6"><PageBoundary><PageSuspense>{children}</PageSuspense></PageBoundary></main>
        <footer className="px-4 pb-24 text-xs text-gray-600 md:pb-6 md:px-6 print:hidden">Built by BMA for Antex. Your data stays yours: every table can be downloaded under Settings. <WeeklyBackup /></footer>
      </div>
      <BottomBar badges={badges} onMore={() => setMore(true)} />
      <MoreSheet open={more} onClose={() => setMore(false)} isAdmin={isAdmin} badges={badges} onFind={() => setFinding(true)} extra={<Slot C={ScanBox} />} />
      <Finder open={finding} onClose={() => setFinding(false)} />
    </div>
  );
}

function Admin() {
  return <AdminOnly><PageHead title="Backups and history" sub="Copies of all of Antex's data, and a record of who did what." /><div className="space-y-4"><BackupCard /><AuditCard /></div></AdminOnly>;
}

export default function AxApp() {
  // Antex's own words (Settings, Words) are read once; the screen is drawn again with them
  const [words, setRead] = useState("");
  useEffect(() => { const read = () => { axApi<{ words?: Words }>("/settings").then((s) => { setWords(s.words); setRead(JSON.stringify(s.words || {})); }).catch(() => { /* the usual words */ }); }; read(); window.addEventListener("ax-words", read); return () => window.removeEventListener("ax-words", read); }, []);
  return (
    <ModeProvider key={words === "{}" ? "" : words}><Suspense fallback={<Loading />}>
      <Switch>
        <Route path="/tablet/:dept?">{(p: { dept?: string }) => <Tablet dept={p.dept || ""} />}</Route>
        <Route path="/workshop"><Workshop /></Route>
        <Route path="/tv/:dept?">{(p: { dept?: string }) => <Tv dept={p.dept || ""} />}</Route>
        <Route path="/planning/job/:id/print">{(p: { id: string }) => <JobCard id={p.id} print />}</Route>
        <Route>
          <Shell>
            <Switch>
              <Route path="/"><Home /></Route>
              <Route path="/dash/:mod">{(p: { mod: string }) => <Dashboards mod={p.mod} />}</Route>
              <Route path="/inbox"><Inbox /></Route>
              <Route path="/orders"><Orders /></Route>
              <Route path="/orders/new" component={OrderNew} />
              <Route path="/orders/:id">{(p: { id: string }) => <OrderDetail id={p.id} />}</Route>
              <Route path="/planning"><Planning /></Route>
              <Route path="/planning/job/:id">{(p: { id: string }) => <JobCard id={p.id} />}</Route>
              <Route path="/packing"><Packing /></Route>
              <Route path="/stock/count/:place">{(p: { place: string }) => <PlaceCount place={p.place} />}</Route>
              <Route path="/stock"><Stock /></Route>
              <Route path="/materials/:code?">{(p: { code?: string }) => <Materials code={p.code || ""} />}</Route>
              <Route path="/dispatch/agent"><AgentNote /></Route>
              <Route path="/dispatch/:id?">{(p: { id?: string }) => <Dispatch id={p.id || ""} />}</Route>
              <Route path="/reports/:tab?">{(p: { tab?: string }) => <Reports tab={p.tab || ""} />}</Route>
              <Route path="/weekly"><WeeklySheet /></Route>
              <Route path="/masters/:tab?">{(p: { tab?: string }) => <Masters tab={p.tab || ""} />}</Route>
              <Route path="/admin"><Admin /></Route>
              <Route path="/quality/:tab?">{(p: { tab?: string }) => <Quality tab={p.tab || ""} />}</Route>
              <Route path="/trace/:code?">{(p: { code?: string }) => <Trace code={p.code || ""} />}</Route>
              <Route path="/care/:tab?">{(p: { tab?: string }) => <Care tab={p.tab || ""} />}</Route>
              <Route path="/purchasing/:tab?">{(p: { tab?: string }) => <Purchasing tab={p.tab || ""} />}</Route>
              <Route path="/costing/:tab?">{(p: { tab?: string }) => <Costing tab={p.tab || ""} />}</Route>
              <Route path="/morning"><Morning /></Route>
              <Route path="/shift/:tab?">{(p: { tab?: string }) => <Shift tab={p.tab || ""} />}</Route>
              <Route path="/people/:tab?">{(p: { tab?: string }) => <People tab={p.tab || ""} />}</Route>
              <Route path="/kiosk"><Redirect to="/tablet" /></Route>
              <Route component={NotFound} />
            </Switch>
          </Shell>
        </Route>
      </Switch>
    </Suspense></ModeProvider>
  );
}
