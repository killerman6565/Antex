import { useState } from "react";
import { useConfirm } from "@/components/confirm";
import { Btn, Field, Notice, Table, inputCls, useLoad } from "@/components/erp";
import { axApi, send } from "../shared";
import { SageModal } from "./sage";
import type { Lookups } from "../types";
import { Modal, useDebounced } from "../reports/kit";
import { useSaver } from "./common";

// People (the 43 workers who log in on the tablets), customers (453) and the checklists.
const td = "p-2";
type Person = { clock: string; name: string; dept: string; shift: string; role: string; lang: string; active: boolean; hasPin: boolean };
const LANG: Record<string, string> = { en: "English", af: "Afrikaans", zu: "Zulu", st: "Sesotho" };
const ROLES = ["operator", "supervisor", "packer", "stores", "back office"];

export function People({ lk }: { lk: Lookups }) {
  const { data, err, reload } = useLoad<Person[]>(() => axApi("/people"), []); const [q, setQ] = useState(""); const [edit, setEdit] = useState<Person | "new" | null>(null);
  const rows = (data || []).filter((p) => !q.trim() || (p.clock + " " + p.name).toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div>
      <p className="mb-3 text-sm text-gray-600">Each person signs in on a tablet by scanning their badge (print them under People), or with their clock number and a four-digit PIN. They choose their own PIN the first time. Reset a PIN if someone forgets it.</p>
      <div className="mb-3 flex flex-wrap items-end gap-3 rounded-xl border border-gray-200 bg-white shadow-sm p-3"><label className="block text-xs font-medium text-gray-500">Search<input className={inputCls + " mt-0.5 !w-56"} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Clock number or name" /></label><div className="ml-auto"><Btn type="button" onClick={() => setEdit("new")}>Add a person</Btn></div></div>
      <Notice>{err}</Notice>
      {!data && !err ? <p className="text-sm text-gray-500" role="status">Loading...</p> : (
        <Table head={["Clock no.", "Name", "Department", "Role", "Language", "Shift", "PIN", "Active", ""]} empty="No one matches.">
          {rows.map((p) => <tr key={p.clock} className={"border-t border-gray-100 " + (p.active ? "" : "text-muted-foreground")}><td className={td + " font-medium"}>{p.clock}</td><td className={td}>{p.name}</td><td className={td}>{lk.departments.find((d) => d.key === p.dept)?.name || "Any"}</td><td className={td}>{p.role}</td><td className={td}>{LANG[p.lang] || p.lang}</td><td className={td}>{p.shift}</td><td className={td}>{p.hasPin ? "Set" : "Not set yet"}</td><td className={td}>{p.active ? "Yes" : "No"}</td><td className={td}><Btn kind="plain" type="button" onClick={() => setEdit(p)} aria-label={"Edit " + p.name}>Edit</Btn></td></tr>)}
        </Table>
      )}
      {edit && <EditPerson p={edit === "new" ? null : edit} lk={lk} onClose={() => setEdit(null)} onSaved={reload} />}
    </div>
  );
}
function EditPerson({ p, lk, onClose, onSaved }: { p: Person | null; lk: Lookups; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ clock: p?.clock || "", name: p?.name || "", dept: p?.dept || "", shift: p?.shift || "Day A", role: p?.role || "operator", lang: p?.lang || "en", active: p ? p.active : true, pin: "" });
  const s = useSaver(); const [info, setInfo] = useState(""); const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.type === "checkbox" ? (e.target as HTMLInputElement).checked : e.target.value });
  const save = () => s.run(async () => {
    if (!f.name.trim()) throw new Error("A name is required.");
    if (!p) { if (!f.clock.trim()) throw new Error("A clock number is required."); await axApi("/people", send("POST", { clock: f.clock.trim(), name: f.name.trim(), dept: f.dept, shift: f.shift, role: f.role })); }
    else await axApi("/people/" + encodeURIComponent(p.clock), send("PUT", { name: f.name.trim(), dept: f.dept, shift: f.shift, role: f.role, lang: f.lang, active: f.active }));
    onSaved(); onClose();
  });
  const reset = () => s.run(async () => { await axApi("/people/" + encodeURIComponent(p!.clock), send("PUT", { resetPin: true })); setInfo("The PIN is cleared. They choose a new one the next time they log in."); onSaved(); });
  const setPin = () => s.run(async () => { if (!/^\d{4}$/.test(f.pin)) throw new Error("A PIN is exactly four digits."); await axApi("/people/" + encodeURIComponent(p!.clock) + "/pin", send("POST", { pin: f.pin })); setF({ ...f, pin: "" }); setInfo("The PIN is saved."); onSaved(); });
  return (
    <Modal title={p ? "Edit " + p.name : "Add a person"} onClose={onClose}>
      <Notice>{s.err}</Notice><Notice kind="ok">{info}</Notice>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Clock number"><input className={inputCls} value={f.clock} disabled={!!p} onChange={set("clock")} /></Field>
        <Field label="Name"><input className={inputCls} value={f.name} onChange={set("name")} /></Field>
        <Field label="Department"><select className={inputCls} value={f.dept} onChange={set("dept")}><option value="">Any department</option>{lk.departments.map((d) => <option key={d.key} value={d.key}>{d.name}</option>)}</select></Field>
        <Field label="Role"><input className={inputCls} list="roles" value={f.role} onChange={set("role")} /><datalist id="roles">{ROLES.map((r) => <option key={r} value={r} />)}</datalist></Field>
        {p && <Field label="Language on the tablet"><select className={inputCls} value={f.lang} onChange={set("lang")}>{Object.entries(LANG).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>}
        <Field label="Shift"><input className={inputCls} value={f.shift} onChange={set("shift")} /></Field>
        {p && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.active} onChange={set("active")} />Active</label>}
      </div>
      {p && <div className="mt-4 rounded border border-gray-200 bg-gray-50 p-3"><div className="mb-2 text-sm font-medium">PIN: {p.hasPin ? "set" : "not set yet"}</div><div className="flex flex-wrap items-end gap-2"><Field label="New four-digit PIN" className="w-40"><input className={inputCls} inputMode="numeric" maxLength={4} autoComplete="off" value={f.pin} onChange={set("pin")} /></Field><Btn kind="plain" type="button" disabled={s.busy} onClick={setPin}>Set PIN</Btn><Btn kind="plain" type="button" disabled={s.busy || !p.hasPin} onClick={reset}>Reset PIN</Btn></div></div>}
      <div className="mt-4 flex justify-end gap-2"><Btn kind="plain" type="button" onClick={onClose}>Cancel</Btn><Btn type="button" disabled={s.busy} onClick={save}>{s.busy ? "Saving..." : "Save"}</Btn></div>
    </Modal>
  );
}

