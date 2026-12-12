import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { kioskApi } from "@/lib/erpApi";
import { BRAND_NAME, LOGO_URL } from "@/lib/brand";
import { OfflineBanner } from "@/components/OfflineBanner";
import { startCodeReader } from "@/lib/codeReader";
import { useLang, setLang, LANGS } from "@/lib/i18n";
import { Pic, Lead, PrevIcon, NextIcon } from "./pic";
import { SwitchDepartment, type TabletDepartment } from "./SwitchDepartment";

// The tablet toolkit. Every screen built from it fits one tablet screen with nothing to scroll: a header, big picture buttons, a number pad where a number is needed,
// and a big green tick when something has been saved. Words are few and short; a picture says the rest. Whoever is at the tablet never types except to scan.
export const emojiFor = (t: string): string => {
  const s = t.toLowerCase();
  const map: [RegExp, string][] = [
    [/power|electric|load.?shed|eskom/, "⚡"], [/fabric|material|cloth|waiting for (cut|bundle)|no work|starv/, "🧵"], [/trim|button|zip|thread|label/, "🔘"], [/needle/, "📍"],
    [/machine|break|repair|mechanic/, "🔧"], [/change|style|setup|set up|changeover/, "🔄"], [/quality|defect|rework|reject|re-?do/, "🔍"], [/meeting|training|induction/, "🧑‍🏫"],
    [/absent|sick|late|no operator|short staff|staff|people|operator/, "🧑‍🏭"], [/clean|5s|tidy/, "🧹"], [/lunch|tea|break time/, "🍽️"], [/safety|injur|accident/, "⛑️"], [/target|smv|slow|learning/, "🐢"],
    [/wait|supervisor|approval/, "⏳"], [/cut/, "✂️"], [/oil|lubric/, "🛢️"], [/tension|stitch|thread break/, "🪡"], [/part|replace|spare/, "🔩"], [/adjust|settings?/, "🎛️"], [/other/, "❓"],
  ];
  for (const [re, e] of map) if (re.test(s)) return e;
  return "🔸";
};

const TONE: Record<string, string> = {
  green: "border-green-700 bg-green-600 text-white active:bg-green-700",
  amber: "border-amber-500 bg-amber-100 text-amber-950 active:bg-amber-200",
  red: "border-red-700 bg-red-600 text-white active:bg-red-700",
  blue: "border-blue-700 bg-blue-100 text-blue-950 active:bg-blue-200",
  gray: "border-gray-300 bg-white text-gray-900 active:bg-gray-100",
};

export function Tile({ emoji, label, sub, tone = "gray", onClick, disabled, badge, small }: { emoji?: string; label: string; sub?: string; tone?: keyof typeof TONE; onClick?: () => void; disabled?: boolean; badge?: string | number; small?: boolean }) {
  const { t } = useLang();
  return (
    <button type="button" onClick={onClick} disabled={disabled} data-testid="tile" data-label={label}
      className={"relative flex h-full min-h-0 w-full flex-col items-center justify-center gap-1 rounded-2xl border-4 px-2 text-center shadow-sm transition-colors disabled:opacity-40 " + TONE[tone]}>
      {emoji && <Pic e={emoji} className={small ? "h-9 w-9" : "h-12 w-12 md:h-14 md:w-14"} />}
      <span className={(small ? "text-lg" : "text-2xl") + " font-semibold leading-tight"}>{t(label)}</span>
      {sub && <span className="text-sm font-medium opacity-80">{t(sub)}</span>}
      {badge !== undefined && badge !== "" && badge !== 0 && <span className="absolute right-2 top-2 min-w-[28px] rounded-full bg-red-600 px-2 py-0.5 text-sm font-semibold text-white">{badge}</span>}
    </button>
  );
}

export function TileGrid({ cols = 3, children }: { cols?: number; children: ReactNode }) {
  return <div className="grid h-full min-h-0 gap-3" style={{ gridTemplateColumns: "repeat(" + cols + ", minmax(0, 1fr))", gridAutoRows: "minmax(0, 1fr)" }}>{children}</div>;
}

