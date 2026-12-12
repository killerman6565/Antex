import { Suspense, lazy, useState, type ReactNode } from "react";
import { Link, Route, Switch, useLocation, Redirect } from "wouter";
import { usePermissions } from "@/lib/permissions";
import { PageBoundary } from "@/components/error-boundary";
import { BRAND_NAME } from "@/lib/brand";
import NotFound from "@/pages/not-found";
import { WeeklyBackup } from "./backup";

// The Antex app: one shell (top bar and page area) and a page for each job. The tablet and the factory-floor screen run full screen without the shell.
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

const NAV: { to: string; label: string; match: RegExp; admin?: boolean }[] = [
  { to: "/", label: "Today", match: /^\/$/ },
  { to: "/orders", label: "Orders", match: /^\/orders/ },
  { to: "/inbox", label: "Inbox", match: /^\/inbox/ },
  { to: "/planning", label: "Planning", match: /^\/planning/ },
  { to: "/packing", label: "Packing", match: /^\/packing/ },
  { to: "/stock", label: "Finished stock", match: /^\/stock/ },
  { to: "/materials", label: "Raw materials", match: /^\/materials/ },
  { to: "/dispatch", label: "Dispatch", match: /^\/dispatch/ },
  { to: "/reports", label: "Reports", match: /^\/reports/ },
  { to: "/masters", label: "Masters", match: /^\/masters/, admin: true },
];

const Loading = () => <div className="p-6 text-sm text-gray-500" role="status">Loading...</div>;

function Shell({ children }: { children: ReactNode }) {
  const [loc] = useLocation(); const { isAdmin } = usePermissions(); const [open, setOpen] = useState(false);
  return (
    <div className="min-h-screen bg-gray-50 text-gray-900">
      <header className="sticky top-0 z-30 border-b border-gray-200 bg-white print:hidden">
        <div className="mx-auto flex max-w-[1500px] items-center gap-3 px-3 py-2">
          <Link href="/" className="flex items-baseline gap-2 whitespace-nowrap" aria-label={BRAND_NAME + " home"}><span className="text-xl font-bold tracking-tight text-primary">{BRAND_NAME}</span><span className="hidden text-xs text-gray-500 sm:inline">Production</span></Link>
          <button type="button" className="ml-auto rounded border border-gray-300 px-2 py-1 text-sm lg:hidden" aria-expanded={open} onClick={() => setOpen((o) => !o)}>Menu</button>
          <nav className={(open ? "flex" : "hidden") + " absolute left-0 right-0 top-full flex-col gap-1 border-b border-gray-200 bg-white p-3 lg:static lg:flex lg:flex-1 lg:flex-row lg:flex-wrap lg:items-center lg:gap-1 lg:border-0 lg:p-0"} aria-label="Main">
            {NAV.filter((n) => !n.admin || isAdmin).map((n) => <Link key={n.to} href={n.to} onClick={() => setOpen(false)} className={"rounded-md px-3 py-1.5 text-sm font-medium " + (n.match.test(loc) ? "bg-primary text-white" : "text-gray-700 hover:bg-gray-100")}>{n.label}</Link>)}
            <span className="hidden flex-1 lg:block" />
            <Link href="/tablet" className="rounded-md border border-gray-300 px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-100">Tablet</Link>
            <Link href="/tv" className="rounded-md border border-gray-300 px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-100">Floor screen</Link>
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-[1500px] p-3 sm:p-4"><PageBoundary>{children}</PageBoundary></main>
      <footer className="mx-auto max-w-[1500px] px-4 pb-6 text-xs text-gray-600 print:hidden">Built by BMA for Antex. Your data stays yours: every table can be downloaded under Masters. <WeeklyBackup /></footer>
    </div>
  );
}

export default function AxApp() {
  return (
    <Suspense fallback={<Loading />}>
      <Switch>
        <Route path="/tablet/:dept?">{(p: { dept?: string }) => <Tablet dept={p.dept || ""} />}</Route>
        <Route path="/tv/:dept?">{(p: { dept?: string }) => <Tv dept={p.dept || ""} />}</Route>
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
              <Route path="/kiosk"><Redirect to="/tablet" /></Route>
              <Route component={NotFound} />
            </Switch>
          </Shell>
        </Route>
      </Switch>
    </Suspense>
  );
}
