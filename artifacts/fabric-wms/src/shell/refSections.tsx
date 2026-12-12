import { useEffect, useState } from "react";
import { Tip } from "@/components/field-tip";
import {
  RefConflictError,
  saveRef,
  saveSkillSpeeds,
  type RefAbsenceReason,
  type RefBirthday,
  type RefData,
  type RefGarment,
  type RefLine,
  type RefMachineRegisterRow,
  type RefMachineType,
  type RefOperation,
  type RefOperator,
  type RefSkillSpeeds,
} from "@/lib/ref";

// Shared reference data editors: machine types, operations library, operators, skill speeds,
// absence reasons and the extra line fields. Used by the Reference data page and later the Settings hub.

export const inp = "h-8 w-full rounded border border-gray-300 bg-white px-2 text-sm";
export const red = "#006600";
export const card = "mb-4 rounded border border-gray-200 bg-white p-4";
export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

export type SectionProps = {
  data: RefData;
  reload: () => Promise<void>;
  flash: (m: string) => void;
  fail: (m: string) => void;
};

function useDraft<T>(source: T[]): [T[], (f: (p: T[]) => T[]) => void, Set<string>, boolean] {
  const [draft, setDraft] = useState<T[]>(source);
  useEffect(() => setDraft(source), [source]);
  const saved = new Set(source.map((x: any) => x.id));
  const dirty = JSON.stringify(draft) !== JSON.stringify(source);
  return [draft, (f) => setDraft(f), saved, dirty];
}

// The Save button. When something has been changed and not saved yet it turns red and pulses, so it is clear there is something to save.
export function SaveButton({ dirty, onClick, disabled, children, className = "" }: { dirty: boolean; onClick: () => void; disabled?: boolean; children: string; className?: string }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={"rounded px-3 py-1 text-xs disabled:opacity-40 " + (dirty ? "bg-primary font-semibold text-white" : "border border-gray-300 text-gray-600 hover:bg-gray-50") + " " + className}
      title={dirty ? "You have changes that are not saved yet" : "Nothing to save"}
    >
      {children}
      {dirty ? " (unsaved changes)" : ""}
    </button>
  );
}

async function run(p: SectionProps, label: string, fn: () => Promise<unknown>) {
  try {
    await fn();
    await p.reload();
    p.flash("Saved " + label);
  } catch (e: any) {
    // Someone else changed the list while this page had it open: load their version, then say so.
    if (e instanceof RefConflictError) await Promise.resolve(p.reload()).catch(() => undefined);
    p.fail(e.message);
  }
}

