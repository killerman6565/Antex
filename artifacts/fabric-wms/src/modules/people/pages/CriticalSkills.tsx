import { Link } from "wouter";
import { PageHead, Table, Notice, Card, useLoad } from "@/components/erp";
import { rootApi } from "@/lib/erpApi";

type Row = { operationId: string; name: string; machineType: string; capable: number; learning: number; people: string[]; openJobs: number; openUnits: number; risk: string };
// Every operation that fewer than two people can run on their own, with the ones open jobs need first. One name on a row is a day off away from a stopped line.
export default function CriticalSkills() {
  const d = useLoad<{ capableFrom: number; operations: number; atRisk: number; none: number; withOpenWork: number; rows: Row[] }>(() => rootApi("/workforce/critical-skills"), []);
  const x = d.data; const thin = x ? x.rows.filter((r) => r.capable < 2) : []; const ok = x ? x.rows.filter((r) => r.capable >= 2) : [];
  return (
    <div className="p-4 md:p-6" data-testid="critical-skills">
      <PageHead title="Critical skills cover" sub={"Operations that fewer than two people can run on their own (level " + (x ? x.capableFrom : 3) + " or more on the skills matrix). The ones that open jobs need come first."} />
      <Notice>{d.err}</Notice>
      {x && <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Card title="Thin cover"><div className="text-2xl font-semibold" data-testid="cs-atrisk">{x.atRisk}</div><div className="text-xs text-gray-600">of {x.operations} operations have fewer than two capable people</div></Card>
        <Card title="Nobody can run it"><div className={"text-2xl font-semibold " + (x.none ? "text-red-700" : "")}>{x.none}</div><div className="text-xs text-gray-600">operations with no capable person</div></Card>
        <Card title="With work waiting"><div className="text-2xl font-semibold">{x.withOpenWork}</div><div className="text-xs text-gray-600">thin operations that open jobs need</div></Card>
      </div>}
      <Table head={["Operation", "Machine", "Can run it", "Learning", "Who", "Open jobs", ""]} empty="Every operation has two or more capable people.">
        {thin.map((r) => (
          <tr key={r.operationId} className={"border-t border-gray-100 " + (r.capable === 0 ? "bg-red-50" : "bg-amber-50")} data-testid="cs-row">
            <td className="p-2 font-medium">{r.name}</td><td className="p-2 text-xs">{r.machineType}</td>
            <td className="p-2"><span className={"rounded-full px-2 py-0.5 text-xs font-medium " + (r.capable === 0 ? "bg-red-600 text-white" : "bg-amber-500 text-white")}>{r.capable === 0 ? "Nobody" : "Only one"}</span></td>
            <td className="p-2">{r.learning}</td><td className="p-2 text-xs">{r.people.join(", ")}</td><td className="p-2">{r.openJobs ? r.openJobs + " (" + r.openUnits.toLocaleString("en-ZA") + " units)" : ""}</td>
            <td className="p-2 text-xs"><Link href="/training" className="text-primary underline">Plan training</Link></td>
          </tr>
        ))}
      </Table>
      {ok.length > 0 && <details className="mt-4 text-sm"><summary className="cursor-pointer text-gray-600">Operations with two or more capable people ({ok.length})</summary>
        <Table head={["Operation", "Can run it", "Learning", "Open jobs"]}>{ok.map((r) => <tr key={r.operationId} className="border-t border-gray-100"><td className="p-2">{r.name}</td><td className="p-2">{r.capable}</td><td className="p-2">{r.learning}</td><td className="p-2">{r.openJobs || ""}</td></tr>)}</Table></details>}
    </div>
  );
}
