import type { ReactNode } from "react";
import { Btn, Notice, PageHead, useLoad } from "@/components/erp";
import { axApi, fmtNum, useLookups, useQueryParam } from "../shared";

// The six reports Antex keeps by hand, for one week, on one A4 page. Screen text is 12 px; on paper it is smaller so it all fits.
type Sheet = {
  from: string; to: string; recorded: boolean;
  uptime: { pct: number; target: number | null; depts: { dept: string; pct: number; target: number | null }[]; machines: { machine: string; dept: string; pct: number; target: number | null }[] };
  rejects: { capKg: number | null; byDept: { dept: string; kg: number; pct: number | null; target: number | null; coveragePct: number }[]; byMachine: { machine: string; dept: string; kg: number; capKg: number | null; over: boolean }[] };
  waste: { depts: { dept: string; kg: number; pct: number | null; target: number | null }[]; totalKg: number };
  packers: { days: string[]; rows: { packer: string; m: number[]; total: number }[]; totalM: number };
  capacity: { rows: CapRow[]; total: CapRow };
};
type CapRow = { dept: string; packedM: number; capacityM: number; pct: number | null; noSpeed: number };

const day = (d: string, o: Intl.DateTimeFormatOptions) => new Date(d + "T12:00:00+02:00").toLocaleDateString("en-ZA", { timeZone: "Africa/Johannesburg", ...o });
const addWeek = (d: string, n: number) => new Date(Date.parse(d + "T12:00:00Z") + n * 7 * 86400000).toISOString().slice(0, 10);
const num = (v: number | null, digits = 1) => (v === null ? "Cannot say" : fmtNum(v, digits));
const against = (t: number | null, unit: string) => (t === null ? "no target set" : "target " + fmtNum(t, t % 1 ? 1 : 0) + unit);

const TH = "border-b border-gray-400 px-1 py-0.5 text-left font-semibold";
const TD = "border-b border-gray-200 px-1 py-0.5 tabular-nums";

function Part({ n, title, note, children }: { n: number; title: string; note: string; children: ReactNode }) {
  return (
    <section className="mb-4 break-inside-avoid print:mb-1.5">
      <h2 className="mb-1 flex flex-wrap items-baseline justify-between gap-x-3 border-b-2 border-gray-900 text-sm font-bold print:text-[11px]"><span>{n}. {title}</span><span className="font-normal">{note}</span></h2>
      {children}
    </section>
  );
}
/** Small figures side by side: a name and its number. A figure that misses its target is bold with a mark, so it still shows on a black and white print. */
function Grid({ items }: { items: { name: string; value: string; bad: boolean }[] }) {
  return (
    <div className="grid gap-x-3 [grid-template-columns:repeat(auto-fill,minmax(7rem,1fr))] print:[grid-template-columns:repeat(7,minmax(0,1fr))]">
      {items.map((i) => <div key={i.name} className={"flex justify-between gap-1 border-b border-gray-200 tabular-nums " + (i.bad ? "font-bold" : "")}><span className="min-w-0 truncate">{i.name}</span><span className="shrink-0">{i.value}{i.bad ? " *" : ""}</span></div>)}
    </div>
  );
}

