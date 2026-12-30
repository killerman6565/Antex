import { useState } from "react";
import { Btn, Card, Notice, Table, inputCls, useLoad } from "@/components/erp";
import { send } from "@/lib/erpApi";
import { weekStats } from "@workspace/production-calc/antex";
import { axApi, fmtDay, targetOf } from "../shared";
import { useSaver, Est } from "./common";

// Every target the system judges against, one place. The record beside each one is what was really done, so a target comes from the factory and not from memory.
type Kind = "uptime_pct" | "reject_pct" | "waste_pct" | "reject_kg_week" | "setup_reject_kg" | "first_pass_pct" | "on_time_pct" | "attendance_pct" | "load_pct" | "stop_min";
type KindDef = { label: string; unit: string; higher: boolean };
type Now = { value: number; warn: number | null; est: boolean; from: string; scope: string };
type Row = { kind: Kind; scope: string; key: string; value: number | null; warn: number | null; est: boolean; from: string; basis: string };
type Page = { today: string; kinds: Record<Kind, KindDef>; departments: { key: string; name: string }[]; rows: Row[]; now: Record<string, Partial<Record<Kind, Now>>>; checks: { machine: string; text: string }[] };
type Actuals = { weeks: string[]; actual: Record<"uptime_pct" | "reject_pct" | "waste_pct", Record<string, (number | null)[]>> };

const HELP: Record<Kind, string> = {
  uptime_pct: "Run time out of planned time. Power cuts and management stops are not counted against it.",
  reject_pct: "Rejected kg while running, out of kg made. Set-up rejects and rework are shown apart and not counted here.",
  waste_pct: "Yarn that did not become good product, out of yarn issued.",
  reject_kg_week: "For each machine, Monday to Sunday.",
  setup_reject_kg: "Kg rejected before the first good metre of a job. Leave empty to show it without judging it.",
  first_pass_pct: "Made without reject or rework.",
  on_time_pct: "Order lines sent in full by the due date.",
  attendance_pct: "Days present out of days marked.",
  load_pct: "How full a department is. Amber from the first number, red past the second.",
  stop_min: "Minutes a stop may last before the wall screen shows it red. Use the amber box for the red line.",
};
const RECORD: Kind[] = ["uptime_pct", "reject_pct", "waste_pct"];
const OTHER: Kind[] = ["reject_kg_week", "setup_reject_kg", "first_pass_pct", "on_time_pct", "attendance_pct", "load_pct", "stop_min"];
const td = "py-2 pr-3 align-top", n1 = (x: number | null) => (x === null ? "-" : String(x));

function Edit({ kind, scope, scopeKey, own, inherited, unit, onSaved, label }: { kind: Kind; scope: "factory" | "dept"; scopeKey: string; own: Now | null; inherited: Now | null; unit: string; onSaved: () => void; label: string }) {
  const [value, setValue] = useState(own ? String(own.value) : ""); const [warn, setWarn] = useState(own?.warn === null || !own ? "" : String(own.warn));
  const s = useSaver(); const [saved, setSaved] = useState(false);
  const changed = value !== (own ? String(own.value) : "") || warn !== (own && own.warn !== null ? String(own.warn) : "");
  const save = () => s.run(async () => {
    await axApi("/targets", send("PUT", { kind, scope, key: scopeKey, value: value.trim() === "" ? null : value.replace(",", "."), warn: warn.trim() === "" ? null : warn.replace(",", "."), est: false, basis: "Set in Settings" }));
    setSaved(true); onSaved();
  });
  const box = (v: string, set: (x: string) => void, what: string, hint: string) => <input inputMode="decimal" aria-label={label + " " + what} placeholder={hint} className={inputCls + " !w-16 sm:!w-20"} value={v} onChange={(e) => { setSaved(false); set(e.target.value); }} />;
  return (
    <div>
      <div className="flex flex-wrap items-center justify-end gap-2 sm:flex-nowrap sm:justify-start sm:whitespace-nowrap">
        {box(value, setValue, "target", inherited && !own ? String(inherited.value) : "none")}
        <span className="text-xs text-gray-500">{unit}</span>
        {box(warn, setWarn, "amber line", "amber")}
        {(changed || saved) && <Btn kind="plain" type="button" disabled={s.busy || !changed} onClick={save}>{s.busy ? "Saving..." : saved ? "Saved" : "Save"}</Btn>}
        {own?.est && !changed && <Est title="A starting figure, not yet agreed. Type a number and save to confirm it." />}
      </div>
      {!own && inherited && <div className="text-xs text-gray-500">Uses the factory figure, {inherited.value} {unit}.</div>}
      {own && own.from > "2000-01-01" && <div className="text-xs text-gray-500">From {fmtDay(own.from)}.</div>}
      {s.err && <div className="text-xs text-red-700" role="alert">{s.err}</div>}
    </div>
  );
}