// The factory's machine list (owned and in repair per machine type). Only shown once a register has been loaded.
export function MachineRegisterCard(p: SectionProps) {
  const [rows, setRows, , dirty] = useDraft<RefMachineRegisterRow>(p.data.machineRegister || []);
  if (!(p.data.machineRegister || []).length) return null;
  const num = (v: string) => Math.max(0, parseInt(v, 10) || 0);
  const upd = (id: string, patch: Partial<RefMachineRegisterRow>) => setRows((r) => r.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  const fromAssets = rows.some((r: any) => r.fromAssets); // counted from the asset register in Maintenance: read only here
  const sum = (k: "owned" | "repair") => rows.reduce((a, m) => a + (m[k] || 0), 0);
  return (
    <div className={card}>
      <div className="mb-1 text-sm font-semibold">Machine register ({sum("owned")} owned, {sum("repair")} in repair, {sum("owned") - sum("repair")} usable)</div>
      <p className="mb-2 text-xs text-gray-500">{rows[0] && rows[0].source ? "From the " + rows[0].source + ". " : ""}{fromAssets ? <>Machines are added, moved, repaired and written off in <a className="underline" href="~/maintenance/machines" onClick={(e) => { e.preventDefault(); window.location.assign((import.meta.env.BASE_URL.replace(/\/$/, "") || "") + "/maintenance/machines"); }}>Maintenance, Machines</a>; this is the count.</> : "Change a number when a machine is repaired, bought or written off. Usable is owned less in repair."}</p>
      <div className="mb-1 grid grid-cols-[1fr_80px_80px_80px] gap-1 text-xs text-gray-500"><span><Tip text="The kind of machine, for example overlock or flat machine.">Machine type</Tip></span><span><Tip text="All machines of this type the factory owns.">Owned</Tip></span><span><Tip text="Of those, how many are out of use right now.">In repair</Tip></span><span><Tip text="Owned less in repair: what can be used today.">Usable</Tip></span></div>
      <div className="space-y-1">
        {rows.map((m) => (
          <div key={m.id} className="grid grid-cols-[1fr_80px_80px_80px] items-center gap-1">
            <span className="text-sm">{m.name}</span>
            <input className={inp} type="number" min={0} readOnly={fromAssets} value={m.owned} onChange={(e) => upd(m.id, { owned: num(e.target.value), usable: Math.max(0, num(e.target.value) - (m.repair || 0)) })} />
            <input className={inp} type="number" min={0} readOnly={fromAssets} value={m.repair} onChange={(e) => upd(m.id, { repair: num(e.target.value), usable: Math.max(0, (m.owned || 0) - num(e.target.value)) })} />
            <span className="text-sm">{Math.max(0, (m.owned || 0) - (m.repair || 0))}</span>
          </div>
        ))}
      </div>
      <div className="mt-2">
        {!fromAssets && <SaveButton dirty={dirty} onClick={() => run(p, "machine register", () => saveRef("machineRegister", rows))}>Save machine register</SaveButton>}
      </div>
    </div>
  );
}

export function MachineTypesCard(p: SectionProps) {
  const [rows, setRows, saved, dirty] = useDraft<RefMachineType>(p.data.machineTypes);
  const used = new Set(p.data.operations.map((o) => o.machineTypeId));
  return (
    <div className={card}>
      <div className="mb-2 text-sm font-semibold">Machine types</div>
      <div className="grid gap-1 md:grid-cols-2">
        {rows.map((m) => (
          <div key={m.id} className="grid grid-cols-[1fr_28px] items-center gap-1">
            <input className={inp} value={m.name} onChange={(e) => setRows((r) => r.map((x) => (x.id === m.id ? { ...x, name: e.target.value } : x)))} />
            <button
              className="text-gray-400 hover:text-red-700 disabled:opacity-30"
              disabled={saved.has(m.id) && used.has(m.id)}
              title={used.has(m.id) ? "Used by an operation" : "Remove"}
              onClick={() => setRows((r) => r.filter((x) => x.id !== m.id))}
            >
              x
            </button>
          </div>
        ))}
      </div>
      <div className="mt-2 flex gap-4">
        <button className="text-xs" style={{ color: red }} onClick={() => setRows((r) => [...r, { id: uid(), name: "" }])}>+ Add machine type</button>
        <SaveButton dirty={dirty} onClick={() => run(p, "machine types", () => saveRef("machineTypes", rows.filter((x) => x.name.trim())))}>Save machine types</SaveButton>
      </div>
    </div>
  );
}

export function OperationsCard(p: SectionProps) {
  const [rows, setRows, saved, dirty] = useDraft<RefOperation>(p.data.operations);
  const [q, setQ] = useState("");
  const seen: Record<string, number> = {};
  rows.forEach((o) => {
    const k = o.name.trim().toLowerCase();
    if (k) seen[k] = (seen[k] || 0) + 1;
  });
  const dup = Object.keys(seen).some((k) => seen[k] > 1);
  const shown = rows.filter((o) => !q || o.name.toLowerCase().indexOf(q.toLowerCase()) >= 0);
  return (
    <div className={card}>
      <div className="mb-1 flex items-center justify-between">
        <div className="text-sm font-semibold">Operations library ({rows.length})</div>
        <input className="h-8 w-48 rounded border border-gray-300 px-2 text-sm" placeholder="Search operations" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <p className="mb-2 text-xs text-gray-500">Each sewing task once, with its machine. Time studies and the skills matrix refer to this list. Names must be unique.</p>
      {rows.length === 0 && <div className="mb-2 text-sm text-gray-500">No operations yet. Open Takt times in Production Robot and they are added from the time studies, or add them here.</div>}
      <div className="mb-1 grid grid-cols-[1fr_220px_28px] gap-1 text-xs text-gray-500"><span>Name</span><span>Machine type</span><span /></div>
      <div className="space-y-1">
        {shown.map((o) => (
          <div key={o.id} className="grid grid-cols-[1fr_220px_28px] items-center gap-1">
            <input className={inp} value={o.name} onChange={(e) => setRows((r) => r.map((x) => (x.id === o.id ? { ...x, name: e.target.value } : x)))} />
            <select className={inp} value={o.machineTypeId} onChange={(e) => setRows((r) => r.map((x) => (x.id === o.id ? { ...x, machineTypeId: e.target.value } : x)))}>
              <option value="">No machine type</option>
              {p.data.machineTypes.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
            {saved.has(o.id) ? <span /> : <button className="text-gray-400 hover:text-red-700" onClick={() => setRows((r) => r.filter((x) => x.id !== o.id))}>x</button>}
          </div>
        ))}
      </div>
      {dup && <div className="mt-2 text-xs text-red-700">Two operations have the same name. Names must be unique.</div>}
      <div className="mt-2 flex gap-4">
        <button className="text-xs" style={{ color: red }} onClick={() => setRows((r) => [...r, { id: uid(), name: "", machineTypeId: "", category: "" }])}>+ Add operation</button>
        <SaveButton dirty={dirty} disabled={dup} onClick={() => run(p, "operations", () => saveRef("operations", rows.filter((x) => x.name.trim())))}>Save operations</SaveButton>
      </div>
    </div>
  );
}

export function OperatorsCard(p: SectionProps) {
  const [rows, setRows, saved, dirty] = useDraft<RefOperator>(p.data.operators);
  const upd = (id: string, patch: Partial<RefOperator>) => setRows((r) => r.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  return (
    <div className={card}>
      <div className="mb-1 text-sm font-semibold">Operators ({rows.filter((o) => o.active).length} active)</div>
      <p className="mb-2 text-xs text-gray-500">Name and optional employee number only. Do not enter ID numbers, phone numbers or health details. People who leave are made inactive, not deleted, so their history stays.</p>
      {rows.length === 0 && <div className="mb-2 text-sm text-gray-500">No operators yet. Add the people who sew, with the line they normally work on.</div>}
      <div className="mb-1 grid grid-cols-[1fr_100px_160px_130px_60px_28px] gap-1 text-xs text-gray-500"><span><Tip text="First name and surname as the factory uses them.">Name</Tip></span><span><Tip text="The clock number. Used to match the factory's own lists.">Employee no.</Tip></span><span><Tip text="Optional. Where the person usually works. The morning plan can move them.">Home line</Tip></span><span><Tip text="The day they joined. On each work anniversary (one year or more) their name and the number of years show on the birthday callout at the top right. Leave blank for no anniversary.">Start date</Tip></span><span><Tip text="Untick when someone leaves. Their history stays.">Active</Tip></span><span /></div>
      <div className="space-y-1">
        {rows.map((o) => (
          <div key={o.id} className={"grid grid-cols-[1fr_100px_160px_130px_60px_28px] items-center gap-1 " + (o.active ? "" : "opacity-60")}>
            <input className={inp} value={o.name} onChange={(e) => upd(o.id, { name: e.target.value })} />
            <input className={inp} value={o.employeeNo} onChange={(e) => upd(o.id, { employeeNo: e.target.value })} />
            <select className={inp} value={o.homeLineId} onChange={(e) => upd(o.id, { homeLineId: e.target.value })}>
              <option value="">No home line</option>
              {p.data.lines.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
            <input className={inp} type="date" value={o.startDate} onChange={(e) => upd(o.id, { startDate: e.target.value })} />
            <input type="checkbox" checked={o.active} onChange={(e) => upd(o.id, { active: e.target.checked })} />
            {saved.has(o.id) ? <span /> : <button className="text-gray-400 hover:text-red-700" onClick={() => setRows((r) => r.filter((x) => x.id !== o.id))}>x</button>}
          </div>
        ))}
      </div>
      <div className="mt-2 flex gap-4">
        <button className="text-xs" style={{ color: red }} onClick={() => setRows((r) => [...r, { id: uid(), name: "", employeeNo: "", homeLineId: "", active: true, startDate: "" }])}>+ Add operator</button>
        <SaveButton dirty={dirty} onClick={() => run(p, "operators", () => saveRef("operators", rows.filter((x) => x.name.trim())))}>Save operators</SaveButton>
      </div>
    </div>
  );
}

// The factory's birthday calendar: operators and office staff in one list. Day and month only, never the year. The callout at the top
// right shows today's names from it.
export function BirthdaysCard(p: SectionProps) {
  const [rows, setRows, , dirty] = useDraft<RefBirthday>(p.data.birthdays || []);
  const upd = (id: string, patch: Partial<RefBirthday>) => setRows((r) => r.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const sorted = rows.slice().sort((a, b) => a.month - b.month || a.day - b.day || a.name.localeCompare(b.name));
  const unchecked = rows.filter((r) => r.check).length;
  return (
    <div className={card}>
      <div className="mb-1 text-sm font-semibold">Birthday calendar ({rows.length})</div>
      <p className="mb-2 text-xs text-gray-500">
        Day and month only. Typed from the wall calendar, so please check the names and dates once.{unchecked > 0 ? " Entries marked ? were hard to read: click the ? when you have checked it." : ""} This is the one place birthdays are kept, for operators and office staff alike.
      </p>
      {rows.length === 0 && <div className="mb-2 text-sm text-gray-500">No birthdays yet.</div>}
      <div className="space-y-1">
        {sorted.map((b) => (
          <div key={b.id} className="grid grid-cols-[1fr_64px_84px_28px_28px] items-center gap-1">
            <input className={inp} value={b.name} onChange={(e) => upd(b.id, { name: e.target.value })} />
            <input className={inp} type="number" min={1} max={31} value={b.day || ""} onChange={(e) => upd(b.id, { day: Number(e.target.value) || 0 })} />
            <select className={inp} value={b.month} onChange={(e) => upd(b.id, { month: Number(e.target.value) })}>
              {months.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
            </select>
            {b.check ? <button className="text-amber-600" title="Hard to read on the calendar. Click when you have checked it." onClick={() => upd(b.id, { check: false })}>?</button> : <span />}
            <button className="text-gray-400 hover:text-red-700" onClick={() => setRows((r) => r.filter((x) => x.id !== b.id))}>x</button>
          </div>
        ))}
      </div>
      <div className="mt-2 flex gap-4">
        <button className="text-xs" style={{ color: red }} onClick={() => setRows((r) => [...r, { id: uid(), name: "", month: 1, day: 1 }])}>+ Add birthday</button>
        <SaveButton dirty={dirty} onClick={() => run(p, "birthdays", () => saveRef("birthdays", rows.filter((x) => x.name.trim() && x.day >= 1 && x.day <= 31 && x.month >= 1 && x.month <= 12)))}>Save birthdays</SaveButton>
      </div>
    </div>
  );
}

export const SKILL_LABELS: Record<string, string> = {
  "0": "Cannot do",
  "1": "Learning",
  "2": "Can do, below standard pace",
  "3": "Competent at standard quality and pace",
  "4": "Expert, can train others",
};

export function SkillSpeedsCard(p: SectionProps) {
  const [sp, setSp] = useState<RefSkillSpeeds>(p.data.skillSpeeds);
  useEffect(() => setSp(p.data.skillSpeeds), [p.data.skillSpeeds]);
  return (
    <div className={card}>
      <div className="mb-1 text-sm font-semibold">Skill levels and speeds</div>
      <p className="mb-2 text-xs text-gray-500">Share of standard pace expected at each level. Level 0 means the operator cannot do the operation and is never placed on it.</p>
      <div className="grid gap-1 md:max-w-xl">
        {["1", "2", "3", "4"].map((k) => (
          <div key={k} className="grid grid-cols-[28px_1fr_90px] items-center gap-2 text-sm">
            <span className="font-semibold">{k}</span>
            <span className="text-gray-700">{SKILL_LABELS[k]}</span>
            <span className="flex items-center gap-1">
              <input className={inp} type="number" min={0} max={100} value={sp[k]} onChange={(e) => setSp((s) => ({ ...s, [k]: Number(e.target.value) }))} />%
            </span>
          </div>
        ))}
      </div>
      <div className="mt-2"><SaveButton dirty={JSON.stringify(sp) !== JSON.stringify(p.data.skillSpeeds)} onClick={() => run(p, "skill speeds", () => saveSkillSpeeds(sp))}>Save skill speeds</SaveButton></div>
    </div>
  );
}

export function AbsenceReasonsCard(p: SectionProps) {
  const [rows, setRows, saved, dirty] = useDraft<RefAbsenceReason>(p.data.absenceReasons);
  return (
    <div className={card}>
      <div className="mb-1 text-sm font-semibold">Absence reasons</div>
      <p className="mb-2 text-xs text-gray-500">Keep reasons non-medical.</p>
      <div className="grid gap-1 md:grid-cols-2">
        {rows.map((a) => (
          <div key={a.id} className="grid grid-cols-[1fr_28px] items-center gap-1">
            <input className={inp} value={a.name} onChange={(e) => setRows((r) => r.map((x) => (x.id === a.id ? { ...x, name: e.target.value } : x)))} />
            {saved.has(a.id) ? <span /> : <button className="text-gray-400 hover:text-red-700" onClick={() => setRows((r) => r.filter((x) => x.id !== a.id))}>x</button>}
          </div>
        ))}
      </div>
      <div className="mt-2 flex gap-4">
        <button className="text-xs" style={{ color: red }} onClick={() => setRows((r) => [...r, { id: uid(), name: "" }])}>+ Add reason</button>
        <SaveButton dirty={dirty} onClick={() => run(p, "absence reasons", () => saveRef("absenceReasons", rows.filter((x) => x.name.trim())))}>Save absence reasons</SaveButton>
      </div>
    </div>
  );
}

// Extra line fields used by balancing, attendance and the order plan.
export function LineDetailsCard(p: {
  data: RefData;
  dirty?: boolean;
  garments: RefGarment[];
  robotLines: { id: string; name: string }[];
  lines: RefLine[];
  setLines: (f: (p: RefLine[]) => RefLine[]) => void;
  onSave: () => void;
  unified?: boolean; // the robot reads the lines from Settings: a line is a robot line when ticked
}) {
  const rows = p.lines;
  const setRows = p.setLines;
  const [open, setOpen] = useState("");
  const upd = (id: string, patch: Partial<RefLine>) => setRows((r) => r.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  return (
    <div className={card}>
      <div className="mb-1 text-sm font-semibold">Line details</div>
      <p className="mb-2 text-xs text-gray-500">Allowance is the share of time lost to personal needs, fatigue and delays (default 10%). Machines are how many of each type the line has. Tick Production Robot line for the sewing lines, so they show on the robot board. The hourly target on the Production Robot board follows the garment type chosen here, or the manual number.</p>
      {rows.length === 0 && <div className="mb-2 text-sm text-gray-500">Add production lines first.</div>}
      <div className="space-y-2">
        {rows.map((l) => (
          <div key={l.id} className="rounded border border-gray-100 p-2">
            <div className="mb-1 text-sm font-medium">{l.name || "Unnamed line"}</div>
            <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
              <label className="block text-xs text-gray-600"><Tip text="The share of working time lost to personal needs, fatigue and small delays. Use 10 if unsure.">Allowance (%)</Tip>
                <input className={inp} type="number" placeholder="10" value={l.allowance || ""} onChange={(e) => upd(l.id, { allowance: e.target.value })} />
              </label>
              {p.unified ? (
                <label className="flex items-end gap-2 pb-1 text-xs text-gray-600">
                  <input type="checkbox" checked={!!l.robotLineId} onChange={(e) => upd(l.id, { robotLineId: e.target.checked ? l.id : "" })} />
                  Production Robot line
                </label>
              ) : (
                <label className="block text-xs text-gray-600"><Tip text="Tick (or choose) to show this line on the Production Robot board.">Production Robot line</Tip>
                  <select className={inp} value={l.robotLineId || ""} onChange={(e) => upd(l.id, { robotLineId: e.target.value })}>
                    <option value="">Not linked</option>
                    {p.robotLines.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                  </select>
                </label>
              )}
              <label className="block text-xs text-gray-600"><Tip text="The line's hourly target is taken from the garment type it is making. Choose Manual target to type your own.">Robot target follows garment type</Tip>
                <select className={inp} value={l.robotGarmentId || ""} onChange={(e) => upd(l.id, { robotGarmentId: e.target.value })}>
                  <option value="">Manual target</option>
                  {p.garments.filter((g) => g.name.trim()).map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                </select>
              </label>
              <label className="block text-xs text-gray-600"><Tip text="Garments per hour for this line when it does not follow a garment type.">Manual hourly target</Tip>
                <input className={inp} type="number" disabled={!!l.robotGarmentId} value={l.robotTarget || ""} onChange={(e) => upd(l.id, { robotTarget: e.target.value })} />
              </label>
              <div className="flex items-end">
                <button className="text-xs underline" onClick={() => setOpen(open === l.id ? "" : l.id)}>
                  {open === l.id ? "Hide machines" : "Machines (" + Object.values(l.machines || {}).reduce((a, v) => a + (parseInt(v, 10) || 0), 0) + ")"}
                </button>
              </div>
            </div>
            {open === l.id && (
              <div className="mt-2 grid grid-cols-2 gap-2 md:grid-cols-4">
                {p.data.machineTypes.map((m) => (
                  <label key={m.id} className="block text-xs text-gray-600">{m.name}
                    <input className={inp + ((l as any).machinesFromRegister ? " bg-gray-50 text-gray-600" : "")} type="number" min={0} readOnly={!!(l as any).machinesFromRegister} title={(l as any).machinesFromRegister ? "Counted from the asset register in Maintenance" : undefined} value={(l.machines || {})[m.id] || ""} onChange={(e) => upd(l.id, { machines: { ...(l.machines || {}), [m.id]: e.target.value } })} />
                  </label>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
      <div className="mt-2"><SaveButton dirty={!!p.dirty} onClick={p.onSave}>Save line details</SaveButton></div>
    </div>
  );
}
