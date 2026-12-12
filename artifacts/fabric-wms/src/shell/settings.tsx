import { Suspense, lazy, useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { ProductsFabricsCard } from "@/components/products-fabrics-card";
import { FabricCatalogueCard } from "@/components/fabric-catalogue-card";
import { FabricPricesCard } from "@/components/fabric-prices-card";
import { BinLayoutCard } from "@/components/bin-layout-card";
import { DataExportCard } from "@/components/data-export-card";
import { FactoryDataCard } from "@/components/factory-data-card";
import { FACTORY_LOAD, QMS_ENABLED } from "@/lib/features";
import { useProducts } from "@/lib/useProducts";
import { Tip } from "@/components/field-tip";
import { emptyRef, fetchRef, RefConflictError, saveRef, type RefCustomer, type RefData, type RefGarment, type RefLine } from "@/lib/ref";
import { keyOf, nearPairs } from "@/lib/customerMatch";
import { usePermissions } from "@/lib/permissions";
import { forgetCached } from "@/lib/dataCache";
import { AbsenceReasonsCard, BirthdaysCard, LineDetailsCard, SaveButton, MachineRegisterCard, MachineTypesCard, OperationsCard, OperatorsCard, SkillSpeedsCard, card, inp, red, uid } from "./refSections";

// Settings is organised by what you are setting up, not by which app uses it. Every fact is entered once, here, and every app
// reads it from here. The left menu shows the groups; a group with more than one tab shows them as a row of tabs.
// help: what the tab is for. save: how it saves, so it is clear on every tab.
const BY_CARD = "Press Save on each card.";
const AUTO = "Changes save when you leave a field.";
const TABS = [
  { id: "customers", label: "Customer list", help: "Who you make for. Add, rename or switch off a customer here, once: the fabric stores, Order Management and Costing all read this list. " + BY_CARD },
  { id: "products", label: "Products per customer", help: "What each customer's products are: the garment type, the fabric it uses, the metres one garment needs (yield), the fabric price and the kanban levels. Pick a customer. " + AUTO },
  { id: "garments", label: "Garment types and SMV", help: "The one list of garment types with SMV, units per hour and price. The time study in the Production Robot writes the SMV. " + BY_CARD },
  { id: "fabrics", label: "Fabrics and prices", help: "The fabric list with colours and codes, then the price and low-stock level of each fabric type. " + AUTO },
  { id: "lines", label: "Lines", help: "Production lines with operators, working minutes, efficiency, allowance and machines. Order Management and the Production Robot read them from here. " + BY_CARD },
  { id: "operators", label: "Operators", help: "The people who sew: name, employee number and start date (used for the work anniversary on the top-right callout). Birthdays are in the calendar below the list. Nobody needs a home line: people are shared out to the lines each morning. " + BY_CARD },
  { id: "machines", label: "Machines", help: "The machine types and how many of each the factory owns, in repair and usable. " + BY_CARD },
  { id: "operations", label: "Operations", help: "The library of sewing operations, each with its machine type. Time studies and skills refer to it. " + BY_CARD },
  { id: "skills", label: "Skill levels", help: "What each skill level means and the share of standard pace it gets in line balancing. " + BY_CARD },
  { id: "absence", label: "Absence reasons", help: "The reasons offered in the morning roll call. Keep them non-medical. " + BY_CARD },
  { id: "reasons", label: "Reason lists", help: "Every pick list of reasons in the app in one place: lost time, defects, late, absence, breakdown causes, recuts, returns and more. Each list is read everywhere it is offered. A reason is switched off, never deleted, so old records keep their words." },
  { id: "targets", label: "Targets and rules", help: "The colour limits (amber and red) behind the health check and the Today pages, in plain words. The production colour bands are under Production robot, the invoice tolerances under Business rules." },
  { id: "organisation", label: "Divisions and categories", help: "Seasons, divisions, departments and categories used on styles and jobs." },
  { id: "cpsetup", label: "Critical path setup", help: "The steps, owners, calendars and lead times of the critical path, and the templates per category." },
  { id: "utilities", label: "Meters and carbon", help: "Where utilities are set up: meters, sub-meters, readings, waste and the carbon factors." },
  { id: "induction", label: "Induction checklist", help: "The steps each new starter goes through and the day each is due after the start date." },
  { id: "stations", label: "Stations and tablets", help: "The tablets on the floor and what each one is for (line, cutting, examining, packing, gate)." },
  { id: "rules", label: "Business rules", help: "Lead times behind the delivery prediction, invoice and accounting choices, how after-costing compares, and exchange rates. Press Save at the bottom." },
  { id: "robot", label: "Production robot", help: "Time slots, colour bands and non-working dates for the daily board. Garment types and lines are not repeated here: they are in Garment types and Lines." },
  { id: "om", label: "Order process", help: "The critical path steps and lead days, late reasons, targets and order imports. Customers and lines are not repeated here: they are in Customer list and Lines." },
  { id: "quality", label: "Quality", help: "What the quality dashboard measures and who owns each number, the reason codes, the tick-sheets and audit sheets used in Inspections, and the quality meeting agendas. Changes save when you press Save on a row." },
  { id: "costing", label: "Costing", help: "Capacity, working days, cost lines, garment minute costs and proposal defaults." },
  { id: "stores", label: "Stores layout", help: "Rows, racks, levels and capacity of the fabric store." },
  { id: "load", label: "Load data", help: "Everything that has to be loaded before the apps are useful: the workbook data, benchmark times for garments with no time study, and the skills matrix from Excel. The checklist shows what is still to do." },
  { id: "backups", label: "Backups", help: "Weekly and on-demand backups of all the data, and how to restore one." },
  { id: "data", label: "Data export", help: "Export your data." },
] as const;

const GROUPS = [
  { id: "deal", label: "Who we deal with", tabs: ["customers", "products"] },
  { id: "make", label: "What we make", tabs: ["garments", "fabrics", "organisation", "operations"] },
  { id: "where", label: "Where and when we work", tabs: ["lines", "machines", "robot", "stations", "stores", "utilities"] },
  { id: "who", label: "Who works here", tabs: ["operators", "skills", "induction"] },
  { id: "measure", label: "How we measure", tabs: ["targets", "reasons", "absence", "om", "cpsetup", "quality"] },
  { id: "money", label: "Money", tabs: ["costing", "rules"] },
  { id: "data", label: "Data", tabs: ["load", "backups", "data"] },
].filter((g) => QMS_ENABLED || g.id !== "quality");
const SUB_LABELS: Record<string, string> = Object.fromEntries(TABS.map((t) => [t.id, t.label]));

// Links and bookmarks from before the reorganisation keep working: #mms is now Products per customer, #mms/fabrics is Fabrics, and so on.
function resolveTab(hash: string): string {
  const [t, sub] = hash.replace("#", "").split("/");
  if (t === "mms" || t === "modules") {
    if (sub === "fabrics") return "fabrics";
    if (sub === "stores") return "stores";
    if (sub === "data") return "data";
    return "products";
  }
  return TABS.some((x) => x.id === t) ? t : "customers";
}

// Each app's own settings page now lives here. The apps link to it as /settings#om, /settings#mms/fabrics and so on.
const CustomerTerms = lazy(() => import("@/shell/CustomerTerms"));
const PlanningEfficiency = lazy(() => import("@/shell/PlanningEfficiency"));
const ReasonLists = lazy(() => import("@/shell/ReasonLists"));
const BackupsSettings = lazy(() => import("@/shell/BackupsSettings"));
const InductionTemplate = lazy(() => import("@/shell/PeopleSafetySettings").then((m) => ({ default: m.InductionTemplate })));
const UtilitiesSetup = lazy(() => import("@/shell/PeopleSafetySettings").then((m) => ({ default: m.UtilitiesSetup })));
const Thresholds = lazy(() => import("@/modules/mgmt/pages/Thresholds"));
const StylesOrganisation = lazy(() => import("@/modules/styles/pages/Organisation"));
const CpSetupPage = lazy(() => import("@/modules/om/pages/CpSetup"));
const KioskStations = lazy(() => import("@/modules/kiosk/pages/Stations"));
const OmSettings = lazy(() => import("@/modules/om/OmSettings"));
const QualitySettings = lazy(() => import("@/modules/om/components/qms/QualitySettings"));
const CostingSettings = lazy(() => import("@/modules/costing/pages/Settings"));
const RobotSettings = lazy(() => import("@/modules/robot/pages/Settings"));
const DemoTools = lazy(() => import("@/modules/robot/pages/DemoTools"));
const DataImports = lazy(() => import("@/modules/robot/pages/DataImports"));
const BusinessRules = lazy(() => import("@/shell/BusinessRules"));

// The one-off step that makes Settings the only list of garment types and production lines for the Production Robot too.
function UnifyBanner(props: { onChange: (unified: boolean) => void }) {
  const { isAdmin } = usePermissions();
  const [st, setSt] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState("");
  const read = () =>
    fetch("/api/ref/unify")
      .then((r) => (r.ok ? r.json() : null))
      .then(setSt)
      .catch(() => setSt(null));
  useEffect(() => {
    if (isAdmin) read();
  }, [isAdmin]);
  if (!isAdmin || !st) return null;

  const call = async (path: string, confirmText: string, done: string, unified: boolean) => {
    if (!window.confirm(confirmText)) return;
    setBusy(true);
    setNote("");
    setProblem("");
    try {
      const r = await fetch("/api/ref/unify" + path, { method: "POST" });
      const j = await r.json().catch(() => ({}));
      forgetCached();
      if (!r.ok) throw new Error(j.message || r.statusText);
      setNote(done);
      props.onChange(unified);
      await read();
    } catch (e: any) {
      setProblem(e.message);
    }
    setBusy(false);
  };

  if (st.unified) {
    return (
      <div className="mb-3 rounded border border-gray-200 bg-gray-50 p-2 text-xs text-gray-600">
        Settings is the one source of garment types and lines for every app, the Production Robot included.
        {st.backup ? (
          <button className="ml-2 underline disabled:opacity-40" disabled={busy} onClick={() => call("/restore", "Put Settings and the Production Robot back as they were before the unification? Changes made to garment types, lines and operators in Settings since then are lost. The robot's time slots, colour bands and holidays are kept. Remove any demo data first.", "Put back as it was.", false)}>
            Undo
          </button>
        ) : null}
        {note ? <span className="ml-2 text-green-800">{note}</span> : null}
        {problem ? <span className="ml-2 text-red-800">{problem}</span> : null}
      </div>
    );
  }
  const s = st.summary || {};
  return (
    <div className="mb-3 rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
      <div className="mb-1 font-semibold">One step left: make Settings the only list for the Production Robot too</div>
      <div className="mb-2">
        The Production Robot still keeps its own copy of the garment types and lines, with its own ids, so it has to be told about every change. This step makes it read them from Settings instead. Its history, time studies and scores keep working because Settings takes over the robot's ids. A backup is saved first, nothing is deleted, and it can be undone.
      </div>
      <div className="mb-2 text-xs">
        It will match {s.garmentsMatched || 0} garment types and {s.linesMatched || 0} lines by name, add {s.garmentsAddedFromRobot || 0} garment types and {s.linesAddedFromRobot || 0} lines that only the robot has, change {s.garmentIdsChanged || 0} garment ids and {s.lineIdsChanged || 0} line ids in Settings, fill {s.valuesFilled || 0} blank values, and update {s.runsToUpdate || 0} daily run records and {s.balancesToUpdate || 0} saved balances.
      </div>
      {(st.warnings || []).map((w: string, i: number) => <div key={i} className="mb-1 text-xs">{w}</div>)}
      {st.blocked ? <div className="mb-1 text-xs text-red-800">{st.blocked}</div> : null}
      {problem ? <div className="mb-1 text-xs text-red-800">{problem}</div> : null}
      <button
        className="rounded px-3 py-1.5 text-xs text-white disabled:opacity-40"
        style={{ background: red }}
        disabled={busy || !!st.blocked}
        onClick={() => call("", "Make Settings the only list of garment types and lines? A backup is saved first and it can be undone.", "Done. Every app now reads the lists from Settings.", true)}
      >
        {busy ? "Working..." : "Make Settings the only list"}
      </button>
    </div>
  );
}

export default function SettingsPage() {
  const { isAdmin } = usePermissions();
  const [tab, setTab] = useState<string>(() => resolveTab(typeof window !== "undefined" ? window.location.hash : ""));
  const [custPick, setCustPick] = useState<string>("");
  const { products } = useProducts();
  const [data, setData] = useState<RefData>(emptyRef());
  const [customers, setCustomers] = useState<RefCustomer[]>([]);
  const [garments, setGarments] = useState<RefGarment[]>([]);
  const [lines, setLines] = useState<RefLine[]>([]);
  const [robotLines, setRobotLines] = useState<{ id: string; name: string }[]>([]);
  const [unified, setUnified] = useState<boolean | null>(null);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [dismissed, setDismissed] = useState<string[]>([]);

  const load = async () => {
    try {
      const r = await fetchRef();
      setData(r);
      setCustomers(r.customers);
      setGarments(r.garments);
      setLines(r.lines);
    } catch (e: any) {
      setErr(e.message);
    }
  };
  useEffect(() => {
    // Anything the MMS and Order Management already held that Settings did not know is taken in once, then Settings wins.
    fetch("/api/ref/adopt", { method: "POST" })
      .catch(() => undefined)
      .then(() => {
        forgetCached();
        return load();
      });
    fetch("/api/robot/config")
      .then((r) => (r.ok ? r.json() : null))
      .then((c) => setRobotLines(c && Array.isArray(c.lines) ? c.lines.map((l: any) => ({ id: l.id, name: l.name })) : []))
      .catch(() => setRobotLines([]));
    fetch("/api/ref/unify")
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => setUnified(j ? !!j.unified : null))
      .catch(() => setUnified(null));
  }, []);

  // A link to another tab from inside this page (for example from Order Management's own settings) changes the hash.
  useEffect(() => {
    const onHash = () => {
      setTab(resolveTab(window.location.hash));
      setMsg("");
      setErr("");
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const pick = (id: string) => {
    setTab(id);
    setMsg("");
    setErr("");
    try {
      window.history.replaceState(null, "", "#" + id);
    } catch (_e) {
      /* ignore */
    }
  };
  const flash = (m: string) => {
    setErr("");
    setMsg(m);
  };
  const fail = (m: string) => {
    setMsg("");
    setErr(m);
  };

  const save = async (key: "garments" | "lines", list: unknown[]) => {
    setMsg("");
    setErr("");
    try {
      await saveRef(key, list);
      flash("Saved " + (key === "garments" ? "garment types" : "lines") + ". Every app now reads the new list.");
      await load();
    } catch (e: any) {
      // Someone else changed the list: show their version, then say so.
      if (e instanceof RefConflictError) await load();
      setErr(e.message);
    }
  };
  // ---- Customers ----
  const pairs = useMemo(() => nearPairs(customers.filter((c) => c.name.trim())).filter((p) => dismissed.indexOf(p.join("|")) < 0), [customers, dismissed]);

  const dropCustomer = (name: string) => setCustomers((p) => p.filter((c) => keyOf(c.name) !== keyOf(name)));

  const saveCustomers = async () => {
    setMsg("");
    setErr("");
    try {
      await saveRef("customers", customers.map((c) => ({ ...c, name: c.name.trim() })).filter((c) => c.name));
      await load();
      flash("Saved customers. The fabric stores, Order Management and Costing read the new list straight away.");
    } catch (e: any) {
      if (e instanceof RefConflictError) await load();
      setErr(e.message);
    }
  };
  const current = TABS.find((t) => t.id === tab) || TABS[0];

  return (
    <div className="max-w-6xl p-4 md:p-6">
      <h1 className="mb-1 text-xl font-semibold">Settings</h1>
      <p className="mb-4 text-sm text-gray-600">Everything the apps share is set up here, grouped by what you are setting up: customers and their products, garments and fabrics, the factory floor, the order process, costing and the fabric store. Each fact is entered once and every app reads it from here.</p>
      <UnifyBanner
        onChange={(u) => {
          setUnified(u);
          load();
          fetch("/api/robot/config")
            .then((r) => (r.ok ? r.json() : null))
            .then((c) => setRobotLines(c && Array.isArray(c.lines) ? c.lines.map((l: any) => ({ id: l.id, name: l.name })) : []))
            .catch(() => undefined);
        }}
      />
      {err ? <div className="mb-3 rounded border border-red-300 bg-red-50 p-2 text-sm text-red-800">{err}</div> : null}
      {msg ? <div className="mb-3 rounded border border-green-300 bg-green-50 p-2 text-sm text-green-800">{msg}</div> : null}

      <div className="grid gap-4 md:grid-cols-[210px_1fr]">
        <nav className="flex gap-1 overflow-x-auto md:flex-col">
          {GROUPS.map((g) => {
            const on = g.tabs.indexOf(tab) >= 0;
            return (
              <button
                key={g.id}
                type="button"
                onClick={() => pick(on ? tab : g.tabs[0])}
                className={"whitespace-nowrap rounded px-3 py-2 text-left text-sm " + (on ? "font-semibold text-white" : "text-gray-700 hover:bg-gray-100")}
                style={on ? { background: red } : undefined}
              >
                {g.label}
              </button>
            );
          })}
        </nav>

        <div>
          {(() => {
            const g = GROUPS.find((x) => x.tabs.indexOf(tab) >= 0);
            if (!g || g.tabs.length < 2) return null;
            return (
              <div className="mb-3 flex flex-wrap gap-1 border-b border-gray-200">
                {g.tabs.map((id) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => pick(id)}
                    className={"-mb-px border-b-2 px-3 py-2 text-sm " + (tab === id ? "border-[#006600] font-semibold" : "border-transparent text-gray-600 hover:text-gray-900")}
                  >
                    {SUB_LABELS[id] || id}
                  </button>
                ))}
              </div>
            );
          })()}
          <p className="mb-3 text-sm text-gray-600">{current.help}</p>

          {tab === "customers" && (
            <div className={card}>
              <div className="mb-2 flex flex-wrap items-center gap-3">
                <div className="text-sm font-semibold">Customers ({customers.length})</div>
              </div>
              {pairs.length > 0 && (
                <div className="mb-3 rounded border border-amber-300 bg-amber-50 p-2 text-sm">
                  <div className="mb-1 font-medium text-amber-900">These look like the same customer. Merge them here, or keep both.</div>
                  {pairs.map((p) => (
                    <div key={p.join("|")} className="mb-1 flex flex-wrap items-center gap-2 text-xs">
                      <span>"{p[0]}" and "{p[1]}":</span>
                      <button className="rounded border border-amber-400 bg-white px-2 py-0.5" onClick={() => dropCustomer(p[1])}>Keep "{p[0]}"</button>
                      <button className="rounded border border-amber-400 bg-white px-2 py-0.5" onClick={() => dropCustomer(p[0])}>Keep "{p[1]}"</button>
                      <button className="underline" onClick={() => setDismissed((d) => [...d, p.join("|")])}>Keep both</button>
                    </div>
                  ))}
                </div>
              )}
              <div className="space-y-1">
                {customers.map((c) => (
                  <div key={c.id} className="grid grid-cols-[1fr_120px_80px_28px] items-center gap-1">
                    <input className={inp} value={c.name} onChange={(e) => setCustomers((p) => p.map((x) => (x.id === c.id ? { ...x, name: e.target.value } : x)))} />
                    <button type="button" className="text-left text-xs underline text-gray-600 hover:text-gray-900" title="Open this customer's products" onClick={() => { setCustPick(c.name); pick("products"); }}>
                      {(products as any[]).filter((p: any) => p.customer === c.name).length} products
                    </button>
                    <label className="flex items-center gap-1 text-xs text-gray-600">
                      <input type="checkbox" checked={c.active} onChange={(e) => setCustomers((p) => p.map((x) => (x.id === c.id ? { ...x, active: e.target.checked } : x)))} />
                      <Tip text="Untick to stop this customer appearing in lists. Orders already entered keep the name.">Active</Tip>
                    </label>
                    <button className="text-gray-400 hover:text-red-700" onClick={() => setCustomers((p) => p.filter((x) => x.id !== c.id))}>x</button>
                  </div>
                ))}
              </div>
              <div className="mt-2 flex gap-4">
                <button className="text-xs" style={{ color: red }} onClick={() => setCustomers((p) => [...p, { id: uid(), name: "", active: true }])}>+ Add customer</button>
                <SaveButton dirty={JSON.stringify(customers) !== JSON.stringify(data.customers)} onClick={saveCustomers}>Save customers</SaveButton>
              </div>
              <div className="mt-2 text-xs text-gray-500">Adding, deactivating and removing a customer here is all that is needed: no app has its own copy to update. Orders, rolls and proposals already entered keep the customer name they were saved with, so rename a customer with care.</div>
            </div>
          )}
          {tab === "customers" && <Suspense fallback={null}><CustomerTerms key={data.customers.length} /></Suspense>}

          {tab === "garments" && (
            <div className={card}>
              <div className="mb-2 flex flex-wrap items-center gap-3">
                <div className="text-sm font-semibold">Garment types ({garments.length})</div>
              </div>
              <div className="mb-1 grid grid-cols-[1fr_110px_80px_100px_90px_90px_28px] gap-1 text-xs text-gray-500">
                <span><Tip text="The name used everywhere: orders, rolls, proposals and the robot.">Name</Tip></span><span><Tip text="A broad grouping such as Tops or Bottoms.">Category</Tip></span><span><Tip text="Standard minute value: the minutes one garment takes to sew, from the time study. It sets the hourly target and the cost.">SMV (min)</Tip></span><span><Tip text="Where the SMV came from: a measured time study, a benchmark estimate, or typed in by hand.">SMV source</Tip></span><span><Tip text="How many garments one line should make in an hour. Filled in from the time study unless you type it.">Units per hour</Tip></span><span><Tip text="What the customer pays you to make one garment, in rand excluding VAT (the CMT price). Costing uses it to work out the margin. It is not the fabric price: fabric prices are under Fabrics and prices.">Price (R)</Tip></span><span />
              </div>
              <div className="space-y-1">
                {garments.map((g) => (
                  <div key={g.id} className="grid grid-cols-[1fr_110px_80px_100px_90px_90px_28px] items-center gap-1">
                    <input className={inp} value={g.name} onChange={(e) => setGarments((p) => p.map((x) => (x.id === g.id ? { ...x, name: e.target.value } : x)))} />
                    <input className={inp} value={g.category} onChange={(e) => setGarments((p) => p.map((x) => (x.id === g.id ? { ...x, category: e.target.value } : x)))} />
                    <input className={inp} type="number" value={g.smv} onChange={(e) => setGarments((p) => p.map((x) => (x.id === g.id ? { ...x, smv: e.target.value, smvSource: "manual", smvUpdated: new Date().toISOString() } : x)))} />
                    <span className="text-xs text-gray-500">
                      {g.smvSource || "manual"}
                      {g.smvUpdated ? " " + g.smvUpdated.slice(8, 10) + "/" + g.smvUpdated.slice(5, 7) + "/" + g.smvUpdated.slice(0, 4) : ""}
                    </span>
                    <input className={inp} type="number" value={g.hourlyTarget || ""} onChange={(e) => setGarments((p) => p.map((x) => (x.id === g.id ? { ...x, hourlyTarget: e.target.value } : x)))} />
                    <input className={inp} type="number" value={g.price || ""} onChange={(e) => setGarments((p) => p.map((x) => (x.id === g.id ? { ...x, price: e.target.value } : x)))} />
                    <button className="text-gray-400 hover:text-red-700" onClick={() => setGarments((p) => p.filter((x) => x.id !== g.id))}>x</button>
                  </div>
                ))}
              </div>
              <div className="mt-2 flex flex-wrap gap-4">
                <button className="text-xs" style={{ color: red }} onClick={() => setGarments((p) => [...p, { id: uid(), name: "", category: "", smv: "", smvSource: "manual", smvUpdated: "", hourlyTarget: "", price: "" }])}>+ Add garment type</button>
                <SaveButton dirty={JSON.stringify(garments) !== JSON.stringify(data.garments)} onClick={() => save("garments", garments.filter((g) => g.name.trim()))}>Save garment types</SaveButton>
              </div>
              <div className="mt-2 text-xs text-gray-500">
                This is the only place garment types are edited. The fabric stores, Order Management, Costing and Production Robot read the list from here, so there is nothing to import or copy. A time study in Production Robot writes the SMV here, and the units per hour only when it is blank. Orders already entered keep the garment name they were saved with.
              </div>
            </div>
          )}

          {tab === "lines" && (
            <>
              <div className={card}>
                <div className="mb-2 text-sm font-semibold">Production lines</div>
                <div className="mb-1 grid grid-cols-[1fr_90px_110px_90px_70px_28px] gap-1 text-xs text-gray-500">
                  <span><Tip text="The line name used in orders and on the board.">Name</Tip></span><span><Tip text="How many people normally work on this line.">Operators</Tip></span><span><Tip text="Working minutes in a normal day on this line, after breaks. 540 for 07:00 to 16:45 less tea and lunch.">Minutes per day</Tip></span><span><Tip text="The share of the available minutes the line is expected to turn into finished work. 80 is a planning figure until the real figure has been measured.">Efficiency %</Tip></span><span><Tip text="Untick to retire a line without losing its history.">Active</Tip></span><span />
                </div>
                <div className="space-y-1">
                  {lines.map((l) => (
                    <div key={l.id} className="grid grid-cols-[1fr_90px_110px_90px_70px_28px] items-center gap-1">
                      <input className={inp} value={l.name} onChange={(e) => setLines((p) => p.map((x) => (x.id === l.id ? { ...x, name: e.target.value } : x)))} />
                      <input className={inp} type="number" value={l.operators} onChange={(e) => setLines((p) => p.map((x) => (x.id === l.id ? { ...x, operators: e.target.value } : x)))} />
                      <div className={inp + " bg-gray-50 text-gray-600"} title="From the shift timetable (Where and when we work, Production robot)">{l.minutesPerDay}</div>
                      <div className={inp + " bg-gray-50 text-gray-600"} title="Changed in Planning efficiency below, with a reason">{l.efficiency}</div>
                      <label className="flex items-center gap-1 text-xs text-gray-600">
                        <input type="checkbox" checked={l.active !== false} onChange={(e) => setLines((p) => p.map((x) => (x.id === l.id ? { ...x, active: e.target.checked } : x)))} />
                        Active
                      </label>
                      <button className="text-gray-400 hover:text-red-700" onClick={() => setLines((p) => p.filter((x) => x.id !== l.id))}>x</button>
                    </div>
                  ))}
                </div>
                <div className="mt-2 flex gap-4">
                  <button className="text-xs" style={{ color: red }} onClick={() => setLines((p) => { const id = uid(); return [...p, { id, name: "", operators: "", minutesPerDay: "540", efficiency: "80", active: true, ...(unified ? { robotLineId: id } : {}) }]; })}>+ Add line</button>
                  <SaveButton dirty={JSON.stringify(lines) !== JSON.stringify(data.lines)} onClick={() => save("lines", lines.filter((l) => l.name.trim()))}>Save lines</SaveButton>
                </div>
                <div className="mt-2 text-xs text-gray-500">Efficiency is the planned efficiency used for the simple goal and the order plan. This is the only place lines are edited: Order Management and Production Robot read the list from here. Untick Active to retire a line, so the history on it stays. Renaming a line leaves the old name in Order Management switched off, so orders that carry it keep working.</div>
              </div>
              <Suspense fallback={null}><PlanningEfficiency /></Suspense>
              <LineDetailsCard dirty={JSON.stringify(lines) !== JSON.stringify(data.lines)} data={data} garments={garments} robotLines={robotLines} lines={lines} setLines={setLines} unified={unified === true} onSave={() => save("lines", lines.filter((l) => l.name.trim()))} />
            </>
          )}

          {tab === "operators" && (<><OperatorsCard data={data} reload={load} flash={flash} fail={fail} /><BirthdaysCard data={data} reload={load} flash={flash} fail={fail} /></>)}
          {tab === "machines" && (
            <>
              <MachineTypesCard data={data} reload={load} flash={flash} fail={fail} />
              <MachineRegisterCard data={data} reload={load} flash={flash} fail={fail} />
            </>
          )}
          {tab === "operations" && <OperationsCard data={data} reload={load} flash={flash} fail={fail} />}
          {tab === "skills" && (
            <>
              <SkillSpeedsCard data={data} reload={load} flash={flash} fail={fail} />
              <div className="text-sm text-gray-600">Skill levels per person are set on the <Link href="/robot/skills" className="underline">Skills matrix</Link>.</div>
            </>
          )}
          {tab === "absence" && <AbsenceReasonsCard data={data} reload={load} flash={flash} fail={fail} />}

          {tab === "products" && (
            <>
              <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
                <span className="text-gray-600">Customer</span>
                <select className={inp + " max-w-xs"} value={custPick || (customers.find((c) => c.active) || customers[0] || { name: "" }).name} onChange={(e) => setCustPick(e.target.value)}>
                  {customers.filter((c) => c.name.trim()).map((c) => <option key={c.id} value={c.name}>{c.name}{c.active ? "" : " (switched off)"}</option>)}
                </select>
                <button type="button" className="text-xs underline text-gray-600" onClick={() => pick("customers")}>Add or change customers</button>
              </div>
              <ProductsFabricsCard customer={custPick || (customers.find((c) => c.active) || customers[0] || { name: "" }).name} />
            </>
          )}
          {tab === "fabrics" && (
            <div className="space-y-6">
              <FabricCatalogueCard />
              <FabricPricesCard />
            </div>
          )}
          {tab === "stores" && <BinLayoutCard />}
          {tab === "load" && (isAdmin ? (
            <>
              {FACTORY_LOAD && <FactoryDataCard />}
              <Suspense fallback={<div className="text-sm text-gray-500">Loading...</div>}>
                <DataImports />
              </Suspense>
              <details className="mt-6 rounded border border-gray-200 bg-white p-3">
                <summary className="cursor-pointer text-sm text-gray-600">Demo and test data (for trying the Production Robot only, never on the live factory)</summary>
                <div className="mt-3">
                  <Suspense fallback={<div className="text-sm text-gray-500">Loading...</div>}>
                    <DemoTools />
                  </Suspense>
                </div>
              </details>
            </>
          ) : <div className="text-sm text-gray-600">Only administrators can load data.</div>)}
          {tab === "data" && (isAdmin ? <DataExportCard /> : <div className="text-sm text-gray-600">Only administrators can export data.</div>)}
          {tab === "om" && (
            <Suspense fallback={<div className="text-sm text-gray-500">Loading...</div>}>
              <OmSettings />
            </Suspense>
          )}
          {tab === "quality" && (
            <Suspense fallback={<div className="text-sm text-gray-500">Loading...</div>}>
              <QualitySettings />
            </Suspense>
          )}
          {tab === "costing" && (
            <Suspense fallback={<div className="text-sm text-gray-500">Loading...</div>}>
              <CostingSettings embedded />
            </Suspense>
          )}
          {tab === "reasons" && (
            <Suspense fallback={<div className="text-sm text-gray-500">Loading...</div>}>
              <ReasonLists />
            </Suspense>
          )}
          {tab === "targets" && (
            <Suspense fallback={<div className="text-sm text-gray-500">Loading...</div>}>
              <Thresholds />
            </Suspense>
          )}
          {tab === "organisation" && (
            <Suspense fallback={<div className="text-sm text-gray-500">Loading...</div>}>
              <StylesOrganisation />
            </Suspense>
          )}
          {tab === "cpsetup" && (
            <Suspense fallback={<div className="text-sm text-gray-500">Loading...</div>}>
              <CpSetupPage />
            </Suspense>
          )}
          {tab === "backups" && (
            <Suspense fallback={<div className="text-sm text-gray-500">Loading...</div>}>
              <BackupsSettings />
            </Suspense>
          )}
          {tab === "utilities" && (
            <Suspense fallback={<div className="text-sm text-gray-500">Loading...</div>}>
              <UtilitiesSetup />
            </Suspense>
          )}
          {tab === "induction" && (
            <Suspense fallback={<div className="text-sm text-gray-500">Loading...</div>}>
              <InductionTemplate />
            </Suspense>
          )}
          {tab === "stations" && (
            <Suspense fallback={<div className="text-sm text-gray-500">Loading...</div>}>
              <KioskStations />
            </Suspense>
          )}
          {tab === "rules" && (
            <Suspense fallback={<div className="text-sm text-gray-500">Loading...</div>}>
              <BusinessRules />
            </Suspense>
          )}
          {tab === "robot" && (
            <Suspense fallback={<div className="text-sm text-gray-500">Loading...</div>}>
              <RobotSettings embedded />
            </Suspense>
          )}
        </div>
      </div>
    </div>
  );
}