// ---------------------------------------------------------------- customers
type Cust = { id: number; name: string; active: boolean; sageCode?: string; overPct?: number | null };
export function Customers() {
  const [q, setQ] = useState(""); const dq = useDebounced(q); const [edit, setEdit] = useState<Cust | "new" | null>(null); const [sage, setSage] = useState(false);
  const { data, err, reload } = useLoad<Cust[]>(() => axApi("/customers?limit=500&q=" + encodeURIComponent(dq.trim())), [dq]);
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-end gap-3 rounded-xl border border-gray-200 bg-white shadow-sm p-3"><label className="block text-xs font-medium text-gray-500">Search<input className={inputCls + " mt-0.5 !w-64"} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Customer name" /></label><div className="ml-auto flex gap-2"><Btn kind="plain" type="button" onClick={() => setSage(true)}>Match Sage codes</Btn><Btn type="button" onClick={() => setEdit("new")}>Add a customer</Btn></div></div>
      <Notice>{err}</Notice>
      {!data && !err ? <p className="text-sm text-gray-500" role="status">Loading...</p> : (
        <>
          <Table head={["Customer", "Sage code", "Most over an order", ""]} empty="No customer matches.">{(data || []).map((c) => <tr key={c.id} className="border-t border-gray-100"><td className={td}>{c.name}</td><td className={td + " font-mono text-xs"}>{c.sageCode || <span className="font-sans text-gray-400">none</span>}</td><td className={td}>{c.overPct === null || c.overPct === undefined ? "" : c.overPct + "%"}</td><td className={td + " text-right"}><Btn kind="plain" type="button" onClick={() => setEdit(c)} aria-label={"Edit " + c.name}>Edit</Btn></td></tr>)}</Table>
          <p className="mt-2 text-xs text-gray-500">{(data || []).length} shown{(data || []).length >= 500 ? " (the first 500; search to narrow)" : ""}. Only active customers are listed.</p>
        </>
      )}
      {edit && <EditCustomer c={edit === "new" ? null : edit} onClose={() => setEdit(null)} onSaved={reload} />}
      {sage && <SageModal kind="customers" onClose={() => setSage(false)} onDone={reload} />}
    </div>
  );
}
function EditCustomer({ c, onClose, onSaved }: { c: Cust | null; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(c?.name || ""); const [sageCode, setSageCode] = useState(c?.sageCode || ""); const [overPct, setOverPct] = useState(c?.overPct === null || c?.overPct === undefined ? "" : String(c.overPct)); const s = useSaver(); const { ask: sure, dialog } = useConfirm();
  const save = (active?: boolean) => s.run(async () => { if (!name.trim()) throw new Error("A name is required."); if (c) await axApi("/customers/" + c.id, send("PUT", { name: name.trim(), sageCode: sageCode.trim(), overPct: overPct.trim() === "" ? null : Number(overPct), ...(active === undefined ? {} : { active }) })); else await axApi("/customers", send("POST", { name: name.trim() })); onSaved(); onClose(); });
  return (
    <Modal title={c ? "Edit customer" : "Add a customer"} onClose={onClose}>
      {dialog}
      <Notice>{s.err}</Notice><Field label="Name"><input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} /></Field>
      {c && <Field label="Sage code (optional)"><input className={inputCls} value={sageCode} onChange={(e) => setSageCode(e.target.value)} maxLength={40} /></Field>}
      {c && <Field label="Most they take over an order, % (empty if they have no rule)"><input className={inputCls} type="number" min="0" max="100" step="any" inputMode="decimal" value={overPct} onChange={(e) => setOverPct(e.target.value)} /></Field>}
      <div className="mt-4 flex flex-wrap justify-end gap-2">{c && <Btn kind="danger" type="button" disabled={s.busy} onClick={async () => { if (await sure({ title: "Hide " + c.name + "?", body: "They come off the customer lists. Their orders stay as they are.", confirm: "Hide " + c.name, cancel: "Keep " + c.name, danger: true })) save(false); }}>Hide this customer</Btn>}<Btn kind="plain" type="button" onClick={onClose}>Cancel</Btn><Btn type="button" disabled={s.busy} onClick={() => save()}>{s.busy ? "Saving..." : "Save"}</Btn></div>
    </Modal>
  );
}

