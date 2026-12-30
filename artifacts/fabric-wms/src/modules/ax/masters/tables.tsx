import { useState } from "react";
import { Btn, Field, Notice, Table, inputCls, useLoad } from "@/components/erp";
import { axApi, send } from "../shared";
import { asLabelSize, printMachineLabels } from "../labels";
import type { Lookups, Machine, RouteStep } from "../types";
import { Modal } from "../reports/kit";
import { Est, useSaver } from "./common";

// Machines, departments, routes, packaging and reasons: the small tables back office keeps once so every department uses the same truth.
const td = "p-2"; const tdn = "p-2 text-right tabular-nums";
type Props = { lk: Lookups; reloadLk: () => void };
const num = (s: string) => (s.trim() === "" ? NaN : Number(s.replace(",", ".")));

// ---------------------------------------------------------------- machines
// est comes from the server (the head count has not been confirmed); the older "est." in the name or note still counts.
const headsEst = (m: Machine) => (m as Machine & { est?: boolean }).est === true || /est\./i.test(m.name) || /estimate/i.test(m.notes || "");
export function Machines({ lk, reloadLk }: Props) {
  const { data, err, reload } = useLoad<Machine[]>(() => axApi("/machines"), []);
  const [q, setQ] = useState(""); const [dept, setDept] = useState(""); const [edit, setEdit] = useState<Machine | "new" | null>(null); const [printErr, setPrintErr] = useState("");
  const rows = (data || []).filter((m) => (!dept || m.dept === dept) && (!q.trim() || (m.code + " " + m.name).toLowerCase().includes(q.trim().toLowerCase())));
  const done = () => { reload(); reloadLk(); };
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-end gap-3 rounded-xl border border-gray-200 bg-white shadow-sm p-3">
        <label className="block text-xs font-medium text-gray-500">Search<input className={inputCls + " mt-0.5 !w-56"} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Code or name" /></label>
        <label className="block text-xs font-medium text-gray-500">Department<select className={inputCls + " mt-0.5 !w-40"} value={dept} onChange={(e) => setDept(e.target.value)}><option value="">All</option>{lk.departments.map((d) => <option key={d.key} value={d.key}>{d.name}</option>)}</select></label>
        <div className="ml-auto flex gap-2"><Btn kind="plain" type="button" disabled={!rows.some((m) => m.active && m.kind === "production")} onClick={() => setPrintErr(printMachineLabels(rows.filter((m) => m.active && m.kind === "production"), asLabelSize(lk.settings.labelSize)) ? "" : "The labels did not print (a pop-up was blocked or the sticker size was not confirmed).")}>Print machine labels</Btn><Btn type="button" onClick={() => setEdit("new")}>Add a machine</Btn></div>
      </div>
      <Notice>{err || printErr}</Notice>
      {!data && !err ? <p className="text-sm text-gray-500" role="status">Loading...</p> : (
        <><p className="mb-2 text-sm text-gray-600" role="status">{(data || []).filter((m) => m.inRate && m.active).length} machines count in the minute rate.</p>
        <Table head={["Machine", "Department", "Kind", "Heads", "In the rate", "Status", "Active", ""]} empty="No machine matches.">
          {rows.map((m) => (
            <tr key={m.code} className={"border-t border-gray-100 " + (m.active ? "" : "text-muted-foreground")}>
              <td className={td}><div className="font-medium">{m.code}</div><div className="text-xs text-gray-500">{m.name}</div></td><td className={td}>{lk.departments.find((d) => d.key === m.dept)?.name || m.dept}</td><td className={td}>{m.kind}</td>
              <td className={tdn}>{m.heads}{headsEst(m) && <Est />}</td><td className={td}>{m.inRate ? "Yes" : "No"}</td>
              <td className={td}>{m.status === "down" ? <span className="text-xs font-medium text-red-700"><span className="mr-1 inline-block h-2 w-2 rounded-full bg-red-600" />Down{m.notes ? ": " + m.notes : ""}</span> : "OK"}</td><td className={td}>{m.active ? "Yes" : "No"}</td>
              <td className={td}><Btn kind="plain" type="button" onClick={() => setEdit(m)} aria-label={"Edit " + m.code}>Edit</Btn></td>
            </tr>
          ))}
        </Table></>
      )}
      {edit && <EditMachine m={edit === "new" ? null : edit} lk={lk} groups={[...new Set((data || []).map((x) => x.grp).filter(Boolean))]} onClose={() => setEdit(null)} onSaved={done} />}
    </div>
  );
}
function EditMachine({ m, lk, groups, onClose, onSaved }: { m: Machine | null; lk: Lookups; groups: string[]; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ code: m?.code || "", name: m?.name || "", dept: m?.dept || lk.departments[0]?.key || "", grp: m?.grp || "", kind: m?.kind || "production", heads: String(m?.heads || 1), status: m?.status || "ok", active: m ? m.active : true, inRate: !!m?.inRate, notes: m?.status === "down" || !m ? m?.notes || "" : m.notes || "" });
  const s = useSaver(); const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.type === "checkbox" ? (e.target as HTMLInputElement).checked : e.target.value });
  const heads = Math.floor(num(f.heads));
  const body = () => { if (!(heads >= 1)) throw new Error("Heads must be a whole number, one or more."); if (!f.name.trim()) throw new Error("A name is required."); if (f.status === "down" && !f.notes.trim()) throw new Error("Say why the machine is down."); };
  const save = () => s.run(async () => {
    body();
    if (!m) { if (!f.code.trim()) throw new Error("A code is required."); await axApi("/machines", send("POST", { code: f.code.trim(), name: f.name.trim(), dept: f.dept, grp: f.grp.trim(), kind: f.kind, heads, notes: f.notes.trim(), inRate: f.inRate })); }
    else await axApi("/machines/" + encodeURIComponent(m.code), send("PUT", { name: f.name.trim(), dept: f.dept, grp: f.grp.trim(), kind: f.kind, heads, status: f.status, active: f.active, inRate: f.inRate, notes: f.notes.trim(), ...(m && heads !== m.heads ? { est: false } : {}) }));
    onSaved(); onClose();
  });
  // Confirming heads drops the "est." from the name and the note, so the machine stops being marked as an estimate.
  const confirm = () => s.run(async () => { body(); const clean = f.name.replace(/\s*\(\s*\d+\s*heads?,?\s*est\.?\s*\)/i, " (" + heads + " heads)").replace(/,?\s*est\.?/i, ""); await axApi("/machines/" + encodeURIComponent(m!.code), send("PUT", { name: clean, heads, est: false, notes: /estimate/i.test(f.notes) ? "" : f.notes })); onSaved(); onClose(); });
  return (
    <Modal title={m ? "Edit " + m.code : "Add a machine"} onClose={onClose}>
      <Notice>{s.err}</Notice>
      <div className="grid gap-3 sm:grid-cols-2">
        {!m && <Field label="Code"><input className={inputCls} value={f.code} onChange={set("code")} /></Field>}
        <Field label="Name" className={m ? "sm:col-span-2" : ""}><input className={inputCls} value={f.name} onChange={set("name")} /></Field>
        <Field label="Department"><select className={inputCls} value={f.dept} onChange={set("dept")}>{lk.departments.map((d) => <option key={d.key} value={d.key}>{d.name}</option>)}</select></Field>
        <Field label="Machine group (the route step uses it)"><input className={inputCls} list="machine-groups" value={f.grp} onChange={set("grp")} /><datalist id="machine-groups">{groups.map((g) => <option key={g} value={g} />)}</datalist></Field>
        <Field label="Kind"><select className={inputCls} value={f.kind} onChange={set("kind")}><option value="production">Production</option><option value="prep">Preparation</option><option value="packing">Packing</option></select></Field>
        <Field label={"Heads" + (m && headsEst(m) ? " (estimate)" : "")}><input className={inputCls} inputMode="numeric" value={f.heads} onChange={set("heads")} /></Field>
        {m && <Field label="Status"><select className={inputCls} value={f.status} onChange={set("status")}><option value="ok">OK</option><option value="down">Down</option></select></Field>}
        {m && <label className="flex items-center gap-2 self-end pb-2 text-sm"><input type="checkbox" checked={f.active} onChange={set("active")} />Active (shows on the plan and the tablets)</label>}
        <label className="flex items-center gap-2 self-end pb-2 text-sm sm:col-span-2"><input type="checkbox" checked={f.inRate} onChange={set("inRate")} />Counts in the minute rate (the yearly running cost covers this machine)</label>
        <Field label={f.status === "down" ? "Why it is down" : "Note"} className="sm:col-span-2"><input className={inputCls} value={f.notes} onChange={set("notes")} /></Field>
      </div>
      <div className="mt-4 flex flex-wrap justify-end gap-2">{m && headsEst(m) && <Btn kind="plain" type="button" disabled={s.busy} onClick={confirm}>Heads are right: confirm</Btn>}<Btn kind="plain" type="button" onClick={onClose}>Cancel</Btn><Btn type="button" disabled={s.busy} onClick={save}>{s.busy ? "Saving..." : "Save"}</Btn></div>
    </Modal>
  );
}

