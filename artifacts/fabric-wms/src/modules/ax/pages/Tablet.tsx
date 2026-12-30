import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { badgeFrom, tabletOrder } from "@workspace/production-calc/antex";
import { axApi, send, fmtM, usePoll, useLookups } from "../shared";
import { TLANGS, makeT, toTLang, type TLang } from "../floor/tabletText";
import { Banner, Big, Ctx, NumPad, TabHeader, TONE, mmss, tileTone, useAct, useTab, type Operator, type Tile } from "../floor/ui";
import { ScanLine } from "lucide-react";
import MachineScreen from "../floor/Machine";
import OfflineBanner from "../floor/OfflineBanner";
import CallButton from "../care/CallButton";

// The operator's tablet: full screen, no shell. Sign in with a clock number and PIN, see your machines, tap one to work on it.
// The tablet keeps its own small memory (last three operators, each person's machines, the language) in this browser only.
const INACTIVITY_MS = 10 * 60 * 1000; // signs the operator out (their running jobs carry on) after this long without a touch
const store = {
  get: <T,>(k: string, d: T): T => { try { const v = localStorage.getItem(k); return v ? (JSON.parse(v) as T) : d; } catch { return d; } },
  set: (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode: nothing is remembered */ } },
};
type Recent = { clock: string; name: string; lang: TLang };
type Person = { clock: string; name: string; hasPin: boolean; lang: string };
type TFn = ReturnType<typeof makeT>;

export default function Tablet({ dept: deptProp }: { dept: string }) {
  const [lang, setLang] = useState<TLang>(() => store.get<TLang>("ax.tablet.lang", "en"));
  const [op, setOp] = useState<Operator | null>(() => { try { const s = sessionStorage.getItem("ax.tablet.op"); return s ? JSON.parse(s) : null; } catch { return null; } });
  const [recent, setRecent] = useState<Recent[]>(() => store.get("ax.tablet.recent", []));
  const t = useMemo(() => makeT(lang), [lang]);
  const pickLang = (l: TLang) => { setLang(l); store.set("ax.tablet.lang", l); };

  const signedIn = (o: Operator) => {
    const next = [{ clock: o.clock, name: o.name, lang: o.lang }, ...recent.filter((r) => r.clock !== o.clock)].slice(0, 3);
    setRecent(next); store.set("ax.tablet.recent", next); sessionStorage.setItem("ax.tablet.op", JSON.stringify(o)); setLang(o.lang); store.set("ax.tablet.lang", o.lang); setOp(o);
  };
  const signOut = useCallback(() => { sessionStorage.removeItem("ax.tablet.op"); setOp(null); }, []);

  // A badge arrives from a scanner (it types the code and presses Enter) or from the camera, which opens the address printed on the badge. No PIN is asked.
  const [badgeMsg, setBadgeMsg] = useState("");
  const signRef = useRef(signedIn); signRef.current = signedIn;
  const badgeSignIn = useCallback(async (typed: string) => {
    const badge = badgeFrom(typed); if (!badge) return;
    try { const r = await axApi<any>("/floor/login", send("POST", { badge })); setBadgeMsg(""); signRef.current({ clock: r.clock, name: r.name, label: r.label, lang: toTLang(r.lang) }); }
    catch (e: any) { setBadgeMsg(e && e.message ? e.message : "No connection."); }
  }, []);
  useEffect(() => {
    let buf = "", last = 0;
    const onKey = (e: KeyboardEvent) => {
      if (Date.now() - last > 1000) buf = ""; last = Date.now();
      if (e.key === "Enter") { const badge = badgeFrom(buf); buf = ""; if (badge) { e.preventDefault(); e.stopPropagation(); void badgeSignIn(badge); } }
      else if (e.key.length === 1) buf = (buf + e.key).slice(-400);
    };
    window.addEventListener("keydown", onKey, true); return () => window.removeEventListener("keydown", onKey, true);
  }, [badgeSignIn]);
  useEffect(() => {
    // the address is cleared at once, so the badge does not stay in the history
    const read = () => { const h = window.location.hash; if (!badgeFrom(h)) return; window.history.replaceState(null, "", window.location.pathname + window.location.search); void badgeSignIn(h); };
    read(); window.addEventListener("hashchange", read); return () => window.removeEventListener("hashchange", read);
  }, [badgeSignIn]);

  return (
    <div className="min-h-screen bg-gray-100 text-gray-900" lang={lang}>
      {/* op is empty only on the sign-in screen, which does not read it */}
      <Ctx.Provider value={{ t, op: op as Operator, lang, setLang: pickLang }}>
        {!op ? <SignIn t={t} lang={lang} pickLang={pickLang} recent={recent} onIn={signedIn} badgeMsg={badgeMsg} /> : <Session dept={deptProp} signOut={signOut} />}
      </Ctx.Provider>
    </div>
  );
}

