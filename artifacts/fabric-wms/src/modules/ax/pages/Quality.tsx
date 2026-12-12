import { useLocation } from "wouter";
import { PageHead } from "@/components/erp";
import { ModeToggle } from "../mode";
import { OverviewTab, HoldsTab, ChecksTab } from "../quality/OverviewHoldsChecks";
import { NcrTab, ComplaintsTab, PlansTab } from "../quality/NcrComplaintsPlans";

const TABS = [["", "Overview"], ["holds", "Holds"], ["checks", "Checks"], ["ncr", "Non-conformance"], ["complaints", "Complaints"], ["plans", "Plans"]] as const;

export default function Quality({ tab }: { tab: string }) {
  const [, go] = useLocation(); const cur = TABS.some((t) => t[0] === tab) ? tab : "";
  const to = (t: string) => go("/quality" + (t ? "/" + t : ""));
  return (
    <div className="mx-auto max-w-6xl p-4">
      <PageHead title="Quality" sub="Holds, measurements, problems and customer complaints in one place."><ModeToggle /></PageHead>
      <nav className="mb-4 flex flex-wrap gap-1 border-b border-gray-200" aria-label="Quality sections">
        {TABS.map(([k, w]) => <button key={k} type="button" aria-current={cur === k ? "page" : undefined} onClick={() => to(k)} className={"-mb-px border-b-2 px-3 py-2 text-sm font-medium " + (cur === k ? "border-primary text-primary" : "border-transparent text-gray-600 hover:text-gray-900")}>{w}</button>)}
      </nav>
      {cur === "" && <OverviewTab go={to} />}{cur === "holds" && <HoldsTab />}{cur === "checks" && <ChecksTab />}{cur === "ncr" && <NcrTab />}{cur === "complaints" && <ComplaintsTab />}{cur === "plans" && <PlansTab />}
    </div>
  );
}
