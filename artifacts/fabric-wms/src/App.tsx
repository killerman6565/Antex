import { Suspense, lazy, useEffect, useMemo } from "react";
import { DEMO_MODE } from "@/lib/demo";
import { ErrorBoundary } from "@/components/error-boundary";
import { ClerkProvider, SignIn, SignUp, useAuth } from "@clerk/react";
import { Switch, Route, Redirect, Router as WouterRouter, useLocation } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthGateway } from "@/components/auth-gateway";
import { InstallApp } from "@/components/install-app";
import { setClerkTokenGetter } from "@/lib/auth-fetch";
import { PermissionsProvider } from "@/lib/permissions";
import { PageBoundary } from "@/components/error-boundary";
import { SkeletonBlock } from "@/components/skeleton-rows";

// Only the Antex app is mounted. The garment modules of the base system are not imported here: their pages and their 15 modules used to be
// listed (and, in the demo build, fetched in the background after 3 seconds), which cost the first screen about 190 kB of downloads it never used.
// The files are still in the tree and in git history; mount one again by adding a lazy import and a Route here.
const AxApp = lazy(() => import("@/modules/ax/AxApp"));
const PageLoading = () => <div className="p-4 md:p-6"><SkeletonBlock tiles={4} chartHeight={240} /></div>;
function ProductRouter() { return <Suspense fallback={<PageLoading />}><AxApp /></Suspense>; }
const PortalModule = lazy(() => import("@/modules/portal/PortalModule"));
const RobotTv = lazy(() => import("@/modules/robot/pages/Tv"));
const PublicStatus = lazy(() => import("@/modules/ax/orders/PublicStatus"));

// A query that sets nothing of its own is fresh for a minute and is not fetched again just because the window got focus (UI/perf pass, 21 Dec 2026).
// The Antex pages load through useLoad and usePoll, not react-query; only the permissions query uses it, and it sets its own rules.
const createQueryClient = () => new QueryClient({
  defaultOptions: { queries: { staleTime: 60_000, retry: 1, refetchOnWindowFocus: false, refetchOnMount: true } },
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

function AuthenticatedRoutes() {
  const { isLoaded, isSignedIn, getToken, userId } = useAuth();
  // Each identity owns an isolated cache. A new user must never render the prior
  // user's cached admin permission, even for the frame before an effect runs.
  const queryClient = useMemo(createQueryClient, [userId]);

  // Configure the shared generated client before protected product screens mount.
  setClerkTokenGetter(() => getToken(), () => getToken({ skipCache: true }));

  useEffect(() => () => queryClient.clear(), [queryClient]);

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
        <Suspense fallback={<PageLoading />}>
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
  return (
    <Switch>
      <Route path="/robot/tv">
        <Suspense fallback={<PageLoading />}>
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
  // The customer's status link is for people with no account: it is shown on its own, before anything to do with signing in is loaded.
  const shared = window.location.pathname.slice(basePath.length).match(/^\/status\/([\w-]+)\/?$/);
  if (shared) return <ErrorBoundary><Suspense fallback={<PageLoading />}><PublicStatus token={shared[1]} /></Suspense></ErrorBoundary>;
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