import { useEffect, useState } from "react";
import { send } from "../shared";
import { Banner, Big, mmss, useAct, useTab, type Tile } from "../floor/ui";
import { tabletApi } from "../floor/offline";

// Breakdown from the tablet: choose what failed, send. The machine is stopped, marked down (the planner stops giving it work) and the mechanic sees it in Care.
type Mode = { id: number; name: string };
export default function BreakdownView({ tile, done }: { tile: Tile; done: () => void }) {
  const { t, op } = useTab(); const a = useAct(); const [modes, setModes] = useState<Mode[] | null>(null); const [loadErr, setLoadErr] = useState(""); const [pick, setPick] = useState(""); const [note, setNote] = useState("");
  useEffect(() => { tabletApi<Mode[]>("/care/failure-modes?machine=" + encodeURIComponent(tile.code)).then(setModes).catch((e) => setLoadErr(e.message || "No connection.")); }, [tile.code]);
  return (
    <div>
      <Banner err={a.err || loadErr} />
      <div className="mb-2 text-2xl font-bold">{t("What failed?")}</div><div className="mb-2 text-lg text-gray-700">{t("This stops the machine and calls the workshop.")}</div>
      {!modes && !loadErr && <div className="p-4 text-2xl">{t("Loading...")}</div>}
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-3">{(modes || []).map((m) => <Big key={m.id} kind={pick === m.name ? "danger" : "plain"} aria-pressed={pick === m.name} onClick={() => setPick(m.name)} className="!text-xl">{pick === m.name ? "✔ " : ""}{t(m.name)}</Big>)}</div>
      <label className="mt-3 block text-xl font-semibold">{t("Note")}<input className="mt-1 min-h-[60px] w-full rounded-xl border-2 border-gray-400 px-3 text-2xl" maxLength={400} value={note} onChange={(e) => setNote(e.target.value)} /></label>
      <Big kind="danger" icon="⚠" className="mt-3 w-full" disabled={a.busy || !pick} onClick={() => a.run(async () => {
        await tabletApi("/care/breakdowns", send("POST", { machine: tile.code, failureMode: pick, description: note, operator: op.label })); done();
      })}>{a.busy ? t("Saving...") : t("Machine is down")}</Big>
    </div>
  );
}

/** Shown on a machine that is down: how long, and the one button for when it is repaired. */
export function BreakdownPanel({ tile, now, done }: { tile: Tile; now: number; done: () => void }) {
  const { t, op } = useTab(); const a = useAct(); const b = tile.breakdown; if (!b) return null;
  return (
    <div className="rounded-2xl border-4 border-red-600 bg-red-50 p-3">
      <div className="text-2xl font-bold">⚠ {t("Machine is down")}: {t(b.failureMode)}</div>
      <div className="my-1 text-6xl font-bold tabular-nums" aria-live="off">{mmss(now - new Date(b.startedAt).getTime())}</div>
      <Banner err={a.err} />
      <Big kind="primary" icon="✔" className="w-full" disabled={a.busy} onClick={() => a.run(async () => { await tabletApi("/care/breakdowns/" + b.id + "/close", send("POST", { operator: op.label })); done(); })}>{t("Repaired, machine is working")}</Big>
    </div>
  );
}
