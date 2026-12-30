import type { OrdersFigures } from "@workspace/production-calc/antex";
import { Link } from "wouter";
import { PageHead, Notice } from "@/components/erp";
import { axApi, usePoll, fmtNum, fmtRand, fmtM, dueDay, toneFor, useLookups } from "../shared";
import { AsAtStamp } from "../reports/kit";
import { Line, Question, LINE_BTN, type Answer } from "../pages/parts";

// The owner's page: delivering on time? losing money, and where? what needs me today?
// Last whole week against the average of the whole weeks before it. Every figure opens the sum it came from, so it can be redone by hand.
type Week = { from: string; to: string };
type OnTime = { due: number; onTime: number; pct: number | null };
type Yarn = { issuedKg: number; returnedKg: number; goodKg: number; lossKg: number; pct: number | null; cost?: number | null; lines: number };
type Rej = { kg: number; runningKg: number; setupKg: number; madeKg: number; coverage: number; pct: number | null };
type Up = { pct: number; runMin: number; plannedMin: number; offStdMin: number } | null;
type Lost = { minutes: number; cost?: number; uncostedMin: number };
type Data = { today: string; week: Week; before: (Week & { weeks: number }) | null; recording: boolean;
  delivery: { week: OnTime; before: OnTime | null };
  lost: { week: Lost; before: Lost | null; counted: string; minuteRate?: number | null; top: { reason: string; minutes: number; cost?: number }[] };
  yarn: { week: Yarn & { waiting: number; noIssue: number }; before: Yarn | null; target: number | null };
  rejects: { week: Rej; before: Rej | null; target: number | null };
  uptime: { week: Up; before: Up; target: number | null };
  targetsNow: { uptime: number | null; waste: number | null; reject: number | null };
  depts: { dept: string; name: string; uptimePct: number | null; uptimeTarget: number | null; lostMin: number; lostCost?: number | null; yarnKg: number | null; yarnPct: number | null; yarnCost?: number | null; yarnTarget: number | null; rejectKg: number; rejectPct: number | null; rejectTarget: number | null }[] };

const get = <T,>(path: string) => axApi<T>(path).catch(() => null);
const load = async () => {
  const [o, orders, home, qual, calls, fin] = await Promise.all([axApi<Data>("/owner"), axApi<OrdersFigures>("/orders/summary"), get<any>("/home"), get<any>("/quality/overview"), get<any>("/calls/open"), get<any>("/finished/summary")]);
  return { o, orders, home, qual, calls, fin };
};
const plural = (n: number, one: string, many = one + "s") => n + " " + (n === 1 ? one : many);
const span = (w: Week) => dueDay(w.from) + " to " + dueDay(w.to);
/** "up from 92%" and the like. Better or worse is said by the colour and the words around it, never by colour alone. */
const moved = (now: number | null | undefined, then: number | null | undefined, show: (n: number) => string) =>
  now === null || now === undefined || then === null || then === undefined ? "nothing earlier to compare with" : now === then ? "the same as before" : (now > then ? "up from " : "down from ") + show(then);

type How = { sum: string; period: string; target: string; coverage: string };
function Figure({ label, value, note, tone = "info", how }: { label: string; value: string; note: string; tone?: Answer; how: How }) {
  const colour = tone === "bad" ? "text-red-700" : tone === "warn" ? "text-amber-800" : tone === "good" ? "text-green-800" : "text-gray-900";
  return (
    <div className="min-w-0 rounded-lg border border-gray-200 p-3">
      <div className="text-sm font-medium text-muted-foreground">{label}</div>
      <div className={"mt-1 break-words text-2xl font-semibold tabular-nums font-display " + colour}>{value}</div>
      <div className="text-xs text-gray-600">{note}</div>
      <details className="mt-1">
        <summary className="flex min-h-[40px] cursor-pointer items-center text-xs font-medium text-primary underline">How this was worked out</summary>
        <dl className="space-y-1 text-xs text-gray-700">
          {([["Sum", how.sum], ["Period", how.period], ["Target", how.target], ["What it covers", how.coverage]] as const).map(([k, v]) => <div key={k}><dt className="font-semibold">{k}</dt><dd>{v}</dd></div>)}
        </dl>
      </details>
    </div>
  );
}

