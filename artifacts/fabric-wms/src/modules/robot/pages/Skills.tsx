import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import { api } from "../lib/api";
import { fmtDay, todayStr, type Config } from "../lib/calc";
import { SkillCircle } from "../components/SkillCircle";
import { emptyRef, fetchRef, saveSkill, type RefData, type RefOperation, type RefOperator } from "@/lib/ref";
import { usePermissions } from "@/lib/permissions";
import { forgetCached } from "@/lib/dataCache";
import { OperatorsCard, SKILL_LABELS } from "@/shell/refSections";

type TaktOp = { id: string; name: string; seconds: string; operationId?: string };
type TaktDoc = { garments: Record<string, TaktOp[]> };
type Col = { op: RefOperation; mt: string };
type Group = { id: string; name: string; operators: RefOperator[] };

const BIG_SITE = 150;
const red = "#006600";
const sel = "h-8 rounded border border-gray-300 bg-white px-2 text-sm";
const HEAD1 = 24;
const HEAD2 = 150;
const HEAD3 = 30;

const printCss = [
  "@page { size: A3 landscape; margin: 10mm; }",
  "@media screen { .skills-print { display: none; } }",
  "@media print { .skills-screen { display: none !important; } .skills-print { display: block; } .skills-print .page { page-break-after: always; } .skills-print .page:last-child { page-break-after: auto; } }",
].join(" ");

