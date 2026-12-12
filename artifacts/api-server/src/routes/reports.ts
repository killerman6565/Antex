import { Router, type IRouter } from "express";
import { rollsDb, historyDb, settingsDb } from "../lib/stores/index.js";
import { jobsDb } from "../lib/jobsDb.js";
import { deliveriesDb } from "../lib/deliveriesDb.js";
import { saToday } from "../purchasing/util";
import { getLayout, binNamesOf, VIRTUAL_LOCATIONS } from "./bins.js";

const router: IRouter = Router();

// Everything in this file is for the stores manager and the floor TV: metres, rolls and
// dates only. No prices, values or costs are read or returned, on purpose.

function r1(n: number) { return Math.round(n * 10) / 10; }
function pad(n: number) { return String(n).padStart(2, "0"); }
// Today in South Africa (the server clock is UTC), as a local-midnight Date so the date helpers below can use it as before.
function saTodayDate(): Date { const [y, m, d] = saToday().split("-").map(Number); return new Date(y, m - 1, d); }
function ymd(d: Date) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }

// History dates come in two shapes: "02/10/2026, 10:00:00" and "2026/10/02, 10:00:00".
function parseAny(s: string): number | null {
  const str = String(s || "");
  let m = str.match(/^(\d{4})[/-](\d{2})[/-](\d{2})/);
  if (m) return parseInt(m[1], 10) * 10000 + parseInt(m[2], 10) * 100 + parseInt(m[3], 10);
  m = str.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (m) return parseInt(m[3], 10) * 10000 + parseInt(m[2], 10) * 100 + parseInt(m[1], 10);
  return null;
}
function keyOf(d: Date) { return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(); }
function dateOfKey(k: number) { return new Date(Math.floor(k / 10000), Math.floor((k % 10000) / 100) - 1, k % 100); }
function daysBetween(fromKey: number, toKey: number) { return Math.round((dateOfKey(toKey).getTime() - dateOfKey(fromKey).getTime()) / 86400000); }

