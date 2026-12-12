import { useState } from "react";
import { mgmtApi, send } from "@/lib/erpApi";
import { PageHead, Notice, Table, Btn, inputCls, useLoad } from "@/components/erp";

// When a measure turns amber and red. A "lower is worse" measure (on-time, efficiency) is amber below one number and red below a smaller one; a "higher is worse" measure
// (DHU, absenteeism, receivables late) is amber above one number and red above a larger one.

// Plain names and one line of explanation for every measure on the health check, so nobody has to guess what "ar_over_60_pct" means.
const AREA_NAME: Record<string, string> = { sales: "Sales", styles: "Styles", purchasing: "Purchasing", materials: "Fabric store", trims: "Trims", cutting: "Cutting", production: "Production", quality: "Quality", maintenance: "Maintenance", fg: "Product stock", despatch: "Despatch", finance: "Finance" };
const METRIC: Record<string, { name: string; help: string; unit: string }> = {
  otif_pct: { name: "On time and in full", help: "Share of orders delivered by the due date with the full quantity.", unit: "%" },
  ledger_difference_pct: { name: "Stock ledger against roll balances", help: "How far the stock ledger and the roll balances disagree, as a share of all movements. Should be 0.", unit: "%" },
  fabric_utilisation_pct: { name: "Fabric used well", help: "Share of the fabric that became garments, averaged over cut sheets.", unit: "%" },
  efficiency_on_standard_pct: { name: "Line efficiency on standard minutes", help: "Standard minutes earned against the minutes the line controlled (people at work less time lost for reasons outside the line).", unit: "%" },
  reject_pct: { name: "Reject rate", help: "Share of the garments checked that were rejected.", unit: "%" },
  downtime_pct: { name: "Machine downtime", help: "Share of production minutes lost to machines being down.", unit: "%" },
  efficiency_pct: { name: "Line efficiency", help: "Standard minutes earned against minutes the people were at work.", unit: "%" },
  dhu: { name: "Defects per hundred units", help: "Defects found per 100 garments checked (DHU).", unit: "" },
  dhu_pct: { name: "Defects per hundred units", help: "Defects found per 100 garments checked (DHU).", unit: "" },
  absenteeism_pct: { name: "Absenteeism", help: "Share of rostered people who were absent.", unit: "%" },
  ar_over_60_pct: { name: "Receivables over 60 days late", help: "Share of the money owed to you that is more than 60 days past due.", unit: "%" },
  breakdown_minutes: { name: "Minutes lost to breakdowns", help: "Production minutes lost to machine breakdowns in the week.", unit: "min" },
  unmatched: { name: "Bills held or waiting", help: "Supplier bills that are disputed or waiting to be approved.", unit: "" },
};
const nice = (m: string) => METRIC[m] || { name: m.replace(/_pct$/, "").replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()), help: "", unit: /_pct$/.test(m) ? "%" : "" };
export default function Thresholds() {
  const list = useLoad(() => mgmtApi<any[]>("/thresholds"));
  const [edit, setEdit] = useState<Record<string, { amber: string; red: string }>>({}); const [err, setErr] = useState(""); const [ok, setOk] = useState("");
  const key = (t: any) => t.area + "." + t.metric;
  const save = async (t: any) => {
    setErr(""); setOk(""); const e = edit[key(t)];
    try { await mgmtApi("/thresholds", send("PUT", { area: t.area, metric: t.metric, direction: t.direction, amber: Number(e.amber), red: Number(e.red) })); setOk(t.area + " " + t.metric + " saved."); setEdit({ ...edit, [key(t)]: undefined as any }); list.reload(); } catch (x: any) { setErr(x.message); }
  };
  return (
    <div className="p-4 md:p-6">
      <PageHead title="Thresholds" sub="When a card turns amber or red. Changing one changes the health check at once." />
      <Notice>{err || list.err}</Notice><Notice kind="ok">{ok}</Notice>
      <Table head={["Area", "Measure", "Worse when", "Amber", "Red", ""]}>
        {(list.data || []).map((t) => { const e = edit[key(t)]; return (
          <tr key={key(t)} className="border-t border-gray-100" data-testid="threshold-row"><td className="p-2 font-medium">{AREA_NAME[t.area] || t.area}</td><td className="p-2"><div>{nice(t.metric).name}{nice(t.metric).unit ? " (" + nice(t.metric).unit + ")" : ""}</div>{nice(t.metric).help && <div className="text-xs text-gray-500">{nice(t.metric).help}</div>}</td><td className="p-2 text-xs">{t.direction === "down" ? "it goes down" : "it goes up"}</td>
            <td className="p-2"><input aria-label={"Amber " + key(t)} type="number" className={inputCls + " !w-24"} value={e ? e.amber : t.amber} onChange={(x) => setEdit({ ...edit, [key(t)]: { amber: x.target.value, red: e ? e.red : String(t.red) } })} /></td>
            <td className="p-2"><input aria-label={"Red " + key(t)} type="number" className={inputCls + " !w-24"} value={e ? e.red : t.red} onChange={(x) => setEdit({ ...edit, [key(t)]: { amber: e ? e.amber : String(t.amber), red: x.target.value } })} /></td>
            <td className="p-2">{e && <Btn onClick={() => save(t)}>Save</Btn>}</td></tr>); })}
      </Table>
    </div>
  );
}