export default function Targets() {
  const page = useLoad<Page>(() => axApi("/targets"), []); const act = useLoad<Actuals>(() => axApi("/targets/actuals"), []);
  const s = useSaver(); const [ver, setVer] = useState(0);
  const d = page.data;
  if (!d) return page.err ? <Notice>{page.err}</Notice> : <p className="text-sm text-gray-500" role="status">Loading...</p>;
  const reload = () => { setVer((v) => v + 1); page.reload(); };
  const own = (kind: Kind, scope: "factory" | "dept", key: string): Now | null => {
    const t = d.now[scope === "factory" ? "" : key]?.[kind]; return t && t.scope === scope ? t : null;
  };
  const places: { scope: "factory" | "dept"; key: string; name: string }[] = [{ scope: "factory", key: "", name: "Whole factory" }, ...d.departments.map((x) => ({ scope: "dept" as const, key: x.key, name: x.name }))];
  const useBest = (kind: Kind, scope: "factory" | "dept", key: string, best: number) => s.run(async () => {
    const t = own(kind, scope, key) || (targetOf({ targets: d.now } as any, kind, key) as Now | null);
    const higher = d.kinds[kind].higher, warn = t?.warn ?? null;
    const keep = warn !== null && (higher ? warn <= best : warn >= best) ? warn : null;
    await axApi("/targets", send("PUT", { kind, scope, key, value: best, warn: keep, est: false, basis: "The best quarter of the last 12 weeks" }));
    reload();
  });
  return (
    <div className="space-y-4">
      <p className="text-sm text-gray-600">Screens and reports judge every figure against these. A change counts from today, so last month's report keeps last month's target. Figures marked est. are starting points nobody has agreed yet.</p>
      {d.checks.length > 0 && <div className="rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" role="status"><b>Two targets do not agree.</b>{d.checks.map((c) => <div key={c.machine}>{c.text}</div>)}</div>}
      <Notice>{s.err || act.err}</Notice>
      {RECORD.map((kind) => {
        const k = d.kinds[kind];
        return (
          <Card key={kind} title={k.label}>
            <p className="mb-2 text-xs text-gray-500">{HELP[kind]} {k.higher ? "Higher is better." : "Lower is better."} The record shows the middle week, then the best quarter of weeks. The button sets the best quarter of the last 12 weeks as the target.</p>
            <Table head={["Where", "Target, then amber line", "Last 4 weeks", "Last 8 weeks", "Last 12 weeks"]}>
              {places.map((p) => {
                const values = act.data?.actual[kind as keyof Actuals["actual"]]?.[p.key] || null;
                const stats = values ? [4, 8, 12].map((w) => weekStats(values.slice(-w), k.higher)) : null;
                const all = stats?.[2];
                return (
                  <tr key={p.key} className="border-t border-gray-100">
                    <td className={td + " font-medium"}>{p.name}</td>
                    <td className={td}><Edit key={p.key + ver + (own(kind, p.scope, p.key)?.value ?? "")} kind={kind} scope={p.scope} scopeKey={p.key} own={own(kind, p.scope, p.key)} inherited={p.scope === "dept" ? own(kind, "factory", "") : null} unit={k.unit} onSaved={reload} label={k.label + ", " + p.name} /></td>
                    {!stats ? <td className={td + " text-gray-500"} colSpan={3}>{act.err ? "Could not be read." : "Loading..."}</td> : all!.n < 4 ? <td className={td + " text-gray-500"} colSpan={3}>{all!.n === 0 ? "No full week measured yet." : "Measuring, week " + all!.n + " of 4."}</td> : (
                      <>
                        {stats.map((x, i) => (
                          <td key={i} className={td + " whitespace-nowrap tabular-nums"}>
                            {x.n ? n1(x.middle) + "% / " + n1(x.best) + "%" : "-"}
                            {i === 2 && x.best !== null && (k.higher || x.best > 0) && x.best !== own(kind, p.scope, p.key)?.value && <div className="mt-1"><Btn kind="plain" type="button" disabled={s.busy} onClick={() => useBest(kind, p.scope, p.key, x.best!)}>Use {x.best}%</Btn></div>}
                          </td>
                        ))}
                      </>
                    )}
                  </tr>
                );
              })}
            </Table>
          </Card>
        );
      })}
      <Card title="Other targets">
        <Table head={["Figure", "Whole factory: target, then amber line", "What it counts"]}>
          {OTHER.map((kind) => (
            <tr key={kind} className="border-t border-gray-100">
              <td className={td + " font-medium"}>{d.kinds[kind].label}</td>
              <td className={td}><Edit key={kind + ver + (own(kind, "factory", "")?.value ?? "")} kind={kind} scope="factory" scopeKey="" own={own(kind, "factory", "")} inherited={null} unit={d.kinds[kind].unit} onSaved={reload} label={d.kinds[kind].label} /></td>
              <td className={td + " text-gray-600"}>{HELP[kind]}</td>
            </tr>
          ))}
        </Table>
      </Card>
    </div>
  );
}
