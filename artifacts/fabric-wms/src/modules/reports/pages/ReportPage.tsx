import { Link } from "wouter";
import { reportsApi } from "@/lib/erpApi";
import { PageHead, useLoad } from "@/components/erp";
import { ReportGrid } from "@/components/ReportGrid";

// One report. Links from the Today page open it with filters already set (?status=Dispatched&groupBy=customer&q=...).
export default function ReportPage({ reportKey }: { reportKey: string }) {
  const cat = useLoad(() => reportsApi<any[]>("/"));
  const meta = (cat.data || []).find((r) => r.key === reportKey);
  const p = new URLSearchParams(window.location.search);
  const filters: Record<string, string> = {}; let groupBy = "", q = "";
  p.forEach((v, k) => { if (k === "groupBy") groupBy = v; else if (k === "q") q = v; else filters[k] = v; });
  return (
    <div className="p-4 md:p-6">
      <PageHead title={meta ? meta.title : "Report"} sub={meta ? meta.description : ""}><Link href="/" className="text-sm text-primary underline">All reports</Link></PageHead>
      <ReportGrid key={reportKey + window.location.search} reportKey={reportKey} initial={{ filters, groupBy, q }} />
    </div>
  );
}