/** A list too long for one screen is shown a page at a time with big arrows, never scrolled. */
export function PagedTiles<T>({ items, render, perPage = 6, cols = 3, empty }: { items: T[]; render: (x: T, i: number) => ReactNode; perPage?: number; cols?: number; empty?: string }) {
  const [page, setPage] = useState(0); const { t } = useLang();
  const pages = Math.max(1, Math.ceil(items.length / perPage));
  useEffect(() => { if (page >= pages) setPage(0); }, [pages]);
  if (items.length === 0) return <div className="flex h-full items-center justify-center text-3xl font-semibold text-gray-500" data-testid="tablet-empty"><Lead className="h-10 w-10">{t(empty || "Nothing here")}</Lead></div>;
  const shown = items.slice(page * perPage, page * perPage + perPage);
  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <div className="min-h-0 flex-1"><TileGrid cols={cols}>{shown.map((x, i) => render(x, page * perPage + i))}</TileGrid></div>
      {pages > 1 && <div className="flex h-14 shrink-0 items-center justify-between gap-3">
        <button type="button" className="h-full w-32 rounded-xl border-4 border-gray-300 bg-white text-3xl font-semibold disabled:opacity-30" disabled={page === 0} onClick={() => setPage(page - 1)} aria-label={t("Previous page")} data-testid="page-prev"><PrevIcon /></button>
        <span className="text-xl font-semibold text-gray-600">{page + 1} / {pages}</span>
        <button type="button" className="h-full w-32 rounded-xl border-4 border-gray-300 bg-white text-3xl font-semibold disabled:opacity-30" disabled={page >= pages - 1} onClick={() => setPage(page + 1)} aria-label={t("Next page")} data-testid="page-next"><NextIcon /></button>
      </div>}
    </div>
  );
}

/** A number pad: the number shows large, the keys are big, the green tick saves. */
export function NumPad({ value, onChange, onOk, okLabel = "Save", label, hint, max = 5, okDisabled, decimal, mask }: { value: string; onChange: (v: string) => void; onOk: () => void; okLabel?: string; label?: string; hint?: string; max?: number; okDisabled?: boolean; decimal?: boolean; mask?: boolean }) {
  const { t } = useLang();
  const press = (k: string) => { if (value.length < max) onChange(value === "0" ? k : value + k); };
  const dot = () => { if (value.includes(".") || value.length >= max) return; onChange(value === "" ? "0." : value + "."); };
  const key = "rounded-2xl border-4 border-gray-300 bg-white text-4xl font-semibold active:bg-gray-200";
  return (
    <div className="flex h-full min-h-0 flex-col gap-2" data-testid="numpad">
      <div className="flex shrink-0 items-center justify-between rounded-2xl border-4 border-gray-300 bg-white px-5 py-2">
        <div className="text-lg font-semibold text-gray-600">{label ? t(label) : label}{hint && <div className="text-sm font-normal text-gray-500">{t(hint)}</div>}</div>
        <div className="text-6xl font-semibold tabular-nums" data-testid="numpad-value">{mask ? "●".repeat(value.length) + "○".repeat(Math.max(0, max - value.length)) : value === "" ? "0" : value}</div>
      </div>
      <div className={"grid min-h-0 flex-1 gap-2 " + (decimal ? "grid-cols-4" : "grid-cols-3")} style={{ gridAutoRows: "minmax(0, 1fr)" }}>
        {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((k) => <button key={k} type="button" className={key} onClick={() => press(k)} data-testid={"key-" + k}>{k}</button>)}
        <button type="button" className={key + " text-3xl"} style={decimal ? { gridColumn: 4, gridRow: 1 } : undefined} onClick={() => onChange(value.slice(0, -1))} aria-label="Delete the last number" data-testid="key-back">⌫</button>
        <button type="button" className={key} style={decimal ? { gridColumn: "1 / span 2" } : undefined} onClick={() => press("0")} data-testid="key-0">0</button>
        {decimal && <button type="button" className={key} onClick={dot} aria-label="Decimal point" data-testid="key-dot">.</button>}
        <button type="button" className={"rounded-2xl border-4 border-green-700 bg-green-600 text-3xl font-semibold text-white active:bg-green-700 disabled:opacity-40"} style={decimal ? { gridColumn: 4, gridRow: "2 / span 3" } : undefined} onClick={onOk} disabled={okDisabled || value === ""} data-testid="key-ok"><span className="inline-flex items-center justify-center gap-2"><Pic e="✅" className="h-8 w-8" />{t(okLabel)}</span></button>
      </div>
    </div>
  );
}