// ---------------------------------------------------------------- departments (one row each, saved with its own button)
export function Departments({ lk, reloadLk }: Props) {
  return (
    <div>
      <p className="mb-3 text-sm text-gray-600">The working time used when a department has no shift times set under Working time. Speeds below are the fallback when a product has none. Uptime and other targets are on the Targets tab.</p>
      <Table head={["Department", "Working minutes a day", "Work days a week", "Day starts", "Changeover (min)", "Default speed (m/min per head)", ""]}>
        {lk.departments.map((d) => <DeptRow key={d.key + JSON.stringify(d)} d={d} onSaved={reloadLk} />)}
      </Table>
    </div>
  );
}
function DeptRow({ d, onSaved }: { d: Lookups["departments"][number]; onSaved: () => void }) {
  const [f, setF] = useState({ minutesPerDay: String(d.minutesPerDay), workDays: String(d.workDays), dayStart: d.dayStart, changeoverMin: String(d.changeoverMin), defaultRate: String(d.defaultRate) });
  const s = useSaver(); const [ok, setOk] = useState(false); const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement>) => { setOk(false); setF({ ...f, [k]: e.target.value }); };
  const save = () => s.run(async () => {
    const b = { minutesPerDay: num(f.minutesPerDay), workDays: num(f.workDays), changeoverMin: num(f.changeoverMin), defaultRate: num(f.defaultRate) };
    if (!(b.minutesPerDay >= 60 && b.minutesPerDay <= 1440)) throw new Error("Working minutes a day must be between 60 and 1440.");
    if (!(b.workDays >= 1 && b.workDays <= 7)) throw new Error("Work days must be 1 to 7."); if (!(b.changeoverMin >= 0) || !(b.defaultRate > 0)) throw new Error("Check changeover and speed.");
    if (!/^\d{1,2}:\d{2}$/.test(f.dayStart)) throw new Error("Day start looks like 07:00.");
    await axApi("/departments/" + d.key, send("PUT", { ...b, dayStart: f.dayStart })); setOk(true); onSaved();
  });
  const i = (k: keyof typeof f, w = "w-20") => <input aria-label={d.name + " " + k} className={inputCls + " " + w} value={f[k]} onChange={set(k)} />;
  return (
    <tr className="border-t border-gray-100 align-top"><td className={td + " font-medium"}>{d.name}{s.err && <div className="text-xs font-normal text-red-700" role="alert">{s.err}</div>}</td><td className={td}>{i("minutesPerDay")}</td><td className={td}>{i("workDays")}</td><td className={td}>{i("dayStart")}</td><td className={td}>{i("changeoverMin")}</td><td className={td}>{i("defaultRate")}<Est title="The department default speed is an estimate until measured runs replace it." /></td>
      <td className={td}><Btn kind="plain" type="button" disabled={s.busy} onClick={save}>{s.busy ? "Saving..." : ok ? "Saved" : "Save"}</Btn></td></tr>
  );
}

