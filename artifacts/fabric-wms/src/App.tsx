import { Suspense, lazy, useEffect, useMemo } from "react";
import { DEMO_MODE } from "@/lib/demo";
import { ErrorBoundary } from "@/components/error-boundary";
import { ClerkProvider, SignIn, SignUp, useAuth } from "@clerk/react";
import { Switch, Route, Redirect, Router as WouterRouter, useLocation } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/not-found";
import { HomePage } from "@/shell/home";
import { Layout } from "@/components/layout";
import { AuthGateway } from "@/components/auth-gateway";
import { InstallApp } from "@/components/install-app";
import { setClerkTokenGetter } from "@/lib/auth-fetch";
import { PermissionsProvider, AdminOnly, usePermissions, usePerms } from "@/lib/permissions";
import { PageBoundary } from "@/components/error-boundary";
import { ModulePlaceholder } from "@/shell/module-placeholder";
import { DEFAULT_MODULE_PATH } from "@/shell/modules";

// Each page is downloaded when it is first opened, not with the first screen. The fabric stores pages and Settings
// were all in the first download before; the other apps already loaded this way.
const SettingsPage = lazy(() => import("@/shell/settings"));
const Dashboard = lazy(() => import("@/pages/dashboard"));
const Stock = lazy(() => import("@/pages/stock"));
const Receive = lazy(() => import("@/pages/receive"));
const Issue = lazy(() => import("@/pages/issue"));
const Scorecard = lazy(() => import("@/pages/scorecard"));
const History = lazy(() => import("@/pages/history"));
const Pricing = lazy(() => import("@/pages/pricing"));
const StockTake = lazy(() => import("@/pages/stocktake"));
const Dispatch = lazy(() => import("@/pages/dispatch"));
const Items = lazy(() => import("@/pages/Items"));
const Ledger = lazy(() => import("@/pages/Ledger"));
const Valuation = lazy(() => import("@/pages/Valuation"));
const Rtv = lazy(() => import("@/pages/Rtv"));
const Adjustments = lazy(() => import("@/pages/Adjustments"));
const Transfers = lazy(() => import("@/pages/Transfers"));
const MaterialSales = lazy(() => import("@/pages/MaterialSales"));
const Reconciliation = lazy(() => import("@/pages/Reconciliation"));
const Jobs = lazy(() => import("@/pages/jobs"));
const Expected = lazy(() => import("@/pages/expected"));
const StoresReport = lazy(() => import("@/pages/stores-report"));
const TV = lazy(() => import("@/pages/tv"));
const Quarantine = lazy(() => import("@/pages/quarantine"));
const BinCards = lazy(() => import("@/pages/bin-cards"));
const DyeLots = lazy(() => import("@/pages/dye-lots"));
const UserManagement = lazy(() => import("@/pages/user-management"));

function PageLoading() {
  return <div className="p-6 text-sm text-muted-foreground">Loading...</div>;
}

const loadOm = () => import("@/modules/om/OmModule");
const loadCosting = () => import("@/modules/costing/CostingModule");
const loadRobot = () => import("@/modules/robot/RobotModule");
const loadPlanning = () => import("@/modules/planning/PlanningModule");
const loadCalls = () => import("@/modules/calls/CallsModule");
const loadDaily = () => import("@/modules/daily/DailyModule");
const loadStyles = () => import("@/modules/styles/StylesModule");
const loadSales = () => import("@/modules/sales/SalesModule");
const loadPurchasing = () => import("@/modules/purchasing/PurchasingModule");
const loadTrims = () => import("@/modules/trims/TrimsModule");
const loadCutting = () => import("@/modules/cutting/CuttingModule");
const loadQuality = () => import("@/modules/quality/QualityModule");
const loadMaintenance = () => import("@/modules/maintenance/MaintenanceModule");
const loadFg = () => import("@/modules/fg/FgModule");
const loadFinance = () => import("@/modules/finance/FinanceModule");
const loadReports = () => import("@/modules/reports/ReportsModule");
const loadMgmt = () => import("@/modules/mgmt/MgmtModule");
const KioskModule = lazy(() => import("@/modules/kiosk/KioskModule"));
const PortalModule = lazy(() => import("@/modules/portal/PortalModule"));
const loadPeople = () => import("@/modules/people/PeopleModule");
const OmModule = lazy(loadOm);
const CostingModule = lazy(loadCosting);
const RobotModule = lazy(loadRobot);
const StylesModule = lazy(loadStyles);
const SalesModule = lazy(loadSales);
const PurchasingModule = lazy(loadPurchasing);
const TrimsModule = lazy(loadTrims);
const CuttingModule = lazy(loadCutting);
const QualityModule = lazy(loadQuality);
const MaintenanceModule = lazy(loadMaintenance);
const PlanningModule = lazy(loadPlanning);
const CallsModule = lazy(loadCalls);
const DailyModule = lazy(loadDaily);
const FgModule = lazy(loadFg);
const FinanceModule = lazy(loadFinance);
const ReportsModule = lazy(loadReports);
const MgmtModule = lazy(loadMgmt);
const PeopleModule = lazy(loadPeople);