// ---------------------------------------------------------------- sign-in
type Step = "clock" | "pin" | "newpin" | "confirm";
const KNOWN_API: string[] = ["That PIN is not right.", "That clock number is not on the list. Ask your supervisor.", "That badge is not on the list. Ask your supervisor."];
function SignIn({ t, lang, pickLang, recent, onIn, badgeMsg }: { t: TFn; lang: TLang; pickLang: (l: TLang) => void; recent: Recent[]; onIn: (o: Operator) => void; badgeMsg: string }) {
  const { data: people, err: loadErr } = usePoll<Person[]>(() => axApi("/floor/people"), 120_000);
  const [step, setStep] = useState<Step>("clock"); const [clock, setClock] = useState(""); const [pin, setPin] = useState(""); const [first, setFirst] = useState(""); const [msg, setMsg] = useState(""); const touched = useRef(false); const lang0 = useRef(lang);
  useEffect(() => { if (lang !== lang0.current) touched.current = true; }, [lang]); // a language chosen on this screen is the person's choice
  const a = useAct(); const who = people?.find((p) => p.clock === clock);
  const apiMsg = (m: string) => (KNOWN_API.includes(m) ? t(m) : m);
  const reset = () => { setStep("clock"); setClock(""); setPin(""); setFirst(""); setMsg(""); a.setErr(""); };
  const goClock = (c: string) => { const p = people?.find((x) => x.clock === c); if (!p) { setMsg(t("That clock number is not on the list. Ask your supervisor.")); return; } setClock(c); setPin(""); setMsg(""); setStep(p.hasPin ? "pin" : "newpin"); };
  const finish = (r: any) => {
    const l = touched.current ? lang : toTLang(r.lang);
    // the person's language is saved when they changed it on this screen
    if (touched.current && toTLang(r.lang) !== lang) void axApi("/floor/language", send("POST", { clock: r.clock, lang })).catch(() => {});
    onIn({ clock: r.clock, name: r.name, label: r.label, lang: l });
  };
  const login = (p: string) => a.run(async () => {
    try { finish(await axApi("/floor/login", send("POST", { clock, pin: p }))); } catch (e: any) { setPin(""); setMsg(e && e.message && !/^(Failed to fetch|Load failed|NetworkError)/i.test(e.message) ? apiMsg(e.message) : t("No connection.")); }
  });
  const pinDone = (v: string) => {
    setPin(v); if (v.length < 4) return;
    if (step === "pin") void login(v);
    else if (step === "newpin") { setFirst(v); setPin(""); setStep("confirm"); }
    else if (step === "confirm") {
      if (v !== first) { setMsg(t("The two PINs are not the same")); setPin(""); setFirst(""); setStep("newpin"); return; }
      void a.run(async () => { await axApi("/floor/pin", send("POST", { clock, pin: v })); finish(await axApi("/floor/login", send("POST", { clock, pin: v }))); });
    }
  };
  const title = step === "pin" ? t("Your PIN") : step === "newpin" ? t("Choose a PIN of 4 numbers") : t("Type the PIN again");

  return (
    <div className="min-h-screen">
    <TabHeader title={t("Production tablet")} right={null} />
    <div className="mx-auto flex max-w-[900px] flex-col p-4">
      <h1 className="mb-1 text-center text-3xl font-bold">{step !== "clock" && who ? t("Hello {}", who.name) : t("Sign in")}</h1>
      {step === "clock" && <div className="mb-3 flex items-center justify-center gap-3 rounded-2xl border-4 border-sky-600 bg-sky-50 p-3 text-2xl font-bold text-sky-900"><ScanLine size={34} aria-hidden />{t("Scan your badge")}</div>}
      <div className="mb-3 text-center text-2xl">{step === "clock" ? t("Or type your clock number") : title}</div>
      <Banner err={a.err && !msg ? a.err : ""} />
      {(msg || loadErr || badgeMsg) && <div role="alert" className="mb-3 rounded-xl border-4 border-red-600 bg-red-50 p-3 text-center text-xl font-bold text-red-900">⚠ {msg || loadErr || apiMsg(badgeMsg)}</div>}
      <div className="mx-auto w-full max-w-md">
        {step === "clock" ? (
          <>
            <div className="mb-2 rounded-xl border-4 border-gray-800 bg-white px-4 py-3 text-center text-5xl font-bold tabular-nums" aria-label={t("Clock number")}>{clock || " "}</div>
            <NumPad value={clock} onChange={(v) => { setClock(v); setMsg(""); }} decimal={false} />
            <Big kind="primary" icon="▶" className="mt-3 w-full" disabled={!clock || !people} onClick={() => goClock(clock)}>{people ? t("Next") : t("Loading...")}</Big>
            {recent.length > 0 && <div className="mt-5"><div className="mb-1 text-lg text-gray-600">{t("Recent")}</div><div className="grid gap-2">{recent.map((r) => <Big key={r.clock} onClick={() => { if (!touched.current) pickLang(r.lang); goClock(r.clock); }} className="!justify-start" icon="👤">{r.name} · {r.clock}</Big>)}</div></div>}
          </>
        ) : (
          <>
            <div className="mb-3 flex justify-center gap-4" aria-label="PIN">{[0, 1, 2, 3].map((i) => <span key={i} className={"h-8 w-8 rounded-full border-4 border-gray-800 " + (pin.length > i ? "bg-gray-800" : "bg-white")} />)}</div>
            <div className={a.busy ? "pointer-events-none opacity-50" : ""}><NumPad value={pin} onChange={pinDone} decimal={false} /></div>
            <Big className="mt-3 w-full" icon="◀" onClick={reset}>{t("Back")}</Big>
          </>
        )}
      </div>
    </div>
    </div>
  );
}