// ---------------------------------------------------------------- routes
export function Routes({ lk, reloadLk }: Props) {
  const [edit, setEdit] = useState<Lookups["routes"][number] | null>(null);
  return (
    <div>
      <p className="mb-3 text-sm text-gray-600">The steps a product goes through. Each route has exactly one machine step (kind "main"); the machine group on that step decides which machines can take the job.</p>
      <Table head={["Route", "Steps", ""]}>
        {lk.routes.map((r) => <tr key={r.key} className="border-t border-gray-100 align-top"><td className={td + " font-medium"}>{r.name}<div className="text-xs font-normal text-gray-500">{r.key}</div></td><td className={td + " text-xs"}>{r.steps.map((s) => s.name + (s.kind === "main" ? " (machine)" : "") + (s.optional ? " (optional)" : "")).join("  >  ")}</td><td className={td}><Btn kind="plain" type="button" onClick={() => setEdit(r)}>Edit</Btn></td></tr>)}
      </Table>
      {edit && <EditRoute r={edit} onClose={() => setEdit(null)} onSaved={reloadLk} />}
    </div>
  );
}
function EditRoute({ r, onClose, onSaved }: { r: Lookups["routes"][number]; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(r.name); const [steps, setSteps] = useState<RouteStep[]>(r.steps.map((x) => ({ ...x }))); const s = useSaver();
  const upd = (i: number, p: Partial<RouteStep>) => setSteps(steps.map((x, k) => (k === i ? { ...x, ...p } : x)));
  const move = (i: number, d: number) => { const a = [...steps]; const j = i + d; if (j < 0 || j >= a.length) return; [a[i], a[j]] = [a[j], a[i]]; setSteps(a); };
  const save = () => s.run(async () => {
    if (steps.some((x) => !x.name.trim() || !x.key.trim())) throw new Error("Every step needs a key and a name."); if (steps.filter((x) => x.kind === "main").length !== 1) throw new Error("A route has exactly one main (machine) step.");
    await axApi("/routes/" + r.key, send("PUT", { name: name.trim(), steps })); onSaved(); onClose();
  });
  return (
    <Modal title={"Edit route " + r.key} onClose={onClose} wide>
      <Notice>{s.err}</Notice>
      <Field label="Route name" className="mb-3 max-w-sm"><input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <div className="space-y-2">
        {steps.map((x, i) => (
          <div key={i} className="grid items-end gap-2 rounded border border-gray-200 p-2 sm:grid-cols-[1fr_1fr_1fr_1fr_auto]">
            <Field label="Key"><input className={inputCls} value={x.key} onChange={(e) => upd(i, { key: e.target.value })} /></Field>
            <Field label="Name"><input className={inputCls} value={x.name} onChange={(e) => upd(i, { name: e.target.value })} /></Field>
            <Field label="Machine group"><input className={inputCls} value={x.group} onChange={(e) => upd(i, { group: e.target.value })} /></Field>
            <Field label="Kind"><select className={inputCls} value={x.kind} onChange={(e) => upd(i, { kind: e.target.value as RouteStep["kind"] })}><option value="prep">Preparation</option><option value="main">Main (machine)</option><option value="post">After the machine</option><option value="pack">Packing</option></select></Field>
            <div className="flex items-center gap-1 pb-1"><label className="mr-1 flex items-center gap-1 text-xs"><input type="checkbox" checked={!!x.optional} onChange={(e) => upd(i, { optional: e.target.checked })} />Optional</label><Btn kind="plain" type="button" aria-label="Move up" onClick={() => move(i, -1)}>Up</Btn><Btn kind="plain" type="button" aria-label="Move down" onClick={() => move(i, 1)}>Down</Btn><Btn kind="danger" type="button" aria-label="Remove step" onClick={() => setSteps(steps.filter((_, k) => k !== i))}>Remove</Btn></div>
          </div>
        ))}
      </div>
      <div className="mt-3"><Btn kind="plain" type="button" onClick={() => setSteps([...steps, { key: "", name: "", group: "", kind: "post" }])}>Add a step</Btn></div>
      <div className="mt-4 flex justify-end gap-2"><Btn kind="plain" type="button" onClick={onClose}>Cancel</Btn><Btn type="button" disabled={s.busy} onClick={save}>{s.busy ? "Saving..." : "Save"}</Btn></div>
    </Modal>
  );
}

// ---------------------------------------------------------------- packaging
// The tare weights Antex still has to weigh: while a weight equals the placeholder it is marked est. (the server does not keep a confirmed flag yet).
const PLACEHOLDER_TARE: Record<string, number> = { spool: 45, roll: 25, card: 6, bag: 8, small_box: 150, big_box: 420 };
export function Packaging({ lk, reloadLk }: Props) {
  const [add, setAdd] = useState(false);
  return (
    <div>
      <p className="mb-3 text-sm text-gray-600">The weight of an empty spool, roll, card, bag or box. Packing subtracts it from the scale reading to get the net weight, so a wrong tare gives a wrong metre count. Weights marked est. are placeholders until each type is weighed.</p>
      <div className="mb-3"><Btn type="button" onClick={() => setAdd(true)}>Add a packaging type</Btn></div>
      <Table head={["Packaging", "Empty weight (g)", "Default metres", "Can hold other units", ""]}>
        {lk.packaging.map((p) => <PackRow key={p.key + p.tareG + p.defaultM + p.name} p={p} onSaved={reloadLk} />)}
      </Table>
      {add && <AddPackaging onClose={() => setAdd(false)} onSaved={reloadLk} />}
    </div>
  );
}
function PackRow({ p, onSaved }: { p: Lookups["packaging"][number]; onSaved: () => void }) {
  const [f, setF] = useState({ name: p.name, tareG: String(p.tareG), defaultM: String(p.defaultM), canHold: p.canHold }); const s = useSaver(); const [ok, setOk] = useState(false);
  const est = (p as { est?: boolean }).est !== false && PLACEHOLDER_TARE[p.key] === p.tareG;
  const save = () => s.run(async () => { const t = num(f.tareG), d = num(f.defaultM); if (!f.name.trim() || !(t >= 0) || !(d >= 0)) throw new Error("Check the name and the numbers."); await axApi("/packaging/" + p.key, send("PUT", { name: f.name.trim(), tareG: t, defaultM: d, canHold: f.canHold })); setOk(true); onSaved(); });
  return (
    <tr className="border-t border-gray-100 align-top">
      <td className={td}><input aria-label={"Name of " + p.key} className={inputCls + " !w-40"} value={f.name} onChange={(e) => { setOk(false); setF({ ...f, name: e.target.value }); }} />{s.err && <div className="text-xs text-red-700" role="alert">{s.err}</div>}</td>
      <td className={td}><input aria-label={"Empty weight of " + p.name} className={inputCls + " !w-24"} inputMode="decimal" value={f.tareG} onChange={(e) => { setOk(false); setF({ ...f, tareG: e.target.value }); }} />{est && <Est title="A placeholder weight. Weigh an empty one and type the real figure." />}</td>
      <td className={td}><input aria-label={"Default metres of " + p.name} className={inputCls + " !w-24"} inputMode="decimal" value={f.defaultM} onChange={(e) => { setOk(false); setF({ ...f, defaultM: e.target.value }); }} /></td>
      <td className={td}><input type="checkbox" aria-label={p.name + " can hold other units"} checked={f.canHold} onChange={(e) => { setOk(false); setF({ ...f, canHold: e.target.checked }); }} /></td>
      <td className={td}><Btn kind="plain" type="button" disabled={s.busy} onClick={save}>{s.busy ? "Saving..." : ok ? "Saved" : "Save"}</Btn>{est && <Btn kind="plain" type="button" disabled={s.busy} onClick={() => s.run(async () => { await axApi("/packaging/" + p.key, send("PUT", { est: false })); onSaved(); })}>Weight is right: confirm</Btn>}</td>
    </tr>
  );
}
function AddPackaging({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ name: "", tareG: "", defaultM: "", canHold: false }); const s = useSaver();
  const save = () => s.run(async () => { const t = num(f.tareG), d = f.defaultM.trim() ? num(f.defaultM) : 0; if (!f.name.trim() || !(t >= 0)) throw new Error("A name and the empty weight are required."); await axApi("/packaging", send("POST", { key: f.name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_"), name: f.name.trim(), tareG: t, defaultM: d, canHold: f.canHold })); onSaved(); onClose(); });
  return (
    <Modal title="Add a packaging type" onClose={onClose}>
      <Notice>{s.err}</Notice>
      <div className="grid gap-3 sm:grid-cols-2"><Field label="Name"><input className={inputCls} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field><Field label="Empty weight (g)"><input className={inputCls} inputMode="decimal" value={f.tareG} onChange={(e) => setF({ ...f, tareG: e.target.value })} /></Field><Field label="Default metres"><input className={inputCls} inputMode="decimal" value={f.defaultM} onChange={(e) => setF({ ...f, defaultM: e.target.value })} /></Field><label className="flex items-center gap-2 self-end pb-2 text-sm"><input type="checkbox" checked={f.canHold} onChange={(e) => setF({ ...f, canHold: e.target.checked })} />Can hold other units (a box)</label></div>
      <div className="mt-4 flex justify-end gap-2"><Btn kind="plain" type="button" onClick={onClose}>Cancel</Btn><Btn type="button" disabled={s.busy} onClick={save}>{s.busy ? "Saving..." : "Add"}</Btn></div>
    </Modal>
  );
}

// ---------------------------------------------------------------- reasons (stop, reject and waste)
type Reason = { id: number; kind: "stop" | "reject" | "waste" | "changeover"; dept: string; name: string; offStandard: boolean; planned: boolean; active: boolean };
const KIND_WORD = { stop: "Stop reasons", reject: "Reject reasons", waste: "Waste reasons", changeover: "Changeover reasons" };
export function Reasons({ lk, reloadLk }: Props) {
  const { data, err, reload } = useLoad<Reason[]>(() => axApi("/reasons"), []); const [kind, setKind] = useState<Reason["kind"]>("stop"); const [name, setName] = useState(""); const [dept, setDept] = useState(""); const [off, setOff] = useState(false); const [planned, setPlanned] = useState(false); const s = useSaver();
  const done = () => { reload(); reloadLk(); };
  const add = () => s.run(async () => { if (!name.trim()) throw new Error("Type the name of the reason."); await axApi("/reasons", send("POST", { kind, name: name.trim(), dept, offStandard: off, planned })); setName(""); setOff(false); setPlanned(false); done(); });
  return (
    <div>
      <div className="mb-3 inline-flex gap-1" role="group" aria-label="Kind of reason">{(Object.keys(KIND_WORD) as Reason["kind"][]).map((k) => <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)} className={"rounded-md border px-3 py-1.5 text-sm font-medium " + (kind === k ? "border-primary bg-primary text-white" : "border-gray-300 bg-white text-gray-700 hover:bg-gray-50")}>{KIND_WORD[k]}</button>)}</div>
      <p className="mb-3 text-sm text-gray-600">{kind === "stop" ? "Off-standard stops (a power cut, a management stop) are not counted against uptime. Planned stops (a service, a changeover) are shown apart from breakdowns." : "Shown as choices on the tablet. Leave the department empty to show a reason in every department."}</p>
      <div className="mb-3 flex flex-wrap items-end gap-3 rounded-xl border border-gray-200 bg-white shadow-sm p-3">
        <Field label="New reason" className="w-64"><input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Department" className="w-44"><select className={inputCls} value={dept} onChange={(e) => setDept(e.target.value)}><option value="">All departments</option>{lk.departments.map((d) => <option key={d.key} value={d.key}>{d.name}</option>)}</select></Field>
        {kind === "stop" && <label className="flex items-center gap-2 pb-2 text-sm"><input type="checkbox" checked={off} onChange={(e) => setOff(e.target.checked)} />Off standard</label>}
        {kind === "stop" && <label className="flex items-center gap-2 pb-2 text-sm"><input type="checkbox" checked={planned} onChange={(e) => setPlanned(e.target.checked)} />Planned</label>}
        <Btn type="button" disabled={s.busy} onClick={add}>{s.busy ? "Adding..." : "Add"}</Btn>
      </div>
      <Notice>{err || s.err}</Notice>
      {!data && !err ? <p className="text-sm text-gray-500" role="status">Loading...</p> : (
        <Table head={["Reason", "Department", kind === "stop" ? "Off standard" : "", ...(kind === "stop" ? ["Planned"] : []), ...(kind === "reject" ? ["Shown on the tablet in"] : []), "Active", ""]} empty="No reasons of this kind.">
          {(data || []).filter((r) => r.kind === kind).map((r) => <ReasonRow key={r.id + r.name + r.active + r.dept + r.offStandard + r.planned} r={r} lk={lk} onSaved={done} />)}
        </Table>
      )}
    </div>
  );
}
function ReasonRow({ r, lk, onSaved }: { r: Reason; lk: Lookups; onSaved: () => void }) {
  const [f, setF] = useState({ name: r.name, dept: r.dept, offStandard: r.offStandard, planned: r.planned, active: r.active, depts: (r as Reason & { depts?: string[] }).depts || [] }); const s = useSaver();
  const save = () => s.run(async () => { if (!f.name.trim()) throw new Error("A reason needs a name."); await axApi("/reasons/" + r.id, send("PUT", { name: f.name.trim(), dept: f.dept, offStandard: f.offStandard, planned: f.planned, active: f.active, ...(r.kind === "reject" ? { depts: f.depts } : {}) })); onSaved(); });
  return (
    <tr className={"border-t border-gray-100 " + (r.active ? "" : "text-muted-foreground")}>
      <td className={td}><input aria-label="Reason" className={inputCls + " !w-56"} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />{s.err && <div className="text-xs text-red-700" role="alert">{s.err}</div>}</td>
      <td className={td}><select aria-label={"Department for " + r.name} className={inputCls + " !w-40"} value={f.dept} onChange={(e) => setF({ ...f, dept: e.target.value })}><option value="">All departments</option>{lk.departments.map((d) => <option key={d.key} value={d.key}>{d.name}</option>)}</select></td>
      <td className={td}>{r.kind === "stop" && <input type="checkbox" aria-label={"Off standard: " + r.name} checked={f.offStandard} onChange={(e) => setF({ ...f, offStandard: e.target.checked })} />}</td>
      {r.kind === "stop" && <td className={td}><input type="checkbox" aria-label={"Planned: " + r.name} checked={f.planned} onChange={(e) => setF({ ...f, planned: e.target.checked })} /></td>}
      {r.kind === "reject" && <td className={td}><div className="flex flex-wrap gap-2 text-xs">{lk.departments.map((d) => <label key={d.key} className="flex items-center gap-1"><input type="checkbox" aria-label={d.name + " uses " + r.name} checked={f.depts.includes(d.key)} onChange={(e) => setF({ ...f, depts: e.target.checked ? [...f.depts, d.key] : f.depts.filter((x) => x !== d.key) })} />{d.name}</label>)}</div></td>}
      <td className={td}><input type="checkbox" aria-label={"Active: " + r.name} checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /></td>
      <td className={td}><Btn kind="plain" type="button" disabled={s.busy} onClick={save}>{s.busy ? "Saving..." : "Save"}</Btn></td>
    </tr>
  );
}