function periodFrom(q: any): { fromKey: number; toKey: number; from: string; to: string; days: number } {
  const today = saTodayDate();
  const toQ = String(q.to || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const fromQ = String(q.from || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const to = toQ ? new Date(parseInt(toQ[1], 10), parseInt(toQ[2], 10) - 1, parseInt(toQ[3], 10)) : today;
  let from: Date;
  if (fromQ) from = new Date(parseInt(fromQ[1], 10), parseInt(fromQ[2], 10) - 1, parseInt(fromQ[3], 10));
  else {
    const days = Math.min(366, Math.max(1, parseInt(String(q.days || "7"), 10) || 7));
    from = new Date(to.getFullYear(), to.getMonth(), to.getDate() - (days - 1));
  }
  if (from.getTime() > to.getTime()) from = to;
  return { fromKey: keyOf(from), toKey: keyOf(to), from: ymd(from), to: ymd(to), days: daysBetween(keyOf(from), keyOf(to)) + 1 };
}

async function onHandByFabric() {
  const [rolls, thresholds] = await Promise.all([rollsDb.getAll(), settingsDb.get("min-thresholds")]);
  const min: Record<string, number> = thresholds && typeof thresholds === "object" ? (thresholds as any) : {};
  const todayKey = keyOf(saTodayDate());
  const map = new Map<string, { type: string; rolls: number; metres: number; oldestDays: number }>();
  for (const r of rolls) {
    if (!(r.remain > 0)) continue;
    if (!map.has(r.type)) map.set(r.type, { type: r.type, rolls: 0, metres: 0, oldestDays: 0 });
    const e = map.get(r.type)!;
    e.rolls++;
    e.metres += r.remain;
    const k = parseAny(r.date);
    if (k) e.oldestDays = Math.max(e.oldestDays, daysBetween(k, todayKey));
  }
  const out = Array.from(map.values()).map((e) => {
    const minimum = Number(min[e.type]) || 0;
    return { type: e.type, rolls: e.rolls, metres: r1(e.metres), oldestDays: e.oldestDays, minimum, low: minimum > 0 && e.metres < minimum };
  });
  out.sort((a, b) => a.type.localeCompare(b.type));
  return { rolls, fabrics: out };
}

async function openJobs() {
  const jobs = await jobsDb.getAll();
  const todayMs = Date.now();
  const withCutting = jobs
    .filter((j: any) => j.status === "ISSUED")
    .map((j: any) => ({
      jobNo: j.jobNo, orderNo: j.orderNo, customer: j.customer, product: j.patternStyle, units: j.unitsRequired, deliveryDate: j.deliveryDate || "",
      issuedMetres: r1(j.issuedMetres || 0), fabrics: Array.from(new Set((j.lines || []).map((l: any) => l.type))),
      daysOut: j.issuedAt ? Math.max(0, Math.floor((todayMs - new Date(j.issuedAt).getTime()) / 86400000)) : 0,
    }));
  return { jobs, withCutting, notIssued: jobs.filter((j: any) => j.status === "DRAFT").length };
}

async function expectedDeliveries() {
  const all = await deliveriesDb.getAll();
  const expected = all
    .filter((d: any) => d.status === "EXPECTED")
    .map((d: any) => ({ ref: d.ref, supplier: d.supplier, dn: d.dn || "", expectedDate: d.expectedDate || "", customer: d.customer || "", rolls: (d.rolls || []).length, metres: r1((d.rolls || []).reduce((a: number, r: any) => a + (r.metres || 0), 0)) }));
  expected.sort((a: any, b: any) => (parseAny(a.expectedDate) || 99999999) - (parseAny(b.expectedDate) || 99999999));
  return { all, expected };
}

router.get("/reports/tv", async (_req, res): Promise<void> => {
  try {
    const [oh, jobs, del] = await Promise.all([onHandByFabric(), openJobs(), expectedDeliveries()]);
    res.json({ fabrics: oh.fabrics, jobs: { withCutting: jobs.withCutting, notIssued: jobs.notIssued }, deliveries: del.expected, generatedAt: new Date().toISOString() });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.get("/reports/weekly", async (req, res): Promise<void> => {
  try {
    const p = periodFrom(req.query);
    const inRange = (s: string) => { const k = parseAny(s); return k !== null && k >= p.fromKey && k <= p.toKey; };
    const [oh, jobs, del, layout] = await Promise.all([onHandByFabric(), openJobs(), expectedDeliveries(), getLayout()]);
    const rollMap = new Map<string, any>(oh.rolls.map((r: any) => [r.rollId, r]));

    const mv = new Map<string, { received: number; issued: number; returned: number; remnants: number; writtenOff: number }>();
    const bump = (type: string, field: "received" | "issued" | "returned" | "remnants" | "writtenOff", qty: number) => {
      if (!type) return;
      if (!mv.has(type)) mv.set(type, { received: 0, issued: 0, returned: 0, remnants: 0, writtenOff: 0 });
      mv.get(type)![field] += qty;
    };
    const wanted: [string, "received" | "issued" | "returned" | "remnants" | "writtenOff"][] = [["RECEIPT", "received"], ["ISSUE", "issued"], ["RETURN", "returned"], ["REMNANT", "remnants"], ["QUALITY", "writtenOff"]];
    for (const [t, field] of wanted) {
      const rows = await historyDb.getAllByType(t);
      for (const h of rows) {
        if (!inRange(h.date)) continue;
        if (t === "RECEIPT" && String(h.operator || "") === "Opening balance") continue;
        const roll = rollMap.get(h.rollId);
        bump(roll ? roll.type : "", field, Number(h.qty) || 0);
      }
    }

    const types = new Set<string>([...oh.fabrics.map((f) => f.type), ...Array.from(mv.keys())]);
    const ohMap = new Map(oh.fabrics.map((f) => [f.type, f]));
    const fabrics = Array.from(types).sort().map((type) => {
      const m = mv.get(type) || { received: 0, issued: 0, returned: 0, remnants: 0, writtenOff: 0 };
      const o = ohMap.get(type);
      return {
        type, onHandRolls: o ? o.rolls : 0, onHandMetres: o ? o.metres : 0, minimum: o ? o.minimum : 0, low: o ? o.low : false, oldestDays: o ? o.oldestDays : 0,
        received: r1(m.received), issued: r1(m.issued), returned: r1(m.returned), remnants: r1(m.remnants), writtenOff: r1(m.writtenOff),
      };
    });
    const sum = (f: (x: any) => number) => r1(fabrics.reduce((a, x) => a + f(x), 0));

    const closedInPeriod = jobs.jobs.filter((j: any) => j.status === "CLOSED" && j.closedAt && ((k) => k >= p.fromKey && k <= p.toKey)(keyOf(new Date(j.closedAt))));
    const issuedInPeriod = jobs.jobs.filter((j: any) => j.issuedAt && ((k) => k >= p.fromKey && k <= p.toKey)(keyOf(new Date(j.issuedAt))));
    const receivedDeliveries = del.all.filter((d: any) => d.status === "RECEIVED" && d.receivedAt && ((k) => k >= p.fromKey && k <= p.toKey)(keyOf(new Date(d.receivedAt))));

    const valid = new Set(binNamesOf(layout).map((b) => b.name.toLowerCase()));
    const virtual = new Set(VIRTUAL_LOCATIONS.map((v) => v.toLowerCase()));
    const live = oh.rolls.filter((r: any) => r.remain > 0);
    const noBin = live.filter((r: any) => { const k = String(r.storageLoc || "").trim().toLowerCase(); return !valid.has(k) && !virtual.has(k); }).length;
    const inReceiving = live.filter((r: any) => String(r.storageLoc || "").trim().toLowerCase() === "receiving").length;
    const todayKey = keyOf(saTodayDate());
    const aged = live.filter((r: any) => { const k = parseAny(r.date); return k !== null && daysBetween(k, todayKey) > 90; });

    // Latest stocktake day: variance is signed in the note, e.g. "(-3.5m)".
    const st = await historyDb.getAllByType("STOCKTAKE");
    let stocktake: any = null;
    if (st.length) {
      const dated = st.map((h: any) => ({ h, k: parseAny(h.date) })).filter((x: any) => x.k !== null);
      if (dated.length) {
        const lastKey = Math.max(...dated.map((x: any) => x.k));
        const day = dated.filter((x: any) => x.k === lastKey);
        const variances = day.map((x: any) => { const m = String(x.h.notes || "").match(/\(([+-]?[\d.]+)m\)/); return m ? parseFloat(m[1]) : 0; });
        stocktake = {
          date: ymd(dateOfKey(lastKey)), rollsCounted: day.length, net: r1(variances.reduce((a: number, v: number) => a + v, 0)),
          absolute: r1(variances.reduce((a: number, v: number) => a + Math.abs(v), 0)), rollsWithVariance: variances.filter((v: number) => v !== 0).length,
        };
      }
    }

    res.json({
      period: { from: p.from, to: p.to, days: p.days },
      totals: {
        received: sum((x) => x.received), issued: sum((x) => x.issued), returned: sum((x) => x.returned), remnants: sum((x) => x.remnants), writtenOff: sum((x) => x.writtenOff),
        onHandRolls: fabrics.reduce((a, x) => a + x.onHandRolls, 0), onHandMetres: sum((x) => x.onHandMetres),
      },
      fabrics,
      jobs: {
        withCutting: jobs.withCutting, notIssued: jobs.notIssued, issuedInPeriod: issuedInPeriod.length, closedInPeriod: closedInPeriod.length,
        unaccountedMetres: r1(closedInPeriod.reduce((a: number, j: any) => a + (j.reconciliation ? j.reconciliation.unaccounted : 0), 0)),
      },
      deliveries: {
        expected: del.expected,
        receivedInPeriod: receivedDeliveries.length,
        missingRolls: receivedDeliveries.reduce((a: number, d: any) => a + (d.rolls || []).filter((r: any) => r.state === "MISSING").length, 0),
        extraRolls: receivedDeliveries.reduce((a: number, d: any) => a + (d.extras || []).length, 0),
      },
      housekeeping: { rollsWithoutBin: noBin, rollsInReceiving: inReceiving, agedRolls: aged.length, agedMetres: r1(aged.reduce((a: number, r: any) => a + r.remain, 0)) },
      stocktake,
    });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

export default router;
