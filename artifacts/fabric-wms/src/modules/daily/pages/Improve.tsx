import { useState } from "react";
import { Link } from "wouter";
import { PageHead, Notice, Btn, Table, Badge, inputCls, useLoad } from "@/components/erp";
import { rootApi, send } from "@/lib/erpApi";

// The one improvement register: every action, A3, project and idea, with an owner, a due date, a measure and a saving. An A3 started from the data shows whether the number has moved.
const KIND: Record<string, string> = { action: "Action", a3: "A3", project: "Project", idea: "Idea" };
export default function Improve() {
  const [kind, setKind] = useState(""); const [status, setStatus] = useState("open");
  const d = useLoad<any>(() => rootApi("/improve/register?status=" + status + (kind ? "&kind=" + kind : "")), [kind, status]);
  const [f, setF] = useState({ kind: "action", title: "", owner: "", due: "", savingRand: "" }); const [err, setErr] = useState("");
  const add = async () => { setErr(""); try { await rootApi("/improve/register", send("POST", { ...f, savingRand: f.savingRand ? Number(f.savingRand) : null, by: "" })); setF({ ...f, title: "", owner: "", due: "", savingRand: "" }); d.reload(); } catch (e: any) { setErr(e.message); } };
  const set = async (x: any, patch: any) => { setErr(""); try { await rootApi("/improve/register/" + x.id, send("PUT", { ...x, ...patch, by: "" })); d.reload(); } catch (e: any) { setErr(e.message); } };
  const items = d.data ? d.data.items : [];
  return (
    <div className="p-4 md:p-6" data-testid="register">
      <PageHead title="Improvement register" sub={d.data ? d.data.total + " items, " + d.data.overdue + " late. Savings claimed: R " + Math.round(d.data.savingRand).toLocaleString("en-ZA") : ""} />
      {(d.err || err) && <Notice>{d.err || err}</Notice>}
      <div className="mb-3 flex flex-wrap gap-2 text-sm"><select className={inputCls + " !w-40"} value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Kind"><option value="">All kinds</option>{Object.entries(KIND).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select><select className={inputCls + " !w-36"} value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Show"><option value="open">Open</option><option value="all">All</option></select></div>
      <div className="mb-4 grid gap-2 rounded border border-gray-200 bg-white p-3 md:grid-cols-6"><select className={inputCls} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })} aria-label="New kind"><option value="action">Action</option><option value="project">Project</option></select><input className={inputCls + " md:col-span-2"} placeholder="What" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} aria-label="New title" /><input className={inputCls} placeholder="Owner" value={f.owner} onChange={(e) => setF({ ...f, owner: e.target.value })} /><input className={inputCls} type="date" value={f.due} onChange={(e) => setF({ ...f, due: e.target.value })} /><Btn disabled={!f.title} onClick={add} data-testid="register-add">Add</Btn></div>
      <Table head={["What", "Kind", "Owner", "Due", "Level", "Measure", "Saving", ""]} empty="Nothing in the register.">
        {items.map((x: any) => (
          <tr key={x.id} className={"border-t border-gray-100 " + (x.overdue ? "bg-red-50" : "")} data-testid="register-row">
            <td className="p-2">{x.title}{x.source !== "manual" && <span className="ml-1 text-[11px] text-gray-500">from {x.source.replace("_", " ")}</span>}{x.a3Id && <Link href={"~/robot/a3/" + x.a3Id} className="ml-2 text-xs text-primary underline">Open the A3</Link>}</td>
            <td className="p-2 text-xs">{KIND[x.kind]}</td><td className="p-2 text-xs">{x.owner || "Not assigned"}</td><td className={"p-2 text-xs " + (x.overdue ? "font-medium text-red-700" : "")}>{x.due}</td><td className="p-2 text-xs">{x.level}</td>
            <td className="p-2 text-xs">{x.metric ? <>{x.metric}: {x.baseline} to {x.current ?? "?"}{x.moved !== null && x.moved !== undefined ? <span className={x.moved === 0 ? "" : "font-medium"}> ({x.moved > 0 ? "+" : ""}{x.moved})</span> : null}{x.target !== null ? ", target " + x.target : ""}</> : ""}</td>
            <td className="p-2 text-xs tabular-nums">{x.savingRand ? "R " + Math.round(x.savingRand).toLocaleString("en-ZA") : ""}</td>
            <td className="p-2 whitespace-nowrap">{!["done", "dropped", "adopted"].includes(x.status) ? <><Btn kind="plain" onClick={() => set(x, { status: "done" })} data-testid="register-done">Done</Btn>{x.level < 3 && <Btn kind="plain" className="ml-1" onClick={() => rootApi("/improve/escalate", send("POST", { key: "imp:" + x.id })).then(d.reload)}>Raise a level</Btn>}</> : <Badge value="closed" />}</td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
