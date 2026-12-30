import { ExitButton } from "../platform/ExitButton";
import { AntexLogo } from "../brand/logo";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "wouter";
import { axApi, fmtM, fmtNum, useLookups } from "../shared";
import { useOpenCalls } from "../care/CallsBell";

// Factory-floor screen: read from across a room, no shell. Polls /tv every 20 s; pages rotate every 15 s when the machines do not fit.
const POLL_MS = 20_000, PAGE_MS = 15_000, TILE_MIN_W = 300, TILE_H = 200, HIDE_MS = 4000;
type Colour = "green" | "amber" | "red" | "grey";
type TvJob = { no: string; productCode: string; customer: string; metres: number; producedM: number; pct: number; status: string };
type TvMachine = { code: string; name: string; dept: string; heads: number; state: string; colour: Colour; why: string; jobs: TvJob[]; risk: string; stop: { reason: string; minutes: number; scope: string } | null; changeover: { minutes: number; target: number | null; over: boolean } | null; next: { no: string; productCode: string }[] };
type TvData = { now: string; kpis: { running: number; metresToday: number; uptimeToday: number; target: number | null }; machines: TvMachine[] };

const COL: Record<Colour, { bar: string; icon: string }> = { green: { bar: "#22c55e", icon: "●" }, amber: { bar: "#f59e0b", icon: "▲" }, red: { bar: "#ef4444", icon: "■" }, grey: { bar: "#6b7280", icon: "○" } };
const ORDER: Record<Colour, number> = { red: 0, amber: 1, green: 2, grey: 3 };

/** The one word on the tile, so colour is never the only signal. */
function word(m: TvMachine): string {
  if (m.state === "down") return "Down";
  if (m.changeover) return "Changeover"; // past the target it says so underneath, and the red mark is a square, not only a colour
  if (m.stop) return m.colour === "red" ? "Stopped too long" : m.stop.scope === "head" ? "Head stopped" : "Stopped"; // the limit is in Settings, Targets
  if (m.state === "running") return m.risk === "late" ? "Late" : m.risk === "at_risk" ? "At risk" : "Running";
  if (m.state === "paused") return "Paused";
  return m.colour === "amber" ? "Waiting" : "Idle";
}
const clock = (d: Date) => d.toLocaleTimeString("en-ZA", { timeZone: "Africa/Johannesburg", hour: "2-digit", minute: "2-digit", hour12: false });
const mmss = (ms: number) => { const s = Math.max(0, Math.floor(ms / 1000)); const h = Math.floor(s / 3600); const mm = String(Math.floor((s % 3600) / 60)).padStart(2, "0"), ss = String(s % 60).padStart(2, "0"); return h ? h + ":" + mm + ":" + ss : mm + ":" + ss; };