/** The camera, full screen. In one-shot mode it closes at the first code; in continuous mode (a pile of rolls or garments) it stays open and shows what the last scan did. */
export function TabletCamera({ onCode, onClose, continuous, status, title = "Point the camera at the code" }: { onCode: (raw: string) => void; onClose: () => void; continuous?: boolean; status?: string; title?: string }) {
  const ref = useRef<HTMLVideoElement>(null); const [err, setErr] = useState(""); const cb = useRef(onCode); cb.current = onCode; const { t } = useLang();
  useEffect(() => { const v = ref.current; if (!v) return; return startCodeReader(v, (raw) => { cb.current(raw); if (!continuous) onClose(); }, { continuous, onError: setErr }); }, []);
  return (
    <div className="fixed inset-0 z-[350] flex flex-col bg-black" data-testid="tablet-camera">
      <div className="flex h-20 shrink-0 items-center gap-3 px-3 text-white"><div className="flex flex-1 items-center gap-3 text-3xl font-semibold"><Pic e="📷" className="h-8 w-8" />{t(title)}</div><button type="button" onClick={onClose} className="h-14 rounded-2xl border-4 border-white/60 px-8 text-2xl font-semibold" data-testid="camera-close"><Lead>{"✖ " + t("Close")}</Lead></button></div>
      <div className="relative min-h-0 flex-1">
        {err ? <div className="flex h-full items-center justify-center p-8 text-center text-3xl text-amber-200">{err}</div> : <video ref={ref} className="h-full w-full object-cover" playsInline muted />}
        {!err && <div className="pointer-events-none absolute inset-0 flex items-center justify-center"><div className="h-2/3 w-2/3 max-w-xl rounded-3xl border-4 border-dashed border-white/70" /></div>}
      </div>
      {status && <div className="shrink-0 bg-white px-4 py-3 text-center text-3xl font-semibold" aria-live="polite" data-testid="camera-status">{t(status)}</div>}
    </div>
  );
}

/** Waits for a scan. A handheld scanner types the code and presses Enter; the box stays focused and never opens the on-screen keyboard unless the person asks for it. */
export function ScanPanel({ onScan, prompt = "Scan the ticket", emoji = "📷", extra, continuous, status }: { onScan: (code: string) => void; prompt?: string; emoji?: string; extra?: ReactNode; continuous?: boolean; status?: string }) {
  const [text, setText] = useState(""); const [typing, setTyping] = useState(false); const [cam, setCam] = useState(false); const ref = useRef<HTMLInputElement>(null); const { t } = useLang();
  useEffect(() => { ref.current?.focus(); }, [typing]);
  const submit = () => { const c = text.trim(); setText(""); if (c) onScan(c); };
  return (
    <div className="flex h-full min-h-0 flex-col items-center justify-center gap-4 rounded-3xl border-4 border-dashed border-blue-500 bg-blue-50 p-4" onClick={() => ref.current?.focus()} data-testid="scan-panel">
      <div className="text-blue-700"><Pic e={emoji} className="h-24 w-24" /></div>
      <div className="text-4xl font-semibold text-blue-950">{t(prompt)}</div>
      <input ref={ref} aria-label={t(prompt)} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && submit()} onBlur={() => { if (!typing) window.setTimeout(() => ref.current?.focus(), 150); }}
        inputMode={typing ? "text" : "none"} autoComplete="off" className={"h-16 w-full max-w-xl rounded-2xl border-4 border-blue-300 bg-white px-4 text-center text-3xl " + (typing ? "" : "opacity-60")} placeholder={typing ? t("Type the number") : "…"} data-testid="scan-input" />
      {cam && <TabletCamera continuous={continuous} status={status} onCode={(c) => onScan(c)} onClose={() => setCam(false)} />}
      <div className="flex gap-3">
        <button type="button" className="h-14 rounded-2xl border-4 border-blue-600 bg-blue-600 px-6 text-xl font-semibold text-white" onClick={() => setCam(true)} data-testid="scan-camera"><Lead>{"📷 " + t("Camera")}</Lead></button>
        <button type="button" className="h-14 rounded-2xl border-4 border-gray-300 bg-white px-6 text-xl font-semibold" onClick={() => setTyping(!typing)}><Lead>{typing ? "🔫 " + t("Scan instead") : "⌨️ " + t("Type it")}</Lead></button>
        {typing && <button type="button" className="h-14 rounded-2xl border-4 border-green-700 bg-green-600 px-8 text-xl font-semibold text-white" onClick={submit}><Lead>✅ OK</Lead></button>}
        {extra}
      </div>
    </div>
  );
}

