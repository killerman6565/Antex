import { useEffect, useState, type ReactNode } from "react";
import { Switch, Route, Link, useLocation } from "wouter";
import { BRAND_NAME, LOGO_URL } from "@/lib/brand";
import { DEMO_MODE } from "@/lib/demo";
import { useLoad } from "@/components/erp";

// The customer portal. A separate, phone-first shell: no factory menu, big touch targets, plain words. It only ever calls /api/portal (or the share link's own address).
// In the demo a "Viewing as" picker chooses the customer; in production the customer's sign-in decides.
const KEY = "bma-portal-as";
const readAs = () => { try { const q = new URLSearchParams(window.location.search).get("as"); if (q) { localStorage.setItem(KEY, q); return q; } return localStorage.getItem(KEY) || ""; } catch { return ""; } };
let shareToken = "";

async function papi<T = any>(path: string, init?: RequestInit): Promise<T> {
  const base = shareToken ? "/api/portal/shared/" + shareToken : "/api/portal";
  const as = !shareToken && DEMO_MODE ? readAs() : "";
  const r = await fetch(base + path + (as ? (path.includes("?") ? "&" : "?") + "as=" + encodeURIComponent(as) : ""), { ...init, headers: { "Content-Type": "application/json", ...((init && init.headers) || {}) } });
  if (!r.ok) { let m = "Something went wrong"; try { const j = await r.json(); m = j.error || m; } catch { /* keep */ } throw Object.assign(new Error(m), { status: r.status }); }
  return r.json();
}
const dmy = (s?: string) => { const m = String(s || "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[3] + "/" + m[2] + "/" + m[1] : ""; };
const WORDS: Record<string, { label: string; cls: string }> = {
  on_track: { label: "On track", cls: "bg-green-100 text-green-800" }, at_risk: { label: "At risk", cls: "bg-amber-100 text-amber-800" }, late: { label: "Running late", cls: "bg-red-100 text-red-800" }, shipped: { label: "Shipped", cls: "bg-blue-100 text-blue-800" },
};
type Order = { id: number; orderNo: string; customerPo: string; style: string; colour: string; quantity: number; deliveryDate: string; stage: string; stageIndex: number; stages: { name: string; done: boolean; current: boolean; date: string }[]; status: string; expectedDate: string; reason: string; waitingOnYou: number };
type Me = { customer: string; canApprove: boolean; canAsk: boolean; readOnly: boolean };

function StatusPill({ o }: { o: Pick<Order, "status" | "reason" | "expectedDate"> }) {
  const w = WORDS[o.status] || WORDS.on_track;
  return <span className={"inline-block rounded-full px-3 py-1 text-sm font-medium " + w.cls} data-testid="portal-status">{w.label}{o.status !== "on_track" && o.reason ? ": " + o.reason : ""}{o.expectedDate ? " (" + (o.status === "shipped" ? "shipped " : "expected ") + dmy(o.expectedDate) + ")" : ""}</span>;
}
function Bar({ o }: { o: Order }) {
  return (
    <div className="flex gap-1" aria-label={"Stage: " + o.stage} data-testid="portal-bar">
      {o.stages.map((s) => <div key={s.name} className={"h-2 flex-1 rounded " + (s.done ? "bg-green-600" : s.current ? "bg-green-400" : "bg-gray-200")} title={s.name} />)}
    </div>
  );
}

function Shell({ me, waiting, children }: { me: Me | null; waiting: number; children: ReactNode }) {
  const [loc] = useLocation();
  const picker = useLoad<any[]>(() => (DEMO_MODE && !shareToken ? fetch("/api/portal-admin/customers").then((r) => (r.ok ? r.json() : [])) : Promise.resolve([])), []);
  const on = (picker.data || []).filter((c) => c.enabled);
  const tab = (href: string, label: string, badge = 0) => <Link href={href} className={"relative flex min-h-[48px] flex-1 items-center justify-center text-sm font-medium " + (loc === href || (href !== "/" && loc.startsWith(href)) ? "text-primary" : "text-gray-600")} data-testid={"portal-tab-" + label.split(" ")[0].toLowerCase()}>{label}{badge > 0 && <span className="ml-1 rounded-full bg-red-600 px-1.5 text-xs text-white">{badge}</span>}</Link>;
  return (
    <div className="min-h-screen bg-gray-50 pb-16" data-testid="portal-shell">
      <header className="flex flex-wrap items-center justify-between gap-2 bg-primary px-4 py-3 text-primary-foreground">
        <div className="flex items-center gap-3"><img src={LOGO_URL} alt={BRAND_NAME} className="h-7 rounded bg-white p-0.5" /><div><div className="text-base font-semibold" data-testid="portal-title">{me ? me.customer : "Your orders"}</div><div className="text-xs opacity-80">Order tracking</div></div></div>
        {DEMO_MODE && !shareToken && on.length > 0 && (
          <label className="text-xs">Viewing as <select className="ml-1 rounded bg-white px-2 py-1.5 text-sm text-gray-900" value={readAs()} onChange={(e) => { try { localStorage.setItem(KEY, e.target.value); } catch { /* not kept */ } window.location.href = "/portal?as=" + encodeURIComponent(e.target.value); }} data-testid="portal-as"><option value="">Choose a customer</option>{on.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        )}
        {DEMO_MODE && !shareToken && <Link href="~/sales/portal" className="text-xs underline" data-testid="portal-exit">Back to the factory</Link>}
      </header>
      {me && me.readOnly && <div className="bg-amber-50 px-4 py-2 text-xs text-amber-900">This is a read-only link. To approve or ask a question, sign in to the portal.</div>}
      <main className="mx-auto max-w-3xl p-4">{children}</main>
      {!shareToken && <nav className="fixed inset-x-0 bottom-0 z-10 flex border-t border-gray-200 bg-white" data-testid="portal-nav">{tab("/", "Orders")}{tab("/waiting", "Waiting for you", waiting)}</nav>}
    </div>
  );
}

function Orders({ onWaiting }: { onWaiting: (n: number) => void }) {
  const [show, setShow] = useState<"open" | "shipped">("open");
  const d = useLoad<{ orders: Order[] }>(() => papi("/orders?scope=" + show), [show]);
  const list = (d.data ? d.data.orders : []).filter((o) => (show === "shipped") === (o.status === "shipped"));
  useEffect(() => { onWaiting((d.data ? d.data.orders : []).reduce((a, o) => a + o.waitingOnYou, 0)); }, [d.data]); // eslint-disable-line
  const base = shareToken ? "/s/" + shareToken + "/o/" : "/o/";
  return (
    <div data-testid="portal-orders">
      {d.err && <p className="rounded bg-red-50 p-3 text-sm text-red-800" role="alert">{d.err}</p>}
      <div className="mb-3 flex gap-2">{(["open", "shipped"] as const).map((k) => <button key={k} onClick={() => setShow(k)} className={"min-h-[44px] rounded-full border px-4 text-sm " + (show === k ? "border-primary bg-primary text-primary-foreground" : "border-gray-300 bg-white")}>{k === "open" ? "In progress" : "Shipped"}</button>)}</div>
      {d.data && list.length === 0 && <p className="rounded bg-white p-4 text-sm text-gray-600">{show === "open" ? "No orders in progress." : "Nothing shipped yet."}</p>}
      <ul className="space-y-3">
        {list.map((o) => (
          <li key={o.id}><Link href={base + o.id} className="block rounded-lg border border-gray-200 bg-white p-4 shadow-sm" data-testid="portal-order">
            <div className="flex items-start justify-between gap-2"><div><div className="font-semibold">{o.orderNo}</div><div className="text-sm text-gray-600">{o.style}{o.colour ? ", " + o.colour : ""}</div></div><div className="text-right text-sm text-gray-600">{o.quantity.toLocaleString("en-ZA")} units<br />Due {dmy(o.deliveryDate)}</div></div>
            <div className="my-3"><Bar o={o} /><div className="mt-1 text-xs text-gray-600">{o.stage}</div></div>
            <div className="flex flex-wrap items-center gap-2"><StatusPill o={o} />{o.waitingOnYou > 0 && <span className="rounded-full bg-red-600 px-3 py-1 text-sm text-white">Needs your approval</span>}</div>
          </Link></li>
        ))}
      </ul>
    </div>
  );
}

function Decide({ id, onDone, canApprove }: { id: number; onDone: () => void; canApprove: boolean }) {
  const [comment, setComment] = useState(""); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false); const [ask, setAsk] = useState(false);
  const go = async (decision: "approve" | "comment") => { setBusy(true); setErr(""); try { await papi("/approvals/" + id + "/decide", { method: "POST", body: JSON.stringify({ decision, comment }) }); onDone(); } catch (e: any) { setErr(e.message); } finally { setBusy(false); } };
  if (!canApprove) return null;
  return (
    <div className="mt-2">
      {err && <p className="mb-2 text-sm text-red-700" role="alert">{err}</p>}
      {ask && <textarea className="mb-2 w-full rounded border border-gray-300 p-2 text-base" rows={3} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="What needs to change?" aria-label="What needs to change" data-testid="portal-comment" />}
      <div className="flex gap-2">
        <button disabled={busy} onClick={() => go("approve")} className="min-h-[48px] flex-1 rounded bg-green-700 px-4 text-base font-medium text-white" data-testid="portal-approve">Approve</button>
        {ask ? <button disabled={busy || !comment.trim()} onClick={() => go("comment")} className="min-h-[48px] flex-1 rounded border border-gray-400 bg-white px-4 text-base" data-testid="portal-send-comment">Send comment</button> : <button onClick={() => setAsk(true)} className="min-h-[48px] flex-1 rounded border border-gray-400 bg-white px-4 text-base" data-testid="portal-needs-change">Needs a change</button>}
      </div>
    </div>
  );
}

function OrderPage({ id, me, onChange }: { id: string; me: Me | null; onChange: () => void }) {
  const d = useLoad<any>(() => papi("/orders/" + id), [id]);
  const [msg, setMsg] = useState(""); const [err, setErr] = useState(""); const [sent, setSent] = useState(false);
  const o = d.data;
  const back = shareToken ? "/s/" + shareToken : "/";
  const ask = async () => { setErr(""); try { await papi("/orders/" + id + "/messages", { method: "POST", body: JSON.stringify({ body: msg }) }); setMsg(""); setSent(true); d.reload(); } catch (e: any) { setErr(e.message); } };
  if (d.err) return <div><Link href={back} className="text-sm underline">Back to your orders</Link><p className="mt-3 rounded bg-red-50 p-3 text-sm text-red-800" role="alert">{d.err}</p></div>;
  if (!o) return <p className="text-sm text-gray-600">Loading</p>;
  const sizes: string[] = [...new Set<string>(o.quantities.map((q: any) => q.size))]; const colours: string[] = [...new Set<string>(o.quantities.map((q: any) => q.colour))];
  return (
    <div data-testid="portal-order-page">
      <Link href={back} className="mb-2 inline-block min-h-[44px] py-3 text-sm underline">Back to your orders</Link>
      <div className="rounded-lg border border-gray-200 bg-white p-4">
        <div className="text-lg font-semibold">{o.orderNo}</div><div className="text-sm text-gray-600">{o.style}{o.colour ? ", " + o.colour : ""}{o.customerPo ? ", your PO " + o.customerPo : ""}</div>
        <div className="my-3"><StatusPill o={o} /></div>
        <ol className="space-y-2" data-testid="portal-stages">{o.stages.map((s: any) => <li key={s.name} className="flex items-center gap-3 text-sm"><span className={"h-4 w-4 flex-none rounded-full " + (s.done ? "bg-green-600" : s.current ? "border-4 border-green-500 bg-white" : "bg-gray-200")} /><span className={s.current ? "font-semibold" : s.done ? "" : "text-gray-500"}>{s.name}</span>{s.date && <span className="ml-auto text-xs text-gray-500">{dmy(s.date)}</span>}</li>)}</ol>
        <div className="mt-3 text-sm text-gray-700">{o.quantity.toLocaleString("en-ZA")} units. Delivery date on the order: {dmy(o.deliveryDate)}.</div>
      </div>
      {o.approvals.filter((a: any) => a.status === "waiting").map((a: any) => (
        <div key={a.id} className="mt-3 rounded-lg border-2 border-red-300 bg-red-50 p-4" data-testid="portal-approval">
          <div className="font-semibold">Please approve the {a.kind}</div><div className="text-sm text-gray-700">{a.neededBy ? "Needed by " + dmy(a.neededBy) + ". " : ""}{a.effect}</div>
          <Decide id={a.id} canApprove={!!me && me.canApprove} onDone={() => { d.reload(); onChange(); }} />
        </div>
      ))}
      {o.quantities.length > 0 && (
        <div className="mt-3 overflow-x-auto rounded-lg border border-gray-200 bg-white p-3" data-testid="portal-quantities"><div className="mb-2 text-sm font-semibold">Quantities by colour and size</div>
          <table className="w-full text-sm"><thead><tr className="text-left text-xs text-gray-500"><th className="py-1 pr-3">Colour</th>{sizes.map((s) => <th key={s} className="px-2 text-right">{s}</th>)}</tr></thead>
            <tbody>{colours.map((c) => <tr key={c} className="border-t border-gray-100"><td className="py-1 pr-3">{c}</td>{sizes.map((s) => { const q = o.quantities.find((x: any) => x.colour === c && x.size === s); return <td key={s} className="px-2 text-right">{q ? q.ordered : ""}</td>; })}</tr>)}</tbody></table></div>
      )}
      {o.shipments.length > 0 && (
        <div className="mt-3 rounded-lg border border-gray-200 bg-white p-4" data-testid="portal-shipments"><div className="mb-2 text-sm font-semibold">Shipments</div>
          {o.shipments.map((s: any) => <div key={s.id} className="flex min-h-[44px] items-center justify-between border-t border-gray-100 text-sm"><span>{s.number}, {s.status === "delivered" ? "delivered" : "shipped " + dmy(s.shippedAt)}</span>{!shareToken && <a className="text-primary underline" href={"/api/portal/shipments/" + s.id + "/packing-list" + (DEMO_MODE && readAs() ? "?as=" + encodeURIComponent(readAs()) : "")} target="_blank" rel="noreferrer">Packing list</a>}</div>)}
        </div>
      )}
      <div className="mt-3 rounded-lg border border-gray-200 bg-white p-4" data-testid="portal-messages"><div className="mb-2 text-sm font-semibold">Questions about this order</div>
        {o.messages.length === 0 && <p className="text-sm text-gray-500">No messages yet.</p>}
        <ul className="space-y-2">{o.messages.map((m: any, i: number) => <li key={i} className={"rounded p-2 text-sm " + (m.from === "You" ? "bg-gray-100" : "bg-green-50")}><div className="text-xs text-gray-500">{m.from}, {dmy(m.at)}</div>{m.body}</li>)}</ul>
        {me && me.canAsk && <div className="mt-3">{err && <p className="mb-2 text-sm text-red-700" role="alert">{err}</p>}{sent && <p className="mb-2 text-sm text-green-700">Sent. The merchandiser has been told.</p>}
          <textarea className="w-full rounded border border-gray-300 p-2 text-base" rows={2} value={msg} onChange={(e) => setMsg(e.target.value)} placeholder="Ask a question" aria-label="Ask a question" data-testid="portal-msg" />
          <button disabled={!msg.trim()} onClick={ask} className="mt-2 min-h-[48px] w-full rounded bg-primary px-4 text-base font-medium text-primary-foreground disabled:opacity-50" data-testid="portal-msg-send">Send</button></div>}
      </div>
    </div>
  );
}

function Waiting({ me, onChange }: { me: Me | null; onChange: () => void }) {
  const d = useLoad<{ approvals: { id: number; orderId: number; orderNo: string; kind: string; neededBy: string; effect: string }[] }>(() => papi("/waiting"), []);
  return (
    <div data-testid="portal-waiting"><h1 className="mb-3 text-lg font-semibold">Waiting for you</h1>
      {d.err && <p className="rounded bg-red-50 p-3 text-sm text-red-800" role="alert">{d.err}</p>}
      {d.data && d.data.approvals.length === 0 && <p className="rounded bg-white p-4 text-sm text-gray-600">Nothing is waiting for you.</p>}
      <ul className="space-y-3">{(d.data ? d.data.approvals : []).map((a) => (
        <li key={a.id} className="rounded-lg border-2 border-red-300 bg-red-50 p-4" data-testid="portal-wait-row"><Link href={"/o/" + a.orderId} className="font-semibold underline">{a.orderNo}: approve the {a.kind}</Link><div className="text-sm text-gray-700">{a.neededBy ? "Needed by " + dmy(a.neededBy) + ". " : ""}{a.effect}</div>
          <Decide id={a.id} canApprove={!!me && me.canApprove} onDone={() => { d.reload(); onChange(); }} /></li>))}</ul>
    </div>
  );
}

function Pick() { return <p className="rounded bg-white p-4 text-sm text-gray-700" data-testid="portal-pick">Choose a customer at the top to see the portal as they see it. Customers appear here once they are switched on in Sales, Customer portal.</p>; }

export default function PortalModule() {
  const [me, setMe] = useState<Me | null>(null); const [err, setErr] = useState(""); const [waiting, setWaiting] = useState(0);
  const [loc] = useLocation();
  const sm = /^\/s\/([^/]+)/.exec(loc); if (sm) shareToken = sm[1]; else shareToken = "";
  const reload = () => { papi<Me>("/me").then((m) => { setMe(m); setErr(""); }).catch((e) => setErr(e.status === 401 ? "pick" : e.message)); };
  useEffect(reload, [loc.startsWith("/s/") ? loc.split("/")[2] : ""]);
  const wait = () => papi<{ approvals: any[] }>("/waiting").then((w) => setWaiting(w.approvals.length)).catch(() => undefined);
  useEffect(() => { if (me && !shareToken) wait(); }, [me]);
  return (
    <Shell me={me} waiting={waiting}>
      {err === "pick" ? <Pick /> : err ? <p className="rounded bg-red-50 p-3 text-sm text-red-800" role="alert" data-testid="portal-error">{err}</p> : (
        <Switch>
          <Route path="/waiting">{() => <Waiting me={me} onChange={wait} />}</Route>
          <Route path="/o/:id">{(p: { id: string }) => <OrderPage id={p.id} me={me} onChange={wait} />}</Route>
          <Route path="/s/:token/o/:id">{(p: { id: string }) => <OrderPage id={p.id} me={me} onChange={wait} />}</Route>
          <Route path="/s/:token">{() => <Orders onWaiting={() => undefined} />}</Route>
          <Route>{() => <Orders onWaiting={setWaiting} />}</Route>
        </Switch>
      )}
    </Shell>
  );
}
