import { useState } from "react";
import { Btn, Card, Field, Notice, Table, inputCls, useLoad } from "@/components/erp";
import { rootApi, send } from "@/lib/erpApi";
import { DEMO_MODE } from "@/lib/demo";
import { axApi } from "../shared";
import type { Lookups } from "../types";

// Who can sign in, what each person may do, and for planners and supervisors which departments. The account lives with the sign-in service (Clerk); the role and
// departments are ours (api lib/permissionMap.ts says what each role may do).
const ROLES: [string, string, string][] = [
  ["management", "Management", "Everything, including settings and money"],
  ["planner", "Planner", "Orders and the planning board"],
  ["supervisor", "Supervisor", "Planning, the floor, packing and stores"],
  ["back_office", "Back office", "Orders, planning and stores"],
  ["stores", "Stores", "Raw materials, packing and despatch. No prices"],
  ["warehouse", "Despatch", "Packing and despatch. No prices"],
  ["packer", "Packing station", "Packing and labels. No prices"],
  ["operator", "Tablet at a machine", "The shop floor tablet. No prices"],
  ["viewer", "Look only", "Sees everything except money, changes nothing"],
];
const SCOPED = ["planner", "supervisor"];

type Person = { id: string; username: string | null; role: "admin" | "standard" };
type Given = { clerkUserId: string; roles: string[]; stationId: string };

export default function Logins({ lk }: { lk: Lookups }) {
  if (DEMO_MODE) return <Notice kind="ok">Sign-in is switched off in this demo, so everyone is an administrator. People and roles are set here once sign-in is switched on (docs/GO_LIVE.md).</Notice>;
  return <Accounts lk={lk} />;
}

function Accounts({ lk }: { lk: Lookups }) {
  const users = useLoad<{ users: Person[]; total: number }>(() => rootApi("/admin/users?limit=100"), []);
  const roles = useLoad<{ users: Given[] }>(() => rootApi("/admin/user-roles"), []);
  const scopes = useLoad<{ userId: string; depts: string[] }[]>(() => axApi("/admin/scopes"), []);
  const [bad, setBad] = useState(""); const [name, setName] = useState(""); const [busy, setBusy] = useState(false);
  const [password, setPassword] = useState<{ who: string; password: string } | null>(null);
  const run = async (f: () => Promise<unknown>) => { setBad(""); setBusy(true); try { await f(); } catch (e: any) { setBad(e.message || "That was not saved."); } finally { setBusy(false); } };
  const add = () => run(async () => {
    const r: any = await rootApi("/admin/users", send("POST", { username: name.trim(), generatePassword: true }));
    setPassword({ who: name.trim(), password: r.generatedPassword }); setName(""); users.reload();
  });
  const reset = (p: Person) => run(async () => {
    if (!window.confirm("Give " + (p.username || "this person") + " a new password? They are signed out everywhere.")) return;
    const r: any = await rootApi("/admin/users/" + encodeURIComponent(p.id) + "/password", send("POST", { generatePassword: true }));
    setPassword({ who: p.username || "", password: r.generatedPassword });
  });
  const setRole = (id: string, role: string) => run(async () => {
    await rootApi("/admin/users/" + encodeURIComponent(id) + "/roles", send("PUT", { roles: role ? [role] : [] })); roles.reload();
  });
  const setDepts = (id: string, depts: string[]) => run(async () => { await axApi("/admin/scopes/" + encodeURIComponent(id), send("PUT", { depts })); scopes.reload(); });
  const err = users.err || roles.err || scopes.err;
  return (
    <div className="space-y-4">
      <Card title="Add a sign-in">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Username (letters, numbers, dash or underscore)"><input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" /></Field>
          <Btn disabled={busy || !/^[a-zA-Z0-9_-]{3,}$/.test(name.trim())} onClick={add}>Add, with a new password</Btn>
        </div>
        {password && <Notice kind="ok">Password for {password.who}: <code className="select-all font-mono">{password.password}</code>. Write it down now; it is not shown again.</Notice>}
      </Card>
      {bad && <Notice>{bad}</Notice>}{err && <Notice>{err}</Notice>}
      <Card title="People who can sign in">
        <Table head={["Username", "What they may do", "Departments", ""]} empty="Nobody yet.">
          {(users.data?.users || []).map((p) => {
            const has = roles.data?.users.find((u) => u.clerkUserId === p.id)?.roles || [];
            const mine = scopes.data?.find((s) => s.userId === p.id)?.depts || [];
            return (
              <tr key={p.id} className="border-t border-gray-100 align-top">
                <td className="p-2 font-medium">{p.username || p.id}</td>
                <td className="p-2">
                  {p.role === "admin" ? "Administrator (everything)" : (
                    <>
                      <select aria-label={"Role for " + (p.username || p.id)} className={inputCls} value={has.length === 1 ? has[0] : has.length ? "many" : ""} disabled={busy} onChange={(e) => setRole(p.id, e.target.value)}>
                        <option value="">No access yet</option>
                        {has.length > 1 && <option value="many">Several roles</option>}
                        {ROLES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                      </select>
                      <p className="mt-1 text-xs text-gray-600">{ROLES.find((r) => has.length === 1 && r[0] === has[0])?.[2]}</p>
                    </>
                  )}
                </td>
                <td className="p-2">
                  {p.role !== "admin" && has.some((r) => SCOPED.includes(r)) ? (
                    <div className="flex flex-wrap gap-3">
                      {lk.departments.map((d) => <label key={d.key} className="inline-flex min-h-8 items-center gap-1 text-sm"><input type="checkbox" checked={mine.includes(d.key)} disabled={busy} onChange={(e) => setDepts(p.id, e.target.checked ? [...mine, d.key] : mine.filter((x) => x !== d.key))} />{d.name}</label>)}
                      {!mine.length && <span className="text-xs text-gray-600">None ticked: all departments</span>}
                    </div>
                  ) : <span className="text-xs text-gray-500">All</span>}
                </td>
                <td className="p-2 text-right"><Btn kind="plain" disabled={busy} onClick={() => reset(p)}>New password</Btn></td>
              </tr>
            );
          })}
        </Table>
      </Card>
    </div>
  );
}
