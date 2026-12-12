import { useState } from "react";
import { Link } from "wouter";
import { mgmtApi } from "@/lib/erpApi";
import { PageHead, Notice, useLoad, AsAt } from "@/components/erp";
import { DashBody, useDash } from "@/components/ModuleDashboard";
import { HealthGrid } from "@/modules/mgmt/pages/Health";

// What to look at first, by job. Pick a role: its tiles are counts taken from the reports, each opening the list behind it. The last role picked is remembered on this device.
const LABEL: Record<string, string> = { planner: "Planner", merchandiser: "Merchandiser", buyer: "Buyer", stores: "Stores", trims: "Trims", cutting: "Cutting", supervisor: "Supervisor", quality: "Quality", mechanic: "Mechanic", warehouse: "Warehouse", finance: "Finance", management: "Management" };
const TONE: Record<string, string> = { ok: "border-l-green-600", warn: "border-l-amber-500", bad: "border-l-red-600", plain: "border-l-gray-300" };
// What each role's dashboard is made of: the module dashboards for everything that role touches. Management gets the health check (every area, with trends).
const ROLE_DASH: Record<string, string[]> = { planner: ["om", "robot"], merchandiser: ["sales", "om"], buyer: ["purchasing"], stores: ["mms"], trims: ["trims"], cutting: ["cutting"], supervisor: ["robot", "quality"], quality: ["quality"], mechanic: ["maintenance"], warehouse: ["fg"], finance: ["finance"] };
function OneDash({ k }: { k: string }) {
  const q = useDash(k);
  if (q.isError) return null;
  if (!q.data) return <div className="text-xs text-gray-400">Loading {k}...</div>;
  return <div className="mb-5"><div className="mb-1.5 flex items-baseline gap-2"><h3 className="text-sm font-semibold">{q.data.label}</h3><Link href={q.data.href} className="text-xs text-primary underline">Open {q.data.label}</Link></div><DashBody d={q.data as any} /></div>;
}
function RoleDashboard({ role }: { role: string }) {
  const h = useLoad(() => (role === "management" ? mgmtApi<any>("/health") : Promise.resolve(null)), [role]);
  const keys = ROLE_DASH[role] || [];
  return (
    <div className="mt-6" data-testid="role-dashboard">
      <h2 className="mb-2 text-sm font-semibold text-gray-500">{LABEL[role]} dashboard</h2>
      {role === "management" ? (h.data ? <HealthGrid d={h.data} embedded /> : <div className="text-xs text-gray-400">{h.err || "Loading..."}</div>) : keys.map((k) => <OneDash key={k} k={k} />)}
    </div>
  );
}
export function TodayTiles({ role, onRole }: { role: string; onRole: (r: string) => void }) {
  const t = useLoad(() => mgmtApi<any>("/today?role=" + role), [role]);
  const d = t.data;
  return (
    <div>
      <div className="mb-1"><AsAt at={d && d.computedAt} onDone={t.reload} /></div>
      <Notice>{t.err}</Notice>
      <div className="mb-3 flex flex-wrap gap-1" role="tablist">{Object.entries(LABEL).map(([k, v]) => <button key={k} role="tab" aria-selected={role === k} data-testid={"role-" + k} onClick={() => onRole(k)} className={"rounded-md border px-3 py-1 text-sm transition-colors " + (role === k ? "border-primary bg-primary text-primary-foreground" : "border-gray-300 bg-white hover:bg-gray-50")}>{v}</button>)}</div>
      {d && <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{d.tiles.map((x: any) => (
        <Link key={x.key} href={x.href} className={"block rounded border border-gray-200 border-l-8 bg-white p-3 hover:bg-gray-50 " + TONE[x.tone] + (role === "management" && x.tone === "bad" && Number(x.value) > 0 ? " pulse-red" : "")} data-testid={"tile-" + x.key}>
          <div className="text-xs  text-gray-500">{x.label}</div>
          <div className="text-3xl font-semibold tabular-nums" data-testid={"tile-value-" + x.key}>{x.value === null ? "-" : (x.unit === "R" ? "R " : "") + x.value.toLocaleString("en-ZA")}</div>
          {x.hint && <div className="text-xs text-gray-500">{x.hint}</div>}
        </Link>))}</div>}
      <RoleDashboard role={role} />
    </div>
  );
}
export default function TodayPage() {
  const [role, setRole] = useState(() => { try { return localStorage.getItem("bma-today-role") || "planner"; } catch { return "planner"; } });
  const pick = (r: string) => { setRole(r); try { localStorage.setItem("bma-today-role", r); } catch { /* not remembered */ } };
  return <div className="p-4 md:p-6"><PageHead title="Today" sub="What each job should look at first." /><TodayTiles role={role} onRole={pick} /></div>;
}
