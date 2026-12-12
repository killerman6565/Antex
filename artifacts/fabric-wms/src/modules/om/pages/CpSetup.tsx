import { useState } from "react";
import { omApi, send } from "@/lib/erpApi";
import { Btn, Card, Notice, Field, inputCls, Table, useLoad, fmtDate } from "@/components/erp";
import { useConfig } from "@/modules/om/hooks/use-config";

// Critical path setup: the calendars lead times count on, the templates a category of job follows, and who owns each step.
const DAYS = [["1", "Mon"], ["2", "Tue"], ["3", "Wed"], ["4", "Thu"], ["5", "Fri"], ["6", "Sat"], ["7", "Sun"]];

function Calendars({ extras, reload, say }: { extras: any; reload: () => void; say: (m: string, ok?: boolean) => void }) {
  const [sel, setSel] = useState("za");
  const cal = extras.calendars.find((c: any) => c.id === sel) || extras.calendars[0];
  const [day, setDay] = useState(""), [name, setName] = useState("");
  const save = async (patch: any) => { try { await omApi("/cp-calendars/" + cal.id, send("PUT", patch)); reload(); say("Saved.", true); } catch (e: any) { say(e.message); } };
  const hols: { day: string; name: string }[] = cal.holidays.map((d: string) => ({ day: d, name: "" }));
  return (
    <Card title="Calendars">
      <div className="mb-3 flex flex-wrap gap-2">{extras.calendars.map((c: any) => <button key={c.id} onClick={() => setSel(c.id)} className={"rounded-full border px-3 py-1 text-sm " + (c.id === cal.id ? "border-primary bg-primary text-primary-foreground" : "border-gray-300 bg-white")}>{c.name}</button>)}</div>
      <div className="mb-3 text-xs text-gray-500">A step that counts working days skips the days this calendar does not work and its holidays. The South African and Chinese holidays are a starting list: check them against the official calendars.</div>
      <div className="mb-3 flex flex-wrap gap-3">
        {DAYS.map(([n, l]) => (
          <label key={n} className="flex items-center gap-1 text-sm"><input type="checkbox" checked={cal.workdays.includes(n)} onChange={(e) => save({ workdays: DAYS.map(([k]) => k).filter((k) => (k === n ? e.target.checked : cal.workdays.includes(k))).join("") })} />{l}</label>
        ))}
      </div>
      <div className="mb-2 text-xs font-semibold  text-gray-500">Holidays ({cal.holidays.length})</div>
      <div className="mb-2 flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
        {cal.holidays.map((d: string) => <span key={d} className="rounded border border-gray-200 bg-gray-50 px-2 py-0.5 text-xs">{fmtDate(d)} <button className="text-gray-400 hover:text-red-700" aria-label={"Remove " + d} onClick={() => save({ holidays: hols.filter((h) => h.day !== d) })}>x</button></span>)}
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Add a holiday"><input className={inputCls} type="date" value={day} onChange={(e) => setDay(e.target.value)} /></Field>
        <Field label="Name"><input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Btn disabled={!day} onClick={() => { save({ holidays: [...hols, { day, name }] }); setDay(""); setName(""); }}>Add</Btn>
      </div>
    </Card>
  );
}

function Templates({ extras, steps, reload, say }: { extras: any; steps: any[]; reload: () => void; say: (m: string, ok?: boolean) => void }) {
  const [sel, setSel] = useState<number>(2);
  const [name, setName] = useState("");
  const t = extras.templates.find((x: any) => x.id === sel);
  const stateOf = (k: string) => { const s = t && t.steps.find((x: any) => x.key === k); return { included: !s || s.included, lead: s && s.leadDays !== null ? s.leadDays : "" }; };
  const save = async (k: string, patch: { included?: boolean; lead?: string }) => {
    if (!t) return;
    const cur = stepsOf(t);
    const next = { ...cur, [k]: { ...(cur[k] || { included: true, lead: "" }), ...patch } };
    const body = Object.entries(next).map(([key, v]: any) => ({ key, included: v.included, leadDays: v.lead === "" ? null : Number(v.lead) }));
    try { await omApi("/cp-templates/" + t.id, send("PUT", { name: t.name, description: t.description, steps: body })); reload(); say("Saved.", true); } catch (e: any) { say(e.message); }
  };
  const stepsOf = (tt: any) => Object.fromEntries(tt.steps.map((x: any) => [x.key, { included: x.included, lead: x.leadDays === null ? "" : x.leadDays }]));
  const create = async () => { try { const r = await omApi("/cp-templates", send("POST", { name })); setName(""); setSel(r.id); reload(); say("Template made.", true); } catch (e: any) { say(e.message); } };
  return (
    <Card title="Templates per category">
      <div className="mb-2 text-xs text-gray-500">A template says which steps a kind of job goes through and which lead times differ. Give a category a template under Styles, Seasons, sizes and lists; its jobs follow it. Standard has every step.</div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {extras.templates.map((x: any) => <button key={x.id} onClick={() => setSel(x.id)} className={"rounded-full border px-3 py-1 text-sm " + (x.id === sel ? "border-primary bg-primary text-primary-foreground" : "border-gray-300 bg-white")}>{x.name}</button>)}
        <input className={inputCls + " !w-48"} placeholder="New template name" value={name} onChange={(e) => setName(e.target.value)} />
        <Btn kind="plain" disabled={!name.trim()} onClick={create}>Make template</Btn>
      </div>
      {t && t.id !== 1 && (
        <div className="max-h-96 overflow-y-auto">
          <table className="w-full text-sm"><thead className="text-left text-xs  text-gray-500"><tr><th className="p-1">Included</th><th className="p-1">Step</th><th className="p-1">Standard lead</th><th className="p-1">This template's lead</th></tr></thead>
            <tbody>{steps.filter((s) => s.critical).map((s) => { const st = stateOf(s.key); return (
              <tr key={s.key} className="border-t border-gray-100"><td className="p-1"><input type="checkbox" checked={st.included} onChange={(e) => save(s.key, { included: e.target.checked })} aria-label={"Include " + s.name} /></td><td className="p-1">{s.name}</td><td className="p-1 tabular-nums">{s.leadDays}</td>
                <td className="p-1"><input className="w-20 rounded border border-gray-300 px-1.5 py-1 text-sm" type="number" min={0} defaultValue={st.lead} key={s.key + st.lead} placeholder="same" onBlur={(e) => String(st.lead) !== e.target.value && save(s.key, { lead: e.target.value })} /></td></tr>); })}</tbody></table>
        </div>
      )}
      {t && t.id === 1 && <p className="text-sm text-gray-500">Standard includes every step on the critical path and cannot be changed.</p>}
    </Card>
  );
}

