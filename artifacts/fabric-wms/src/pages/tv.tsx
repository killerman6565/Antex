import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { apiJson, fmtM } from "@/lib/jobTypes";
import type { TvData } from "@/lib/reportTypes";
import { BinUtilisationCard } from "@/components/bin-utilisation-card";
import { BrandLogo } from "@/components/brand-logo";
import { Pause, Play, ChevronLeft, ChevronRight, X, TriangleAlert } from "lucide-react";

// A floor display. Every slide is value-free (metres, rolls, dates and names only), so it is
// safe to leave on a screen that visitors walk past.
type SlideKey = "fabric" | "bins" | "jobs" | "deliveries";
const SLIDES: { key: SlideKey; label: string }[] = [
  { key: "fabric", label: "Fabric on hand" },
  { key: "bins", label: "Storage" },
  { key: "jobs", label: "Jobs with cutting" },
  { key: "deliveries", label: "Deliveries expected" },
];
const STORAGE_KEY = "argento-tv-settings";
const SECONDS = [10, 15, 20, 30, 60];

type Settings = { slides: SlideKey[]; seconds: number };

function loadSettings(): Settings {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const s = JSON.parse(raw);
      const slides = (Array.isArray(s.slides) ? s.slides : []).filter((k: string) => SLIDES.some((x) => x.key === k));
      if (slides.length) return { slides, seconds: SECONDS.indexOf(s.seconds) >= 0 ? s.seconds : 20 };
    }
  } catch {
    // storage can be unavailable; fall back to defaults
  }
  return { slides: SLIDES.map((s) => s.key), seconds: 20 };
}

function FabricSlide({ data }: { data: TvData }) {
  if (data.fabrics.length === 0) return <div className="text-3xl text-muted-foreground">No fabric on hand.</div>;
  return (
    <div className="grid gap-4" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(17rem, 1fr))" }}>
      {data.fabrics.map((f) => (
        <div key={f.type} className={"rounded-xl border-2 p-4 " + (f.low ? "border-amber-500 bg-amber-50 alert-pulse-amber" : "border-border bg-card")}>
          <div className="text-xl font-semibold leading-tight">{f.type}</div>
          <div className="text-4xl font-semibold font-mono tracking-tight mt-1">{fmtM(f.metres)}</div>
          <div className="text-base text-muted-foreground">{f.rolls} roll{f.rolls === 1 ? "" : "s"}</div>
          {f.low && <div className="mt-1 flex items-center gap-1 text-base font-semibold text-amber-800"><TriangleAlert className="h-5 w-5" /> BELOW MINIMUM ({fmtM(f.minimum)})</div>}
        </div>
      ))}
    </div>
  );
}