// ---------------------------------------------------------------- signed in: home and machine screens
function Session({ dept: deptProp, signOut }: { dept: string; signOut: () => void }) {
  const { t, op } = useTab(); const { lookups } = useLookups();
  const [dept, setDept] = useState(() => deptProp || store.get("ax.tablet.dept", ""));
  const [open, setOpen] = useState<string | null>(() => new URLSearchParams(window.location.search).get("machine")); // a machine QR label opens its screen
  const [assigned, setAssigned] = useState<string[]>([]); const [all, setAll] = useState(false); const [adding, setAdding] = useState(false);
  const [mineSaved, setMineSaved] = useState<string[]>(() => store.get("ax.tablet.mine." + op.clock, []));
  const [now, setNow] = useState(Date.now());
  const { data: tiles, err, reload } = usePoll<Tile[]>(() => axApi("/floor/machines" + (dept ? "?dept=" + encodeURIComponent(dept) : "")), 10_000, [dept]);
  useEffect(() => { const i = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(i); }, []);
  useEffect(() => { if (deptProp) setDept(deptProp); }, [deptProp]);
  // the machines the supervisor gave this person for today (Planning, Advanced): shown as "my machines" without anyone adding them
  useEffect(() => { axApi<{ assigned?: string[] }>("/floor/operator/" + encodeURIComponent(op.clock)).then((r) => setAssigned(r.assigned || [])).catch(() => undefined); }, [op.clock]);

  // inactivity: any touch, key or click restarts the clock
  const idle = useRef<number | undefined>(undefined);
  useEffect(() => {
    const wake = () => { window.clearTimeout(idle.current); idle.current = window.setTimeout(signOut, INACTIVITY_MS); };
    wake(); const ev = ["pointerdown", "keydown", "touchstart"]; ev.forEach((e) => window.addEventListener(e, wake));
    return () => { ev.forEach((e) => window.removeEventListener(e, wake)); window.clearTimeout(idle.current); };
  }, [signOut]);

  const startedByMe = (tiles || []).filter((x) => x.running.some((j) => (j.operator || "").startsWith(op.clock + " "))).map((x) => x.code);
  const mineCodes = [...new Set([...assigned, ...mineSaved, ...startedByMe])];
  const mine = tabletOrder((tiles || []).filter((x) => mineCodes.includes(x.code)), mineCodes);
  const setMine = (codes: string[]) => { setMineSaved(codes); store.set("ax.tablet.mine." + op.clock, codes); };
  const pickDept = (d: string) => { setDept(d); store.set("ax.tablet.dept", d); };
  // nobody given machines yet: everything, the busy ones first, instead of an empty screen
  const showAll = all || !mine.length;
  const shown = showAll ? tabletOrder(tiles || [], mineCodes) : mine;
  // Home always lands on the same place: no machine open, My machines, top of the page
  const goHome = () => { setOpen(null); setAll(false); setAdding(false); window.scrollTo({ top: 0 }); window.history.replaceState(null, "", window.location.pathname); };

  return (
    <div className="pb-28">
      <TabHeader title={open ? open + " " + (lookups?.departments.find((d) => d.key === (tiles || []).find((x) => x.code === open)?.dept)?.name || "").toLowerCase() : showAll ? t("All machines") : t("My machines")} onBack={open ? goHome : undefined} onWho={signOut} dept={open ? undefined : lookups?.departments.find((d) => d.key === dept)?.name} right={open ? null : <CallButton machine="" />} />
      <OfflineBanner />
      {open ? <MachineScreen code={open} lookups={lookups || null} onHome={goHome} /> : (
        <div className="mx-auto max-w-[900px] p-3">
          <p className="mb-3 text-lg text-gray-700">{t("Signed in with clock number {}. Tap a machine to work on it.", op.clock)}</p>
          <Banner err={err} />
          {!tiles && !err && <div className="p-6 text-2xl">{t("Loading...")}</div>}
          {tiles && !shown.length && <div className="p-6 text-2xl text-gray-600">{t("No machines yet. Tap Add a machine.")}</div>}
          {tiles && !mine.length && !!shown.length && <p className="mb-3 text-lg text-gray-700">{t("No machines have been given to you yet. The busy ones are first.")}</p>}
          <div className="space-y-3">{shown.map((x) => <MachineCard key={x.code} tile={x} now={now} onOpen={() => setOpen(x.code)} />)}</div>
          <button type="button" onClick={() => setAdding(true)} className="mt-3 flex min-h-[72px] w-full items-center justify-center gap-3 rounded-2xl border-2 border-sky-600 bg-white text-2xl font-bold text-sky-800 focus-visible:outline focus-visible:outline-4 focus-visible:outline-blue-600"><ScanLine size={30} aria-hidden />{t("Scan the machine label to switch")}</button>
          <div className="mt-4 flex flex-wrap gap-2">
            <Big kind={!showAll ? "blue" : "plain"} disabled={!mine.length} onClick={() => setAll(false)} className="!min-h-[56px] !text-lg">{t("My machines")}</Big>
            <Big kind={showAll ? "blue" : "plain"} onClick={() => setAll(true)} className="!min-h-[56px] !text-lg">{t("All machines")}</Big>
            {!deptProp && lookups && <><Big kind={dept === "" ? "blue" : "plain"} onClick={() => pickDept("")} className="!min-h-[56px] !text-lg">{t("All departments")}</Big>{lookups.departments.map((d) => <Big key={d.key} kind={dept === d.key ? "blue" : "plain"} onClick={() => pickDept(d.key)} className="!min-h-[56px] !text-lg">{t(d.name)}</Big>)}</>}
          </div>
        </div>
      )}
      {(open || mine.length > 1) && <BottomBar tiles={mine} open={open} now={now} onHome={goHome} onOpen={setOpen} />}
      {adding && <AddMachine tiles={tiles || []} mine={mineCodes} onChange={setMine} onClose={() => { setAdding(false); reload(); }} />}
    </div>
  );
}