function Matrix(props: {
  groups: Group[];
  cols: Col[];
  levels: Record<string, Record<string, number>>;
  collapsed?: Record<string, boolean>;
  onToggle?: (id: string) => void;
  onCell?: (op: RefOperator, col: Col, e: React.MouseEvent | React.PointerEvent, kind: "cycle" | "menu") => void;
  size: number;
  print?: boolean;
}) {
  const { groups, cols, levels, size } = props;
  const all = groups.flatMap((g) => g.operators);
  const lvl = (o: RefOperator, c: Col) => (levels[o.id] || {})[c.op.id] || 0;
  const mtGroups: { name: string; n: number }[] = [];
  cols.forEach((c) => {
    const last = mtGroups[mtGroups.length - 1];
    if (last && last.name === c.mt) last.n++;
    else mtGroups.push({ name: c.mt, n: 1 });
  });
  const cellW = size + 12;
  const nameW = props.print ? 150 : 170;
  const sumW = 54;
  const sticky = !props.print;
  const border = "1px solid #e5e7eb";
  const th = (extra: any) => ({ background: "#f9fafb", borderBottom: border, borderRight: border, ...extra });

  return (
    <table className="text-xs" style={{ borderCollapse: "separate", borderSpacing: 0, fontSize: props.print && size >= 20 ? 13 : undefined }}>
      <thead>
        <tr style={{ height: HEAD1 }}>
          <th style={th({ position: sticky ? "sticky" : undefined, left: 0, top: 0, zIndex: 30, minWidth: nameW, width: nameW, textAlign: "left", padding: "0 8px" })} rowSpan={2}>Operator</th>
          <th style={th({ position: sticky ? "sticky" : undefined, left: nameW, top: 0, zIndex: 30, minWidth: sumW, width: sumW, padding: "0 4px" })} rowSpan={2} title="Operations at level 3 or more">Level 3+<br />ops</th>
          {mtGroups.map((g, i) => (
            <th key={i} colSpan={g.n} style={th({ position: sticky ? "sticky" : undefined, top: 0, zIndex: 20, height: HEAD1, fontWeight: 600, color: "#374151", overflow: "hidden", whiteSpace: "nowrap", padding: "0 4px", textAlign: "left" })}>{g.name}</th>
          ))}
        </tr>
        <tr>
          {cols.map((c) => (
            <th key={c.op.id} style={th({ position: sticky ? "sticky" : undefined, top: HEAD1, zIndex: 20, width: cellW, minWidth: cellW, height: HEAD2, verticalAlign: "bottom", padding: "4px 0" })} title={c.op.name}>
              <div style={{ writingMode: "vertical-rl", transform: "rotate(180deg)", margin: "0 auto", maxHeight: HEAD2 - 8, overflow: "hidden", whiteSpace: "nowrap", fontWeight: 500 }}>{c.op.name}</div>
            </th>
          ))}
        </tr>
        <tr style={{ height: HEAD3 }}>
          <th colSpan={2} style={th({ position: sticky ? "sticky" : undefined, left: 0, top: HEAD1 + HEAD2, zIndex: 30, textAlign: "left", padding: "0 8px", fontWeight: 600 })}>Operators at level 3+</th>
          {cols.map((c) => {
            const n = all.filter((o) => lvl(o, c) >= 3).length;
            const low = all.length > 0 && n < 2;
            return (
              <th
                key={c.op.id}
                title={low ? (n === 0 ? "Nobody can do this at level 3 or more" : "Only one person can do this") : n + " operators at level 3 or more"}
                style={th({ position: sticky ? "sticky" : undefined, top: HEAD1 + HEAD2, zIndex: 20, height: HEAD3, background: low ? "#fee2e2" : "#f9fafb", color: low ? "#991b1b" : "#374151", fontWeight: 700 })}
              >
                {n}
              </th>
            );
          })}
        </tr>
      </thead>
      <tbody>
        {groups.map((g) => {
          const open = !(props.collapsed || {})[g.id];
          return [
            <tr key={"g-" + g.id}>
              <td colSpan={cols.length + 2} style={{ background: "#f3f4f6", borderBottom: border, padding: "4px 8px", fontWeight: 600, position: sticky ? "sticky" : undefined, left: 0, zIndex: 5 }}>
                {props.onToggle ? (
                  <button type="button" className="flex items-center gap-2" onClick={() => props.onToggle && props.onToggle(g.id)}>
                    <span style={{ display: "inline-block", width: 10 }}>{open ? "â–¾" : "â–¸"}</span>
                    {g.name} <span className="font-normal text-gray-500">({g.operators.length} operators)</span>
                  </button>
                ) : (
                  <span>{g.name} ({g.operators.length} operators)</span>
                )}
              </td>
            </tr>,
            ...(open
              ? g.operators.map((o) => {
                  const versatility = cols.filter((c) => lvl(o, c) >= 3).length;
                  return (
                    <tr key={o.id} className={o.active ? "" : "opacity-50"}>
                      <td style={{ position: sticky ? "sticky" : undefined, left: 0, zIndex: 10, background: "#fff", borderBottom: border, borderRight: border, padding: "2px 8px", whiteSpace: "nowrap", minWidth: nameW, maxWidth: nameW, overflow: "hidden", textOverflow: "ellipsis" }} title={o.name + (o.active ? "" : " (inactive)")}>
                        {o.name}
                        {!o.active ? <span className="ml-1 text-gray-400">inactive</span> : null}
                      </td>
                      <td style={{ position: sticky ? "sticky" : undefined, left: nameW, zIndex: 10, background: "#fff", borderBottom: border, borderRight: border, textAlign: "center", fontWeight: 600, width: sumW }}>{versatility}</td>
                      {cols.map((c) => {
                        const l = lvl(o, c);
                        return (
                          <td
                            key={c.op.id}
                            data-cell={o.id + "|" + c.op.id}
                            style={{ borderBottom: border, borderRight: "1px solid #f3f4f6", width: cellW, minWidth: cellW, height: size + 8, padding: 0, textAlign: "center", cursor: props.onCell ? "pointer" : "default" }}
                            onClick={props.onCell ? (e) => props.onCell && props.onCell(o, c, e, "cycle") : undefined}
                            onContextMenu={props.onCell ? (e) => { e.preventDefault(); props.onCell && props.onCell(o, c, e, "menu"); } : undefined}
                          >
                            <div style={{ display: "flex", justifyContent: "center" }}>
                              <SkillCircle level={l} size={size} title={o.name + ", " + c.op.name + ": level " + l} />
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })
              : []),
          ];
        })}
      </tbody>
    </table>
  );
}

export default function Skills() {
  const { isAdmin } = usePermissions();
  const [ref, setRef] = useState<RefData>(emptyRef());
  const [cfg, setCfg] = useState<Config | null>(null);
  const [takt, setTakt] = useState<TaktDoc>({ garments: {} });
  const [levels, setLevels] = useState<Record<string, Record<string, number>>>({});
  const [loaded, setLoaded] = useState(false);
  const [lineF, setLineF] = useState("");
  const [q, setQ] = useState("");
  const [mtF, setMtF] = useState("");
  const [garmentF, setGarmentF] = useState("");
  const [showInactive, setShowInactive] = useState(false);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [manage, setManage] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number; op: RefOperator; col: Col } | null>(null);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const press = useRef<{ timer: number | null; fired: boolean; x: number; y: number }>({ timer: null, fired: false, x: 0, y: 0 });
  const [backedUp, setBackedUp] = useState(false);
  // The factory data load sets level 3 for everyone qualified on a machine. That is a starting point, not an assessment, and the page says so.
  const [placeholder, setPlaceholder] = useState(false);
  useEffect(() => {
    if (!isAdmin) return;
    fetch("/api/ref/factory-load").then((r) => (r.ok ? r.json() : null)).then((j) => setPlaceholder(!!(j && j.loaded && j.loaded.fillSkills))).catch(() => undefined);
  }, [isAdmin]);
  const [busy, setBusy] = useState(false);

  const demoCall = async (path: string, init?: RequestInit) => {
    const r = await fetch("/api/ref/demo-skills" + path, init);
    const j = await r.json().catch(() => ({}));
    if (init && init.method && init.method.toUpperCase() !== "GET") forgetCached();
    if (!r.ok) throw new Error(j.message || r.statusText);
    return j;
  };

  const restoreSkillsBackup = async () => {
    if (!window.confirm("Put the skills matrix back exactly as it was before the test spread?")) return;
    setBusy(true);
    setErr("");
    setMsg("");
    try {
      await demoCall("/restore", { method: "POST" });
      await load();
      setBackedUp(false);
      setMsg("The original skills matrix is back.");
    } catch (e: any) {
      setErr(e.message);
    }
    setBusy(false);
  };

  const load = async () => {
    try {
      const r = await fetchRef();
      setRef(r);
      setLevels(r.skills.levels);
    } catch (e: any) {
      setErr(e.message);
    }
  };

  useEffect(() => {
    Promise.all([
      load(),
      api<Config>("/config").then(setCfg).catch(() => undefined),
      api<TaktDoc>("/takt").then((t) => setTakt({ garments: (t && t.garments) || {} })).catch(() => undefined),
      fetch("/api/ref/demo-skills").then((r) => r.json()).then((j) => setBackedUp(!!(j && j.backedUp))).catch(() => undefined),
    ]).then(() => setLoaded(true));
  }, []);

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const key = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("click", close);
    window.addEventListener("scroll", close, true);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("keydown", key);
    };
  }, [menu]);

  const mtName = (id: string) => (ref.machineTypes.find((m) => m.id === id) || { name: "" }).name || "No machine type";

  const cols: Col[] = useMemo(() => {
    const byId = new Map(ref.operations.map((o) => [o.id, o] as [string, RefOperation]));
    if (garmentF) {
      const seen = new Set<string>();
      const out: Col[] = [];
      ((takt.garments || {})[garmentF] || []).forEach((t) => {
        const op = t.operationId ? byId.get(t.operationId) : undefined;
        if (op && !seen.has(op.id)) {
          seen.add(op.id);
          out.push({ op, mt: mtName(op.machineTypeId) });
        }
      });
      return out;
    }
    const order = ref.machineTypes.map((m) => m.id);
    return ref.operations
      .filter((o) => !mtF || o.machineTypeId === mtF)
      .slice()
      .sort((a, b) => {
        const ia = order.indexOf(a.machineTypeId);
        const ib = order.indexOf(b.machineTypeId);
        const ra = ia < 0 ? 999 : ia;
        const rb = ib < 0 ? 999 : ib;
        return ra - rb || a.name.localeCompare(b.name);
      })
      .map((op) => ({ op, mt: mtName(op.machineTypeId) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ref.operations, ref.machineTypes, takt, garmentF, mtF]);

  const groups: Group[] = useMemo(() => {
    const term = q.trim().toLowerCase();
    let ops = ref.operators.filter((o) => (showInactive || o.active) && (!lineF || (lineF === "none" ? !o.homeLineId : o.homeLineId === lineF)) && (!term || o.name.toLowerCase().includes(term) || String(o.employeeNo || "").toLowerCase().includes(term)));
    // On a big site the whole matrix is thousands of rows: until a line is chosen or a name searched, show the first line only (see the notice).
    const big = ref.operators.filter((o) => showInactive || o.active).length > BIG_SITE;
    if (big && !lineF && !term) { const first = ref.lines.find((l) => ops.some((o) => o.homeLineId === l.id)); ops = first ? ops.filter((o) => o.homeLineId === first.id) : ops.slice(0, 60); }
    const out: Group[] = ref.lines.map((l) => ({ id: l.id, name: l.name || "Unnamed line", operators: ops.filter((o) => o.homeLineId === l.id).sort((a, b) => a.name.localeCompare(b.name)) }));
    const known = new Set(ref.lines.map((l) => l.id));
    out.push({ id: "none", name: "No home line", operators: ops.filter((o) => !o.homeLineId || !known.has(o.homeLineId)).sort((a, b) => a.name.localeCompare(b.name)) });
    return out.filter((g) => g.operators.length > 0);
  }, [ref.operators, ref.lines, lineF, showInactive, q]);
  const bigSite = ref.operators.filter((o) => showInactive || o.active).length > BIG_SITE;

  const setLevel = async (o: RefOperator, c: Col, level: number) => {
    const prev = (levels[o.id] || {})[c.op.id] || 0;
    setMsg("");
    setErr("");
    setLevels((p) => ({ ...p, [o.id]: { ...(p[o.id] || {}), [c.op.id]: level } }));
    try {
      await saveSkill(o.id, c.op.id, level);
    } catch (e: any) {
      setLevels((p) => ({ ...p, [o.id]: { ...(p[o.id] || {}), [c.op.id]: prev } }));
      setErr(e.message);
    }
  };

  const onCell = (o: RefOperator, c: Col, e: React.MouseEvent | React.PointerEvent, kind: "cycle" | "menu") => {
    if (!isAdmin) return;
    if (kind === "menu") {
      setMenu({ x: (e as React.MouseEvent).clientX, y: (e as React.MouseEvent).clientY, op: o, col: c });
      return;
    }
    if (press.current.fired) {
      press.current.fired = false;
      return;
    }
    setLevel(o, c, (((levels[o.id] || {})[c.op.id] || 0) + 1) % 5);
  };

  // Long press opens the level menu on tablets.
  const onPointerDown = (e: React.PointerEvent) => {
    if (!isAdmin || e.pointerType === "mouse") return;
    const td = (e.target as HTMLElement).closest("td[data-cell]") as HTMLElement | null;
    if (!td) return;
    const [oid, cid] = (td.getAttribute("data-cell") || "").split("|");
    const o = ref.operators.find((x) => x.id === oid);
    const c = cols.find((x) => x.op.id === cid);
    if (!o || !c) return;
    const x = e.clientX;
    const y = e.clientY;
    press.current.fired = false;
    press.current.x = x;
    press.current.y = y;
    press.current.timer = window.setTimeout(() => {
      press.current.fired = true;
      setMenu({ x, y, op: o, col: c });
    }, 500);
  };
  const movePress = (e: React.PointerEvent) => {
    if (press.current.timer && Math.abs(e.clientX - press.current.x) + Math.abs(e.clientY - press.current.y) > 12) cancelPress();
  };
  const cancelPress = () => {
    if (press.current.timer) window.clearTimeout(press.current.timer);
    press.current.timer = null;
  };

  const garmentsWithOps = (cfg ? cfg.garments : []).filter((g) => ((takt.garments || {})[g.id] || []).some((t) => t.operationId));
  const speeds = ref.skillSpeeds;
  const noOperators = loaded && ref.operators.length === 0;
  const noOps = loaded && ref.operations.length === 0;
  const noLevels = loaded && ref.operators.length > 0 && !Object.values(levels).some((row) => Object.values(row || {}).some((l) => Number(l) > 0));
  const today = fmtDay(todayStr());

  if (!loaded) return <div className="p-6 text-sm text-gray-500">{err || "Loading"}</div>;

  return (
    <div className="p-4 md:p-6">
      <style>{printCss}</style>
      <div className="skills-screen">
        <h1 className="mb-1 text-xl font-semibold">Skills matrix</h1>
        <div className="mb-3 text-sm text-gray-600">
          How well each operator can do each operation. Level 3 or more counts as competent. Line balancing places people using these levels.
          {isAdmin ? " Click a circle to change the level, or right-click (long-press on a tablet) to pick one." : " Only admins can change levels."}
        </div>
        {err && <div className="mb-3 rounded border border-red-300 bg-red-50 p-2 text-sm text-red-800">{err}</div>}
        {msg && <div className="mb-3 rounded border border-green-300 bg-green-50 p-2 text-sm text-green-800">{msg}</div>}

        {placeholder && !noLevels && (
          <div className="mb-3 rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
            Most of the circles at level 3 were filled in from the machines each operator is qualified on (the factory workbook has no skill levels). They are a starting point, not an assessment, so the line balance treats everyone qualified as equally competent. Print the matrix (A3), have the supervisors mark each person's real level, then change them here or import the matrix from Excel in <Link href="~/settings#load" className="underline">Settings, Data</Link>.
          </div>
        )}
        {(noOperators || noOps || noLevels) && (
          <div className="mb-3 rounded border border-amber-300 bg-amber-50 p-3 text-sm">
            {noLevels && <div>Nobody has a skill level yet. {isAdmin ? <>Import the matrix from Excel in <Link href="~/settings#load" className="underline">Settings, Data</Link>, or click a circle below.</> : "Ask an admin to load the skills matrix."}</div>}
            {noOperators && <div>No operators yet. {isAdmin ? <button className="underline" onClick={() => setManage(true)}>Add operators</button> : "Ask an admin to add operators."}</div>}
            {noOps && (
              <div>
                The operations library is empty. Open <Link href="~/robot/takt" className="underline">Takt times</Link> so each time-study operation is linked to the library.
              </div>
            )}
          </div>
        )}

        {bigSite && !lineF && !q.trim() && <div className="mb-3 rounded border border-blue-200 bg-blue-50 p-2 text-sm text-blue-900" data-testid="skills-big-site">This site has more than {BIG_SITE} operators, so the matrix opens on the first line. Pick a line, or search for a person, to see others.</div>}
        <div className="mb-3 flex flex-wrap items-end gap-3">
          <label className="text-xs text-gray-600">
            Line
            <select className={sel + " block"} value={lineF} onChange={(e) => setLineF(e.target.value)}>
              <option value="">All lines</option>
              {ref.lines.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              <option value="none">No home line</option>
            </select>
          </label>
          <label className="text-xs text-gray-600">
            Find a person
            <input className={sel + " block"} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name or employee no" />
          </label>
          <label className="text-xs text-gray-600">
            Machine type
            <select className={sel + " block"} value={mtF} onChange={(e) => setMtF(e.target.value)}>
              <option value="">All machine types</option>
              {ref.machineTypes.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </label>
          <label className="text-xs text-gray-600">
            Garment
            <select className={sel + " block"} value={garmentF} onChange={(e) => setGarmentF(e.target.value)}>
              <option value="">All operations</option>
              {garmentsWithOps.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
            </select>
          </label>
          <label className="flex items-center gap-1 pb-1 text-xs text-gray-600">
            <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} /> Show inactive operators
          </label>
          <div className="ml-auto flex gap-2">
            {isAdmin && backedUp && <button className="rounded border border-amber-400 bg-amber-50 px-3 py-1.5 text-sm text-amber-900 disabled:opacity-40" disabled={busy} onClick={restoreSkillsBackup} title="Test skill levels are in place. This puts the real matrix back.">Test skills in place: restore the original</button>}
            {isAdmin && <Link href="~/settings#load" className="rounded border border-gray-300 bg-white px-3 py-1.5 text-sm" title="Importing the matrix from Excel is in Settings, Data">Import from Excel</Link>}
            {isAdmin && <button className="rounded border border-gray-300 bg-white px-3 py-1.5 text-sm" onClick={() => setManage((m) => !m)}>{manage ? "Hide operators" : "Manage operators"}</button>}
            <button className="rounded px-3 py-1.5 text-sm text-white" style={{ background: red }} onClick={() => window.print()}>Print (A3)</button>
          </div>
        </div>

        {manage && isAdmin && (
          <OperatorsCard data={ref} reload={load} flash={(m) => { setErr(""); setMsg(m); }} fail={(m) => { setMsg(""); setErr(m); }} />
        )}

        <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-1 rounded border border-gray-200 bg-white px-3 py-2 text-xs text-gray-700">
          {[0, 1, 2, 3, 4].map((k) => (
            <span key={k} className="flex items-center gap-1.5">
              <SkillCircle level={k} size={16} />
              <b>{k}</b> {SKILL_LABELS[String(k)]}
              {k > 0 ? <span className="text-gray-500">({speeds[String(k)]}% of standard pace)</span> : <span className="text-gray-500">(not placed)</span>}
            </span>
          ))}
        </div>

        {groups.length > 0 && cols.length > 0 ? (
          <div
            className="overflow-auto rounded border border-gray-200 bg-white"
            style={{ maxHeight: "calc(100vh - 300px)" }}
            onPointerDown={onPointerDown}
            onPointerUp={cancelPress}
            onPointerLeave={cancelPress}
            onPointerCancel={cancelPress}
            onPointerMove={movePress}
          >
            <Matrix
              groups={groups}
              cols={cols}
              levels={levels}
              collapsed={collapsed}
              onToggle={(id) => setCollapsed((p) => ({ ...p, [id]: !p[id] }))}
              onCell={onCell}
              size={20}
            />
          </div>
        ) : (
          loaded && !noOperators && !noOps && (
            <div className="rounded border border-gray-200 bg-white p-4 text-sm text-gray-500">
              {garmentF ? "This garment has no operations linked to the library. Open Takt times to link them." : "No operators match this filter."}
            </div>
          )
        )}

        {menu && (
          <div className="fixed z-50 w-60 rounded border border-gray-200 bg-white py-1 shadow-lg" style={{ left: Math.min(menu.x, window.innerWidth - 250), top: Math.min(menu.y, window.innerHeight - 220) }} onClick={(e) => e.stopPropagation()}>
            <div className="border-b border-gray-100 px-3 py-1 text-xs text-gray-500">{menu.op.name}: {menu.col.op.name}</div>
            {[0, 1, 2, 3, 4].map((k) => (
              <button key={k} className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-gray-50" onClick={() => { const m = menu; setMenu(null); setLevel(m.op, m.col, k); }}>
                <SkillCircle level={k} size={16} />
                <span><b>{k}</b> {SKILL_LABELS[String(k)]}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="skills-print">
        {groups.map((g) => (
          <div key={g.id} className="page">
            <div style={{ marginBottom: 6, display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
              <div style={{ fontSize: 18, fontWeight: 700, color: "#006600" }}>Skills matrix: {g.name}</div>
              <div style={{ fontSize: 11, color: "#555" }}>Printed {today}. {[1, 2, 3, 4].map((k) => k + " = " + SKILL_LABELS[String(k)].split(",")[0] + " (" + speeds[String(k)] + "%)").join("; ")}</div>
            </div>
            <Matrix groups={[g]} cols={cols} levels={levels} size={cols.length > 45 ? 14 : 20} print />
          </div>
        ))}
      </div>
    </div>
  );
}