export default function Management() {
  const { lookups } = useLookups(); const { data, err, reload } = usePoll(load, 120_000, []);
  if (!data) return <><PageHead title="How we are doing" sub="For the owner." />{err ? <Notice>{err}</Notice> : <p className="text-sm text-gray-600" role="status">Working it out...</p>}</>;
  const { o, orders, home, qual, calls, fin } = data;
  const since = (now: number | null, then: number | null) => (now !== then && now !== null ? " Changed since to " + now + "%." : "");
  const money = o.lost.week.cost !== undefined, weeks = o.before?.weeks ?? 0;
  const lastWeek = "Last week, " + span(o.week) + " (Monday to Sunday).";
  const periods = lastWeek + (o.before ? " Before: the average of the " + plural(weeks, "week") + " from " + span(o.before) + "." : " There is no earlier week with records yet.");
  const notYet = "The system has not been recording for a whole week yet.";
  const d = o.delivery, l = o.lost, y = o.yarn, r = o.rejects, u = o.uptime;
  const onTimeTone: Answer = !o.recording || d.week.pct === null ? "info" : d.before?.pct != null && d.week.pct < d.before.pct ? "warn" : "good";
  const answer1 = !o.recording ? "Cannot say yet." : d.week.pct === null ? "Nothing was due last week." : d.week.pct + "% of orders due last week went out on time, " + moved(d.week.pct, d.before?.pct, (n) => n + "%") + ".";
  const worse = (a?: number | null, b?: number | null): Answer => (a != null && b != null && a > b ? "warn" : "info");
  const answer2 = !o.recording ? "Cannot say yet." : money && l.week.cost !== undefined
    ? "Last week: " + fmtRand(l.week.cost) + " of machine time stopped" + (y.week.cost != null ? " and " + fmtRand(y.week.cost) + " of yarn that did not become product." : ".")
    : "Last week: " + fmtNum(l.week.minutes) + " minutes stopped and " + fmtNum(y.week.lossKg, 1) + " kg of yarn that did not become product.";
  const upTone: Answer = u.week && u.target !== null ? (toneFor(u.week.pct, { value: u.target, warn: null } as any) ?? "info") : "info";

  const drafts = (home?.drafts || []) as { dept: string; n: number }[];
  const needs: { key: string; text: string; href: string; go: string }[] = [];
  if (orders.late) needs.push({ key: "late", text: plural(orders.late, "order") + " past its date or going to finish after it" + (orders.atRisk ? ", " + orders.atRisk + " more at risk" : "") + ".", href: "/orders?status=late", go: "See them" });
  if (home?.machines?.down) needs.push({ key: "down", text: plural(home.machines.down, "machine") + " down.", href: "/care", go: "See breakdowns" });
  if (calls?.red) needs.push({ key: "calls", text: plural(calls.red, "call") + " escalated to a manager.", href: "/care/calls", go: "Answer" });
  if (qual?.openHolds) needs.push({ key: "holds", text: plural(qual.openHolds, "quality hold") + " waiting for a decision.", href: "/quality", go: "Decide" });
  for (const x of drafts) needs.push({ key: "draft" + x.dept, text: plural(x.n, "drafted job") + " in " + (lookups?.departments.find((k: any) => k.key === x.dept)?.name || x.dept) + " waiting for approval.", href: "/planning?dept=" + x.dept, go: "Approve" });
  if (home?.orders?.unplanned) needs.push({ key: "unplanned", text: plural(home.orders.unplanned, "job") + " not on a machine yet.", href: "/planning", go: "Plan" });
  if (home?.rawBelowMin) needs.push({ key: "raw", text: plural(home.rawBelowMin, "material") + " below its minimum.", href: "/materials", go: "See stock" });
  if (home?.health) needs.push({ key: "health", text: plural(home.health, "sum") + " in last night's check did not add up.", href: "/masters/health", go: "See which" });
  const places = (fin?.places || []) as { key: string; name: string; metres: number; value?: number; unpricedM: number }[];

  return (
    <div className="space-y-4">
      <PageHead title="How we are doing" sub={"Last week is " + span(o.week) + (o.before ? ", set against the " + plural(weeks, "week") + " before it." : ".")} />

      <Question title="Are we delivering on time?" answer={answer1} tone={onTimeTone}>
        <div className="mt-2 grid gap-3 sm:grid-cols-3">
          <Figure label="Sent on time last week" value={o.recording && d.week.pct !== null ? d.week.pct + "%" : "Cannot say"} note={o.recording ? (d.week.due ? d.week.onTime + " of " + d.week.due + " orders; " + moved(d.week.pct, d.before?.pct, (n) => n + "%") : "nothing was due") : notYet} tone={onTimeTone}
            how={{ sum: d.week.due + " orders were due last week. " + d.week.onTime + " of them went out in full by their date: " + d.week.onTime + " / " + d.week.due + " x 100 = " + (d.week.pct ?? "-") + "%." + (d.before ? " Before: " + d.before.onTime + " / " + d.before.due + " = " + d.before.pct + "%." : ""), period: periods, target: "No target is set for on-time delivery.", coverage: "Orders with a date. Make-to-stock orders are left out. A line closed short counts as sent." + (orders.noDue.n ? " " + plural(orders.noDue.n, "open order") + " with no date are not in it." : "") }} />
          <Figure label="Late now" value={String(orders.late)} note={plural(orders.open, "order") + " open"} tone={orders.late ? "bad" : "good"}
            how={{ sum: "Open orders whose date has passed, or whose planned finish is after their date.", period: "Today.", target: "None.", coverage: "The same count as the Orders page." }} />
          <Figure label="At risk" value={String(orders.atRisk)} note="Close to their date" tone={orders.atRisk ? "warn" : "good"}
            how={{ sum: "Open orders planned to finish within the buffer set in Settings before their date.", period: "Today.", target: "None.", coverage: "The same count as the Orders page." }} />
        </div>
      </Question>

      <Question title="Are we losing money, and where?" answer={answer2} tone={o.recording ? "warn" : "info"}>
        <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Figure label="Machine stops" value={!o.recording ? "Cannot say" : money ? fmtRand(l.week.cost) : fmtNum(l.week.minutes) + " min"} tone={worse(l.week.minutes, l.before?.minutes)}
            note={o.recording ? (money ? moved(l.week.cost, l.before?.cost, fmtRand) : moved(l.week.minutes, l.before?.minutes, (n) => fmtNum(n) + " min")) : notYet}
            how={{ sum: fmtNum(l.week.minutes) + " minutes stopped." + (money ? " Rand is worked out for " + l.counted + " only: " + fmtNum(l.week.minutes - l.week.uncostedMin) + " min" + (l.minuteRate ? " x R" + l.minuteRate + " a minute (est.)" : " at each department's minute rate (est.)") + " = " + fmtRand(l.week.cost) + "." : "") + (l.top.length ? " Biggest causes: " + l.top.map((t) => t.reason + " " + fmtNum(t.minutes) + " min").join(", ") + "." : ""), period: periods, target: "No target in rand. See uptime.", coverage: "Stops recorded on the tablets, in working hours. A stop nobody recorded is not in it." }} />
          <Figure label="Yarn not in the product" value={!o.recording || !y.week.lines ? "Cannot say" : money && y.week.cost != null ? fmtRand(y.week.cost) : fmtNum(y.week.lossKg, 1) + " kg"} tone={y.week.pct !== null && y.target !== null && y.week.pct > y.target ? "bad" : "info"}
            note={!o.recording ? notYet : !y.week.lines ? "No order line was finished and packed last week." : fmtNum(y.week.lossKg, 1) + " kg, " + (y.week.pct ?? "-") + "% of the yarn issued; " + moved(y.week.pct, y.before?.pct, (n) => n + "%")}
            how={{ sum: "Issued " + fmtNum(y.week.issuedKg, 1) + " kg less returned " + fmtNum(y.week.returnedKg, 1) + " kg, less good product packed " + fmtNum(y.week.goodKg, 1) + " kg = " + fmtNum(y.week.lossKg, 1) + " kg (" + (y.week.pct ?? "-") + "%)." + (money && y.week.cost != null ? " Priced at what those lots cost: " + fmtRand(y.week.cost) + "." : money ? " Not every lot has a price, so no rand is given." : ""), period: periods, target: (y.target === null ? "No factory target set; see the departments." : y.target + "% (Settings, Targets).") + since(o.targetsNow.waste, y.target), coverage: plural(y.week.lines, "order line") + " finished and packed. " + y.week.waiting + " finished but not packed yet are left out; " + y.week.noIssue + " had no yarn booked out." }} />
          <Figure label="Rejects" value={!o.recording ? "Cannot say" : fmtNum(r.week.kg, 1) + " kg"} tone={worse(r.week.pct, r.before?.pct)}
            note={o.recording ? (r.week.pct === null ? "Too little is weighed to give a percent." : r.week.pct + "% of what was made; " + moved(r.week.pct, r.before?.pct, (n) => n + "%")) : notYet}
            how={{ sum: fmtNum(r.week.runningKg, 1) + " kg rejected while running / " + fmtNum(r.week.madeKg, 1) + " kg made x 100 = " + (r.week.pct ?? "-") + "%. Set-up rejects, shown apart: " + fmtNum(r.week.setupKg, 1) + " kg.", period: periods, target: (r.target === null ? "Each department has its own (below)." : r.target + "% (Settings, Targets).") + since(o.targetsNow.reject, r.target), coverage: r.week.coverage + "% of the metres made have a weight a metre; under 60% no percent is given. This yarn is already in the figure next to it: do not add them." }} />
          <Figure label="Uptime" value={o.recording && u.week ? u.week.pct + "%" : "Cannot say"} tone={upTone}
            note={o.recording && u.week ? (u.target === null ? "" : "Target " + u.target + "%; ") + moved(u.week.pct, u.before?.pct, (n) => n + "%") : notYet}
            how={{ sum: u.week ? fmtNum(u.week.runMin) + " minutes running / (" + fmtNum(u.week.plannedMin) + " planned minutes less " + fmtNum(u.week.offStdMin) + " that do not count) x 100 = " + u.week.pct + "%." : "Nothing recorded.", period: periods, target: (u.target === null ? "None set." : u.target + "% (Settings, Targets).") + since(o.targetsNow.uptime, u.target), coverage: "Every production machine, in its department's working hours." }} />
        </div>

        {o.depts.length > 0 && <>
          <h3 className="mb-1 mt-4 text-sm font-semibold">Where, last week</h3>
          <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200 text-sm">
            {o.depts.map((x) => <li key={x.dept} className="grid grid-cols-2 gap-x-3 gap-y-1 p-2.5 md:grid-cols-5">
              <Link href={"/planning?dept=" + x.dept} className="col-span-2 flex min-h-[40px] items-center gap-2 font-semibold hover:underline md:col-span-1">{x.name}{orders.depts[x.dept]?.late ? <span className="text-xs font-semibold text-red-700">{orders.depts[x.dept].late} late</span> : null}</Link>
              <span><span className="block text-xs text-gray-500">Uptime</span><span className={x.uptimePct !== null && x.uptimeTarget !== null && x.uptimePct < x.uptimeTarget ? "text-red-700" : ""}>{x.uptimePct === null ? "-" : x.uptimePct + "%"}</span></span>
              <span><span className="block text-xs text-gray-500">Stops</span>{x.lostCost != null ? fmtRand(x.lostCost) : fmtNum(x.lostMin) + " min"}</span>
              <span><span className="block text-xs text-gray-500">Yarn not in product</span><span className={x.yarnPct !== null && x.yarnTarget !== null && x.yarnPct > x.yarnTarget ? "text-red-700" : ""}>{x.yarnKg === null ? "-" : x.yarnCost != null ? fmtRand(x.yarnCost) : fmtNum(x.yarnKg, 1) + " kg"}{x.yarnPct !== null ? " (" + x.yarnPct + "%)" : ""}</span></span>
              <span><span className="block text-xs text-gray-500">Rejects</span><span className={x.rejectPct !== null && x.rejectTarget !== null && x.rejectPct > x.rejectTarget ? "text-red-700" : ""}>{fmtNum(x.rejectKg, 1)} kg{x.rejectPct !== null ? " (" + x.rejectPct + "%)" : ""}</span></span>
            </li>)}
          </ul>
          <p className="mt-1 text-xs text-gray-600">Red is past the target in Settings. Stops are shown in minutes where no minute rate applies.</p>
        </>}
      </Question>

      <Question title="What needs me today?" tone={orders.late || home?.machines?.down ? "bad" : needs.length ? "warn" : "good"} answer={needs.length ? plural(needs.length, "thing") + " to look at." : "Nothing is waiting for you."}
        lines={needs.map((n) => <Line key={n.key} action={<Link href={n.href} className={LINE_BTN}>{n.go}</Link>}>{n.text}</Line>)} />

      {places.map((p) => <Question key={p.key} title={"What is held at " + p.name + "?"} tone="info" answer={fmtM(p.metres) + (p.value !== undefined ? ", worth " + fmtRand(p.value) + " at the product list prices." : " on hand.")}
        lines={<Line action={<Link href="/stock" className={LINE_BTN}>See the stock</Link>}>{p.unpricedM > 0 ? fmtM(p.unpricedM) + " has no price and is not in the rand figure." : "Kept by quantity: what was sent there less what the agent has sent out."}</Line>} />)}

      <p><AsAtStamp at={new Date().toISOString()} onRefresh={reload} /></p>
    </div>
  );
}