export default function WeeklySheet() {
  const { deptName } = useLookups();
  const [week, setWeek] = useQueryParam("week", "");
  const { data: s, err } = useLoad<Sheet>(() => axApi("/reports/weekly" + (week ? "?week=" + week : "")), [week]);
  const knit = s?.rejects.byDept.find((d) => d.dept === "knitting");
  const range = s ? day(s.from, { day: "numeric", month: "short" }) + " to " + day(s.to, { day: "numeric", month: "short", year: "numeric" }) : "";
  const thisWeek = s ? addWeek(s.from, 1) > new Date(Date.now() + 2 * 3600000).toISOString().slice(0, 10) : true;
  return (
    <div className="mx-auto max-w-5xl print:max-w-none">
      <style>{"@media print { @page { size: A4 portrait; margin: 8mm; } body { background: #fff; } main { padding: 0 !important; } }"}</style>
      <div className="print:hidden">
        <PageHead title="Weekly sheet" sub="The six weekly reports on one page, Monday to Sunday. Print it where the typed sheet used to go."
          answer={!s ? undefined : !s.recorded ? "Nothing was recorded in this week." : "Uptime " + fmtNum(s.uptime.pct, 1) + "%, " + fmtNum(s.rejects.byMachine.filter((m) => m.over).length) + " machines over the reject limit."}
          tone={s && s.recorded && s.uptime.target !== null && s.uptime.pct < s.uptime.target ? "warn" : "info"}>
          <Btn kind="plain" onClick={() => s && setWeek(addWeek(s.from, -1))}>Week before</Btn>
          <Btn kind="plain" disabled={thisWeek} onClick={() => s && setWeek(addWeek(s.from, 1))}>Week after</Btn>
          <Btn onClick={() => window.print()}>Print</Btn>
        </PageHead>
      </div>
      {err && <Notice>{err}</Notice>}
      {!s && !err && <p className="text-sm text-gray-500">Loading...</p>}
      {s && (
        <div className="bg-white p-3 text-xs text-gray-900 print:p-0 print:text-[9px] print:leading-tight">
          <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2"><h2 className="text-lg font-bold print:text-sm">Antex weekly sheet: {range}</h2><span>* misses its target. Est. marks a figure that rests on an estimate.</span></div>

          <Part n={1} title="Uptime by machine, % of planned time" note={"All: " + fmtNum(s.uptime.pct, 1) + "%, " + against(s.uptime.target, "%")}>
            {s.uptime.depts.map((d) => <div key={d.dept} className="mb-1 print:mb-0.5">
              <h3 className="font-semibold">{deptName(d.dept)} {fmtNum(d.pct, 1)}%</h3>
              <Grid items={s.uptime.machines.filter((m) => m.dept === d.dept).sort((a, b) => a.machine.localeCompare(b.machine, "en", { numeric: true })).map((m) => ({ name: m.machine, value: fmtNum(m.pct), bad: m.target !== null && m.pct < m.target }))} />
            </div>)}
          </Part>

          <Part n={2} title="Rejects in kg by machine and department" note={s.rejects.capKg === null ? "No weekly limit set" : "Limit " + fmtNum(s.rejects.capKg) + " kg a week per machine"}>
            {s.rejects.byMachine.length === 0 ? <p>No rejects weighed this week.</p> : <Grid items={[...s.rejects.byMachine].sort((a, b) => a.machine.localeCompare(b.machine, "en", { numeric: true })).map((m) => ({ name: m.machine, value: fmtNum(m.kg, 1), bad: m.over }))} />}
            <table className="mt-1 w-full print:mt-0.5"><thead><tr><th className={TH}>Department</th><th className={TH + " text-right"}>Kg rejected</th><th className={TH + " text-right"}>Percent of what was made</th><th className={TH + " text-right"}>Target</th></tr></thead>
              <tbody>{s.rejects.byDept.map((d) => <tr key={d.dept}><td className={TD}>{deptName(d.dept)}</td><td className={TD + " text-right"}>{fmtNum(d.kg, 1)}</td><td className={TD + " text-right" + (d.pct !== null && d.target !== null && d.pct > d.target ? " font-bold" : "")}>{d.pct === null ? "Cannot say" : fmtNum(d.pct, 2) + "%"}{d.pct !== null && d.target !== null && d.pct > d.target ? " *" : ""}</td><td className={TD + " text-right"}>{d.target === null ? "None" : fmtNum(d.target, 1) + "%"}</td></tr>)}</tbody></table>
          </Part>

          <Part n={3} title="Reject % on knitted elastic" note={against(knit?.target ?? null, "%")}>
            <p>{!knit ? "Nothing knitted this week." : knit.pct === null ? "Cannot say: too little of what was knitted has a weight per metre (" + knit.coveragePct + "% covered)." : <><b>{fmtNum(knit.pct, 2)}%</b>{knit.target !== null && knit.pct > knit.target ? " *" : ""} of the weight made, from packing and machine weights.</>}</p>
          </Part>

          <Part n={4} title="Yarn waste by department" note={"Weighed at the machines: " + fmtNum(s.waste.totalKg, 1) + " kg"}>
            <table className="w-full"><thead><tr><th className={TH}>Department</th><th className={TH + " text-right"}>Kg weighed</th><th className={TH + " text-right"}>Percent of yarn issued, finished lines</th><th className={TH + " text-right"}>Target</th></tr></thead>
              <tbody>{s.waste.depts.length === 0 && <tr><td className={TD} colSpan={4}>No yarn waste weighed and no line finished this week.</td></tr>}
                {s.waste.depts.map((d) => <tr key={d.dept}><td className={TD}>{deptName(d.dept)}</td><td className={TD + " text-right"}>{fmtNum(d.kg, 1)}</td><td className={TD + " text-right" + (d.pct !== null && d.target !== null && d.pct > d.target ? " font-bold" : "")}>{d.pct === null ? "No line finished" : fmtNum(d.pct, 1) + "%"}{d.pct !== null && d.target !== null && d.pct > d.target ? " *" : ""}</td><td className={TD + " text-right"}>{d.target === null ? "None" : fmtNum(d.target, 1) + "%"}</td></tr>)}</tbody></table>
          </Part>

          <Part n={5} title="Packed metres per packer per day" note={"All: " + fmtNum(s.packers.totalM) + " m"}>
            <div className="overflow-x-auto"><table className="w-full"><thead><tr><th className={TH}>Packer</th>{s.packers.days.map((d) => <th key={d} className={TH + " text-right"}>{day(d, { weekday: "short" })}</th>)}<th className={TH + " text-right"}>Week</th></tr></thead>
              <tbody>{s.packers.rows.length === 0 && <tr><td className={TD} colSpan={9}>Nothing packed this week.</td></tr>}
                {s.packers.rows.map((p) => <tr key={p.packer}><td className={TD}>{p.packer}</td>{p.m.map((v, i) => <td key={s.packers.days[i]} className={TD + " text-right"}>{v ? fmtNum(v) : ""}</td>)}<td className={TD + " text-right font-semibold"}>{fmtNum(p.total)}</td></tr>)}</tbody></table></div>
          </Part>

          <Part n={6} title="Packed metres against capacity" note="Target 100%">
            <table className="w-full"><thead><tr><th className={TH}>Department</th><th className={TH + " text-right"}>Packed m</th><th className={TH + " text-right"}>Capacity m, est.</th><th className={TH + " text-right"}>Packed against capacity</th></tr></thead>
              <tbody>{[...s.capacity.rows, s.capacity.total].map((c) => <tr key={c.dept || "all"} className={c.dept ? "" : "font-semibold"}><td className={TD}>{c.dept ? deptName(c.dept) : "All"}</td><td className={TD + " text-right"}>{fmtNum(c.packedM)}</td><td className={TD + " text-right"}>{fmtNum(c.capacityM)}</td><td className={TD + " text-right"}>{c.pct === null ? "Cannot say" : num(c.pct) + "%"}</td></tr>)}</tbody></table>
            <p className="mt-0.5">Capacity is our reading of "metres at 100%", to be confirmed: every machine running all its planned time at the speed of what it ran, on all its heads. Speeds are estimates until measured.{s.capacity.total.noSpeed ? " " + s.capacity.total.noSpeed + " machines have never run here and are left out." : ""} Metres packed this week may have been made before it.</p>
          </Part>
        </div>
      )}
    </div>
  );
}
