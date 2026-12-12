import { useState } from "react";
import { mgmtApi } from "@/lib/erpApi";
import { PageHead, Notice, Table, Btn, Card, useLoad, fmtDate } from "@/components/erp";
import { printWeeklyPack } from "@/lib/mgmtForms";

// The Monday meeting: the health check, the jobs predicted late and the actions register with overdue actions on top, printable as one page.
export default function Review() {
  const p = useLoad(() => mgmtApi<any>("/weekly-pack"));
  const [err, setErr] = useState("");
  const d = p.data;
  const done = async (id: string) => { setErr(""); try { await fetch("/api/robot/ext/actions/" + id, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: "done" }) }).then((r) => { if (!r.ok) throw new Error("Could not close it"); }); p.reload(); } catch (e: any) { setErr(e.message); } };
  return (
    <div className="p-4 md:p-6">
      <PageHead title="Weekly review" sub="One page for the Monday meeting."><Btn onClick={() => d && printWeeklyPack(d)} disabled={!d}>Print the pack</Btn></PageHead>
      <Notice>{err || p.err}</Notice>
      {d && <>
        <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-5">
          <Card title="Red"><div className="text-2xl font-semibold text-red-700" data-testid="rv-red">{d.health.counts.red}</div></Card>
          <Card title="Amber"><div className="text-2xl font-semibold text-amber-600" data-testid="rv-amber">{d.health.counts.amber}</div></Card>
          <Card title="Green"><div className="text-2xl font-semibold text-green-700">{d.health.counts.green}</div></Card>
          <Card title="Jobs late"><div className="text-2xl font-semibold" data-testid="rv-late">{d.risk.late}</div></Card>
          <Card title="Overdue actions"><div className="text-2xl font-semibold" data-testid="rv-overdue">{d.overdueActions}</div></Card>
        </div>
        <h2 className="mb-1 text-sm font-semibold">In the red or amber</h2>
        <Table head={["Area", "Headline", "Status", "Top exception"]} empty="Everything with a threshold is green.">
          {d.health.areas.filter((a: any) => ["red", "amber"].includes(a.rag)).map((a: any) => <tr key={a.key} className="border-t border-gray-100"><td className="p-2 font-medium">{a.label}</td><td className="p-2">{a.headline.label}: <b>{a.headline.value === null ? "not measured" : a.headline.value}</b></td><td className="p-2">{a.rag}</td><td className="p-2 text-xs">{a.exceptions[0] ? a.exceptions[0].text : ""}</td></tr>)}
        </Table>
        <h2 className="mb-1 mt-5 text-sm font-semibold">Actions register</h2>
        <Table head={["Action", "Owner", "Due", "Status", ""]} empty="No actions.">
          {d.actions.map((a: any) => <tr key={a.id} className={"border-t border-gray-100 " + (a.overdue ? "bg-red-50" : "")} data-testid="action-row"><td className="p-2">{a.title}</td><td className="p-2">{a.owner}</td><td className="p-2 text-xs">{fmtDate(a.due)}</td><td className="p-2 text-xs">{a.overdue ? "OVERDUE" : a.status}</td><td className="p-2 text-xs">{a.status === "open" && <button className="text-primary underline" onClick={() => done(a.id)}>Mark done</button>}</td></tr>)}
        </Table>
      </>}
    </div>
  );
}
