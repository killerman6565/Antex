import { useEffect, useState } from "react";
import { axApi, send } from "../shared";
import { Banner, Big, NumPad, NumShow, Panel, useAct, useTab } from "../floor/ui";
import { inLimits, limitText, type Spec } from "./api";

type Due = Spec & { jobId: number; jobNo: string; productName: string; lastValue: number | null; firstOfRun: boolean };
const input = "min-h-[60px] w-full rounded-xl border-2 border-gray-400 px-3 text-2xl";

/** Numeric checks due for the job running on this machine: tap a check, key the number, see pass or fail in colour and a word. Advanced only. */
export function TabletChecks({ machine }: { machine: string }) {
  const { t, op } = useTab(); const a = useAct();
  const [due, setDue] = useState<Due[] | null>(null), [loadErr, setLoadErr] = useState(""), [pick, setPick] = useState<Due | null>(null), [v, setV] = useState(""), [why, setWhy] = useState(""), [saved, setSaved] = useState("");
  const load = () => axApi<{ due: Due[] }>("/quality/checks/due?machine=" + encodeURIComponent(machine)).then((r) => { setDue(r.due); setLoadErr(""); }).catch((e) => setLoadErr(e.message || "No connection."));
  useEffect(() => { void load(); }, [machine]); // eslint-disable-line react-hooks/exhaustive-deps
  const num = v === "" ? null : Number(v); const ok = pick && num !== null ? inLimits(num, pick.min, pick.max) : null;
  const save = (hold: boolean) => a.run(async () => {
    if (!pick || num === null) return;
    const r = await axApi<{ inLimit: boolean; message: string }>("/quality/readings", send("POST", { specId: pick.id, jobId: pick.jobId, machine, value: num, reason: why, holdJob: hold, operator: op.label }));
    setSaved(r.inLimit ? t("Saved: within limits") : t("Saved. A problem report was opened.")); setPick(null); setV(""); setWhy(""); await load();
  });

  if (pick) return (
    <div className="mb-4 space-y-3">
      <Banner err={a.err} />
      <Panel><div className="text-2xl font-bold">{pick.name}</div><div className="text-lg text-gray-600">{pick.jobNo} · {t("Aim")} {pick.target ?? "-"} {pick.unit} · {t("Limits")} {limitText(pick)}</div></Panel>
      <div className="grid gap-4 md:grid-cols-2">
        <div><NumShow value={v} unit={pick.unit} /><NumPad value={v} onChange={setV} /></div>
        <div className="space-y-3">
          <div role="status" aria-live="polite" className={"rounded-xl p-4 text-center text-3xl font-bold " + (ok === null ? "border-2 border-gray-300 text-gray-500" : ok ? "bg-green-700 text-white" : "bg-red-600 text-white")}>{ok === null ? t("Enter the number") : ok ? "✔ " + t("PASS") : "✕ " + t("FAIL")}</div>
          {ok === false && <label className="block text-xl font-semibold">{t("What is wrong?")}<input className={input} value={why} onChange={(e) => setWhy(e.target.value)} maxLength={200} /></label>}
          <div className="grid grid-cols-2 gap-3"><Big onClick={() => { setPick(null); setV(""); setWhy(""); }}>{t("Cancel")}</Big>
            {ok === false ? <Big kind="danger" disabled={a.busy || !why.trim()} onClick={() => save(false)}>{t("Save with reason")}</Big> : <Big kind="primary" icon="✔" disabled={a.busy || ok === null} onClick={() => save(false)}>{a.busy ? t("Saving...") : t("Save")}</Big>}
          </div>
          {ok === false && <Big kind="amber" className="w-full" disabled={a.busy} onClick={() => save(true)}>{t("Hold the job")}</Big>}
        </div>
      </div>
    </div>
  );
  return (
    <div className="mb-4 space-y-3">
      <Banner err={loadErr} />
      {saved && <div role="status" className="rounded-xl border-2 border-green-700 bg-green-50 p-3 text-xl font-bold text-green-900">{saved}</div>}
      {due && !due.length && !loadErr && <Panel><div className="text-2xl font-bold">✔ {t("No measurements due now")}</div></Panel>}
      {due?.map((d) => (
        <Big key={d.id + "-" + d.jobId} className="w-full !justify-between text-left" onClick={() => { setPick(d); setSaved(""); }}>
          <span><span className="block text-2xl">{d.name}</span><span className="block text-base font-normal text-gray-600">{d.jobNo} · {limitText(d)}</span></span>
          <span className={"rounded-lg px-3 py-1 text-base " + (d.firstOfRun ? "bg-amber-400 text-gray-900" : "bg-red-600 text-white")}>{d.firstOfRun ? t("Due") : t("Overdue")}</span>
        </Big>
      ))}
    </div>
  );
}
