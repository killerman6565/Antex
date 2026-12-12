import { useState } from "react";
import { PageHead, Table, Notice, Btn, Card, inputCls, useLoad, fmtDate } from "@/components/erp";
import { rootApi, send } from "@/lib/erpApi";

type Cust = { id: string; name: string; enabled: boolean; autoPublishDays: number; showStock: boolean; showInvoices: boolean; lastView: string | null; waitingApprovals: number; users: number };
type Link = { handle: string; customerId: string; orderId: number | null; expiresAt: string; revoked: boolean; expired: boolean; by: string; createdAt: string };
type Audit = { at: string; customerId: string; who: string; action: string; orderId: number | null; detail: string };

// Who can see the portal, the links shared without a sign-in, and who looked at what. The portal itself is switched on in Settings, Business rules, Customer portal.
export default function CustomerPortal() {
  const c = useLoad<Cust[]>(() => rootApi("/portal-admin/customers"), []);
  const links = useLoad<Link[]>(() => rootApi("/portal-admin/share-links"), []);
  const [pick, setPick] = useState(""); const audit = useLoad<Audit[]>(() => rootApi("/portal-admin/audit?customerId=" + encodeURIComponent(pick)), [pick]);
  const [err, setErr] = useState(""); const [made, setMade] = useState(""); const [email, setEmail] = useState(""); const [who, setWho] = useState(""); const [days, setDays] = useState("7"); const [ord, setOrd] = useState("");
  const set = async (x: Cust, patch: Partial<Cust>) => { setErr(""); try { await rootApi("/portal-admin/customers/" + x.id, send("PUT", { ...x, ...patch })); c.reload(); } catch (e: any) { setErr(e.message); } };
  const addUser = async (x: Cust) => { setErr(""); try { await rootApi("/portal-admin/customers/" + x.id + "/users", send("POST", { email, name: "" })); setEmail(""); setWho(""); c.reload(); } catch (e: any) { setErr(e.message); } };
  const makeLink = async (x: Cust) => { setErr(""); setMade(""); try { const r = await rootApi("/portal-admin/share-links", send("POST", { customerId: x.id, orderId: ord ? Number(ord) : null, days: Number(days) })); setMade(window.location.origin + "/portal/s/" + r.token); links.reload(); } catch (e: any) { setErr(e.message); } };
  return (
    <div className="p-4 md:p-6" data-testid="customer-portal">
      <PageHead title="Customer portal" sub="Each customer sees only their own orders: the status and date you publish, approvals you ask for and a conversation. They never see cost, minutes, other customers or what the factory predicts." />
      <Notice>{err}</Notice>
      <Table head={["Customer", "On", "Waiting on them", "Last looked", "People", "Show", ""]} empty="No customers yet.">
        {(c.data || []).map((x) => (
          <tr key={x.id} className="border-t border-gray-100" data-testid="portal-customer-row">
            <td className="p-2 font-medium">{x.name}</td>
            <td className="p-2"><input type="checkbox" checked={x.enabled} onChange={(e) => set(x, { enabled: e.target.checked })} aria-label={"Portal on for " + x.name} data-testid="portal-toggle" className="h-5 w-5" /></td>
            <td className="p-2">{x.waitingApprovals || ""}</td><td className="p-2 text-xs">{x.lastView ? fmtDate(x.lastView) : ""}</td><td className="p-2">{x.users}</td>
            <td className="p-2 text-xs"><label className="mr-2"><input type="checkbox" checked={x.showStock} onChange={(e) => set(x, { showStock: e.target.checked })} /> Stock</label><label><input type="checkbox" checked={x.showInvoices} onChange={(e) => set(x, { showInvoices: e.target.checked })} /> Invoices</label></td>
            <td className="p-2 text-xs">{x.enabled && <a className="text-primary underline" href={"/portal?as=" + encodeURIComponent(x.id)} target="_blank" rel="noreferrer" data-testid="portal-view-as">View as this customer</a>} <button className="ml-2 underline" onClick={() => setPick(pick === x.id ? "" : x.id)}>{pick === x.id ? "All activity" : "Their activity"}</button></td>
          </tr>
        ))}
      </Table>
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <Card title="Add a person who can sign in">
          <p className="mb-2 text-xs text-gray-600">They sign in with this email address. A person here has the portal and nothing else.</p>
          <div className="flex flex-wrap gap-2"><select className={inputCls + " !w-48"} value={who} onChange={(e) => setWho(e.target.value)} aria-label="Customer"><option value="">Customer</option>{(c.data || []).filter((x) => x.enabled).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select><input className={inputCls + " !w-56"} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="buyer@theircompany.com" aria-label="Email" /><Btn disabled={!who || !email} onClick={() => { const x = (c.data || []).find((y) => y.id === who); if (x) addUser(x); }}>Add</Btn></div>
        </Card>
        <Card title="A link without a sign-in">
          <p className="mb-2 text-xs text-gray-600">Read only, for one customer or one job, with an expiry. The link is shown once and cannot be looked up again. It needs Share links switched on in Settings, Business rules.</p>
          <div className="flex flex-wrap gap-2"><select className={inputCls + " !w-48"} value={who} onChange={(e) => setWho(e.target.value)} aria-label="Customer for the link"><option value="">Customer</option>{(c.data || []).filter((x) => x.enabled).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select><input className={inputCls + " !w-28"} value={ord} onChange={(e) => setOrd(e.target.value.replace(/\D/g, ""))} placeholder="Job id" aria-label="Job id (optional)" /><input className={inputCls + " !w-20"} value={days} onChange={(e) => setDays(e.target.value.replace(/\D/g, ""))} aria-label="Days" /><span className="self-center text-xs">days</span><Btn disabled={!who} onClick={() => { const x = (c.data || []).find((y) => y.id === who); if (x) makeLink(x); }} data-testid="portal-make-link">Make a link</Btn></div>
          {made && <div className="mt-2 break-all rounded bg-amber-50 p-2 text-xs" data-testid="portal-new-link">Copy it now, it will not be shown again: <b>{made}</b></div>}
        </Card>
      </div>
      <Card title="Links made" className="mt-4"><Table head={["Made", "Customer", "Job", "Expires", "State", ""]} empty="No links yet.">
        {(links.data || []).map((l) => <tr key={l.handle} className="border-t border-gray-100"><td className="p-2 text-xs">{fmtDate(l.createdAt)} {l.by}</td><td className="p-2 text-xs">{(c.data || []).find((x) => x.id === l.customerId)?.name || l.customerId}</td><td className="p-2 text-xs">{l.orderId || "All"}</td><td className="p-2 text-xs">{fmtDate(l.expiresAt)}</td><td className="p-2 text-xs">{l.revoked ? "Revoked" : l.expired ? "Expired" : "Live"}</td><td className="p-2">{!l.revoked && !l.expired && <button className="text-xs underline" onClick={async () => { await rootApi("/portal-admin/share-links/" + l.handle + "/revoke", send("POST", {})); links.reload(); }}>Revoke</button>}</td></tr>)}
      </Table></Card>
      <Card title={"Who looked at what" + (pick ? ": " + ((c.data || []).find((x) => x.id === pick)?.name || "") : "")} className="mt-4"><Table head={["When", "Who", "What", "Job"]} empty="No views yet.">
        {(audit.data || []).slice(0, 60).map((a, i) => <tr key={i} className="border-t border-gray-100"><td className="p-2 text-xs">{new Date(a.at).toLocaleString("en-ZA")}</td><td className="p-2 text-xs">{a.who}</td><td className="p-2 text-xs">{a.action} {a.detail}</td><td className="p-2 text-xs">{a.orderId || ""}</td></tr>)}
      </Table></Card>
    </div>
  );
}
