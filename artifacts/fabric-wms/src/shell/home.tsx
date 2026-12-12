import { Suspense, useState } from "react";
import { lazyRetry } from "@/lib/lazyRetry";
import { Layout } from "@/components/layout";
import { Link } from "wouter";
import { MODULES, DEPT_GROUPS, visibleModules } from "@/shell/modules";
import { usePermissions, usePerms } from "@/lib/permissions";

// The home page is Today: tiles by role. The Order Management dashboard that used to be here is still the first page of Order Management (/om).
const TodayTiles = lazyRetry(() => import("@/modules/mgmt/pages/Today").then((m) => ({ default: m.TodayTiles })));

export function HomePage() {
  const [role, setRole] = useState(() => { try { return localStorage.getItem("bma-today-role") || "planner"; } catch { return "planner"; } });
  const { isAdmin } = usePermissions(); const { roles } = usePerms();
  const mods = visibleModules(MODULES, isAdmin, roles);
  const pick = (r: string) => { setRole(r); try { localStorage.setItem("bma-today-role", r); } catch { /* not remembered */ } };
  return (
    <Layout moduleKey="home">
      <div className="p-4 md:p-6">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3"><div><h1 className="text-xl font-semibold">Today</h1><p className="mt-0.5 text-sm text-gray-500">What each job should look at first. Pick yours.</p></div><Link href="/om" className="text-sm text-primary underline">Order Management dashboard</Link></div>
        <Suspense fallback={<div className="text-sm text-gray-500">Loading...</div>}><TodayTiles role={role} onRole={pick} /></Suspense>
        <h2 className="mb-2 mt-8 text-sm font-semibold text-gray-500">All apps</h2>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4" data-testid="app-grid">
          {DEPT_GROUPS.map((b) => { const list = mods.filter((m) => m.dept === b.key); if (!list.length) return null; return (
            <div key={b.key} className="rounded border border-gray-200 bg-white p-3" data-testid={"band-" + b.key}>
              <div className="text-sm font-semibold">{b.label}</div><div className="mb-2 text-xs text-gray-500">{b.hint}</div>
              <div className="grid grid-cols-2 gap-2">{list.map((m) => { const Icon = m.icon as any; return <Link key={m.key} href={m.base} className="flex items-center gap-2 rounded border border-gray-200 px-2 py-2 text-sm hover:bg-gray-50" data-testid={"app-" + m.key}><Icon size={18} strokeWidth={1.75} />{m.short}</Link>; })}</div>
            </div>); })}
        </div>
      </div>
    </Layout>
  );
}
