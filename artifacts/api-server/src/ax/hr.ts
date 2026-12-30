import { loadTargets } from "./targets";
import { pickTarget } from "@workspace/production-calc/antex";
import { Router, type IRouter } from "express";
import { query, withTx } from "../lib/pg";
import { requirePerm } from "../lib/authorization";
import { fail, bad, missing, text, int, isDay, saToday, actor, event, assertDept, scopeOf } from "./util";

// People: skills matrix, attendance and shift roster. Mounted at /api/ax/hr. Anyone who can see Antex can read; a supervisor (ax.plan) writes,
// and only for the departments they work in.
const router: IRouter = Router();
const view = requirePerm("ax.view");
const plan = requirePerm("ax.plan");

export const STATUSES = ["present", "late", "absent", "sick", "leave", "training"] as const;
export const LEVELS = ["Cannot do it", "Learning", "Works alone", "Can set up", "Can train others"];
const dayOr = (v: unknown, d: string) => (isDay(v) ? v : d);
const validDay = (v: unknown, what = "The date") => { if (!isDay(v) || Number.isNaN(Date.parse(v + "T00:00:00Z")) || new Date(v + "T00:00:00Z").toISOString().slice(0, 10) !== v) throw bad(what + " must be a real day, like 2026-12-14."); return v; };
const addD = (d: string, n: number) => new Date(Date.parse(d + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
/** The Monday on or before a day. */
export const mondayOf = (d: string) => { const wd = new Date(d + "T00:00:00Z").getUTCDay() || 7; return addD(d, 1 - wd); };

/** The shift names a roster may use: the usual ones plus any already on a person's record. */
async function shiftNames(): Promise<string[]> {
  const r = await query("SELECT DISTINCT shift FROM ax_people WHERE shift <> '' AND active");
  return [...new Set(["Day A", "Day B", "Night", ...r.map((x: any) => x.shift), "Off"])];
}
// Only the departments this person may change. An empty scope means all.
async function mayEditDept(req: any, dept: string) { const s = await scopeOf(req); if (s.length) await assertDept(req, dept); }

// ---------------------------------------------------------------- skills
router.get("/skills", view, async (req, res) => {
  try {
    const dept = text(req.query.dept, 30);
    const [skills, people, levels] = await Promise.all([
      query("SELECT id, name, dept FROM ax_skills WHERE active AND ($1::text = '' OR dept = '' OR dept = $1) ORDER BY dept, sort, name", [dept]),
      query("SELECT clock, name, dept, shift FROM ax_people WHERE active AND ($1::text = '' OR dept = $1) AND role = 'operator' ORDER BY name", [dept]),
      query("SELECT clock, skill_id AS \"skillId\", level, updated_at AS \"on\" FROM ax_person_skills WHERE level > 0"),
    ]);
    const lv = new Map<string, number>(), when = new Map<string, string>(); for (const l of levels) { lv.set(l.clock + ":" + l.skillId, l.level); when.set(l.clock + ":" + l.skillId, l.on); }
    const rows = people.map((p: any) => ({ ...p, levels: Object.fromEntries(skills.map((s: any) => [s.id, lv.get(p.clock + ":" + s.id) || 0])), dates: Object.fromEntries(skills.map((s: any) => [s.id, when.get(p.clock + ":" + s.id) || null])) }));
    // Coverage: how many people can work alone at it. Under two is a single point of failure.
    const coverage = skills.map((s: any) => { const who = rows.filter((p: any) => p.levels[s.id] >= 2 && (!s.dept || p.dept === s.dept)); return { skillId: s.id, can: who.length, names: who.map((p: any) => p.name) }; });
    res.json({ skills, people: rows, coverage, levels: LEVELS });
  } catch (e) { fail(res, e); }
});
router.post("/skills", plan, async (req, res) => {
  try {
    const name = text(req.body && req.body.name, 60); const dept = text(req.body && req.body.dept, 30);
    if (!name) throw bad("Give the skill a name.");
    if (dept) await mayEditDept(req, dept); else if ((await scopeOf(req)).length) throw bad("A skill for every department can only be added by an administrator or back office.");
    const r = await query("INSERT INTO ax_skills (name, dept, sort) VALUES ($1,$2,(SELECT coalesce(max(sort),0)+1 FROM ax_skills)) ON CONFLICT (dept, name) DO UPDATE SET active = TRUE RETURNING id", [name, dept]);
    await event("people", actor(req), "Skill added: " + name + (dept ? " (" + dept + ")" : ""));
    res.status(201).json({ id: r[0].id });
  } catch (e) { fail(res, e); }
});
// One skill for each machine group in a department (knit, weave, braid and so on), so a new matrix starts with something useful in it.
router.post("/skills/from-machines", plan, async (req, res) => {
  try {
    const dept = text(req.body && req.body.dept, 30); if (!dept) throw bad("Choose a department.");
    await mayEditDept(req, dept);
    const groups = await query("SELECT DISTINCT grp FROM ax_machines WHERE dept = $1 AND active AND grp <> '' ORDER BY grp", [dept]);
    let added = 0;
    for (const g of groups) {
      const name = g.grp.charAt(0).toUpperCase() + g.grp.slice(1) + " machines";
      const r = await query("INSERT INTO ax_skills (name, dept, sort) VALUES ($1,$2,(SELECT coalesce(max(sort),0)+1 FROM ax_skills)) ON CONFLICT (dept, name) DO NOTHING RETURNING id", [name, dept]);
      added += r.length;
    }
    await event("people", actor(req), added + " skills added from the machine groups in " + dept);
    res.json({ added });
  } catch (e) { fail(res, e); }
});
router.put("/skills/:id", plan, async (req, res) => {
  try {
    const id = int(req.params.id); const b = req.body || {};
    const cur = (await query("SELECT dept FROM ax_skills WHERE id = $1", [id]))[0]; if (!cur) throw missing("Skill");
    if (cur.dept) await mayEditDept(req, cur.dept);
    await query("UPDATE ax_skills SET name = coalesce(nullif($2,''), name), active = coalesce($3, active) WHERE id = $1", [id, text(b.name, 60), typeof b.active === "boolean" ? b.active : null]);
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});
router.put("/skills-level", plan, async (req, res) => {
  try {
    const b = req.body || {}; const clock = text(b.clock, 12); const skillId = int(b.skillId); const level = Number(b.level);
    if (!Number.isInteger(level) || level < 0 || level > 4) throw bad("The level is a whole number from 0 to 4.");
    const p = (await query("SELECT name, dept FROM ax_people WHERE clock = $1", [clock]))[0]; if (!p) throw missing("Person");
    const s = (await query("SELECT name FROM ax_skills WHERE id = $1 AND active", [skillId]))[0]; if (!s) throw missing("Skill");
    await mayEditDept(req, p.dept);
    if (level === 0) await query("DELETE FROM ax_person_skills WHERE clock = $1 AND skill_id = $2", [clock, skillId]);
    else await query("INSERT INTO ax_person_skills (clock, skill_id, level, by) VALUES ($1,$2,$3,$4) ON CONFLICT (clock, skill_id) DO UPDATE SET level = EXCLUDED.level, updated_at = now(), by = EXCLUDED.by", [clock, skillId, level, actor(req)]);
    await event("people", actor(req), p.name + ": " + s.name + " set to " + LEVELS[level]);
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});

// A warning (never a block) when someone is put on a machine: the skill is the one named for the machine's group (see /skills/from-machines). No such skill set up means no warning.
router.get("/skills/check", view, async (req, res) => {
  try {
    const clock = text(req.query.clock, 12), machine = text(req.query.machine, 30);
    const m = (await query("SELECT grp, dept FROM ax_machines WHERE code = $1", [machine]))[0]; if (!m) throw bad("That machine does not exist.");
    const sk = (await query("SELECT id, name FROM ax_skills WHERE active AND dept = $1 AND lower(name) = lower($2)", [m.dept, m.grp + " machines"]))[0];
    if (!sk) { res.json({ ok: true, message: "" }); return; }
    const lvl = Number((await query("SELECT level FROM ax_person_skills WHERE clock = $1 AND skill_id = $2", [clock, sk.id]))[0]?.level || 0);
    res.json({ ok: lvl >= 2, level: lvl, skill: sk.name, message: lvl >= 2 ? "" : lvl === 0 ? "This person has no recorded training on " + sk.name + ". Tell a supervisor." : "This person is still learning " + sk.name + ". Check the first run." });
  } catch (e) { fail(res, e); }
});

// ---------------------------------------------------------------- attendance
router.get("/attendance", view, async (req, res) => {
  try {
    const day = dayOr(req.query.day, saToday()); const dept = text(req.query.dept, 30);
    const [people, marks, ro, cal] = await Promise.all([
      query("SELECT clock, name, dept, shift FROM ax_people WHERE active AND ($1::text = '' OR dept = $1) ORDER BY dept, name", [dept]),
      query("SELECT clock, status, note FROM ax_attendance WHERE day = $1", [day]),
      query("SELECT clock, shift FROM ax_roster WHERE day = $1", [day]),
      query("SELECT kind, note FROM ax_calendar WHERE day = $1", [day]),
    ]);
    const m = new Map(marks.map((x: any) => [x.clock, x])), r = new Map(ro.map((x: any) => [x.clock, x.shift]));
    const rows = people.map((p: any) => ({ ...p, rosterShift: r.get(p.clock) || p.shift, off: r.get(p.clock) === "Off", status: m.get(p.clock)?.status || null, note: m.get(p.clock)?.note || "" }));
    const counts: Record<string, number> = { unmarked: rows.filter((x) => !x.status && !x.off).length, off: rows.filter((x) => x.off && !x.status).length };
    for (const s of STATUSES) counts[s] = rows.filter((x) => x.status === s).length;
    res.json({ day, calendar: cal[0] || null, people: rows, counts, statuses: STATUSES });
  } catch (e) { fail(res, e); }
});
router.put("/attendance", plan, async (req, res) => {
  try {
    const b = req.body || {}; const day = validDay(b.day);
    if (day > addD(saToday(), 90)) throw bad("That is more than 90 days ahead.");
    const marks = Array.isArray(b.marks) ? b.marks.slice(0, 500) : []; if (!marks.length) throw bad("Nothing to save.");
    const who = actor(req);
    const n = await withTx(async (q) => {
      let done = 0;
      for (const mk of marks) {
        const clock = text(mk && mk.clock, 12); const status = text(mk && mk.status, 12);
        if (status && !(STATUSES as readonly string[]).includes(status)) throw bad("'" + status + "' is not an attendance status. Use " + STATUSES.join(", ") + ".");
        if (!clock) throw bad("A clock number is missing.");
        const p = (await q("SELECT name, dept FROM ax_people WHERE clock = $1", [clock]))[0]; if (!p) throw missing("Person " + clock);
        await mayEditDept(req, p.dept);
        if (!status) await q("DELETE FROM ax_attendance WHERE day = $1 AND clock = $2", [day, clock]);
        else await q("INSERT INTO ax_attendance (day, clock, status, note, by) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (day, clock) DO UPDATE SET status = EXCLUDED.status, note = EXCLUDED.note, by = EXCLUDED.by, at = now()", [day, clock, status, text(mk.note, 120), who]);
        done++;
      }
      return done;
    });
    await event("people", who, "Attendance for " + day + ": " + n + " change" + (n === 1 ? "" : "s"));
    res.json({ saved: n });
  } catch (e) { fail(res, e); }
});
// Everyone who is rostered and not marked yet becomes present: the supervisor then only has to change the exceptions.
router.post("/attendance/all-present", plan, async (req, res) => {
  try {
    const day = validDay(req.body && req.body.day); const dept = text(req.body && req.body.dept, 30);
    const s = await scopeOf(req); if (s.length) { if (!dept) throw bad("Choose your department first."); await assertDept(req, dept); }
    const r = await query(`INSERT INTO ax_attendance (day, clock, status, by)
      SELECT $1::date, p.clock, 'present', $3 FROM ax_people p LEFT JOIN ax_roster r ON r.day = $1::date AND r.clock = p.clock
      WHERE p.active AND ($2::text = '' OR p.dept = $2) AND coalesce(r.shift, p.shift) <> 'Off' ON CONFLICT (day, clock) DO NOTHING RETURNING clock`, [day, dept, actor(req)]);
    await event("people", actor(req), "Everyone marked present for " + day + (dept ? " in " + dept : "") + ": " + r.length + " people");
    res.json({ marked: r.length });
  } catch (e) { fail(res, e); }
});
router.get("/attendance/summary", view, async (req, res) => {
  try {
    const to = dayOr(req.query.to, saToday()); const from = dayOr(req.query.from, addD(to, -29)); const dept = text(req.query.dept, 30);
    if (from > to) throw bad("The start date is after the end date.");
    if (Date.parse(to) - Date.parse(from) > 93 * 864e5) throw bad("Choose 93 days or fewer.");
    const rows = await query(`SELECT p.clock, p.name, p.dept,
      count(*) FILTER (WHERE a.status IN ('present','late','training'))::int AS here, count(*) FILTER (WHERE a.status = 'late')::int AS late,
      count(*) FILTER (WHERE a.status = 'absent')::int AS absent, count(*) FILTER (WHERE a.status = 'sick')::int AS sick, count(*) FILTER (WHERE a.status = 'leave')::int AS leave
      FROM ax_people p LEFT JOIN ax_attendance a ON a.clock = p.clock AND a.day BETWEEN $1::date AND $2::date WHERE p.active AND ($3::text = '' OR p.dept = $3) GROUP BY p.clock, p.name, p.dept ORDER BY p.name`, [from, to, dept]);
    res.json({ from, to, target: pickTarget(await loadTargets(), "attendance_pct", dept ? { dept } : {}, to), people: rows.map((r: any) => ({ ...r, marked: r.here + r.absent + r.sick + r.leave, pct: r.here + r.absent + r.sick ? Math.round((r.here / (r.here + r.absent + r.sick)) * 100) : null })) });
  } catch (e) { fail(res, e); }
});

// ---------------------------------------------------------------- roster
router.get("/roster", view, async (req, res) => {
  try {
    const from = mondayOf(dayOr(req.query.from, saToday())); const dept = text(req.query.dept, 30); const days = [0, 1, 2, 3, 4, 5, 6].map((i) => addD(from, i));
    const [people, rows, cal, shifts] = await Promise.all([
      query("SELECT clock, name, dept, shift FROM ax_people WHERE active AND ($1::text = '' OR dept = $1) ORDER BY dept, name", [dept]),
      query("SELECT day, clock, shift FROM ax_roster WHERE day BETWEEN $1::date AND $2::date", [days[0], days[6]]),
      query("SELECT day, kind, note FROM ax_calendar WHERE day BETWEEN $1::date AND $2::date", [days[0], days[6]]),
      shiftNames(),
    ]);
    const set = new Map(rows.map((r: any) => [r.clock + ":" + r.day, r.shift]));
    res.json({ from, days: days.map((d) => ({ day: d, calendar: cal.find((c: any) => c.day === d) || null })), shifts,
      people: people.map((p: any) => ({ ...p, cells: days.map((d) => { const s = set.get(p.clock + ":" + d); const wd = new Date(d + "T00:00:00Z").getUTCDay(); return { shift: s || (wd === 0 || wd === 6 ? "Off" : p.shift), own: !s }; }) })) });
  } catch (e) { fail(res, e); }
});
router.put("/roster", plan, async (req, res) => {
  try {
    const b = req.body || {}; const day = validDay(b.day); const clock = text(b.clock, 12); const shift = text(b.shift, 20);
    const p = (await query("SELECT name, dept FROM ax_people WHERE clock = $1", [clock]))[0]; if (!p) throw missing("Person");
    if (shift && !(await shiftNames()).includes(shift)) throw bad("'" + shift + "' is not a shift Antex uses.");
    await mayEditDept(req, p.dept);
    if (!shift) await query("DELETE FROM ax_roster WHERE day = $1 AND clock = $2", [day, clock]);
    else await query("INSERT INTO ax_roster (day, clock, shift, by) VALUES ($1,$2,$3,$4) ON CONFLICT (day, clock) DO UPDATE SET shift = EXCLUDED.shift, by = EXCLUDED.by", [day, clock, shift, actor(req)]);
    await event("people", actor(req), "Roster: " + p.name + " on " + day + " is " + (shift || "back to their usual shift"));
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});
// Copy the changes made in one week to another week.
router.post("/roster/copy", plan, async (req, res) => {
  try {
    const from = mondayOf(validDay(req.body && req.body.from, "The week to copy")); const to = mondayOf(validDay(req.body && req.body.to, "The week to copy into")); const dept = text(req.body && req.body.dept, 30);
    if (from === to) throw bad("Choose a different week to copy into.");
    const s = await scopeOf(req); if (s.length) { if (!dept) throw bad("Choose your department first."); await assertDept(req, dept); }
    const shift = Math.round((Date.parse(to) - Date.parse(from)) / 864e5);
    const r = await query(`INSERT INTO ax_roster (day, clock, shift, by) SELECT r.day + $3::int, r.clock, r.shift, $4 FROM ax_roster r JOIN ax_people p ON p.clock = r.clock
      WHERE r.day BETWEEN $1::date AND $1::date + 6 AND ($2::text = '' OR p.dept = $2) ON CONFLICT (day, clock) DO UPDATE SET shift = EXCLUDED.shift, by = EXCLUDED.by RETURNING clock`, [from, dept, shift, actor(req)]);
    await event("people", actor(req), "Roster copied from the week of " + from + " to the week of " + to + ": " + r.length + " entries");
    res.json({ copied: r.length });
  } catch (e) { fail(res, e); }
});

export default router;