// Once the first screen is up and the browser is idle, fetch the other apps' files in the background, so going from one app
// to another does not wait for a download. Skipped when the person has asked their phone to save data.
function usePrefetchApps(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    if (navigator.onLine === false) return;
    const conn: any = (navigator as any).connection;
    if (conn && (conn.saveData || /(^|-)2g$/.test(String(conn.effectiveType || "")))) return;
    const run = () => { [loadOm, loadRobot, loadPlanning, loadCalls, loadDaily, loadCosting, loadStyles, loadSales, loadPurchasing, loadTrims, loadCutting, loadQuality, loadMaintenance, loadFg, loadFinance, loadReports, loadMgmt, loadPeople].forEach((f, i) => setTimeout(() => { f().catch(() => undefined); }, i * 1500)); };
    const w: any = window;
    const handle = typeof w.requestIdleCallback === "function" ? w.requestIdleCallback(run, { timeout: 6000 }) : setTimeout(run, 3000);
    return () => { if (typeof w.cancelIdleCallback === "function" && typeof handle === "number") w.cancelIdleCallback(handle); };
  }, [enabled]);
}
const AxApp = lazy(() => import("@/modules/ax/AxApp"));
function ProductRouter() { return <Suspense fallback={<PageLoading />}><AxApp /></Suspense>; }
const RobotTv = lazy(() => import("@/modules/robot/pages/Tv"));

const createQueryClient = () => new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: true, refetchOnMount: true } },
});

const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");
const clerkPublishableKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;
const signInPath = `${basePath}/sign-in`;
const signUpPath = `${basePath}/sign-up`;

const clerkAppearance = {
  options: {
    logoPlacement: "inside" as const,
    logoLinkUrl: basePath || "/",
    logoImageUrl: `${window.location.origin}${basePath}/bma-logo.png`,
  },
  variables: {
    colorPrimary: "#006600",
    colorForeground: "#210d0d",
    colorMutedForeground: "#6b625f",
    colorBackground: "#ffffff",
    colorInput: "#ffffff",
    colorInputForeground: "#210d0d",
    colorNeutral: "#ded4d1",
    fontFamily: "Inter, sans-serif",
    borderRadius: "0.75rem",
  },
};

function SignInPage() {
  const { isLoaded, isSignedIn } = useAuth();
  if (isLoaded && isSignedIn) return <Redirect to="/" />;
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-background px-4 py-10">
      <SignIn
        routing="path"
        path={signInPath}
        signUpUrl={signUpPath}
        forceRedirectUrl={basePath || "/"}
        appearance={clerkAppearance}
      />
      <InstallApp />
    </main>
  );
}

function SignUpPage() {
  const { isLoaded, isSignedIn } = useAuth();
  if (isLoaded && isSignedIn) return <Redirect to="/" />;
  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4 py-10">
      <SignUp
        routing="path"
        path={signUpPath}
        signInUrl={signInPath}
        forceRedirectUrl={basePath || "/"}
        appearance={clerkAppearance}
      />
    </main>
  );
}

