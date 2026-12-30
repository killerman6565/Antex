import { useState } from "react";
import { Redirect } from "wouter";
import { PageHead } from "@/components/erp";
import { DeptButtons, useLookups } from "../shared";
import { RangePicker, TabBar, rangeFor, type Range } from "../reports/kit";
import { ProposalCharts, useProposalData } from "../reports/Charts";
import { fmtNum } from "../shared";
import { REPORTS } from "../reports/views";
import { useMode } from "../mode";
import { useMoney } from "../money";

// Reports: one tab for each, each tab a link (/reports/<tab>) so a report can be sent to someone. Range and department are kept when moving between tabs.
export default function Reports({ tab }: { tab?: string }) {
  const { lookups, deptName } = useLookups(); const { mode } = useMode(); const { money, loading } = useMoney(); const shown = REPORTS.filter((r) => (!r.advanced || mode === "advanced") && (!r.money || money));
  const [range, setRange] = useState<Range>(() => rangeFor("7d"));
  const [dept, setDept] = useState("");
  const [view, setView] = useState<"chart" | "table">("chart");
  const rep = shown.find((r) => r.key === tab);
  const charts = useProposalData(range.from, range.to, dept);
  const total = charts.up.data?.total, stopped = charts.lost.data?.totalMin, rejected = (charts.rej.data?.daily || []).reduce((s: number, x: { kg: number }) => s + x.kg, 0);
  const worked = !!total && total.runMin > 0;
  const answer = !total || charts.lost.data === null || charts.rej.data === null ? undefined : !worked ? "Nothing was recorded in this range."
    : "Uptime " + total.uptimePct + "%" + (total.target === null ? "" : " against a target of " + total.target + "%") + ". " + fmtNum(stopped) + " minutes stopped, " + fmtNum(rejected, 1) + " kg rejected.";
  if (!rep) return loading ? null : <Redirect to="/reports/uptime" />;
  const machineDept = (code: string) => lookups?.machines.find((m) => m.code === code)?.dept || "";
  return (
    <div>
      <PageHead title="Reports" sub={rep.help} answer={answer} tone={worked && total.target !== null && total.uptimePct < total.target ? "warn" : "info"} />
      <TabBar label="Reports" active={rep.key} tabs={shown.map((r) => ({ key: r.key, label: r.label, href: "/reports/" + r.key }))} />
      {!(rep.noRange && rep.noDept && rep.noView) && <div className="mb-4 flex flex-wrap items-end gap-x-6 gap-y-3 rounded-xl border border-gray-200 bg-white shadow-sm p-3">
        {!rep.noRange && <RangePicker range={range} onChange={setRange} />}
        {!rep.noDept && lookups && <DeptButtons value={dept} onChange={setDept} departments={lookups.departments} />}
        {!rep.noView && <div className="inline-flex gap-1 sm:ml-auto" role="group" aria-label="View">
          {(["chart", "table"] as const).map((v) => <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={"rounded-md border px-3 py-1.5 text-sm font-medium " + (view === v ? "border-primary bg-primary text-white" : "border-gray-300 bg-white text-gray-700 hover:bg-gray-50")}>{v === "chart" ? "Chart" : "Table"}</button>)}
        </div>}
      </div>}
      <ProposalCharts {...charts} />
      <rep.View key={rep.key} from={range.from} to={range.to} dept={dept} view={view} deptName={deptName} machineDept={machineDept} />
    </div>
  );
}
