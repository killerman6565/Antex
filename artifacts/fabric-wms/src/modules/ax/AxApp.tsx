import { Component, Suspense, lazy, useEffect, useState, type ComponentType, type ReactNode } from "react";
import { Link, Route, Switch, Redirect } from "wouter";
import { usePermissions, AdminOnly } from "@/lib/permissions";
import { PageBoundary } from "@/components/error-boundary";
import { PageHead } from "@/components/erp";
import { BRAND_NAME } from "@/lib/brand";
import NotFound from "@/pages/not-found";
import { WeeklyBackup } from "./backup";
import { ModeProvider, ModeToggle } from "./mode";
import { TopNav, BottomBar, MoreSheet, useBadges } from "./platform/Nav";
import { Finder } from "./platform/Finder";
import { HelpButton } from "./platform/HelpPanel";
import { BackupCard } from "./platform/BackupCard";
import { AuditCard } from "./platform/AuditCard";

// The Antex app: one shell (top bar on a desktop, bottom bar and menu sheet on a phone) and a page for each job. The tablet and the factory-floor screen run full screen without the shell.
const Home = lazy(() => import("./pages/Home"));
const Orders = lazy(() => import("./pages/Orders"));
const OrderNew = lazy(() => import("./pages/OrderNew"));
const OrderDetail = lazy(() => import("./pages/OrderDetail"));
const Inbox = lazy(() => import("./pages/Inbox"));
const Planning = lazy(() => import("./pages/Planning"));
const JobCard = lazy(() => import("./pages/JobCard"));
const Tablet = lazy(() => import("./pages/Tablet"));
const Tv = lazy(() => import("./pages/Tv"));
const Packing = lazy(() => import("./pages/Packing"));
const Stock = lazy(() => import("./pages/Stock"));
const Dispatch = lazy(() => import("./pages/Dispatch"));
const Materials = lazy(() => import("./pages/Materials"));
const Reports = lazy(() => import("./pages/Reports"));
const Masters = lazy(() => import("./pages/Masters"));
const People = lazy(() => import("./pages/People"));
const Shift = lazy(() => import("./pages/Shift"));
const Costing = lazy(() => import("./pages/Costing"));
const Purchasing = lazy(() => import("./pages/Purchasing"));
const Care = lazy(() => import("./pages/Care"));
const Trace = lazy(() => import("./pages/Trace"));
const Quality = lazy(() => import("./pages/Quality"));
const PublicStatus = lazy(() => import("./orders/PublicStatus"));

// Parts other builders make. import.meta.glob finds them only if the file exists, so a missing one leaves a gap in the header and never breaks the build.
const optional = (found: Record<string, () => Promise<unknown>>) => { const k = Object.keys(found)[0]; return k ? lazy(found[k] as () => Promise<{ default: ComponentType<any> }>) : null; };
const CallsBell = optional(import.meta.glob("./care/CallsBell.tsx"));
const ScanBox = optional(import.meta.glob("./orders/ScanBox.tsx"));
// A part that fails to load or draw must not take the menu down with it.
class Quiet extends Component<{ children: ReactNode }, { bad: boolean }> { state = { bad: false }; static getDerivedStateFromError() { return { bad: true }; } render() { return this.state.bad ? null : this.props.children; } }
const Slot = ({ C, className = "" }: { C: ComponentType<any> | null; className?: string }) => (C ? <Quiet><Suspense fallback={null}><C className={className} /></Suspense></Quiet> : null);

const Loading = () => <div className="p-6 text-sm text-gray-500" role="status">Loading...</div>;