const LEGACY_MMS_PATH =
  /^\/(dashboard|stock|receive|issue|scorecard|history|users|pricing|stocktake|quarantine|bin-cards|dye-lots|dispatch|jobs|expected|report|tv)(\/.*)?$/;

function LegacyRedirect() {
  const [location] = useLocation();
  return <Redirect to={"/mms" + location + window.location.search} replace />;
}

// Administrators see the fabric stores settings inside the central Settings page. Everyone else keeps this page.
function PricingRoute() {
  const { isAdmin, checking } = usePermissions();
  if (checking) return null;
  if (isAdmin) {
    const sub = typeof window !== "undefined" ? window.location.hash.replace("#", "") : "";
    return <Redirect to={"~/settings#mms" + (sub ? "/" + sub : "")} />;
  }
  return <Pricing />;
}

function MmsModule() {
  return (
    <Layout moduleKey="mms">
      <Suspense fallback={<PageLoading />}>
      <Switch>
      <Route path="/"          component={StoresReport} />
      <Route path="/dashboard"><AdminOnly><Dashboard /></AdminOnly></Route>
      <Route path="/stock"     component={Stock} />
      <Route path="/receive"   component={Receive} />
      <Route path="/issue"     component={Issue} />
      <Route path="/scorecard"><AdminOnly><Scorecard /></AdminOnly></Route>
      <Route path="/history"><AdminOnly><History /></AdminOnly></Route>
      <Route path="/users"><AdminOnly><UserManagement /></AdminOnly></Route>
      <Route path="/pricing"   component={PricingRoute} />
      <Route path="/stocktake" component={StockTake} />
      <Route path="/quarantine" component={Quarantine} />
      <Route path="/bin-cards" component={BinCards} />
      <Route path="/dye-lots" component={DyeLots} />
      <Route path="/dispatch"  component={Dispatch} />
      <Route path="/items">{() => <Items />}</Route>
      <Route path="/ledger"    component={Ledger} />
      <Route path="/valuation"><AdminOnly><Valuation /></AdminOnly></Route>
      <Route path="/rtv" component={Rtv} />
      <Route path="/adjustments" component={Adjustments} />
      <Route path="/transfers" component={Transfers} />
      <Route path="/sell" component={MaterialSales} />
      <Route path="/reconciliation"><AdminOnly><Reconciliation /></AdminOnly></Route>
      <Route path="/jobs"      component={Jobs} />
      <Route path="/expected"  component={Expected} />
      <Route path="/report">
      <Redirect to="/" />
      </Route>
      <Route component={NotFound} />
      </Switch>
      </Suspense>
    </Layout>
  );
}

