import { useEffect, useRef, useState } from "react";
import { usePermissions } from "@/lib/permissions";
import { rootApi, send } from "@/lib/erpApi";
import { useLoad } from "@/components/erp";

// The AI assistant. Administrators only. It answers from the system's own data by looking things up (it can read, never change). Switched on by accepting a notice about cost and where the data goes; capped each month.
type Status = { connected: boolean; mock: boolean; consented: boolean; consentedBy: string; model: string; capRand: number; month: { costRand: number; questions: number }; overCap: boolean; prompts: string[] };
type Turn = { role: "user" | "assistant"; content: string; meta?: string; error?: boolean };
const LOOKED: Record<string, string> = { attention_today: "health check and late jobs", top_customers: "sales by customer", cash_position: "cash", value_chain: "value chain", list_reports: "report list", run_report: "a report", get_record: "one record" };

function Notice({ onAccept }: { onAccept: () => void }) {
  const [ok, setOk] = useState(false);
  return (
    <div className="mx-auto max-w-2xl rounded-lg border border-amber-300 bg-amber-50 p-5" data-testid="assistant-notice">
      <h2 className="mb-2 text-lg font-semibold">Before you turn this on</h2>
      <ul className="mb-3 list-disc space-y-1.5 pl-5 text-sm text-gray-800">
        <li><b>Administrators only.</b> It is not shown to anyone else, and the server refuses anyone who is not an administrator.</li>
        <li><b>It uses credits.</b> Each question uses Replit's AI service and is paid for from this app's Replit credits. A typical answer is a small fraction of a rand, and an estimate for every answer is shown. A monthly limit stops it when the estimate reaches the cap (Settings, Business rules, AI assistant). It will use more of your credits than the rest of the system does, so watch them at first.</li>
        <li><b>Your data leaves the system.</b> To answer, the assistant sends your question and the facts it looks up (customers, jobs, sales, cash figures) to Replit's AI service and the model behind it. Do not use it if that is not allowed for your business or your customers.</li>
        <li><b>It can be wrong.</b> It only reads what the system holds and says when it cannot find something, but check any figure you will act on.</li>
        <li><b>It reads only.</b> It cannot change, send or delete anything.</li>
      </ul>
      <label className="mb-3 flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5 h-5 w-5" checked={ok} onChange={(e) => setOk(e.target.checked)} data-testid="assistant-accept" /><span>I understand this uses a paid service, sends business data to Replit's AI service, and is for administrators only.</span></label>
      <button disabled={!ok} onClick={onAccept} className="min-h-[44px] rounded bg-primary px-4 text-sm font-medium text-primary-foreground disabled:opacity-50" data-testid="assistant-turn-on">Turn on the assistant</button>
    </div>
  );
}