// ---------------------------------------------------------------- checklists
type Check = { code: string; text: string; dept: string; scope: string; trigger: string; times: string[]; parameters: string[] };
const TRIGGER: Record<string, string> = { setup: "At set-up", end: "At the end of the job", timed: "At set times", manual: "Whenever the operator chooses" };
export function Checklists({ lk }: { lk: Lookups }) {
  const { data, err, reload } = useLoad<Check[]>(() => axApi("/checklists"), []); const [edit, setEdit] = useState<Check | null>(null);
  return (
    <div>
      <p className="mb-3 text-sm text-gray-600">The checklists operators fill in on the tablet. A job checklist belongs to one job; a machine checklist is repeated at the set times.</p>
      <Notice>{err}</Notice>
      {!data && !err ? <p className="text-sm text-gray-500" role="status">Loading...</p> : (
        <Table head={["Checklist", "Department", "For", "When", "Times", "Items", ""]} empty="No checklists.">
          {(data || []).map((c) => <tr key={c.code} className="border-t border-gray-100 align-top"><td className={td}><div className="font-medium">{c.code}</div><div className="text-xs text-gray-500">{c.text}</div></td><td className={td}>{lk.departments.find((d) => d.key === c.dept)?.name || "Any"}</td><td className={td}>{c.scope === "machine" ? "Machine" : "Job"}</td><td className={td}>{TRIGGER[c.trigger] || c.trigger}</td><td className={td}>{(c.times || []).join(", ")}</td><td className={td + " text-xs"}>{(c.parameters || []).join("; ")}</td><td className={td}><Btn kind="plain" type="button" onClick={() => setEdit(c)}>Edit</Btn></td></tr>)}
        </Table>
      )}
      {edit && <EditCheck c={edit} lk={lk} onClose={() => setEdit(null)} onSaved={reload} />}
    </div>
  );
}
function EditCheck({ c, lk, onClose, onSaved }: { c: Check; lk: Lookups; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ text: c.text, dept: c.dept, scope: c.scope, trigger: c.trigger, times: (c.times || []).join(", "), parameters: (c.parameters || []).join("\n") }); const s = useSaver();
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  const save = () => s.run(async () => {
    const times = f.times.split(/[,\s]+/).filter(Boolean); if (times.some((t) => !/^\d{1,2}:\d{2}$/.test(t))) throw new Error("Times look like 09:00, separated by commas.");
    if (f.trigger === "timed" && !times.length) throw new Error("A timed checklist needs at least one time.");
    await axApi("/checklists/" + encodeURIComponent(c.code), send("PUT", { text: f.text.trim(), dept: f.dept, scope: f.scope, trigger: f.trigger, times, parameters: f.parameters.split("\n").map((x) => x.trim()).filter(Boolean) })); onSaved(); onClose();
  });
  return (
    <Modal title={"Edit " + c.code} onClose={onClose} wide>
      <Notice>{s.err}</Notice>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Description" className="sm:col-span-2"><input className={inputCls} value={f.text} onChange={set("text")} /></Field>
        <Field label="Department"><select className={inputCls} value={f.dept} onChange={set("dept")}><option value="">Any department</option>{lk.departments.map((d) => <option key={d.key} value={d.key}>{d.name}</option>)}</select></Field>
        <Field label="For"><select className={inputCls} value={f.scope} onChange={set("scope")}><option value="job">A job</option><option value="machine">A machine</option></select></Field>
        <Field label="When"><select className={inputCls} value={f.trigger} onChange={set("trigger")}>{Object.entries(TRIGGER).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label="Times (for set times)"><input className={inputCls} value={f.times} onChange={set("times")} placeholder="09:00, 12:00" /></Field>
        <Field label="Items to check, one on each line" className="sm:col-span-2"><textarea className={inputCls} rows={5} value={f.parameters} onChange={set("parameters")} /></Field>
      </div>
      <div className="mt-4 flex justify-end gap-2"><Btn kind="plain" type="button" onClick={onClose}>Cancel</Btn><Btn type="button" disabled={s.busy} onClick={save}>{s.busy ? "Saving..." : "Save"}</Btn></div>
    </Modal>
  );
}