// A tablet signed in with only the operator role is locked to the kiosk: any other address sends it back to /kiosk.
function LegacyProductRouter() {
  const { isAdmin, checking } = usePermissions();
  const { roles, loading } = usePerms();
  const [loc] = useLocation();
  if (!isAdmin && !checking && !loading && roles.length > 0 && roles.every((r) => r === "operator") && !loc.startsWith("/kiosk")) return <Redirect to="/kiosk" />;
  return (
    <Switch>
      <Route path="/kiosk" nest>
        <Suspense fallback={<PageLoading />}>
          <KioskModule />
        </Suspense>
      </Route>
      <Route path="/portal" nest>
        <Suspense fallback={<PageLoading />}>
          <PortalModule />
        </Suspense>
      </Route>
      <Route path="/mms/tv">
        <Suspense fallback={<PageLoading />}>
          <TV />
        </Suspense>
      </Route>
      <Route path={LEGACY_MMS_PATH} component={LegacyRedirect} />
      <Route path="/" component={HomePage} />
      <Route path="/users">
        <AdminOnly>
          <Layout moduleKey="home">
            <Suspense fallback={<PageLoading />}>
              <UserManagement />
            </Suspense>
          </Layout>
        </AdminOnly>
      </Route>
      <Route path="/settings">
        <AdminOnly>
          <Layout moduleKey="home">
            <Suspense fallback={<PageLoading />}>
              <SettingsPage />
            </Suspense>
          </Layout>
        </AdminOnly>
      </Route>
      <Route path="/ref">
        <Redirect to="/settings" />
      </Route>
      <Route path="/mms" nest>
        <MmsModule />
      </Route>
      <Route path="/om" nest>
        <Suspense fallback={<div className="p-6 text-sm">Loading Order Management...</div>}>
          <OmModule />
        </Suspense>
      </Route>
      <Route path="/costing" nest>
        <Suspense fallback={<div className="p-6 text-sm">Loading Order Management...</div>}>
          <CostingModule />
        </Suspense>
      </Route>
      <Route path="/styles" nest>
        <Suspense fallback={<div className="p-6 text-sm">Loading Styles...</div>}>
          <StylesModule />
        </Suspense>
      </Route>
      <Route path="/people" nest>
        <Suspense fallback={<div className="p-6 text-sm">Loading People...</div>}>
          <PeopleModule />
        </Suspense>
      </Route>
      <Route path="/mgmt" nest>
        <Suspense fallback={<div className="p-6 text-sm">Loading Management...</div>}>
          <MgmtModule />
        </Suspense>
      </Route>
      <Route path="/reports" nest>
        <Suspense fallback={<div className="p-6 text-sm">Loading Reports...</div>}>
          <ReportsModule />
        </Suspense>
      </Route>
      <Route path="/finance" nest>
        <Suspense fallback={<div className="p-6 text-sm">Loading Invoicing...</div>}>
          <FinanceModule />
        </Suspense>
      </Route>
      <Route path="/assistant"><Redirect to="/mgmt/assistant" /></Route>
      <Route path="/fg" nest>
        <Suspense fallback={<div className="p-6 text-sm">Loading Product stock...</div>}>
          <FgModule />
        </Suspense>
      </Route>
      <Route path="/maintenance" nest>
        <Suspense fallback={<div className="p-6 text-sm">Loading Maintenance...</div>}>
          <MaintenanceModule />
        </Suspense>
      </Route>
      <Route path="/quality" nest>
        <Suspense fallback={<div className="p-6 text-sm">Loading Quality...</div>}>
          <QualityModule />
        </Suspense>
      </Route>
      <Route path="/cutting" nest>
        <Suspense fallback={<div className="p-6 text-sm">Loading Cutting...</div>}>
          <CuttingModule />
        </Suspense>
      </Route>
      <Route path="/trims" nest>
        <Suspense fallback={<div className="p-6 text-sm">Loading Trims...</div>}>
          <TrimsModule />
        </Suspense>
      </Route>
      <Route path="/purchasing" nest>
        <Suspense fallback={<div className="p-6 text-sm">Loading Purchasing...</div>}>
          <PurchasingModule />
        </Suspense>
      </Route>
      <Route path="/sales" nest>
        <Suspense fallback={<div className="p-6 text-sm">Loading Sales...</div>}>
          <SalesModule />
        </Suspense>
      </Route>
      <Route path="/daily" nest>
        <Suspense fallback={<div className="p-6 text-sm">Loading daily management...</div>}>
          <DailyModule />
        </Suspense>
      </Route>
      <Route path="/calls" nest>
        <Suspense fallback={<div className="p-6 text-sm">Loading calls...</div>}>
          <CallsModule />
        </Suspense>
      </Route>
      <Route path="/planning" nest>
        <Suspense fallback={<div className="p-6 text-sm">Loading the planning board...</div>}>
          <PlanningModule />
        </Suspense>
      </Route>
      <Route path="/robot" nest>
        <Suspense fallback={<div className="p-6 text-sm">Loading Order Management...</div>}>
          <RobotModule />
        </Suspense>
      </Route>
      <Route component={NotFound} />
    </Switch>
  );
}

