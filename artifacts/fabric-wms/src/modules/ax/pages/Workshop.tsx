import { ExitButton } from "../platform/ExitButton";
import { AntexLogo } from "../brand/logo";
import { useMemo, useState, type ReactNode } from "react";
import { Link } from "wouter";
import { CalendarClock, ChevronLeft, Search, TriangleAlert, Wrench } from "lucide-react";
import { axApi, send, usePoll, useLookups, fmtDateTime } from "../shared";
import { Banner, Big, Ctx, useAct } from "../floor/ui";
import { makeT } from "../floor/tabletText";
import { mins } from "../care/common";
import { useLoad } from "@/components/erp";
import type { Breakdown } from "../care/Breakdowns";
import type { Service } from "../care/Services";
import CallButton from "../care/CallButton";

// The workshop tablet for the maintenance team: four big tiles, full screen, no shell. See what is broken, report a breakdown, do a service, find a machine.
// shortcut: English only and no offline queue, the machine tablet has both; add them here when the workshop uses it every day.
type View = "home" | "waiting" | "report" | "service" | "find";
type Person = { clock: string; name: string };
const store = { get: (k: string) => { try { return localStorage.getItem(k) || ""; } catch { return ""; } }, set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } } };
const TILE = {
  green: "border-green-700 bg-green-600 text-white", red: "border-red-700 bg-red-600 text-white", amber: "border-amber-400 bg-amber-100 text-amber-950",
  white: "border-gray-300 bg-white text-gray-900", blue: "border-blue-600 bg-blue-100 text-blue-950",
};

function Tile({ tone, icon, title, sub, onClick }: { tone: keyof typeof TILE; icon: ReactNode; title: string; sub: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={"flex min-h-[200px] flex-col items-center justify-center gap-3 rounded-3xl border-4 p-6 text-center shadow-sm transition active:scale-[0.99] focus-visible:outline focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-blue-600 " + TILE[tone]}>
      <span aria-hidden>{icon}</span><span className="text-3xl font-bold leading-tight">{title}</span><span className="text-lg opacity-90">{sub}</span>
    </button>
  );
}

export default function Workshop() {
  const [view, setView] = useState<View>("home"); const [who, setWho] = useState(() => store.get("ax.workshop.who")); const [asking, setAsking] = useState(false);
  const [prefill, setPrefill] = useState("");
  const { data: open, reload: reloadOpen } = usePoll<Breakdown[]>(() => axApi("/care/breakdowns?open=1"), 15_000, []);
  const { data: due, reload: reloadDue } = usePoll<Service[]>(() => axApi("/care/services/due"), 30_000, []);
  const overdue = (due || []).filter((s) => s.state === "overdue").length, soon = (due || []).filter((s) => s.state === "soon").length;
  const t = useMemo(() => makeT("en"), []);
  const op = { clock: "", name: who, label: who || "Workshop", lang: "en" as const };
  const back = () => { setView("home"); setPrefill(""); reloadOpen(); reloadDue(); };

  return (
    <Ctx.Provider value={{ t, op, lang: "en" }}>
      <div className="flex min-h-screen flex-col bg-gray-100 text-gray-900" lang="en">
        <header className="flex flex-wrap items-center gap-2 px-4 py-3 text-white" style={{ background: "#006600" }}>
          {view !== "home" && <button type="button" onClick={back} className="flex min-h-[48px] items-center gap-1 rounded-xl bg-white/15 px-3 text-lg font-bold hover:bg-white/25"><ChevronLeft size={22} />Home</button>}
          <span className="rounded-md bg-white px-2 py-1"><AntexLogo height={24} colour="#1b5e20" /></span><span className="text-xl font-semibold text-white/90">Workshop</span>
          <span className="flex-1" />
          <button type="button" onClick={() => setAsking(true)} className="min-h-[48px] rounded-xl bg-white/15 px-4 text-lg font-semibold hover:bg-white/25">{who || "Who are you?"}</button>
          <CallButton />
          <ExitButton />
          <Link href="/care" className="flex min-h-[48px] items-center rounded-xl bg-white/15 px-4 text-lg font-semibold hover:bg-white/25">Leave</Link>
        </header>
        {view === "home" && (
          <main className="grid flex-1 grid-cols-1 gap-4 p-4 sm:grid-cols-2">
            <Tile tone={(open || []).length ? "red" : "green"} icon={<Wrench size={56} strokeWidth={1.8} />} title="Machines waiting" sub={!open ? "Loading..." : open.length ? open.length + (open.length === 1 ? " machine is broken" : " machines are broken") : "Nothing is broken"} onClick={() => setView("waiting")} />
            <Tile tone="amber" icon={<TriangleAlert size={56} strokeWidth={1.8} />} title="Report a breakdown" sub="Pick the line and the machine" onClick={() => setView("report")} />
            <Tile tone="white" icon={<CalendarClock size={56} strokeWidth={1.8} />} title="Service due" sub={!due ? "Loading..." : overdue + soon ? [overdue ? overdue + " overdue" : "", soon ? soon + " due soon" : ""].filter(Boolean).join(", ") : "Nothing due"} onClick={() => setView("service")} />
            <Tile tone="blue" icon={<Search size={56} strokeWidth={1.8} />} title="Find a machine" sub="Scan its label or type the code" onClick={() => setView("find")} />
          </main>
        )}
        {view === "waiting" && <Waiting list={open || undefined} who={who} onChanged={reloadOpen} />}
        {view === "report" && <Report who={who} first={prefill} onDone={back} />}
        {view === "service" && <Services list={due || undefined} who={who} onChanged={reloadDue} />}
        {view === "find" && <Find onReport={(code) => { setPrefill(code); setView("report"); }} />}
        {asking && <Who onPick={(n) => { setWho(n); store.set("ax.workshop.who", n); setAsking(false); }} onClose={() => setAsking(false)} />}
      </div>
    </Ctx.Provider>
  );
}