function Chat({ st, reload }: { st: Status; reload: () => void }) {
  const [turns, setTurns] = useState<Turn[]>([]); const [q, setQ] = useState(""); const [busy, setBusy] = useState(false); const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [turns, busy]);
  const ask = async (text: string) => {
    const t = text.trim(); if (!t || busy) return; setQ(""); const next: Turn[] = [...turns, { role: "user", content: t }]; setTurns(next); setBusy(true);
    try {
      const r = await rootApi("/assistant/chat", send("POST", { messages: next.filter((x) => !x.error).map((x) => ({ role: x.role, content: x.content })) }));
      setTurns([...next, { role: "assistant", content: r.answer, meta: (r.looked.length ? "Looked at: " + r.looked.map((k: string) => LOOKED[k] || k).join(", ") + ". " : "") + "About R" + r.costRand.toFixed(2) + " for this answer." }]); reload();
    } catch (e: any) { setTurns([...next, { role: "assistant", content: e.message || "Something went wrong.", error: true }]); }
    setBusy(false);
  };
  const pct = Math.min(100, Math.round((st.month.costRand / Math.max(1, st.capRand)) * 100));
  return (
    <div className="mx-auto flex max-w-3xl flex-col" data-testid="assistant-chat">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-gray-600">
        <span>Administrators only. Answers come from your own data: check figures you will act on.{st.mock && <b className="ml-1 text-amber-700">Test mode: scripted answers, no AI provider used.</b>}</span>
        <span data-testid="assistant-usage">R{st.month.costRand.toFixed(2)} of R{st.capRand} this month ({st.month.questions} questions)<span className="ml-2 inline-block h-1.5 w-24 overflow-hidden rounded bg-gray-200 align-middle"><span className={"block h-full " + (pct > 80 ? "bg-red-600" : "bg-green-600")} style={{ width: pct + "%" }} /></span></span>
      </div>
      <div className="min-h-[40vh] space-y-3 rounded-lg border border-gray-200 bg-white p-3">
        {turns.length === 0 && <div><p className="mb-3 text-sm text-gray-700">Ask a question about your business, or start with one of these.</p><div className="flex flex-wrap gap-2">{st.prompts.map((p) => <button key={p} onClick={() => ask(p)} disabled={busy || st.overCap} className="min-h-[44px] rounded-full border border-gray-300 bg-white px-4 text-sm hover:bg-gray-50 disabled:opacity-50" data-testid="assistant-prompt">{p}</button>)}</div></div>}
        {turns.map((t, i) => (
          <div key={i} className={t.role === "user" ? "flex justify-end" : ""} data-testid={"turn-" + t.role}>
            <div className={"max-w-[90%] whitespace-pre-wrap rounded-lg px-3 py-2 text-sm " + (t.role === "user" ? "bg-primary text-primary-foreground" : t.error ? "bg-red-50 text-red-800" : "bg-gray-100 text-gray-900")}>{t.content}{t.meta && <div className="mt-1 text-[11px] text-gray-500">{t.meta}</div>}</div>
          </div>
        ))}
        {busy && <div className="text-sm text-gray-500" role="status">Looking it up...</div>}
        <div ref={end} />
      </div>
      <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); ask(q); }}>
        <input className="min-h-[48px] w-full rounded border border-gray-300 px-3 text-sm" value={q} onChange={(e) => setQ(e.target.value)} placeholder={st.overCap ? "The monthly limit has been reached" : "Ask a question, for example: which customer owes us the most?"} aria-label="Ask a question" disabled={busy || st.overCap} data-testid="assistant-input" />
        <button className="min-h-[48px] rounded bg-primary px-5 text-sm font-medium text-primary-foreground disabled:opacity-50" disabled={busy || !q.trim() || st.overCap} data-testid="assistant-send">Ask</button>
      </form>
      <p className="mt-2 text-xs text-gray-500">Model {st.model}. Turned on by {st.consentedBy || "an administrator"}. <button className="underline" onClick={async () => { await rootApi("/assistant/consent", { method: "DELETE" }); reload(); }} data-testid="assistant-off">Turn the assistant off</button></p>
    </div>
  );
}

export default function AssistantPage() {
  const { isAdmin } = usePermissions();
  const s = useLoad<Status>(() => rootApi("/assistant/status"), []);
  const st = s.data;
  return (
    <div className="p-4 md:p-6" data-testid="assistant-page">
      <h1 className="mb-1 text-xl font-semibold">AI assistant</h1>
      <p className="mb-4 text-sm text-gray-600">Ask questions about your factory in plain words. Administrators only.</p>
      {!isAdmin ? <p className="rounded bg-white p-4 text-sm text-gray-700" data-testid="assistant-denied">The assistant is for administrators only.</p>
        : s.err ? <p className="rounded bg-red-50 p-3 text-sm text-red-800" role="alert">{s.err}</p>
        : !st ? <p className="text-sm text-gray-500">Loading</p>
        : !st.connected ? <div className="mx-auto max-w-2xl rounded-lg border border-gray-300 bg-white p-5 text-sm" data-testid="assistant-unconnected"><h2 className="mb-2 text-lg font-semibold">Not connected yet</h2><p>The assistant uses Replit's own AI service, so there is no key to copy. In Replit, open the app, go to Tools, AI Integrations, and switch it on for this app, then restart the app. Replit sets the connection for the app and bills it to the app's credits.</p></div>
        : !st.consented ? <Notice onAccept={async () => { await rootApi("/assistant/consent", send("POST", { accepted: true })); s.reload(); }} />
        : <Chat st={st} reload={s.reload} />}
    </div>
  );
}