function AuthenticatedRoutes() {
  const { isLoaded, isSignedIn, getToken, userId } = useAuth();
  // Each identity owns an isolated cache. A new user must never render the prior
  // user's cached admin permission, even for the frame before an effect runs.
  const queryClient = useMemo(createQueryClient, [userId]);

  // Configure the shared generated client before protected product screens mount.
  setClerkTokenGetter(() => getToken(), () => getToken({ skipCache: true }));

  useEffect(() => () => queryClient.clear(), [queryClient]);
  usePrefetchApps(!!isLoaded && !!isSignedIn);

  if (!isLoaded) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background text-sm text-muted-foreground">
        Checking your session…
      </div>
    );
  }

  return (
    <Switch>
      <Route path="/sign-in/*?" component={SignInPage} />
      <Route path="/sign-up/*?" component={SignUpPage} />
      <Route path="/robot/tv">
        <Suspense fallback={<div className="p-6 text-sm">Loading...</div>}>
          <RobotTv />
        </Suspense>
      </Route>
      <Route path="/portal/s/:token*">
        <Suspense fallback={<PageLoading />}>
          <Switch><Route path="/portal" nest><PortalModule /></Route></Switch>
        </Suspense>
      </Route>
      <Route>
        {isSignedIn ? <QueryClientProvider client={queryClient}><PermissionsProvider key={userId}><PageBoundary><ProductRouter /></PageBoundary></PermissionsProvider></QueryClientProvider> : <AuthGateway />}
      </Route>
    </Switch>
  );
}

// Demo build: no sign-in. Everyone gets the full product as an administrator.
function DemoRoutes() {
  const queryClient = useMemo(createQueryClient, []);
  // Once the first screen is up, fetch the other modules in the background so switching to them is instant.
  useEffect(() => {
    const t = window.setTimeout(() => {
      void import("@/modules/om/OmModule").catch(() => undefined);
      void import("@/modules/robot/RobotModule").catch(() => undefined);
      void import("@/modules/costing/CostingModule").catch(() => undefined);
      void import("@/modules/styles/StylesModule").catch(() => undefined);
      void import("@/modules/sales/SalesModule").catch(() => undefined);
      void import("@/modules/purchasing/PurchasingModule").catch(() => undefined);
      void import("@/modules/trims/TrimsModule").catch(() => undefined);
      void import("@/modules/cutting/CuttingModule").catch(() => undefined);
      void import("@/modules/quality/QualityModule").catch(() => undefined);
      void import("@/modules/maintenance/MaintenanceModule").catch(() => undefined);
      void import("@/modules/fg/FgModule").catch(() => undefined);
      void import("@/modules/finance/FinanceModule").catch(() => undefined);
      void import("@/modules/reports/ReportsModule").catch(() => undefined);
      void import("@/modules/mgmt/MgmtModule").catch(() => undefined);
      void import("@/modules/people/PeopleModule").catch(() => undefined);
    }, 3000);
    return () => window.clearTimeout(t);
  }, []);
  return (
    <Switch>
      <Route path="/robot/tv">
        <Suspense fallback={<div className="p-6 text-sm">Loading...</div>}>
          <RobotTv />
        </Suspense>
      </Route>
      <Route>
        <ErrorBoundary><QueryClientProvider client={queryClient}><PermissionsProvider><ProductRouter /></PermissionsProvider></QueryClientProvider></ErrorBoundary>
      </Route>
    </Switch>
  );
}

function ClerkRouter() {
  const [, setLocation] = useLocation();

  const stripBase = (path: string) =>
    basePath && path.startsWith(basePath) ? path.slice(basePath.length) || "/" : path;

  if (!clerkPublishableKey) {
    throw new Error("Missing VITE_CLERK_PUBLISHABLE_KEY. Add the Clerk publishable key in Replit Secrets.");
  }

  return (
    <ClerkProvider
      publishableKey={clerkPublishableKey}
      signInUrl={signInPath}
      signUpUrl={signUpPath}
      appearance={clerkAppearance}
      routerPush={(to) => setLocation(stripBase(to))}
      routerReplace={(to) => setLocation(stripBase(to), { replace: true })}
    >
      <AuthenticatedRoutes />
    </ClerkProvider>
  );
}

function App() {
  return (
      <TooltipProvider>
        <WouterRouter base={basePath}>
          {DEMO_MODE ? <DemoRoutes /> : <ClerkRouter />}
        </WouterRouter>
        <Toaster />
      </TooltipProvider>
  );
}

export default App;
