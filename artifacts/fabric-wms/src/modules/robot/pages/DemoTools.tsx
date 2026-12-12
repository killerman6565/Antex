import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { forgetCached } from "@/lib/dataCache";
import { usePermissions } from "@/lib/permissions";
import { DEMO_DATA } from "@/lib/features";

const red = "hsl(var(--primary))";

// Test data for trying the Production Robot before real data is in it. Kept out of the way (Settings, Data, at the bottom) so nobody
// adds it to the live factory by accident.
export default function DemoTools() {
  const { isAdmin } = usePermissions();
  if (!isAdmin || !DEMO_DATA) return null;
  return (
    <div className="space-y-4">
      <DemoAll />
      <DemoFactory />
      <DemoOrders />
      <VarySkills />
    </div>
  );
}

// Everything for a demo in one go, in the order it has to be built: benchmark times for the garments, a spread of skills, the demo factory
// (lines, hourly scores, roll call, running orders) and the demo orders (critical path, late reasons, plan bars). Each step is skipped when it
// is already there, so pressing it again only fills what is missing.
function DemoAll() {
  const [st, setSt] = useState<{ factory: boolean; orders: boolean; unified: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState("");
  const read = async () => {
    try {
      const f = await api<{ loaded: boolean; unified: boolean }>("/demo");
      const o = await api<{ loaded: boolean }>("/demo-orders");
      setSt({ factory: f.loaded, orders: o.loaded, unified: f.unified });
    } catch (_e) {
      setSt(null);
    }
  };
  useEffect(() => { read(); }, []);
  if (!st) return null;

  const loadAll = async () => {
    if (!window.confirm("Load the complete demo? It adds benchmark times, a made-up spread of skill levels (your matrix is saved first), the demo factory and the demo orders. Nothing real is changed here and each part can be removed.")) return;
    setBusy(true);
    setNote("");
    setProblem("");
    try {
      if (!st.unified) throw new Error("First make Settings the only list of garment types and lines (the banner at the top of Settings), then press this again.");
      setNote("Loading benchmark times...");
      await api("/takt/benchmark", { method: "POST" });
      setNote("Setting a spread of skill levels...");
      const sk = await fetch("/api/ref/demo-skills").then((r) => r.json()).catch(() => ({ backedUp: false }));
      if (!sk.backedUp) {
        const r = await fetch("/api/ref/demo-skills", { method: "POST" });
        if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as any).message || "Could not set the skill levels");
      }
      if (!st.factory) {
        setNote("Loading the demo factory (lines, fifteen days of scores, roll call)...");
        await api("/demo", { method: "POST" });
      }
      if (!st.orders) {
        setNote("Loading the demo orders (critical path, late reasons, plan bars)...");
        await api("/demo-orders", { method: "POST" });
      }
      forgetCached();
      setNote("The demo is loaded. Look at Order management: Late orders, Critical Path (DEMO-ORD-1002 and 1004) and Production plan. In the robot: the Board, the Dashboard and Start your lines for today.");
      await read();
    } catch (e: any) {
      setNote("");
      setProblem(e.message);
      await read();
    }
    setBusy(false);
  };

  const removeAll = async () => {
    if (!window.confirm("Remove the demo orders and the demo factory? The skill levels stay as they are; restore them on the Skills matrix if you want the original.")) return;
    setBusy(true);
    setNote("");
    setProblem("");
    try {
      if (st.orders) await api("/demo-orders", { method: "DELETE" });
      if (st.factory) await api("/demo", { method: "DELETE" });
      forgetCached();
      setNote("The demo orders and the demo factory are removed.");
      await read();
    } catch (e: any) {
      setProblem(e.message);
    }
    setBusy(false);
  };

  return (
    <div className="rounded border-2 bg-white p-4" style={{ borderColor: red }}>
      <div className="mb-1 text-sm font-semibold">Complete demo</div>
      <div className="mb-2 text-xs text-gray-500">
        Builds everything a demo needs in one go: the board, balance and Start your lines with a roll call and absences, hourly scores with a few lines well under target and one far above, eleven orders on their critical paths with late reasons, owners and actions, a production plan with flags and a running order that falls behind, and unplanned orders for the draft plan. Press it again to fill only what is missing.
      </div>
      {!st.unified && <div className="mb-2 text-xs text-amber-800">First make Settings the only list of garment types and lines (the banner at the top of Settings).</div>}
      <div className="mb-2 text-xs text-gray-600">Demo factory: {st.factory ? "loaded" : "not loaded"}. Demo orders: {st.orders ? "loaded" : "not loaded"}.</div>
      {note && <div className="mb-2 rounded border border-green-300 bg-green-50 p-2 text-xs text-green-800">{note}</div>}
      {problem && <div className="mb-2 rounded border border-red-300 bg-red-50 p-2 text-xs text-red-800">{problem}</div>}
      <div className="flex gap-3">
        <button className="rounded px-3 py-1.5 text-sm text-white disabled:opacity-40" style={{ background: red }} disabled={busy || (st.factory && st.orders)} onClick={loadAll}>{busy ? "Working..." : st.factory && st.orders ? "Everything is loaded" : "Load the complete demo"}</button>
        {(st.factory || st.orders) && <button className="rounded border border-gray-300 bg-white px-3 py-1.5 text-sm disabled:opacity-40" disabled={busy} onClick={removeAll}>Remove the demo</button>}
      </div>
    </div>
  );
}

