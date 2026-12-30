import WordsTab from "../masters/words";
import ReadyTab from "../masters/ready";
import { Redirect } from "wouter";
import { PageHead, Notice } from "@/components/erp";
import { AdminOnly } from "@/lib/permissions";
import { useLookups } from "../shared";
import { TabBar } from "../reports/kit";
import Products from "../masters/products";
import { Departments, Machines, Packaging, Reasons, Routes } from "../masters/tables";
import WorkingTime from "../masters/working";
import { Checklists, Customers, People } from "../masters/people";
import { Admin, Settings } from "../masters/settings";
import Logins from "../masters/logins";
import Targets from "../masters/targets";
import Places from "../masters/places";
import HealthTab from "../masters/health";
import { useMode } from "../mode";

// Masters (administrators): the lists everything else is built on. One tab each, as links (/masters/<tab>).
const TABS = [["ready", "What is missing"], ["products", "Products"], ["machines", "Machines"], ["working", "Working time"], ["departments", "Departments"], ["routes", "Routes"], ["packaging", "Packaging"], ["reasons", "Reasons"], ["people", "People"], ["customers", "Customers"], ["checklists", "Checklists"], ["places", "Stock places"], ["words", "Words"], ["targets", "Targets"], ["settings", "General"], ["logins", "Sign-ins"], ["health", "Health"], ["admin", "Admin"]] as const;

// Basic mode keeps the tabs used every week; the rest (departments, routes, packaging, reasons, checklists, admin) show in advanced mode.
const RARE = ["departments", "routes", "packaging", "reasons", "checklists", "admin"];
export default function Masters({ tab }: { tab?: string }) {
  const { lookups, err, reload } = useLookups(); const { mode } = useMode();
  const tabs = TABS.filter(([k]) => mode === "advanced" || !RARE.includes(k));
  if (!tabs.some((t) => t[0] === tab)) return <Redirect to="/masters/products" />;
  const lk = lookups;
  return (
    <AdminOnly>
      <PageHead title="Settings" sub="The lists and numbers the whole system works from." />
      <TabBar label="Settings" active={tab!} tabs={tabs.map(([k, l]) => ({ key: k, label: l, href: "/masters/" + k }))} />
      <Notice>{err}</Notice>
      {tab === "admin" ? <Admin /> : !lk ? <p className="text-sm text-gray-500" role="status">Loading...</p> : (
        <>
          {tab === "ready" && <ReadyTab />}
          {tab === "products" && <Products lk={lk} />}
          {tab === "machines" && <Machines lk={lk} reloadLk={reload} />}
          {tab === "working" && <WorkingTime lk={lk} reloadLk={reload} />}
          {tab === "departments" && <Departments lk={lk} reloadLk={reload} />}
          {tab === "routes" && <Routes lk={lk} reloadLk={reload} />}
          {tab === "packaging" && <Packaging lk={lk} reloadLk={reload} />}
          {tab === "reasons" && <Reasons lk={lk} reloadLk={reload} />}
          {tab === "people" && <People lk={lk} />}
          {tab === "customers" && <Customers />}
          {tab === "checklists" && <Checklists lk={lk} />}
          {tab === "settings" && <Settings lk={lk} reloadLk={reload} />}
          {tab === "logins" && <Logins lk={lk} />}
          {tab === "places" && <Places />}
          {tab === "health" && <HealthTab />}
          {tab === "words" && <WordsTab />}
          {tab === "targets" && <Targets />}
        </>
      )}
    </AdminOnly>
  );
}