/** Full-screen confirmation. It goes away by itself after a moment, or at a tap. */
export function Done({ text, error, onDone, ms = 1700 }: { text: string; error?: boolean; onDone: () => void; ms?: number }) {
  const { t } = useLang();
  useEffect(() => { const t = window.setTimeout(onDone, error ? ms * 2 : ms); return () => window.clearTimeout(t); }, [text]);
  return (
    <button type="button" onClick={onDone} className={"fixed inset-0 z-[300] flex flex-col items-center justify-center gap-4 px-8 text-center text-white " + (error ? "bg-red-600" : "bg-green-600")} data-testid={error ? "tablet-error" : "tablet-done"}>
      <Pic e={error ? "⚠️" : "✅"} className="h-36 w-36" />
      <span className="text-4xl font-semibold">{t(text)}</span>
      <span className="text-xl opacity-80">{t("Touch to carry on")}</span>
    </button>
  );
}

/** A step's title row: a big back arrow and what is being asked, in a few words. */
export function Step({ title, emoji, onBack, children, right }: { title: string; emoji?: string; onBack?: () => void; children: ReactNode; right?: ReactNode }) {
  const { t } = useLang();
  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <div className="flex h-16 shrink-0 items-center gap-3">
        {onBack && <button type="button" onClick={onBack} className="h-full w-24 rounded-2xl border-4 border-gray-300 bg-white text-4xl font-semibold active:bg-gray-200" aria-label="Back" data-testid="step-back"><Pic e="⬅️" className="mx-auto h-9 w-9" /></button>}
        <div className="flex min-w-0 flex-1 items-center gap-3 text-3xl font-semibold">{emoji && <Pic e={emoji} className="h-8 w-8" />}<span className="truncate">{t(title)}</span></div>
        {right}
      </div>
      <div className="min-h-0 flex-1">{children}</div>
    </div>
  );
}