// A demo factory: its own lines, a plan and fifteen days of scores for each, a roll call with absences, and today ready to be shared out.
// Nothing real is touched and Remove takes out exactly what it added.
function DemoFactory() {
  const [st, setSt] = useState<{ loaded: boolean; unified: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState("");
  const read = () => api<{ loaded: boolean; unified: boolean }>("/demo").then(setSt).catch(() => setSt(null));
  useEffect(() => { read(); }, []);
  if (!st) return null;

  const load = async () => {
    if (!window.confirm("Load the demo factory? It adds its own Demo lines, plans, fifteen days of scores and a roll call. Nothing real is changed and it can be removed.")) return;
    setBusy(true);
    setNote("");
    setProblem("");
    try {
      const r = await api<{ lines: { name: string; garment: string; people: number }[]; days: number; scoreRows: number; absences: number; plans: number; actions: number }>("/demo", { method: "POST" });
      setNote("Loaded " + r.lines.length + " lines (" + r.lines.map((l) => l.name + ": " + l.garment).join(", ") + "), " + r.days + " days of hourly scores, " + r.absences + " absences and " + r.plans + " order plans.");
      await read();
    } catch (e: any) {
      setProblem(e.message);
    }
    setBusy(false);
  };

  const remove = async () => {
    if (!window.confirm("Remove the demo factory? Its lines, plans, scores and roll call are deleted. Anything real stays.")) return;
    setBusy(true);
    setNote("");
    setProblem("");
    try {
      await api("/demo", { method: "DELETE" });
      setNote("The demo data is removed.");
      await read();
    } catch (e: any) {
      setProblem(e.message);
    }
    setBusy(false);
  };

  return (
    <div className="rounded border border-gray-200 bg-white p-4">
      <div className="mb-1 text-sm font-semibold">Demo factory</div>
      <div className="mb-2 text-xs text-gray-500">
        For trying the robot with made-up data. It adds up to six Demo lines, each with its own order plan, fifteen working days of hourly scores and a daily roll call with absences. Do not use it on the live factory: the scores would show on the real boards and dashboards until it is removed.
      </div>
      {!st.unified && <div className="mb-2 text-xs text-amber-800">First make Settings the only list of garment types and lines (the banner at the top of Settings).</div>}
      {note && <div className="mb-2 rounded border border-green-300 bg-green-50 p-2 text-xs text-green-800">{note}</div>}
      {problem && <div className="mb-2 rounded border border-red-300 bg-red-50 p-2 text-xs text-red-800">{problem}</div>}
      {st.loaded ? (
        <button className="rounded border border-gray-300 bg-white px-3 py-1.5 text-sm disabled:opacity-40" disabled={busy} onClick={remove}>Remove demo data</button>
      ) : (
        <button className="rounded px-3 py-1.5 text-sm text-white disabled:opacity-40" style={{ background: red }} disabled={busy || !st.unified} onClick={load}>Load demo factory</button>
      )}
    </div>
  );
}

// Demo orders for showing the whole path: eight Order management orders at different points of their critical path (on time, late with
// reasons and owners, overdue now), and production plan bars for some, one of which runs past its target date so it flashes red.
// They are called DEMO-ORD-n and Remove takes out exactly what was added.
function DemoOrders() {
  const [st, setSt] = useState<{ loaded: boolean; orders: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState("");
  const read = () => api<{ loaded: boolean; orders: number }>("/demo-orders").then(setSt).catch(() => setSt(null));
  useEffect(() => { read(); }, []);
  if (!st) return null;

  const run = async (method: "POST" | "DELETE", ask: string) => {
    if (!window.confirm(ask)) return;
    setBusy(true);
    setNote("");
    setProblem("");
    try {
      const r = await api<any>("/demo-orders", { method });
      forgetCached();
      setNote(method === "POST" ? "Loaded " + r.orders + " orders, " + r.plans + " plan bars, " + r.lateSteps + " late steps with reasons and " + r.actions + " actions. Open Order management, Late orders and Production plan to see them." : "The demo orders are removed.");
      await read();
    } catch (e: any) {
      setProblem(e.message);
    }
    setBusy(false);
  };

  return (
    <div className="rounded border border-gray-200 bg-white p-4">
      <div className="mb-1 text-sm font-semibold">Demo orders</div>
      <div className="mb-2 text-xs text-gray-500">
        Eleven made-up orders (DEMO-ORD-1001 and up) at different points of their critical path: some on time, some late with reasons and owners, one overdue now. Six are on the Production plan, behind the Demo lines' running orders: one with room to spare, one with a day or two, one planned past its date (flashes red) and one starting before its fabric is due. Five are left off the plan so the Draft plan button has something to place. Load it after the demo factory.
      </div>
      {note && <div className="mb-2 rounded border border-green-300 bg-green-50 p-2 text-xs text-green-800">{note}</div>}
      {problem && <div className="mb-2 rounded border border-red-300 bg-red-50 p-2 text-xs text-red-800">{problem}</div>}
      {st.loaded ? (
        <button className="rounded border border-gray-300 bg-white px-3 py-1.5 text-sm disabled:opacity-40" disabled={busy} onClick={() => run("DELETE", "Remove the demo orders? Their critical path dates, late reasons, actions and plan bars are deleted. Real orders stay.")}>Remove demo orders ({st.orders})</button>
      ) : (
        <button className="rounded px-3 py-1.5 text-sm text-white disabled:opacity-40" style={{ background: red }} disabled={busy} onClick={() => run("POST", "Load the demo orders? They are added to Order management as DEMO-ORD orders and can be removed.")}>Load demo orders</button>
      )}
    </div>
  );
}

// Replaces the skill levels with a realistic spread for testing. The matrix is saved first and can be restored here or on the Skills matrix.
function VarySkills() {
  const [backedUp, setBackedUp] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState("");
  const call = async (path: string, init?: RequestInit) => {
    const r = await fetch("/api/ref/demo-skills" + path, init);
    const j = await r.json().catch(() => ({}));
    if (init && init.method && init.method.toUpperCase() !== "GET") forgetCached();
    if (!r.ok) throw new Error(j.message || r.statusText);
    return j;
  };
  useEffect(() => {
    call("").then((j) => setBackedUp(!!(j && j.backedUp))).catch(() => undefined);
  }, []);

  const vary = async () => {
    if (!window.confirm("Replace the real skill levels with a made-up spread? Your current matrix is saved first and Restore puts it back.")) return;
    setBusy(true);
    setNote("");
    setProblem("");
    try {
      const r = await call("", { method: "POST" });
      setBackedUp(true);
      setNote("Skills varied for " + r.operators + " operators. Press Restore to put the original matrix back.");
    } catch (e: any) {
      setProblem(e.message);
    }
    setBusy(false);
  };
  const restore = async () => {
    if (!window.confirm("Put the skills matrix back exactly as it was before the test spread?")) return;
    setBusy(true);
    setNote("");
    setProblem("");
    try {
      await call("/restore", { method: "POST" });
      setBackedUp(false);
      setNote("The original skills matrix is back.");
    } catch (e: any) {
      setProblem(e.message);
    }
    setBusy(false);
  };

  return (
    <div className="rounded border border-gray-200 bg-white p-4">
      <div className="mb-1 text-sm font-semibold">Test skill levels</div>
      <div className="mb-2 text-xs text-gray-500">Replaces the skill levels with a made-up spread (learners to experts, some cross-training) so the line balance can be tested. Not for the live factory.</div>
      {note && <div className="mb-2 rounded border border-green-300 bg-green-50 p-2 text-xs text-green-800">{note}</div>}
      {problem && <div className="mb-2 rounded border border-red-300 bg-red-50 p-2 text-xs text-red-800">{problem}</div>}
      {backedUp ? (
        <button className="rounded px-3 py-1.5 text-sm text-white disabled:opacity-40" style={{ background: red }} disabled={busy} onClick={restore}>Restore the original skills</button>
      ) : (
        <button className="rounded border border-gray-300 bg-white px-3 py-1.5 text-sm disabled:opacity-40" disabled={busy} onClick={vary}>Vary skills (test)</button>
      )}
    </div>
  );
}
