import { useState } from "react";
import { PageHead, Notice, Btn, Table, Badge, inputCls, useLoad } from "@/components/erp";
import { rootApi, send } from "@/lib/erpApi";

// Ideas: anyone submits (from a tablet or a QR code), a supervisor answers, and the page measures how fast the answer comes, not how many ideas there are.
export default function Ideas() {
  const qs = new URLSearchParams(typeof window !== "undefined" ? window.location.search : "");
  const d = useLoad<any>(() => rootApi("/improve/register?kind=idea&status=all"), []); const s = useLoad<any>(() => rootApi("/improve/ideas/summary"), []);
  const [f, setF] = useState({ title: "", detail: "", by: "" }); const [ok, setOk] = useState(""); const [err, setErr] = useState("");
  const submit = async () => { setErr(""); setOk(""); try { const r = await rootApi("/improve/ideas", send("POST", { ...f, lineId: qs.get("line") || "" })); setOk("Thank you. You will have an answer within " + r.answerWithinHours + " hours."); setF({ title: "", detail: "", by: "" }); d.reload(); s.reload(); } catch (e: any) { setErr(e.message); } };
  const answer = async (x: any, status: string) => { setErr(""); try { await rootApi("/improve/register/" + x.id, send("PUT", { ...x, status, by: "" })); d.reload(); s.reload(); } catch (e: any) { setErr(e.message); } };
  const items = d.data ? d.data.items : [];
  return (
    <div className="p-4 md:p-6" data-testid="ideas">
      <PageHead title="Ideas" sub="Anyone can send one. A supervisor answers it: trying it, using it, or saying why not. What is measured is how quickly it is answered." />
      {s.data && <div className="mb-3 text-sm text-gray-700">Last 90 days: {s.data.ideas} ideas, {s.data.answered} answered. Typical answer takes {s.data.medianResponseHours === null ? "-" : s.data.medianResponseHours + " hours"}. {s.data.waitingTooLong > 0 ? <b className="text-red-700">{s.data.waitingTooLong} waiting more than {s.data.limitHours} hours.</b> : "None waiting too long."}</div>}
      {(err || d.err) && <Notice>{err || d.err}</Notice>}{ok && <Notice kind="ok">{ok}</Notice>}
      <div className="mb-4 grid gap-2 rounded border border-gray-200 bg-white p-3 md:grid-cols-3"><input className={inputCls + " md:col-span-2"} placeholder="Your idea in one line" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} aria-label="Idea" data-testid="idea-title" /><input className={inputCls} placeholder="Your name (optional)" value={f.by} onChange={(e) => setF({ ...f, by: e.target.value })} aria-label="Your name" /><textarea className={inputCls + " md:col-span-3"} placeholder="More detail (optional)" value={f.detail} onChange={(e) => setF({ ...f, detail: e.target.value })} aria-label="Detail" /><div><Btn disabled={!f.title} onClick={submit} data-testid="idea-send">Send the idea</Btn></div></div>
      <Table head={["Idea", "From", "Sent", "State", ""]} empty="No ideas yet.">
        {items.map((x: any) => <tr key={x.id} className={"border-t border-gray-100 " + (x.waitingHours !== null && x.waitingHours > 48 ? "bg-amber-50" : "")} data-testid="idea-row"><td className="p-2">{x.title}<div className="text-xs text-gray-500">{x.detail}</div></td><td className="p-2 text-xs">{x.submittedBy}</td><td className="p-2 text-xs">{String(x.createdAt).slice(0, 10)}{x.waitingHours !== null ? ", waiting " + x.waitingHours + " h" : ""}</td><td className="p-2 text-xs">{x.status}</td><td className="p-2 whitespace-nowrap">{["new", "trying"].includes(x.status) && <>{x.status === "new" && <Btn kind="plain" onClick={() => answer(x, "trying")} data-testid="idea-try">Trying it</Btn>}<Btn kind="plain" className="ml-1" onClick={() => answer(x, "adopted")}>Use it</Btn><Btn kind="plain" className="ml-1" onClick={() => answer(x, "dropped")}>Not now</Btn></>}</td></tr>)}
      </Table>
    </div>
  );
}