export default function Tv({ dept }: { dept: string }) {
  const [, go] = useLocation(); const { lookups, deptName, deptColour } = useLookups();
  const [data, setData] = useState<TvData | null>(null); const [fetchedAt, setFetchedAt] = useState(0); const [lastOk, setLastOk] = useState<Date | null>(null); const [fails, setFails] = useState(0);
  const [dark, setDark] = useState(() => localStorage.getItem("ax.tv.theme") !== "light");
  const [now, setNow] = useState(Date.now()); const [page, setPage] = useState(0); const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight });
  const [showUi, setShowUi] = useState(true); const hideT = useRef<number | undefined>(undefined);
  const [err, setErr] = useState("");

  useEffect(() => { // a failed poll keeps the last data on screen
    let live = true; let t: number;
    const run = async () => {
      try { const d = await axApi<TvData>("/tv" + (dept ? "?dept=" + encodeURIComponent(dept) : "")); if (live) { setData(d); setFetchedAt(Date.now()); setLastOk(new Date()); setFails(0); setErr(""); } }
      catch (e: any) { if (live) { setFails((n) => n + 1); setErr(e.message || ""); } }
      if (live) t = window.setTimeout(run, POLL_MS);
    };
    setData(null); void run();
    return () => { live = false; window.clearTimeout(t); };
  }, [dept]);
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 1000); const r = () => setSize({ w: window.innerWidth, h: window.innerHeight }); window.addEventListener("resize", r); return () => { window.clearInterval(t); window.removeEventListener("resize", r); }; }, []);
  useEffect(() => { // controls fade after a few seconds without the mouse moving
    const wake = () => { setShowUi(true); window.clearTimeout(hideT.current); hideT.current = window.setTimeout(() => setShowUi(false), HIDE_MS); };
    wake(); window.addEventListener("mousemove", wake); window.addEventListener("touchstart", wake); return () => { window.removeEventListener("mousemove", wake); window.removeEventListener("touchstart", wake); window.clearTimeout(hideT.current); };
  }, []);

  const calls = useOpenCalls().data;
  // in the all-departments view idle machines are left off (a count is shown instead), so the screen shows what needs eyes; a single department shows every machine
  const idleHidden = !dept ? (data?.machines || []).filter((m) => m.state === "idle" && !m.changeover).length : 0;
  const machines = useMemo(() => [...(data?.machines || [])].filter((m) => dept || m.state !== "idle" || m.changeover).sort((a, b) => (a.dept === b.dept ? 0 : a.dept < b.dept ? -1 : 1) || ORDER[a.colour] - ORDER[b.colour]), [data, dept]);
  // the grid has 16 px padding each side and 12 px gaps, so (w - 20) / 312 is the number of columns it really draws
  const cols = Math.max(1, Math.floor((size.w - 20) / (TILE_MIN_W + 12))); const rows = Math.max(1, Math.floor((size.h - 170 - (calls && calls.count ? 56 : 0)) / TILE_H));
  // Pages: a department heading takes one full row of slots, so groups stay together without a half-empty gap.
  const pages = useMemo(() => {
    const out: TvMachine[][] = [[]]; let used = 0;
    machines.forEach((m) => {
      let cur = out[out.length - 1];
      const needHead = (p: TvMachine[]) => !dept && (p.length === 0 || p[p.length - 1].dept !== m.dept);
      if (used + (needHead(cur) ? cols : 0) + 1 > cols * rows && cur.length) { cur = []; out.push(cur); used = 0; }
      used += (needHead(cur) ? cols : 0) + 1; cur.push(m);
    });
    return out;
  }, [machines, cols, rows, dept]);
  useEffect(() => { if (pages.length < 2) { setPage(0); return; } const t = window.setInterval(() => setPage((p) => (p + 1) % pages.length), PAGE_MS); return () => window.clearInterval(t); }, [pages.length]);
  const shown = pages[Math.min(page, pages.length - 1)] || [];

  const th = dark ? { bg: "#0b0f14", panel: "#151b23", text: "#f3f4f6", sub: "#9ca3af", line: "#2a323d" } : { bg: "#f3f4f6", panel: "#ffffff", text: "#111827", sub: "#4b5563", line: "#d1d5db" };
  const k = data?.kpis; const count = (f: (m: TvMachine) => boolean) => machines.filter(f).length;
  const stale = fails >= 2; const judged = !!k && k.target !== null && k.target !== undefined; const meets = judged && k!.uptimeToday >= k!.target!;
  const toggleFs = () => { if (document.fullscreenElement) void document.exitFullscreen(); else void document.documentElement.requestFullscreen().catch(() => {}); };

  return (
    <div style={{ background: th.bg, color: th.text, height: "100vh", overflow: "hidden", display: "flex", flexDirection: "column", cursor: showUi ? "default" : "none" }}>
      <header style={{ background: th.panel, borderBottom: "2px solid " + th.line }} className="flex flex-wrap items-center gap-x-5 gap-y-2 px-5 py-3">
        <AntexLogo height={44} colour={th.text} /><div><div style={{ color: th.sub }} className="text-lg">Department</div><div className="text-3xl font-bold">{dept ? deptName(dept) : "All departments"}</div></div>
        <Kpi th={th} label="Metres today" value={k ? fmtM(k.metresToday) : "..."} />
        <Kpi th={th} label={judged ? "Uptime today, target " + k!.target + "%" : "Uptime today"} value={k ? fmtNum(k.uptimeToday, 0) + "%" : "..."} colour={judged ? (meets ? "#22c55e" : "#f59e0b") : undefined} icon={judged ? (meets ? "▲ " : "▼ ") : ""} />
        <Kpi th={th} label="Running" value={String(count((m) => m.state === "running"))} colour="#22c55e" />
        <Kpi th={th} label="Stopped" value={String(count((m) => m.state === "stopped"))} colour="#f59e0b" />
        <Kpi th={th} label="Down" value={String(count((m) => m.state === "down"))} colour="#ef4444" />
        {count((m) => !!m.changeover?.over) > 0 && <Kpi th={th} label="Changeovers over" value={String(count((m) => !!m.changeover?.over))} colour="#f59e0b" />}
        {!dept && <Kpi th={th} label="Idle, hidden" value={String(idleHidden)} />}
        <div className="ml-auto flex items-center gap-3"><div className="text-right"><div className="text-5xl font-bold tabular-nums">{clock(new Date(now))}</div>
          {stale && <div role="status" style={{ color: "#f59e0b" }} className="text-xl font-semibold">▲ Last updated at {lastOk ? clock(lastOk) : "never"}</div>}</div>
          <ExitButton colour={th.sub} label="Leave the factory-floor screen" /></div>
      </header>

      {calls && calls.count > 0 && (
        <div role="alert" aria-live="polite" className="flex flex-wrap items-center gap-3 px-6 py-2" style={{ background: calls.red ? "#7f1d1d" : "#78350f", color: "#fff" }}>
          <span className="text-2xl font-bold">☎ {calls.count === 1 ? "1 call for help" : calls.count + " calls for help"}</span>
          {calls.calls.slice(0, 4).map((c) => <span key={c.id} className="rounded px-3 py-1 text-xl font-bold" style={{ background: c.state === "answered" ? "#166534" : c.level > 1 ? "#dc2626" : "#f59e0b", color: c.state === "waiting" && c.level === 1 ? "#111" : "#fff" }}>{c.state === "answered" ? "✔" : c.level > 1 ? "■" : "▲"} {c.label}{c.machine ? " · " + c.machine : ""} · {Math.round(c.waitingMin)} min{c.state === "waiting" && c.level > 1 ? " · now " + c.with : ""}</span>)}
          {calls.count > 4 && <span className="text-xl">and {calls.count - 4} more</span>}
        </div>
      )}
      <div className="flex-1 overflow-hidden p-4">
        {!data && !err && <div style={{ color: th.sub }} className="p-10 text-center text-3xl">Loading machines...</div>}
        {!data && err && <div className="p-10 text-center text-3xl" style={{ color: "#f59e0b" }}>Cannot reach the system: {err}. Trying again.</div>}
        {data && !machines.length && <div style={{ color: th.sub }} className="p-10 text-center text-4xl">{idleHidden ? "Nothing is running. " + idleHidden + " machines are idle." : "No machines to show."}</div>}
        <div className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(" + TILE_MIN_W + "px, 1fr))" }}>
          {shown.map((m, i) => (
            <div key={m.code} style={{ display: "contents" }}>
              {!dept && (i === 0 || shown[i - 1].dept !== m.dept) && <div style={{ gridColumn: "1 / -1", borderLeft: "8px solid " + deptColour(m.dept), color: th.text }} className="pl-3 text-2xl font-bold">{deptName(m.dept)}</div>}
              <Tile m={m} th={th} elapsedMs={now - fetchedAt} />
            </div>
          ))}
        </div>
      </div>

      <footer className="flex items-center justify-between px-6 py-2" style={{ minHeight: 56 }}>
        <div className="flex flex-wrap items-center" aria-label="Pages">{pages.length > 1 && pages.map((_, i) => <button key={i} type="button" aria-label={"Page " + (i + 1)} aria-current={i === page} onClick={() => setPage(i)} className="flex min-h-[40px] min-w-[40px] items-center justify-center"><span aria-hidden style={{ display: "block", width: i === page ? 28 : 14, height: 14, borderRadius: 7, background: i === page ? th.text : th.line }} /></button>)}</div>
        <div className="flex items-center gap-2" style={{ opacity: showUi ? 1 : 0, transition: "opacity .4s", pointerEvents: showUi ? "auto" : "none" }}>
          {lookups && <select aria-label="Department" value={dept} onChange={(e) => go(e.target.value ? "/tv/" + e.target.value : "/tv")} style={{ background: th.panel, color: th.text, border: "1px solid " + th.line }} className="rounded px-3 py-2 text-base">
            <option value="">All departments</option>{lookups.departments.map((d) => <option key={d.key} value={d.key}>{d.name}</option>)}</select>}
          <button type="button" onClick={() => { setDark(!dark); localStorage.setItem("ax.tv.theme", dark ? "light" : "dark"); }} style={{ background: th.panel, color: th.text, border: "1px solid " + th.line }} className="rounded px-4 py-2 text-base">{dark ? "Light theme" : "Dark theme"}</button>
          <button type="button" onClick={toggleFs} style={{ background: th.panel, color: th.text, border: "1px solid " + th.line }} className="rounded px-4 py-2 text-base">Full screen</button>
        </div>
      </footer>
    </div>
  );
}