function Page({ title, children }: { title: string; children: ReactNode }) { return <main className="mx-auto w-full max-w-[1100px] flex-1 p-4"><h1 className="mb-4 text-3xl font-bold">{title}</h1>{children}</main>; }
const Card = ({ children, tone = "" }: { children: ReactNode; tone?: string }) => <div className={"mb-3 rounded-2xl border-2 bg-white p-4 shadow-sm " + (tone || "border-gray-300")}>{children}</div>;

function Waiting({ list, who, onChanged }: { list: Breakdown[] | undefined; who: string; onChanged: () => void }) {
  const a = useAct();
  const fixed = (b: Breakdown) => a.run(async () => { await axApi("/care/breakdowns/" + b.id + "/close", send("POST", { operator: who, fixedBy: who })); onChanged(); });
  return (
    <Page title="Machines waiting">
      <Banner err={a.err} />
      {list && !list.length && <Card tone="border-green-600"><div className="text-2xl font-bold text-green-800">Nothing is broken.</div><div className="text-lg text-gray-600">Every machine is available to the planner.</div></Card>}
      {(list || []).map((b) => (
        <Card key={b.id} tone="border-red-500">
          <div className="flex flex-wrap items-center gap-3">
            <div className="min-w-0 flex-1"><div className="text-2xl font-bold">{b.machine}</div><div className="text-xl">{b.failureMode}{b.description ? ": " + b.description : ""}</div>
              <div className="text-lg text-gray-600">Down {mins(Math.max(1, Math.round((Date.now() - new Date(b.startedAt).getTime()) / 60000)))} since {fmtDateTime(b.startedAt)}{b.reportedBy ? ", reported by " + b.reportedBy : ""}</div></div>
            <Big kind="primary" disabled={a.busy} onClick={() => fixed(b)} className="!min-h-[64px] !text-xl">Fixed, back in service</Big>
          </div>
        </Card>
      ))}
    </Page>
  );
}

