// Shift timetable examples, so the editor shows more than the starting pattern: a Saturday overtime pattern, a night shift that runs past midnight, a two-shift day, and one
// Saturday in the coming weeks switched on as a one-off. None of them is on the normal week, so the history and the demo lines are unchanged.
import { get, put, log, step, isoOffset, dayOffset } from "./lib.mjs";
const S = "shifts";

export async function seed() {
  const cur = await get("/robot/shift");
  if (cur.shift.patterns.length > 2) { log(S, "extra patterns already there, skipping"); return; }
  await step(S, "Saturday overtime, Night shift (22:00 to 06:00) and Two shifts (06:00 to 22:00) patterns, and one Saturday worked as a one-off", async () => {
    const hourly = (from, to, shift, startId = 1) => {
      const out = []; let t = from, id = startId;
      while (t < to) { const e = Math.min(t + 60, to); const h = (m) => String(Math.floor(m / 60) % 24).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0"); out.push({ id: "s" + id++, label: h(t), start: h(t), end: h(e), minutes: e - t, shift }); t = e; }
      return out;
    };
    const sat = { id: "sat-ot", name: "Saturday overtime", breaks: [{ label: "Tea", start: "09:30", end: "09:45" }], slots: hourly(7 * 60, 13 * 60, "Day") };
    const night = { id: "night", name: "Night shift", breaks: [{ label: "Meal", start: "01:00", end: "01:30" }], slots: hourly(22 * 60, 30 * 60, "Night") };
    const two = { id: "two-shift", name: "Two shifts", breaks: [{ label: "Lunch", start: "11:00", end: "11:30" }, { label: "Supper", start: "18:30", end: "19:00" }], slots: [...hourly(6 * 60, 14 * 60, "Day"), ...hourly(14 * 60, 22 * 60, "Afternoon", 9)] };
    // the first Saturday at least ten days away
    const d = dayOffset(10); while (d.getDay() !== 6) d.setDate(d.getDate() + 1);
    const shift = { ...cur.shift, patterns: [...cur.shift.patterns, sat, night, two], dayOverrides: { ...cur.shift.dayOverrides, [d.toISOString().slice(0, 10)]: "sat-ot" } };
    await put("/robot/shift", { shift });
  });
}
