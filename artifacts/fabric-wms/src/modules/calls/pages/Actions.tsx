import { useState } from "react";
import { Link } from "wouter";
import { PageHead, Table, Notice, inputCls, useLoad } from "@/components/erp";
import { rootApi } from "@/lib/erpApi";

type Item = { source: string; id: string; title: string; detail: string; owner: string; ownerRole: string; due: string; overdue: boolean; link: string; orderNo: string };
const SOURCE: Record<string, string> = { call: "Call", meeting: "Meeting action", quality: "Quality", a3: "A3" };
export default function Actions() {
  const [owner, setOwner] = useState("");
  const d = useLoad<{ total: number; overdue: number; items: Item[] }>(() => rootApi("/calls/actions" + (owner ? "?owner=" + encodeURIComponent(owner) : "")), [owner]);
  const items = d.data ? d.data.items : [];
  return (
    <div className="p-4 md:p-6" data-testid="actions-list">
      <PageHead title="Everything to do" sub="Calls, meeting actions, quality actions and A3 problems in one list, with who owns each and when it is due. Late ones first." />
      <Notice>{d.err}</Notice>
      <div className="mb-3 flex items-center gap-3 text-sm"><input className={inputCls + " !w-56"} value={owner} onChange={(e) => setOwner(e.target.value)} placeholder="Owner or role" aria-label="Owner" />{d.data && <span className="text-xs text-gray-600">{d.data.total} items, {d.data.overdue} late</span>}</div>
      <Table head={["What", "From", "Owner", "Due", ""]}>
        {items.map((x) => <tr key={x.id} className={"border-t border-gray-100 " + (x.overdue ? "bg-red-50" : "")} data-testid="action-row"><td className="p-2">{x.title}{x.orderNo && <span className="ml-1 text-xs text-gray-500">{x.orderNo}</span>}</td><td className="p-2 text-xs">{SOURCE[x.source] || x.source}</td><td className="p-2 text-xs">{x.owner || "Not assigned"}</td><td className={"p-2 text-xs " + (x.overdue ? "font-medium text-red-700" : "")}>{x.due || (x.overdue ? "Late" : "")}</td><td className="p-2"><Link href={"~" + x.link} className="text-primary underline text-xs">Open</Link></td></tr>)}
      </Table>
    </div>
  );
}