/** One machine in the operator's list: the code large, what it is making, its state and the metres made today. */
function MachineCard({ tile, now, onOpen }: { tile: Tile; now: number; onOpen: () => void }) {
  const { t } = useTab(); const { tone, word } = tileTone(tile, now); const c = TONE[tone];
  const j = tile.running.find((x) => x.status === "running") || tile.running[0]; const nx = tile.next[0]; const stop = tile.stops.find((s) => s.scope === "machine") || tile.stops[0];
  const setupDue = !j && nx && !nx.setupAt; const chip = stop ? t("Stopped") + " " + mmss(now - new Date(stop.startedAt).getTime()) : setupDue ? t("Set-up due") : t(word);
  const chipCls = stop || tone === "amber" ? "bg-amber-100 text-amber-900" : setupDue ? "bg-sky-100 text-sky-900" : tone === "red" ? "bg-red-100 text-red-900" : tone === "green" ? "bg-green-100 text-green-900" : "bg-gray-100 text-gray-700";
  return (
    <button type="button" onClick={onOpen} className="flex w-full items-center gap-4 rounded-2xl border-2 bg-white p-3 text-left focus-visible:outline focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-blue-600 active:scale-[0.99]" style={{ borderColor: stop || setupDue ? undefined : c.bg }}>
      <span className={"w-40 shrink-0 whitespace-nowrap font-black " + (tile.code.length > 7 ? "text-xl" : "text-3xl")}>{tile.code}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-lg font-bold">{j ? j.productCode + ", " + t("job") + " " + j.no : nx ? t("Next job ready") + ": " + nx.no + ", " + nx.productCode : t("No job")}</span>
        <span className="block truncate text-sm text-gray-600">{j && nx ? t("Next job") + ": " + nx.no + ", " + nx.productCode : setupDue ? t("Open the set-up sheet to start") : ""}</span>
      </span>
      <span className="shrink-0 text-right"><span className={"inline-block rounded-md px-2 py-1 text-base font-bold " + chipCls}>{chip}</span><span className="mt-1 block text-sm text-gray-600">{fmtM(tile.metresToday || 0)} {t("today")}</span></span>
    </button>
  );
}

