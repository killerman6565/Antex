import { useState } from "react";
import { Link } from "wouter";
import { PageHead, Btn, Notice, Badge, inputCls, useLoad } from "@/components/erp";
import { rootApi, send } from "@/lib/erpApi";
import { RaiseCall } from "@/components/RaiseCall";
import { JobLink } from "@/components/JobLink";

type Call = { id: number; callNo: string; type: string; typeLabel: string; status: string; raisedAt: string; raisedBy: string; forRole: string; forRoleLabel: string; lineName: string; orderId: number | null; orderNo: string; note: string; link: string;
  ageMinutes: number; ackLimit: number; resolveLimit: number; escalated: boolean; escalatedToLabel: string; ackBy: string; doneBy: string; resolution: string; minutesToAck: number | null; minutesToResolve: number | null; source: string };
const ROLES = [["", "Everyone"], ["supervisor", "Line supervisor"], ["mechanic", "Mechanic"], ["cutting", "Cutting room"], ["trims", "Trims store"], ["quality", "Quality"], ["buyer", "Buyer"], ["planner", "Planner"], ["merchandiser", "Merchandiser"], ["finance", "Finance"], ["management", "Management"]];
const age = (m: number) => (m < 60 ? m + " min" : m < 1440 ? Math.floor(m / 60) + " h " + (m % 60) + " min" : Math.floor(m / 1440) + " days");

export default function Inbox() {
  const qs = new URLSearchParams(typeof window !== "undefined" ? window.location.search : "");
  const [role, setRole] = useState(qs.get("role") || "");
  const [status, setStatus] = useState("open");
  const d = useLoad<{ calls: Call[]; open: number; escalated: number }>(() => rootApi("/calls?status=" + status + (role ? "&role=" + role : "")), [role, status]);
  const [err, setErr] = useState(""); const [closing, setClosing] = useState<number | null>(null); const [res, setRes] = useState("");
  const act = async (id: number, what: "ack" | "done") => {
    setErr("");
    try { await rootApi("/calls/" + id + "/" + what, send("POST", what === "done" ? { resolution: res, by: "" } : { by: "" })); setClosing(null); setRes(""); d.reload(); } catch (e: any) { setErr(e.message || "Could not save"); }
  };
  const calls = d.data ? d.data.calls : [];
  return (
    <div className="p-4 md:p-6" data-testid="calls-inbox">
      <PageHead title="Calls" sub="Something wrong that someone else has to fix. Raise it where you see it; the right role sees it here, answers it and closes it. A call nobody answers in time goes up a level.">
        <RaiseCall onRaised={d.reload} />
      </PageHead>
      <Notice>{d.err || err}</Notice>
      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
        <label>For <select className={inputCls + " !w-44 inline-block"} value={role} onChange={(e) => setRole(e.target.value)} aria-label="Role">{ROLES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label><select className={inputCls + " !w-32 inline-block"} value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Show"><option value="open">Open</option><option value="all">Open and closed</option></select></label>
        {d.data && <span className="text-xs text-gray-600">{d.data.open} open{d.data.escalated ? ", " + d.data.escalated + " not answered in time" : ""}</span>}
      </div>
      <div className="space-y-2">
        {calls.map((c) => (
          <div key={c.id} className={"rounded border bg-white p-3 " + (c.escalated ? "border-red-400" : "border-gray-200")} data-testid="call-row">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="flex flex-wrap items-center gap-2"><span className="font-semibold">{c.typeLabel}</span><Badge value={c.status === "raised" ? "open" : c.status === "acknowledged" ? "approved" : "closed"} /><span className="text-xs text-gray-500">{c.callNo}</span>{c.source === "rule" && <span className="rounded bg-gray-100 px-1.5 text-[11px] text-gray-600">raised from the data</span>}</div>
                <div className="text-sm text-gray-700">{c.lineName && <span>{c.lineName}. </span>}{c.orderNo && <span><JobLink id={c.orderId} no={c.orderNo} />. </span>}{c.note}</div>
                <div className="text-xs text-gray-500">For {c.forRoleLabel}. Raised {age(c.ageMinutes)} ago{c.raisedBy ? " by " + c.raisedBy : ""}. {c.status !== "done" && "Answer within " + age(c.ackLimit) + "."}{c.escalated && <span className="ml-1 font-medium text-red-700">Not answered in time: now also with {c.escalatedToLabel}.</span>}</div>
                {c.status === "done" && <div className="text-xs text-gray-600">Closed{c.doneBy ? " by " + c.doneBy : ""}{c.minutesToResolve !== null ? " after " + age(c.minutesToResolve) : ""}: {c.resolution}</div>}
              </div>
              {c.status !== "done" && (
                <div className="flex flex-wrap gap-1">
                  {c.link && <Link href={"~" + c.link} className="rounded border border-gray-300 px-3 py-1.5 text-sm">Open</Link>}
                  {c.status === "raised" && <Btn kind="plain" onClick={() => act(c.id, "ack")} data-testid="call-ack">I'm on it</Btn>}
                  <Btn onClick={() => { setClosing(c.id); setRes(""); }} data-testid="call-done">Done</Btn>
                </div>
              )}
            </div>
            {closing === c.id && (
              <div className="mt-2 flex gap-2"><input className={inputCls} value={res} onChange={(e) => setRes(e.target.value)} placeholder="What was done?" aria-label="What was done" data-testid="call-resolution" /><Btn onClick={() => act(c.id, "done")} data-testid="call-close-save">Save</Btn></div>
            )}
          </div>
        ))}
        {calls.length === 0 && <div className="rounded border border-gray-200 bg-white p-4 text-sm text-gray-500">{d.data ? "Nothing waiting." : "Loading..."}</div>}
      </div>
    </div>
  );
}
