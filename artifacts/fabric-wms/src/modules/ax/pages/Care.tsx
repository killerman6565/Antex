import { Redirect } from "wouter";
import { PageHead } from "@/components/erp";
import { useMode } from "../mode";
import { Stat, useQueryParam } from "../shared";
import { useLoad } from "@/components/erp";
import { axApi } from "../shared";
import { TabBar } from "../reports/kit";
import Overview from "../care/Overview";
import Breakdowns from "../care/Breakdowns";
import MachineHistory from "../care/MachineHistory";
import Services from "../care/Services";
import Spares from "../care/Spares";
import QrSheet from "../care/QrSheet";
import { CallsReport, Downtime, Repeat } from "../care/Insights";

// Machine care. Basic: log a breakdown, see a machine's history, sign off a service by calendar days, spares on hand, print machine QR labels.
// Advanced adds services counted in running hours, parts and cost on repairs, repeat offenders, planned against unplanned downtime and the response times of calls for help.
const BASIC = [["overview", "At a glance"], ["breakdowns", "Breakdowns"], ["machine", "Machine history"], ["services", "Services"], ["spares", "Spares"], ["qr", "Machine QR labels"]];
const ADV = [["repeat", "Repeat offenders"], ["downtime", "Planned and unplanned stops"], ["calls", "Calls for help"]];

export default function Care({ tab }: { tab?: string }) {
  const { mode } = useMode(); const [machine, setMachine] = useQueryParam("machine");
  const sum = useLoad<{ openBreakdowns: number; lowSpares: number; servicesOverdue: number; servicesSoon: number }>(() => axApi("/care/summary"), []);
  const tabs = [...BASIC, ...(mode === "advanced" ? ADV : [])];
  if (!tab) return <Redirect to="/care/overview" />;
  const known = tabs.find((t) => t[0] === tab);
  if (!known) return <Redirect to="/care/overview" />;
  const s = sum.data;
  return (
    <div>
      <PageHead title="Asset care" sub="What broke, what is due for a service and what is on the shelf." />
      {s && <div className="mb-3 grid grid-cols-2 gap-2 md:grid-cols-4">
        <Stat label="Machines broken down now" value={s.openBreakdowns} tone={s.openBreakdowns ? "bad" : "good"} />
        <Stat label="Services overdue" value={s.servicesOverdue} tone={s.servicesOverdue ? "bad" : "good"} sub={s.servicesSoon ? s.servicesSoon + " due soon" : undefined} />
        <Stat label="Spares below minimum" value={s.lowSpares} tone={s.lowSpares ? "warn" : "good"} />
      </div>}
      <TabBar label="Care" active={tab} tabs={tabs.map(([key, label]) => ({ key, label, href: "/care/" + key }))} />
      {tab === "overview" && <Overview />}
      {tab === "breakdowns" && <Breakdowns />}
      {tab === "machine" && <MachineHistory code={machine} setCode={setMachine} />}
      {tab === "services" && <Services />}
      {tab === "spares" && <Spares />}
      {tab === "qr" && <QrSheet />}
      {tab === "repeat" && <Repeat />}
      {tab === "downtime" && <Downtime />}
      {tab === "calls" && <CallsReport />}
    </div>
  );
}