/** The operator's machines with a state dot, so one person running several machines jumps between them in one tap. */
function BottomBar({ tiles, open, now, onHome, onOpen }: { tiles: Tile[]; open: string | null; now: number; onHome: () => void; onOpen: (c: string) => void }) {
  const { t } = useTab();
  return (
    <nav aria-label={t("My machines")} className="fixed inset-x-0 bottom-0 z-20 flex gap-2 overflow-x-auto border-t-2 border-gray-400 bg-white p-2">
      <Big kind={!open ? "blue" : "plain"} icon="⌂" onClick={onHome} className="shrink-0 !min-h-[60px] !text-lg">{t("Home")}</Big>
      {tiles.map((x) => { const tt = tileTone(x, now); const c = TONE[tt.tone]; return <Big key={x.code} kind={open === x.code ? "blue" : "plain"} onClick={() => onOpen(x.code)} aria-current={open === x.code} className="shrink-0 !min-h-[60px] !text-lg"><span aria-hidden className="mr-2 inline-block h-5 w-5 rounded-full align-middle" style={{ background: c.bg, outline: "2px solid #111" }} />{x.name.slice(0, 18)}<span className="sr-only"> {t(tt.word)}</span></Big>; })}
    </nav>
  );
}

function AddMachine({ tiles, mine, onChange, onClose }: { tiles: Tile[]; mine: string[]; onChange: (c: string[]) => void; onClose: () => void }) {
  const { t } = useTab(); const [q, setQ] = useState(""); const [msg, setMsg] = useState("");
  const ql = q.trim().toLowerCase(); const list = tiles.filter((x) => !ql || x.code.toLowerCase().includes(ql) || x.name.toLowerCase().includes(ql)).slice(0, 60);
  const toggle = (c: string) => onChange(mine.includes(c) ? mine.filter((x) => x !== c) : [...mine, c]);
  // a scanner types the code and presses Enter
  const enter = () => { const x = tiles.find((m) => m.code.toLowerCase() === ql || m.name.toLowerCase() === ql); if (x) { if (!mine.includes(x.code)) onChange([...mine, x.code]); setQ(""); setMsg(""); } else setMsg(t("No machine with that code")); };
  return (
    <div role="dialog" aria-modal="true" aria-label={t("Add a machine")} className="fixed inset-0 z-30 overflow-y-auto bg-gray-100 p-3" onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <div className="mx-auto max-w-[1000px]">
        <div className="mb-3 flex items-center gap-3"><h2 className="flex-1 text-3xl font-bold">{t("Add a machine")}</h2><Big kind="primary" icon="✔" onClick={onClose}>{t("Done")}</Big></div>
        <label className="mb-3 block text-xl font-semibold">{t("Scan or type the machine code")}<input autoFocus className="mt-1 min-h-[64px] w-full rounded-xl border-2 border-gray-400 px-3 text-2xl" value={q} onChange={(e) => { setQ(e.target.value); setMsg(""); }} onKeyDown={(e) => e.key === "Enter" && enter()} /></label>
        {msg && <div role="alert" className="mb-3 text-xl font-bold text-red-800">⚠ {msg}</div>}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">{list.map((x) => <Big key={x.code} kind={mine.includes(x.code) ? "primary" : "plain"} aria-pressed={mine.includes(x.code)} onClick={() => toggle(x.code)} className="!text-lg">{mine.includes(x.code) ? "✔ " : ""}{x.name}</Big>)}</div>
      </div>
    </div>
  );
}
