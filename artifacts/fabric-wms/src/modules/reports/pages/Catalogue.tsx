import { Link, useSearch } from "wouter";
import { reportsApi } from "@/lib/erpApi";
import { PageHead, Notice, Card, useLoad } from "@/components/erp";

// Every report, by module. Standard reports are lists and ledgers; insight reports answer a question (why late, where time is lost, what is at risk).
const MODULE: Record<string, string> = { jobs: "Jobs", purchasing: "Purchasing", materials: "Materials", trims: "Trims", cutting: "Cutting", production: "Production", quality: "Quality", maintenance: "Maintenance", fg: "Product stock", sales: "Sales", finance: "Invoicing" };
export default function Catalogue() {
  const cat = useLoad(() => reportsApi<any[]>("/"));
  // Read through the router so moving between /?group=standard and /?group=insight (or none) re-draws the list (it used to be read once and stayed stale).
  const search = useSearch();
  const want = new URLSearchParams(search).get("group") || "";
  const list = (cat.data || []).filter((r) => !want || r.group === want);
  const mods = Array.from(new Set(list.map((r) => r.module)));
  return (
    <div className="p-4 md:p-6">
      <PageHead title={want === "insight" ? "Insight reports" : want === "standard" ? "Standard reports" : "Reports"} sub={list.length + " reports. Open one to filter, group, sort, save a view and download it."} />
      <Notice>{cat.err}</Notice>
      <div className="grid gap-4 md:grid-cols-2">
        {mods.map((m) => <Card key={m} title={MODULE[m] || m}>{list.filter((r) => r.module === m).map((r) => <div key={r.key} className="border-b border-gray-100 py-1.5 last:border-0" data-testid="report-link"><Link href={"/" + r.key} className="font-medium text-primary underline">{r.title}</Link>{r.group === "insight" && <span className="ml-2 rounded bg-amber-100 px-1.5 text-xs text-amber-800">insight</span>}<div className="text-xs text-gray-500">{r.description}</div></div>)}</Card>)}
      </div>
    </div>
  );
}