function Owners({ extras, steps, roles, reload, say }: { extras: any; steps: any[]; roles: Record<string, string>; reload: () => void; say: (m: string, ok?: boolean) => void }) {
  const save = async (key: string, patch: any) => { try { await omApi("/cp-step-meta/" + key, send("PUT", patch)); reload(); say("Saved.", true); } catch (e: any) { say(e.message); } };
  const roleOpts = Object.entries(roles).filter(([k]) => !["admin", "viewer", "operator"].includes(k));
  const sel = "h-8 rounded border border-gray-300 bg-white px-1 text-xs";
  return (
    <Card title="Who owns each step">
      <div className="max-h-[32rem] overflow-auto">
        <table className="w-full min-w-[56rem] text-sm"><thead className="text-left text-xs  text-gray-500"><tr><th className="p-1">Step</th><th className="p-1">Owner</th><th className="p-1">Manager</th><th className="p-1">Calendar</th><th className="p-1">Working days</th><th className="p-1">Fixed date</th><th className="p-1">PPB critical</th><th className="p-1">Follows</th></tr></thead>
          <tbody>{steps.map((s, i) => { const m = extras.stepMeta[s.key] || {}; return (
            <tr key={s.key} className="border-t border-gray-100">
              <td className="p-1 font-medium">{s.name}</td>
              {(["ownerRole", "managerRole"] as const).map((f) => <td key={f} className="p-1"><select className={sel} value={m[f] || ""} onChange={(e) => save(s.key, { [f]: e.target.value })} aria-label={f + " " + s.name}><option value="">None</option>{roleOpts.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></td>)}
              <td className="p-1"><select className={sel} value={m.calendarId || "za"} onChange={(e) => save(s.key, { calendarId: e.target.value })}>{extras.calendars.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></td>
              <td className="p-1 text-center"><input type="checkbox" checked={!!m.workingDays} onChange={(e) => save(s.key, { workingDays: e.target.checked })} aria-label={"Working days " + s.name} /></td>
              <td className="p-1 text-center"><input type="checkbox" checked={!!m.isFixed} onChange={(e) => save(s.key, { isFixed: e.target.checked })} /></td>
              <td className="p-1 text-center"><input type="checkbox" checked={!!m.ppbCritical} onChange={(e) => save(s.key, { ppbCritical: e.target.checked })} /></td>
              <td className="p-1"><select className={sel} value={m.dependsOnKey || ""} onChange={(e) => save(s.key, { dependsOnKey: e.target.value })}><option value="">The step before</option>{steps.slice(0, i).map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}</select></td>
            </tr>); })}</tbody></table>
      </div>
    </Card>
  );
}

export default function CpSetup() {
  const extras = useLoad(() => omApi<any>("/cp-extras"));
  const { data: cfg } = useConfig();
  const [msg, setMsg] = useState(""), [ok, setOk] = useState("");
  const say = (m: string, good?: boolean) => { if (good) { setOk(m); setMsg(""); setTimeout(() => setOk(""), 2000); } else { setMsg(m); setOk(""); } };
  const steps = cfg ? cfg.steps : [];
  return (
    <div className="p-4 md:p-6">
      <h1 className="mb-1 text-xl font-semibold">Critical path setup</h1>
      <p className="mb-4 text-sm text-gray-500">Calendars, templates per category and who owns each step. The steps and their lead times are in the Control Panel.</p>
      <Notice>{msg || extras.err}</Notice><Notice kind="ok">{ok}</Notice>
      {extras.data && (
        <div className="space-y-4">
          <Calendars extras={extras.data} reload={extras.reload} say={say} />
          <Templates extras={extras.data} steps={steps} reload={extras.reload} say={say} />
          <Owners extras={extras.data} steps={steps} roles={extras.data.roles} reload={extras.reload} say={say} />
        </div>
      )}
    </div>
  );
}