function Report({ who, first, onDone }: { who: string; first: string; onDone: () => void }) {
  const { lookups, deptName } = useLookups(); const a = useAct();
  const machines = (lookups?.machines || []).filter((m) => m.active && m.kind !== "packing");
  const [dept, setDept] = useState(() => machines.find((m) => m.code === first)?.dept || ""); const [machine, setMachine] = useState(first); const [mode, setMode] = useState(""); const [note, setNote] = useState("");
  const depts = [...new Set(machines.map((m) => m.dept))];
  const { data: modes } = useLoad<{ id: number; name: string }[]>(() => (machine ? axApi("/care/failure-modes?machine=" + encodeURIComponent(machine)) : Promise.resolve([])), [machine]);
  const save = () => a.run(async () => { await axApi("/care/breakdowns", send("POST", { machine, failureMode: mode, description: note, markDown: true, operator: who })); onDone(); });
  const step = !dept ? 1 : !machine ? 2 : !mode ? 3 : 4;
  return (
    <Page title="Report a breakdown">
      <Banner err={a.err} />
      <div className="mb-3 flex flex-wrap items-center gap-2 text-lg text-gray-600">Step {step} of 4{dept && <button type="button" className="underline" onClick={() => { setDept(""); setMachine(""); setMode(""); }}>{deptName(dept)}</button>}{machine && <button type="button" className="underline" onClick={() => { setMachine(""); setMode(""); }}>{machine}</button>}</div>
      {step === 1 && <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{depts.map((d) => <Big key={d} onClick={() => setDept(d)} className="!min-h-[88px] !text-2xl">{deptName(d)}</Big>)}</div>}
      {step === 2 && <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">{machines.filter((m) => m.dept === dept).map((m) => <Big key={m.code} onClick={() => setMachine(m.code)} className="!min-h-[72px] !text-xl">{m.name && m.name !== m.code ? m.name : m.code}</Big>)}</div>}
      {step === 3 && <div className="grid grid-cols-1 gap-3 sm:grid-cols-2"><div className="sm:col-span-2 text-xl font-semibold">What failed?</div>{(modes || []).map((m) => <Big key={m.id} onClick={() => setMode(m.name)} className="!min-h-[72px] !justify-start !text-xl">{m.name}</Big>)}</div>}
      {step === 4 && (
        <div>
          <Card><div className="text-xl"><b>{machine}</b>: {mode}</div></Card>
          <label className="mb-3 block text-xl font-semibold">What happened (optional)<input className="mt-1 min-h-[64px] w-full rounded-xl border-2 border-gray-400 px-3 text-xl" value={note} maxLength={400} onChange={(e) => setNote(e.target.value)} /></label>
          <div className="mb-3 text-lg text-gray-600">The machine is marked down, so the planner gives it no work until it is fixed.</div>
          <Big kind="danger" disabled={a.busy} onClick={save} className="!min-h-[72px] !text-2xl">{a.busy ? "Saving..." : "Report the breakdown"}</Big>
        </div>
      )}
    </Page>
  );
}

const SVC = { ok: "text-green-800", soon: "text-amber-800", overdue: "text-red-700" } as const;
function Services({ list, who, onChanged }: { list: Service[] | undefined; who: string; onChanged: () => void }) {
  const a = useAct();
  const done = (s: Service) => a.run(async () => { await axApi("/care/services/" + s.id + "/done", send("POST", { by: who || "Workshop" })); onChanged(); });
  return (
    <Page title="Service due">
      <Banner err={a.err} />
      {list && !list.length && <Card tone="border-green-600"><div className="text-2xl font-bold text-green-800">Nothing is due.</div></Card>}
      {(list || []).map((s) => (
        <Card key={s.id} tone={s.state === "overdue" ? "border-red-500" : "border-amber-400"}>
          <div className="flex flex-wrap items-center gap-3">
            <div className="min-w-0 flex-1"><div className="text-2xl font-bold">{s.machine}: {s.name}</div>
              <div className={"text-lg font-semibold " + SVC[s.state]}>{s.state === "overdue" ? "Overdue" : "Due soon"}{s.dueOn ? " (" + s.dueOn.slice(0, 10) + ")" : ""}</div></div>
            <Big kind="primary" disabled={a.busy} onClick={() => done(s)} className="!min-h-[64px] !text-xl">Done</Big>
          </div>
        </Card>
      ))}
    </Page>
  );
}

function Find({ onReport }: { onReport: (code: string) => void }) {
  const [q, setQ] = useState(""); const [code, setCode] = useState(""); const [msg, setMsg] = useState("");
  const { lookups } = useLookups();
  const hist = useLoad<any>(() => (code ? axApi("/care/machines/" + encodeURIComponent(code) + "/history?days=365") : Promise.resolve(null)), [code]);
  const find = () => { const v = q.trim().toLowerCase(); const m = (lookups?.machines || []).find((x) => x.code.toLowerCase() === v || (x.name || "").toLowerCase() === v); if (m) { setCode(m.code); setMsg(""); } else setMsg("No machine with that code."); };
  const h = hist.data;
  return (
    <Page title="Find a machine">
      <form onSubmit={(e) => { e.preventDefault(); find(); }} className="mb-4 flex gap-3">
        <input autoFocus aria-label="Machine code" className="min-h-[64px] flex-1 rounded-xl border-2 border-gray-400 px-3 text-2xl" placeholder="Scan or type the machine code" value={q} onChange={(e) => setQ(e.target.value)} />
        <Big kind="blue" type="submit">Find</Big>
      </form>
      {msg && <div role="alert" className="mb-3 text-xl font-bold text-red-800">{msg}</div>}
      {code && h && (
        <div>
          <Card><div className="flex flex-wrap items-center gap-3"><div className="flex-1"><div className="text-3xl font-bold">{code}</div><div className="text-lg text-gray-600">{(h.machine && h.machine.name) || ""} {h.machine && h.machine.status === "down" ? "(down)" : ""}</div></div><Big kind="danger" onClick={() => onReport(code)}>Report a breakdown</Big></div></Card>
          <h2 className="mb-2 text-2xl font-bold">Services</h2>
          {(h.services || []).length ? (h.services as Service[]).map((s) => <Card key={s.id}><span className="text-xl font-semibold">{s.name}</span> <span className={"text-lg font-semibold " + SVC[s.state]}>{s.state === "ok" ? "OK" : s.state === "soon" ? "Due soon" : "Overdue"}</span></Card>) : <Card>No planned services.</Card>}
          <h2 className="mb-2 mt-4 text-2xl font-bold">Recent breakdowns</h2>
          {(h.breakdowns || []).slice(0, 5).map((b: Breakdown) => <Card key={b.id}><div className="text-xl font-semibold">{b.failureMode}</div><div className="text-lg text-gray-600">{fmtDateTime(b.startedAt)}{b.endedAt ? ", fixed " + fmtDateTime(b.endedAt) : ", still broken"}</div></Card>)}
          {!(h.breakdowns || []).length && <Card>No breakdowns on record.</Card>}
        </div>
      )}
    </Page>
  );
}

function Who({ onPick, onClose }: { onPick: (n: string) => void; onClose: () => void }) {
  const { data } = useLoad<Person[]>(() => axApi("/floor/people"), []); const [q, setQ] = useState("");
  const list = (data || []).filter((p) => !q || p.name.toLowerCase().includes(q.toLowerCase()) || p.clock.includes(q)).slice(0, 60);
  return (
    <div role="dialog" aria-modal="true" aria-label="Who are you" className="fixed inset-0 z-30 overflow-y-auto bg-gray-100 p-4" onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <div className="mx-auto max-w-[900px]">
        <div className="mb-3 flex items-center gap-3"><h2 className="flex-1 text-3xl font-bold">Who are you?</h2><Big kind="plain" onClick={onClose}>Close</Big></div>
        <input autoFocus aria-label="Search by name or clock number" className="mb-3 min-h-[64px] w-full rounded-xl border-2 border-gray-400 px-3 text-2xl" placeholder="Type your name" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{list.map((p) => <Big key={p.clock} onClick={() => onPick(p.name)} className="!min-h-[64px]">{p.name}</Big>)}</div>
      </div>
    </div>
  );
}