function JobsSlide({ data }: { data: TvData }) {
  const list = data.jobs.withCutting;
  return (
    <div className="space-y-4">
      <div className="text-2xl text-muted-foreground">{list.length} job{list.length === 1 ? "" : "s"} with the cutting room · {data.jobs.notIssued} waiting to be issued</div>
      {list.length === 0 ? <div className="text-3xl text-muted-foreground">No fabric is out with the cutting room.</div> : (
        <table className="w-full text-2xl">
          <thead><tr className="text-left text-lg text-muted-foreground border-b"><th className="py-2">Order</th><th>Customer</th><th>Product</th><th className="text-right">Units</th><th className="text-right">Fabric out</th><th className="text-right">Days</th></tr></thead>
          <tbody>
            {list.map((j) => (
              <tr key={j.jobNo} className="border-b">
                <td className="py-3 font-mono font-semibold">{j.orderNo}</td><td>{j.customer}</td><td>{j.product}</td>
                <td className="text-right font-mono">{j.units}</td><td className="text-right font-mono">{fmtM(j.issuedMetres)}</td>
                <td className={"text-right font-mono " + (j.daysOut > 5 ? "font-semibold text-amber-700" : "")}>{j.daysOut}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function DeliveriesSlide({ data }: { data: TvData }) {
  const list = data.deliveries;
  if (list.length === 0) return <div className="text-3xl text-muted-foreground">No deliveries expected.</div>;
  return (
    <table className="w-full text-2xl">
      <thead><tr className="text-left text-lg text-muted-foreground border-b"><th className="py-2">Due</th><th>Supplier</th><th>Delivery note</th><th>For</th><th className="text-right">Rolls</th><th className="text-right">Metres</th></tr></thead>
      <tbody>
        {list.map((d) => (
          <tr key={d.ref} className="border-b">
            <td className="py-3 font-mono font-semibold">{d.expectedDate || "-"}</td><td>{d.supplier}</td><td>{d.dn || "-"}</td><td>{d.customer || "-"}</td>
            <td className="text-right font-mono">{d.rolls}</td><td className="text-right font-mono">{fmtM(d.metres)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function TV() {
  const qc = useQueryClient();
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [showControls, setShowControls] = useState(true);
  const [now, setNow] = useState(new Date());
  const hideTimer = useRef<number | null>(null);

  const { data } = useQuery<TvData>({ queryKey: ["/api/reports/tv"], queryFn: () => apiJson("/api/reports/tv"), refetchInterval: 30000 });

  const active = SLIDES.filter((s) => settings.slides.indexOf(s.key) >= 0);
  const current = active[index % Math.max(1, active.length)];

  useEffect(() => {
    try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings)); } catch { /* ignore */ }
  }, [settings]);

  useEffect(() => {
    if (paused || active.length < 2) return;
    const id = window.setInterval(() => setIndex((i) => (i + 1) % active.length), settings.seconds * 1000);
    return () => window.clearInterval(id);
  }, [paused, active.length, settings.seconds]);

  useEffect(() => {
    const id = window.setInterval(() => { setNow(new Date()); }, 15000);
    const refresh = window.setInterval(() => { qc.invalidateQueries(); }, 30000);
    return () => { window.clearInterval(id); window.clearInterval(refresh); };
  }, [qc]);

  function poke() {
    setShowControls(true);
    if (hideTimer.current) window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => setShowControls(false), 4000);
  }
  useEffect(() => { poke(); return () => { if (hideTimer.current) window.clearTimeout(hideTimer.current); }; }, []);

  function toggleSlide(key: SlideKey) {
    setSettings((s) => {
      const has = s.slides.indexOf(key) >= 0;
      const slides = has ? s.slides.filter((k) => k !== key) : [...s.slides, key];
      return { ...s, slides: slides.length ? slides : s.slides };
    });
    setIndex(0);
  }

  return (
    <div className="fixed inset-0 bg-background text-foreground flex flex-col p-8 overflow-hidden" onMouseMove={poke} onTouchStart={poke}>
      <div className="flex items-baseline justify-between mb-6">
        <div className="flex items-center gap-5 self-center"><BrandLogo className="h-20 w-auto" /><div className="text-4xl font-semibold tracking-tight">Fabric Stores</div></div>
        <div className="flex items-center gap-4">
          <div className="flex gap-2">{active.map((s, i) => <span key={s.key} className={"h-3 w-3 rounded-full " + (i === index % active.length ? "bg-foreground" : "bg-muted-foreground/30")} />)}</div>
          <div className="text-2xl text-muted-foreground">{now.toLocaleString("en-GB", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}</div>
        </div>
      </div>
      <div className="text-2xl font-semibold text-muted-foreground mb-4">{current ? current.label : ""}</div>

      <div className="flex-1 overflow-hidden">
        {!data ? <div className="text-3xl text-muted-foreground">Loading…</div> : (
          <>
            {current && current.key === "fabric" && <FabricSlide data={data} />}
            {current && current.key === "bins" && <BinUtilisationCard />}
            {current && current.key === "jobs" && <JobsSlide data={data} />}
            {current && current.key === "deliveries" && <DeliveriesSlide data={data} />}
          </>
        )}
      </div>

      <div className={"fixed top-4 right-4 rounded-lg border bg-card shadow-lg p-3 text-sm space-y-2 transition-opacity " + (showControls ? "opacity-100" : "opacity-0 pointer-events-none")}>
        <div className="flex items-center gap-2">
          <button type="button" className="p-1.5 rounded border hover:bg-muted" onClick={() => setIndex((i) => (i - 1 + active.length) % active.length)}><ChevronLeft className="h-4 w-4" /></button>
          <button type="button" className="p-1.5 rounded border hover:bg-muted" onClick={() => setPaused((p) => !p)}>{paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}</button>
          <button type="button" className="p-1.5 rounded border hover:bg-muted" onClick={() => setIndex((i) => (i + 1) % active.length)}><ChevronRight className="h-4 w-4" /></button>
          <select className="h-8 rounded border bg-background px-1" value={settings.seconds} onChange={(e) => setSettings((s) => ({ ...s, seconds: parseInt(e.target.value, 10) }))}>
            {SECONDS.map((n) => <option key={n} value={n}>{n} s</option>)}
          </select>
          <Link href="/"><span className="ml-1 inline-flex items-center gap-1 px-2 py-1 rounded border hover:bg-muted cursor-pointer"><X className="h-4 w-4" /> Exit</span></Link>
        </div>
        <div className="flex flex-col gap-1">
          {SLIDES.map((s) => (
            <label key={s.key} className="flex items-center gap-2"><input type="checkbox" checked={settings.slides.indexOf(s.key) >= 0} onChange={() => toggleSlide(s.key)} /> {s.label}</label>
          ))}
        </div>
      </div>
    </div>
  );
}
