import { useEffect, useState } from "react";
import { axApi, send } from "../shared";
import { Banner, Big, NumPad, NumShow, Panel, useAct, useTab } from "../floor/ui";
import { inLimits, limitText, type Spec } from "./api";

export type MeasureSpec = Spec & { jobId: number; jobNo: string };
type Due = MeasureSpec & { productName: string; lastValue: number | null; firstOfRun: boolean };
const input = "min-h-[60px] w-full rounded-xl border-2 border-gray-400 px-3 text-2xl";

/**
 * One reading keyed on the tablet: pass or fail in colour and a word. Outside the limits it asks for a second reading first,
 * and only then for a reason or a hold, so a slip of the tape measure does not open a problem report.
 */
export function Measure({ spec, machine, checklist, slot, onSaved, onCancel }: { spec: MeasureSpec; machine: string; checklist?: string; slot?: string; onSaved: (message: string) => void; onCancel: () => void }) {
  const { t, op } = useTab(); const a = useAct();
  const [v, setV] = useState(""), [why, setWhy] = useState(""), [first, setFirst] = useState<number | null>(null);
  const num = v === "" ? null : Number(v); const ok = num !== null && Number.isFinite(num) ? inLimits(num, spec.min, spec.max) : null;
  const again = ok === false && first === null;
  const save = (hold: boolean) => a.run(async () => {
    if (num === null) return;
    const r = await axApi<{ inLimit: boolean; message: string }>("/quality/readings", send("POST", { specId: spec.id, jobId: spec.jobId, machine, value: num, reason: why, holdJob: hold, operator: op.label, checklist, slot, note: first === null ? "" : "First reading " + first + " " + spec.unit }));
    onSaved(r.inLimit ? t("Saved: within limits") : t("Saved. A problem report was opened."));
  });
  return (
    <div className="mb-4 space-y-3">
      <Banner err={a.err} />
      <Panel><div className="text-2xl font-bold">{spec.name}</div><div className="text-lg text-gray-600">{spec.jobNo} · {t("Aim")} {spec.target ?? "-"} {spec.unit} · {t("Limits")} {limitText(spec)}</div>
        {first !== null && <div className="mt-1 text-lg font-semibold">{t("First reading")}: {first} {spec.unit}. {t("Measure again")}.</div>}</Panel>
      <div className="grid gap-4 md:grid-cols-2">
        <div><NumShow value={v} unit={spec.unit} /><NumPad value={v} onChange={setV} /></div>
        <div className="space-y-3">
          <div role="status" aria-live="polite" className={"rounded-xl p-4 text-center text-3xl font-bold " + (ok === null ? "border-2 border-gray-300 text-gray-500" : ok ? "bg-green-700 text-white" : "bg-red-600 text-white")}>{ok === null ? t("Enter the number") : ok ? "✔ " + t("PASS") : "✕ " + t("FAIL")}</div>
          {ok === false && !again && <label className="block text-xl font-semibold">{t("What is wrong?")}<input className={input} value={why} onChange={(e) => setWhy(e.target.value)} maxLength={200} /></label>}
          <div className="grid grid-cols-2 gap-3"><Big onClick={onCancel}>{t("Cancel")}</Big>
            {again ? <Big kind="amber" onClick={() => { setFirst(num); setV(""); }}>{t("Measure again")}</Big>
              : ok === false ? <Big kind="danger" disabled={a.busy || !why.trim()} onClick={() => save(false)}>{t("Save with reason")}</Big>
              : <Big kind="primary" icon="✔" disabled={a.busy || ok === null} onClick={() => save(false)}>{a.busy ? t("Saving...") : t("Save")}</Big>}
          </div>
          {ok === false && !again && <Big kind="amber" className="w-full" disabled={a.busy} onClick={() => save(true)}>{t("Hold the job")}</Big>}
        </div>
      </div>
    </div>
  );
}

/** Numeric checks due for the job running on this machine: tap a check and key the number. */
export function TabletChecks({ machine, skip = [] }: { machine: string; skip?: number[] }) {
  const { t } = useTab();
  const [due, setDue] = useState<Due[] | null>(null), [loadErr, setLoadErr] = useState(""), [pick, setPick] = useState<Due | null>(null), [saved, setSaved] = useState("");
  const load = () => axApi<{ due: Due[] }>("/quality/checks/due?machine=" + encodeURIComponent(machine)).then((r) => { setDue(r.due); setLoadErr(""); }).catch((e) => setLoadErr(e.message || "No connection."));
  useEffect(() => { void load(); }, [machine, skip.join()]); // eslint-disable-line react-hooks/exhaustive-deps

  if (pick) return <Measure spec={pick} machine={machine} onCancel={() => setPick(null)} onSaved={(m) => { setSaved(m); setPick(null); void load(); }} />;
  const list = (due || []).filter((d) => !skip.includes(d.id)); // a figure a timed check is asking for now is keyed there
  return (
    <div className="mb-4 space-y-3">
      <Banner err={loadErr} />
      {saved && <div role="status" className="rounded-xl border-2 border-green-700 bg-green-50 p-3 text-xl font-bold text-green-900">{saved}</div>}
      {list.map((d) => (
        <Big key={d.id + "-" + d.jobId} className="w-full !justify-between text-left" onClick={() => { setPick(d); setSaved(""); }}>
          <span><span className="block text-2xl">{d.name}</span><span className="block text-base font-normal text-gray-600">{d.jobNo} · {limitText(d)}</span></span>
          <span className={"rounded-lg px-3 py-1 text-base " + (d.firstOfRun ? "bg-amber-400 text-gray-900" : "bg-red-600 text-white")}>{d.firstOfRun ? t("Due") : t("Overdue")}</span>
        </Big>
      ))}
    </div>
  );
}
