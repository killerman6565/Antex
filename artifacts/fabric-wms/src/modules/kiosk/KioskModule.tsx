import { type ReactNode } from "react";
import { Switch, Route, Link } from "wouter";
import { BRAND_NAME, LOGO_URL } from "@/lib/brand";
import { usePermissions, usePerms } from "@/lib/permissions";
import KioskHome from "@/modules/kiosk/pages/KioskHome";
import StationPage from "@/modules/kiosk/pages/StationPage";
import Stations from "@/modules/kiosk/pages/Stations";
import { OfflineBanner } from "@/components/OfflineBanner";
import SafetyReport from "@/modules/kiosk/pages/SafetyReport";

// The kiosk: a tablet at a station. No menus, big buttons, one job. A shared sign-in with the operator role and a station is locked to this module (see the guard in App.tsx);
// an administrator can open it from anywhere to set a tablet up or look at it.
export function KioskShell({ title, children }: { title: string; children: ReactNode }) {
  const { isAdmin } = usePermissions();
  const stationLocked = !!(usePerms() as any).stationId;
  return (
    <div className="min-h-screen bg-gray-50" data-testid="kiosk-shell">
      <header className="flex items-center justify-between bg-primary px-4 py-3 text-primary-foreground">
        <div className="flex items-center gap-3"><img src={LOGO_URL} alt={BRAND_NAME} className="h-7 rounded bg-white p-0.5" /><span className="text-lg font-semibold" data-testid="kiosk-title">{title}</span></div>
        {title !== "Report a safety problem" && <Link href="/safety" className="rounded border border-white/60 px-3 py-1.5 text-sm" data-testid="kiosk-safety-link">Report a safety problem</Link>}
        {!stationLocked && title !== "Kiosk" && <Link href="/?change=1" className="text-sm underline" data-testid="change-line" onClick={() => { try { localStorage.removeItem("bma-kiosk-station"); } catch { /* not kept */ } }}>Change line</Link>}
        {isAdmin && <Link href="~/" className="text-sm underline" data-testid="kiosk-exit">Leave the kiosk</Link>}
      </header>
      <OfflineBanner />
      <main className="mx-auto max-w-5xl p-4">{children}</main>
    </div>
  );
}

export default function KioskModule() {
  return (
    <Switch>
      <Route path="/" component={KioskHome} />
      <Route path="/admin" component={Stations} />
      <Route path="/safety" component={SafetyReport} />
      <Route path="/s/:id">{(p: { id: string }) => <StationPage id={p.id} />}</Route>
      <Route component={KioskHome} />
    </Switch>
  );
}