function Shell({ children }: { children: ReactNode }) {
  const { isAdmin } = usePermissions(); const badges = useBadges();
  const [more, setMore] = useState(false); const [finding, setFinding] = useState(false);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setFinding((f) => !f); } };
    document.addEventListener("keydown", key); return () => document.removeEventListener("keydown", key);
  }, []);
  return (
    <div className="min-h-screen overflow-x-clip bg-gray-50 text-gray-900">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-[90] focus:rounded focus:bg-white focus:p-2">Skip to the page</a>
      <header className="sticky top-0 z-30 border-b border-gray-200 bg-white print:hidden">
        <div className="mx-auto flex max-w-[1500px] flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2">
          <Link href="/" className="mr-1 flex min-h-[44px] items-center gap-2 whitespace-nowrap" aria-label={BRAND_NAME + " home"}><span className="text-xl font-bold tracking-tight text-primary">{BRAND_NAME}</span><span className="hidden text-xs text-gray-500 xl:inline">Production</span></Link>
          <TopNav isAdmin={isAdmin} badges={badges} />
          <span className="flex-1 md:hidden" />
          <Slot C={ScanBox} className="hidden md:block" />
          <Slot C={CallsBell} />
          <button type="button" onClick={() => setFinding(true)} aria-label="Find (Ctrl K)" className="inline-flex min-h-[44px] items-center gap-1 rounded-md border border-gray-300 bg-white px-3 text-sm font-medium text-gray-700 hover:bg-gray-100"><span aria-hidden>&#128269;</span><span className="hidden sm:inline md:hidden xl:inline">Find</span><kbd className="ml-1 hidden rounded border border-gray-300 px-1 text-xs text-gray-600 xl:inline">Ctrl K</kbd></button>
          <HelpButton />
          <span className="hidden md:inline"><ModeToggle /></span>
        </div>
      </header>
      <main id="main" className="mx-auto min-w-0 max-w-[1500px] p-3 pb-24 sm:p-4 md:pb-4"><PageBoundary>{children}</PageBoundary></main>
      <footer className="mx-auto max-w-[1500px] px-4 pb-24 text-xs text-gray-600 md:pb-6 print:hidden">Built by BMA for Antex. Your data stays yours: every table can be downloaded under Masters. <WeeklyBackup /></footer>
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
  return (
    <ModeProvider><Suspense fallback={<Loading />}>
      <Switch>
        <Route path="/tablet/:dept?">{(p: { dept?: string }) => <Tablet dept={p.dept || ""} />}</Route>
        <Route path="/tv/:dept?">{(p: { dept?: string }) => <Tv dept={p.dept || ""} />}</Route>
        <Route path="/status/:token">{(p: { token: string }) => <PublicStatus token={p.token} />}</Route>
        <Route path="/planning/job/:id/print">{(p: { id: string }) => <JobCard id={p.id} print />}</Route>
        <Route>
          <Shell>
            <Switch>
              <Route path="/"><Home /></Route>
              <Route path="/inbox"><Inbox /></Route>
              <Route path="/orders"><Orders /></Route>
              <Route path="/orders/new" component={OrderNew} />
              <Route path="/orders/:id">{(p: { id: string }) => <OrderDetail id={p.id} />}</Route>
              <Route path="/planning"><Planning /></Route>
              <Route path="/planning/job/:id">{(p: { id: string }) => <JobCard id={p.id} />}</Route>
              <Route path="/packing"><Packing /></Route>
              <Route path="/stock"><Stock /></Route>
              <Route path="/materials/:code?">{(p: { code?: string }) => <Materials code={p.code || ""} />}</Route>
              <Route path="/dispatch/:id?">{(p: { id?: string }) => <Dispatch id={p.id || ""} />}</Route>
              <Route path="/reports/:tab?">{(p: { tab?: string }) => <Reports tab={p.tab || ""} />}</Route>
              <Route path="/masters/:tab?">{(p: { tab?: string }) => <Masters tab={p.tab || ""} />}</Route>
              <Route path="/admin"><Admin /></Route>
              <Route path="/quality/:tab?">{(p: { tab?: string }) => <Quality tab={p.tab || ""} />}</Route>
              <Route path="/trace/:code?">{(p: { code?: string }) => <Trace code={p.code || ""} />}</Route>
              <Route path="/care/:tab?">{(p: { tab?: string }) => <Care tab={p.tab || ""} />}</Route>
              <Route path="/purchasing/:tab?">{(p: { tab?: string }) => <Purchasing tab={p.tab || ""} />}</Route>
              <Route path="/costing/:tab?">{(p: { tab?: string }) => <Costing tab={p.tab || ""} />}</Route>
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
