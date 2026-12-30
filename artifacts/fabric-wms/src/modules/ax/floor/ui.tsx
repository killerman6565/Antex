import { ExitButton } from "../platform/ExitButton";
import { createContext, useContext, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { type LucideIcon } from "lucide-react";
import { AntexLogo } from "../brand/logo";
import { TLANGS, type TFn, type TLang } from "./tabletText";

// Building blocks for the tablet: big touch targets (at least 56 px), colour plus icon plus one short word, nothing small.
export type Operator = { clock: string; name: string; label: string; lang: TLang };
export type TileJob = { id: number; no: string; productCode: string; productName: string; customer: string; machine: string; lane: number; heads: number; metres: number; producedM: number; tapesAcross?: number; status: string; plannedEnd: string | null; due: string | null; setupAt: string | null; stopAt?: number | null; operator?: string };
export type TileStop = { id: number; scope: "machine" | "head"; lane: number | null; reason: string; startedAt: string };
/** The changeover clock: minutes are working minutes, worked out by the server. */
export type Changeover = { id: number; toJob: number; toNo: string; going: boolean; setupAt: string | null; minutes: number; target: number | null; late: boolean; reason: string; restart: boolean };
export type Tile = { metresToday?: number; lastReasons?: string[]; code: string; name: string; dept: string; heads: number; state: "running" | "stopped" | "down" | "paused" | "idle"; risk?: "on_track" | "at_risk" | "late" | "no_date"; breakdown?: { id: number; failureMode: string; startedAt: string } | null; changeover?: Changeover | null; running: TileJob[]; stops: TileStop[]; next: TileJob[]; rejects?: { weekKg: number; capKg: number | null; targetPct: number | null } };

export const Ctx = createContext<{ t: TFn; op: Operator; lang: TLang; setLang?: (l: TLang) => void }>(null as any);
export const useTab = () => useContext(Ctx);

export type Tone = "green" | "amber" | "red" | "grey";
export const TONE: Record<Tone, { bg: string; text: string; icon: string }> = {
  green: { bg: "#16a34a", text: "#fff", icon: "●" }, amber: { bg: "#f59e0b", text: "#111", icon: "▲" }, red: { bg: "#dc2626", text: "#fff", icon: "■" }, grey: { bg: "#6b7280", text: "#fff", icon: "○" },
};
/** Colour for a tile: red down, red stopped 30+ min or late, amber stopped or waiting, green running, grey idle. */
export function tileTone(t: Tile, now: number): { tone: Tone; word: string } {
  if (t.state === "down") return { tone: "red", word: "Down" };
  const ms = t.stops.find((s) => s.scope === "machine");
  if (ms) return now - new Date(ms.startedAt).getTime() >= 30 * 60000 ? { tone: "red", word: "Stopped" } : { tone: "amber", word: "Stopped" };
  if (t.stops.length) return { tone: "amber", word: "Stopped" };
  const j = t.running.find((x) => x.status === "running");
  // the same server risk the TV uses, so a tile is the same colour on the tablet and on the floor screen
  if (j) return t.risk === "late" ? { tone: "red", word: "Late" } : t.risk === "at_risk" ? { tone: "amber", word: "At risk" } : { tone: "green", word: "Running" };
  if (t.running.length) return { tone: "amber", word: "Paused" };
  return t.next.length ? { tone: "amber", word: "Waiting" } : { tone: "grey", word: "Idle" };
}

export const mmss = (ms: number) => { const s = Math.max(0, Math.floor(ms / 1000)); const h = Math.floor(s / 3600); const mm = String(Math.floor((s % 3600) / 60)).padStart(2, "0"), ss = String(s % 60).padStart(2, "0"); return h ? h + ":" + mm + ":" + ss : mm + ":" + ss; };

const KIND = { primary: "bg-green-700 text-white", plain: "bg-white text-gray-900 border-2 border-gray-300", danger: "bg-red-600 text-white", amber: "bg-amber-400 text-gray-900", blue: "bg-blue-700 text-white" };
export function Big({ kind = "plain", icon, className = "", style, children, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { kind?: keyof typeof KIND; icon?: string }) {
  return <button type="button" {...p} style={style} className={"flex min-h-[64px] items-center justify-center gap-2 rounded-xl px-4 py-3 text-xl font-bold leading-tight focus-visible:outline focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-blue-600 active:scale-[0.98] disabled:opacity-40 " + KIND[kind] + " " + className}>{icon && <span aria-hidden className="text-3xl">{icon}</span>}<span>{children}</span></button>;
}

/** Shown when a request fails. The entered values stay on screen. shortcut: no offline queue, the person must press again when the network is back. */
export function Banner({ err, onClose }: { err: string; onClose?: () => void }) {
  const { t } = useTab(); if (!err) return null;
  return <div role="alert" className="mb-3 flex items-start gap-3 rounded-xl border-4 border-red-600 bg-red-50 p-3 text-lg text-red-900"><span aria-hidden className="text-3xl">⚠</span><div className="flex-1"><div className="font-bold">{t("Not saved, try again")}</div><div>{t(/^(Failed to fetch|Load failed|NetworkError)/i.test(err) ? "No connection." : err)}</div><div className="text-base">{t("Your numbers are kept.")}</div></div>{onClose && <button type="button" onClick={onClose} aria-label="Close" className="min-h-[56px] min-w-[56px] text-3xl">✕</button>}</div>;
}

/** One action at a time: disables buttons while saving and turns a failed request into a banner. */
export function useAct() {
  const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const run = async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    if (busy) return undefined; setBusy(true); setErr("");
    try { return await fn(); } catch (e: any) { setErr(e && e.message ? (/^(Failed to fetch|Load failed|NetworkError)/i.test(e.message) ? "No connection." : e.message) : "No connection."); return undefined; } finally { setBusy(false); }
  };
  return { busy, err, setErr, run };
}

/** Big number pad for metres and kilograms. */
export function NumPad({ value, onChange, decimal = true }: { value: string; onChange: (v: string) => void; decimal?: boolean }) {
  const key = (k: string) => onChange(k === "<" ? value.slice(0, -1) : k === "." ? (value.includes(".") ? value : (value || "0") + ".") : value.length < 9 ? (value === "0" && decimal ? k : value + k) : value);
  const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", decimal ? "." : "C", "0", "<"];
  return <div className="grid grid-cols-3 gap-2" role="group" aria-label="Number pad">{keys.map((k) => <button key={k} type="button" aria-label={k === "<" ? "Delete" : k === "C" ? "Clear" : k} onClick={() => (k === "C" ? onChange("") : key(k))} className="min-h-[68px] rounded-xl border-2 border-gray-300 bg-white text-3xl font-bold focus-visible:outline focus-visible:outline-4 focus-visible:outline-blue-600 active:bg-gray-200">{k === "<" ? "⌫" : k === "C" ? "✕" : k}</button>)}</div>;
}
export const NumShow = ({ value, unit }: { value: string; unit?: string }) => <div className="mb-2 rounded-xl border-4 border-gray-800 bg-white px-4 py-3 text-right text-5xl font-bold tabular-nums">{value || "0"}{unit && <span className="ml-2 text-2xl text-gray-500">{unit}</span>}</div>;

/** A figure that is keyed on the big pad, so nobody needs a keyboard with gloves on. The button shows what is in it. */
export function NumField({ label, value, onChange, unit, className = "", inline }: { label: string; value: string; onChange: (v: string) => void; unit?: string; className?: string; inline?: boolean }) {
  const { t } = useTab(); const [open, setOpen] = useState(false); const [v, setV] = useState("");
  return (
    <>
      <button type="button" aria-label={label + (value ? ": " + value : "")} onClick={() => { setV(value); setOpen(true); }} className={"flex min-h-[60px] items-center justify-end gap-2 rounded-xl border-2 border-gray-400 bg-white px-3 text-2xl font-bold tabular-nums focus-visible:outline focus-visible:outline-4 focus-visible:outline-blue-600 " + (inline ? "" : "mt-1 w-full ") + className}>
        {value || <span className="text-gray-400">{t("Tap")}</span>}{unit && value && <span className="text-lg font-normal text-gray-500">{unit}</span>}
      </button>
      {open && createPortal(
        <div role="dialog" aria-modal="true" aria-label={label} className="fixed inset-0 z-40 overflow-y-auto bg-gray-100 p-3" onKeyDown={(e) => e.key === "Escape" && setOpen(false)}>
          <div className="mx-auto max-w-md">
            <div className="mb-2 text-2xl font-bold">{label}</div>
            <NumShow value={v} unit={unit} /><NumPad value={v} onChange={setV} />
            <div className="mt-3 grid grid-cols-2 gap-3"><Big onClick={() => setOpen(false)}>{t("Cancel")}</Big><Big kind="primary" icon="✔" onClick={() => { onChange(v.replace(/\.$/, "")); setOpen(false); }}>{t("Done")}</Big></div>
          </div>
        </div>, document.body)}
    </>
  );
}

export function ViewHead({ title, onBack }: { title: string; onBack: () => void }) {
  const { t } = useTab();
  return <div className="mb-3 flex items-center gap-3"><Big icon="◀" onClick={onBack}>{t("Back")}</Big><h2 className="text-3xl font-bold">{title}</h2></div>;
}

export function Panel({ children, className = "" }: { children: ReactNode; className?: string }) { return <div className={"rounded-2xl border-2 border-gray-300 bg-white p-4 " + className}>{children}</div>; }

/** The green bar of every tablet screen, as in the proposal: the Antex badge, the screen name and three pills (who is signed in, the department, the language). */
export function TabHeader({ title, onBack, dept, onWho, right }: { title: string; onBack?: () => void; dept?: string; onWho?: () => void; right?: ReactNode }) {
  const { lang, setLang } = useTab(); const pill = "min-h-[48px] min-w-[48px] shrink-0 rounded-full bg-white/20 px-4 text-base font-semibold text-white focus-visible:outline focus-visible:outline-4 focus-visible:outline-white";
  const next = () => { if (setLang) setLang(TLANGS[(TLANGS.findIndex((l) => l.code === lang) + 1) % TLANGS.length].code); };
  return (
    <header className="sticky top-0 z-10 flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2 text-white" style={{ background: "#2d7d32" }}>
      {onBack && <button type="button" onClick={onBack} aria-label="Back" className={pill}>{"<"}</button>}
      <span className="rounded-md bg-white px-2 py-1"><AntexLogo height={22} colour="#1b5e20" /></span>
      <h1 className="min-w-0 flex-1 truncate text-xl font-bold">{title}</h1>
      {right}
      {onWho && <button type="button" onClick={onWho} className={pill}>Who are you?</button>}
      {dept && <span className={pill + " flex items-center"}>{dept}</span>}
      {setLang && <button type="button" onClick={next} aria-label="Language" className={pill}>{TLANGS.find((l) => l.code === lang)?.native || "English"}</button>}
      <ExitButton />
    </header>
  );
}

const TILE_TONE = { green: "border-green-700 bg-green-600 text-white", amber: "border-amber-400 bg-amber-100 text-amber-950", red: "border-red-700 bg-red-600 text-white", blue: "border-sky-600 bg-sky-50 text-sky-950", plain: "border-gray-200 bg-white text-gray-900" };
/** A large square button with an icon, a title and one line of help: the building block of the tablet home and the stop screen. */
export function ActionTile({ tone = "plain", icon: Icon, title, sub, selected, className = "", ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { tone?: keyof typeof TILE_TONE; icon: LucideIcon; title: string; sub?: string; selected?: boolean }) {
  return (
    <button type="button" {...p} className={"flex min-h-[112px] flex-col items-center justify-center gap-1 rounded-2xl border-2 px-2 py-3 text-center focus-visible:outline focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-blue-600 active:scale-[0.98] disabled:opacity-40 " + (selected ? "border-amber-500 bg-amber-100 text-amber-950 ring-2 ring-amber-400 " : TILE_TONE[tone] + " ") + className}>
      <Icon size={34} strokeWidth={1.8} aria-hidden /><span className="text-xl font-bold leading-tight">{title}</span>{sub && <span className="text-sm font-normal leading-tight opacity-80">{sub}</span>}
    </button>
  );
}