/** The frame around every tablet screen: the logo, where this tablet is, who is working, and a big way home. Nothing in it scrolls. */
export function TabletFrame({ title, who, onWho, onHome, children, leave }: { title: string; who: string; onWho: (v: string) => void; onHome?: () => void; children: ReactNode; leave?: ReactNode }) {
  const [asking, setAsking] = useState(false); const [draft, setDraft] = useState(who); const [pickLang, setPickLang] = useState(false); const { t, lang } = useLang();
  // Several departments may share this tablet: when any has a station, the name button and Switch department open the department picker (see SwitchDepartment.tsx).
  const [switching, setSwitching] = useState(false);
  const depts = useQuery<TabletDepartment[]>({ queryKey: ["kiosk-departments"], queryFn: () => kioskApi<TabletDepartment[]>("/departments"), staleTime: 60_000, retry: false }).data || [];
  const typeName = () => { setDraft(who); setAsking(true); };
  return (
    <div className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-gray-100" data-testid="tablet-frame" style={{ touchAction: "manipulation" }}>
      <header className="flex h-16 shrink-0 items-center gap-3 bg-primary px-3 text-primary-foreground">
        {onHome ? <button type="button" onClick={onHome} className="h-12 w-16 rounded-xl bg-white/20 text-3xl active:bg-white/30" aria-label="Home" data-testid="tablet-home"><Pic e="🏠" className="mx-auto h-7 w-7" /></button> : <img src={LOGO_URL} alt={BRAND_NAME} className="h-9 rounded bg-white p-0.5" />}
        <div className="flex-1 truncate text-2xl font-semibold" data-testid="kiosk-title">{title}</div>
        <button type="button" onClick={() => { if (depts.length) setSwitching(true); else typeName(); }} className="h-12 max-w-[240px] truncate rounded-xl bg-white/20 px-4 text-lg font-semibold active:bg-white/30" data-testid="tablet-who"><span className="inline-flex items-center gap-2"><Pic e="👤" className="h-5 w-5" />{who || t("Who are you?")}</span></button>
        {depts.length > 0 && <button type="button" onClick={() => setSwitching(true)} className="h-12 rounded-xl bg-white/20 px-3 text-lg font-semibold active:bg-white/30" aria-label={t("Switch department")} data-testid="tablet-switch-department"><span className="inline-flex items-center gap-2"><Pic e="🔁" className="h-5 w-5" />{t("Switch department")}</span></button>}
        <button type="button" onClick={() => setPickLang(true)} className="h-12 rounded-xl bg-white/20 px-3 text-lg font-semibold active:bg-white/30" aria-label={t("Language")} data-testid="tablet-lang"><span className="inline-flex items-center gap-2"><Pic e="🌐" className="h-5 w-5" />{lang.toUpperCase()}</span></button>
        {leave}
      </header>
      <OfflineBanner />
      <main className="min-h-0 flex-1 p-3">{children}</main>
      {switching && <SwitchDepartment departments={depts} onWho={onWho} onClose={() => setSwitching(false)} onTypeName={typeName} />}
      {pickLang && <div className="fixed inset-0 z-[400] flex items-center justify-center bg-black/60 p-6" data-testid="lang-picker"><div className="w-full max-w-2xl rounded-3xl bg-white p-6"><div className="mb-3 flex items-center gap-3 text-3xl font-semibold"><Pic e="🌐" className="h-8 w-8" />{t("Language")}</div><div className="grid grid-cols-2 gap-3">{LANGS.map((l) => <button key={l.code} type="button" onClick={() => { setLang(l.code); setPickLang(false); }} className={"h-24 rounded-2xl border-4 text-3xl font-semibold " + (lang === l.code ? "border-green-700 bg-green-100" : "border-gray-300 bg-white")} data-testid={"lang-" + l.code}>{l.native}</button>)}</div></div></div>}
      {asking && <div className="fixed inset-0 z-[400] flex items-center justify-center bg-black/60 p-6">
        <div className="w-full max-w-xl rounded-3xl bg-white p-6">
          <div className="mb-3 flex items-center gap-3 text-3xl font-semibold"><Pic e="👤" className="h-8 w-8" />{t("Who is working here?")}</div>
          <input autoFocus aria-label="Your name" className="h-16 w-full rounded-2xl border-4 border-gray-300 px-4 text-3xl" value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && draft.trim()) { onWho(draft.trim()); setAsking(false); } }} placeholder={t("Your name")} data-testid="tablet-name-input" />
          <div className="mt-4 flex gap-3">
            <button type="button" className="h-16 flex-1 rounded-2xl border-4 border-gray-300 text-2xl font-semibold" onClick={() => setAsking(false)}>{t("Cancel")}</button>
            <button type="button" className="h-16 flex-1 rounded-2xl border-4 border-green-700 bg-green-600 text-2xl font-semibold text-white disabled:opacity-40" disabled={!draft.trim()} onClick={() => { onWho(draft.trim()); setAsking(false); }} data-testid="tablet-name-ok"><Lead>✅ OK</Lead></button>
          </div>
        </div>
      </div>}
    </div>
  );
}

export const LeaveLink = ({ to = "~/", label = "Leave" }: { to?: string; label?: string }) => <Link href={to} className="flex h-12 items-center rounded-xl bg-white/20 px-4 text-lg font-semibold" data-testid="kiosk-exit">{label}</Link>;

export function useClock(everyMs = 15000) { const [n, setN] = useState(Date.now()); useEffect(() => { const t = window.setInterval(() => setN(Date.now()), everyMs); return () => window.clearInterval(t); }, []); return n; }