type Th = { bg: string; panel: string; text: string; sub: string; line: string };
function Kpi({ th, label, value, colour, icon }: { th: Th; label: string; value: string; colour?: string; icon?: string }) {
  return <div><div style={{ color: th.sub }} className="text-lg">{label}</div><div style={{ color: colour || th.text }} className="text-4xl font-bold tabular-nums">{icon}{value}</div></div>;
}

function Tile({ m, th, elapsedMs }: { m: TvMachine; th: Th; elapsedMs: number }) {
  const c = COL[m.colour]; const j = m.jobs.find((x) => x.status === "running") || m.jobs[0]; const nx = m.next[0];
  return (
    <div style={{ background: th.panel, border: "2px solid " + c.bar, borderLeftWidth: 12, height: TILE_H - 12, overflow: "hidden" }} className="flex flex-col justify-between rounded-lg p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1 truncate text-2xl font-bold leading-tight" title={m.name}>{m.code}</div>
        <div style={{ background: c.bar, color: m.colour === "amber" ? "#111" : "#fff" }} className="shrink-0 whitespace-nowrap rounded px-2 py-1 text-xl font-bold">{c.icon} {word(m)}</div>
      </div>
      {j ? <div className="min-w-0"><div className="truncate text-lg font-semibold">{j.productCode}</div><div style={{ color: th.sub }} className="truncate text-lg">{j.customer} · {j.no}</div></div>
        : <div style={{ color: th.sub }} className="truncate text-lg">{nx ? "Next: " + nx.no + " " + nx.productCode : m.why}</div>}
      {m.changeover ? <div style={{ color: c.bar }} className="truncate text-xl font-bold tabular-nums">{m.changeover.over ? "Over: " : ""}{m.changeover.minutes} min{m.changeover.target === null ? "" : " · target " + m.changeover.target}</div>
      : m.stop ? <div style={{ color: "#f59e0b" }} className="truncate text-xl font-bold tabular-nums">{m.stop.reason} · {mmss(m.stop.minutes * 60000 + elapsedMs)}</div> : j ? (
        <div><div style={{ background: th.line }} className="h-4 overflow-hidden rounded"><div style={{ width: j.pct + "%", background: c.bar, height: "100%" }} /></div>
          <div style={{ color: th.sub }} className="mt-1 text-lg tabular-nums">{fmtM(j.producedM)} of {fmtM(j.metres)} · {j.pct}%</div></div>
      ) : <div style={{ height: 24 }} />}
    </div>
  );
}
