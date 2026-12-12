import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { api } from "../lib/api";
import { fmtDay, todayStr, type Config } from "../lib/calc";
import { STATUS_LABEL, WORKING, type AttendanceData, type AttendanceFactory } from "../lib/balanceData";

const red = "#006600";
const sel = "h-8 rounded border border-gray-300 bg-white px-2 text-sm";
const btn = "h-8 rounded border border-gray-300 bg-white px-3 text-sm";
const STATUS_BUTTONS = ["present", "absent", "late", "leave", "training"];
const COLOUR: Record<string, string> = { present: "#15803d", absent: "#b91c1c", late: "#d97706", leave: "#2563eb", training: "#7c3aed" };

// The morning roll call for the whole factory. Everybody active is listed once. Where they work today is decided
// afterwards, in Factory balance, so nobody needs a home line.
export default function RollCall(props: { embedded?: boolean; date?: string; onChange?: (a: AttendanceData) => void }) {
  const [cfg, setCfg] = useState<Config | null>(null);
  const [dateState, setDate] = useState(todayStr());
  const date = props.date || dateState;
  const [att, setAtt] = useState<AttendanceData | null>(null);
  const [search, setSearch] = useState("");
  const [show, setShow] = useState("all");
  const [lineF, setLineF] = useState("");
  const [limit, setLimit] = useState(150);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    api<Config>("/config").then(setCfg).catch((e) => setErr(e.message));
  }, []);

  useEffect(() => {
    setErr("");
    setAtt(null);
    api<AttendanceData>("/ext/attendance?date=" + date).then(setAtt).catch((e) => setErr(e.message));
  }, [date]);

  const save = async (changes: { operatorId: string; status: string; lineId?: string; reason?: string; minutesMissed?: number }[]) => {
    if (!changes.length) return;
    setBusy(true);
    setErr("");
    try {
      const r = await api<{ operators: AttendanceData["operators"]; lines: AttendanceData["lines"]; factory?: AttendanceFactory }>("/ext/attendance", { method: "PUT", body: JSON.stringify({ date, changes }) });
      setAtt((a) => (a ? { ...a, operators: r.operators, lines: r.lines, factory: r.factory } : a));
    } catch (e: any) {
      setErr(e.message);
    }
    setBusy(false);
  };

  // The guided Morning plan shows this list inside its first step and needs to know when it changes.
  useEffect(() => {
    if (att && props.onChange) props.onChange(att);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [att]);

  const lineName = (id: string) => (cfg ? (cfg.lines.find((l) => l.id === id) || { name: id }).name : id);
  const rows = useMemo(() => {
    if (!att) return [];
    const q = search.trim().toLowerCase();
    return att.operators
      .filter((o) => (!lineF || (o.workLineId || o.homeLineId) === lineF) && (!q || o.name.toLowerCase().indexOf(q) >= 0) && (show === "all" || (show === "away" ? WORKING.indexOf(o.status) < 0 : show === "unassigned" ? WORKING.indexOf(o.status) >= 0 && !o.workLineId : true)))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [att, search, show, lineF]);

  if (!att) return <div className="p-6 text-sm text-gray-500">{err || "Loading..."}</div>;
  const f = att.factory;
  const notPresent = att.operators.filter((o) => WORKING.indexOf(o.status) < 0);

  return (
    <div className={props.embedded ? "" : "max-w-5xl p-4 md:p-6"}>
      {!props.embedded && (
        <div className="mb-3 flex flex-wrap items-end gap-3">
          <h1 className="mr-auto text-xl font-semibold">Roll call</h1>
          <label className="text-xs text-gray-600">Date
            <input className={sel + " block"} type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
          </label>
          <Link href="~/robot/morning" className={btn + " inline-flex items-center"} style={{ background: red, color: "#fff", borderColor: red }}>Next: Start your lines</Link>
        </div>
      )}
      <p className="mb-3 max-w-3xl text-sm text-gray-600">
        Everybody is present unless you say otherwise, so only mark the people who are not in. {fmtDay(date)} counts for the whole factory. Where each person works is worked out for you in Start your lines, using their skills.
      </p>
      {err && <div className="mb-3 rounded border border-red-300 bg-red-50 p-2 text-sm text-red-800">{err}</div>}

      {att.operators.length === 0 ? (
        <div className="rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">No operators yet. An admin adds them in Settings under Operators and operations, or by importing the skills matrix.</div>
      ) : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-5">
            <Tile label="On the roll" value={String(f ? f.rostered : att.operators.length)} />
            <Tile label="In today" value={String(f ? f.present : 0)} sub={f ? f.assigned + " already on a line" : ""} colour="#15803d" />
            <Tile label="Absent" value={String(f ? f.absent : 0)} sub={f && f.absentPct !== null ? f.absentPct + "% unplanned" : ""} colour={f && f.absentPct !== null && f.absentPct > 10 ? "#b91c1c" : undefined} />
            <Tile label="Late" value={String(f ? f.late : 0)} sub="Counted as in" />
            <Tile label="Leave or training" value={String(f ? f.onLeave + f.training : 0)} sub="Planned, not counted as absent" />
          </div>

          <div className="mb-3 flex flex-wrap items-center gap-3">
            <input className={sel + " w-56"} placeholder="Search by name" value={search} onChange={(e) => setSearch(e.target.value)} />
            <select className={sel} value={lineF} onChange={(e) => { setLineF(e.target.value); setLimit(150); }} aria-label="Line">
              <option value="">All lines</option>
              {(cfg ? cfg.lines : []).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
            <select className={sel} value={show} onChange={(e) => setShow(e.target.value)}>
              <option value="all">Everyone</option>
              <option value="away">Not in today</option>
              <option value="unassigned">In, not on a line yet</option>
            </select>
            <button className={btn} disabled={busy || notPresent.length === 0} onClick={() => save(notPresent.map((o) => ({ operatorId: o.id, status: "present" })))}>
              Mark everyone present
            </button>
          </div>

          <div className="space-y-1">
            {rows.slice(0, limit).map((o) => {
              const placed = o.status === "moved" || (WORKING.indexOf(o.status) >= 0 && !!o.workLineId);
              return (
                <div key={o.id} className={"flex flex-wrap items-center gap-2 rounded border px-2 py-1 " + (WORKING.indexOf(o.status) >= 0 ? "border-gray-100" : "border-amber-200 bg-amber-50")}>
                  <span className="w-48 truncate text-sm font-medium">{o.name}</span>
                  <span className="inline-flex overflow-hidden rounded border border-gray-300">
                    {STATUS_BUTTONS.map((s) => {
                      const on = o.status === s || (s === "present" && o.status === "moved");
                      return (
                        <button key={s} disabled={busy} className={"px-2.5 py-1 text-xs " + (on ? "text-white" : "bg-white hover:bg-gray-50")} style={on ? { background: COLOUR[s] } : undefined} onClick={() => save([{ operatorId: o.id, status: s, lineId: (s === "present" || s === "late") && placed ? o.workLineId : undefined, reason: s === o.status ? o.reason : "" }])}>
                          {STATUS_LABEL[s]}
                        </button>
                      );
                    })}
                  </span>
                  {WORKING.indexOf(o.status) < 0 && (
                    <select className="h-7 rounded border border-gray-300 bg-white px-1 text-xs" value={o.reason} onChange={(e) => save([{ operatorId: o.id, status: o.status, reason: e.target.value, minutesMissed: o.minutesMissed }])}>
                      <option value="">Reason</option>
                      {att.reasons.map((r) => <option key={r.id} value={r.name}>{r.name}</option>)}
                    </select>
                  )}
                  {(o.status === "late" || o.status === "moved") && (
                    <label className="flex items-center gap-1 text-xs text-gray-600" title="How many minutes of the shift this person was not at work. It comes off their paid time in Where the minutes went and off the line's present minutes.">
                      Minutes missed
                      <input type="number" min={0} max={1440} className="h-7 w-16 rounded border border-gray-300 bg-white px-1 text-xs" defaultValue={o.minutesMissed || ""} aria-label={"Minutes missed by " + o.name} data-testid="minutes-missed"
                        onBlur={(e) => { const v = Math.max(0, Math.round(Number(e.target.value) || 0)); if (v !== (o.minutesMissed || 0)) save([{ operatorId: o.id, status: o.status, minutesMissed: v }]); }} />
                    </label>
                  )}
                  {placed && <span className="ml-auto text-xs text-gray-600">Working on {lineName(o.workLineId)}</span>}
                </div>
              );
            })}
            {rows.length > limit && <button className="w-full rounded border border-gray-300 bg-white p-2 text-sm" data-testid="rollcall-more" onClick={() => setLimit((n) => n + 150)}>Showing {limit} of {rows.length} people. Show 150 more, or pick a line or search for a name.</button>}
            {rows.length === 0 && <div className="rounded border border-gray-200 bg-white p-3 text-sm text-gray-500">Nobody matches.</div>}
          </div>
        </>
      )}
    </div>
  );
}

function Tile(props: { label: string; value: string; sub?: string; colour?: string }) {
  return (
    <div className="rounded border border-gray-200 bg-white p-3">
      <div className="text-xs text-gray-500">{props.label}</div>
      <div className="mt-1 text-2xl font-semibold" style={props.colour ? { color: props.colour } : undefined}>{props.value}</div>
      {props.sub ? <div className="mt-0.5 text-xs text-gray-500">{props.sub}</div> : null}
    </div>
  );
}
