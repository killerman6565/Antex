import { useEffect, useMemo, useState } from "react";
import { api } from "../lib/api";
import { num, todayStr, type Config } from "../lib/calc";
import { emptyRef, fetchRef, type RefData } from "@/lib/ref";

type Run = {
  orderId: string;
  orderNo: string;
  customer: string;
  style: string;
  garmentId: string;
  garment: string;
  smv: string;
  operators: string;
  minutes: string;
  efficiency: string;
};

const blank: Run = { orderId: "", orderNo: "", customer: "", style: "", garmentId: "", garment: "", smv: "", operators: "", minutes: "540", efficiency: "80" };
const inp = "h-8 w-full rounded border border-gray-300 bg-white px-2 text-sm";
const red = "#006600";
const lc = (s: unknown) => String(s === undefined || s === null ? "" : s).trim().toLowerCase();

function suggest(r: Run) {
  const smv = num(r.smv);
  const ops = num(r.operators);
  const min = num(r.minutes);
  const eff = num(r.efficiency) / 100;
  if (smv <= 0 || ops <= 0 || min <= 0) return null;
  return { daily: Math.round((ops * min * eff) / smv), hourly: Math.round((ops * 60 * eff) / smv) };
}

export default function QuickSetup() {
  const day = todayStr();
  const [cfg, setCfg] = useState<Config | null>(null);
  const [ref, setRef] = useState<RefData>(emptyRef());
  const [orders, setOrders] = useState<any[]>([]);
  const [runs, setRuns] = useState<Record<string, Run>>({});
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  useEffect(() => {
    (async () => {
      try {
        const c = await api<Config>("/config");
        setCfg(c);
        const r = await fetchRef().catch(() => emptyRef());
        setRef(r);
        const saved = await api<{ runs: Record<string, any> }>("/ext/run?date=" + day);
        const o = await fetch("/api/om/orders?scope=recent").then((x) => (x.ok ? x.json() : [])).catch(() => []);
        setOrders(Array.isArray(o) ? o : []);
        const next: Record<string, Run> = {};
        (c.lines || []).forEach((l) => {
          const s = saved.runs[l.id];
          const rl = r.lines.find((x) => lc(x.name) === lc(l.name));
          if (s) {
            next[l.id] = {
              orderId: s.orderId || "",
              orderNo: s.orderNo || "",
              customer: s.customer || "",
              style: s.style || "",
              garmentId: s.garmentId || "",
              garment: s.garment || "",
              smv: s.smv ? String(s.smv) : "",
              operators: s.operators ? String(s.operators) : "",
              minutes: s.minutes ? String(s.minutes) : "540",
              efficiency: s.efficiency ? String(s.efficiency) : "80",
            };
          } else {
            next[l.id] = {
              ...blank,
              operators: rl ? rl.operators : "",
              minutes: rl && rl.minutesPerDay ? rl.minutesPerDay : "540",
              efficiency: rl && rl.efficiency ? rl.efficiency : "80",
            };
          }
        });
        setRuns(next);
      } catch (e: any) {
        setErr(e.message);
      }
    })();
  }, [day]);

  const openOrders = useMemo(
    () =>
      orders.filter((o) => {
        const open = num(o.orderedQuantity) - num(o.dispatchedQuantity) > 0;
        return open && !/dispatched|complete|cancel/i.test(String(o.status || ""));
      }),
    [orders],
  );

  const patch = (lineId: string, p: Partial<Run>) => setRuns((s) => ({ ...s, [lineId]: { ...(s[lineId] || blank), ...p } }));

  const pickOrder = (lineId: string, id: string) => {
    const o = orders.find((x) => String(x.id) === id);
    if (!o) {
      patch(lineId, { orderId: "", orderNo: "", customer: "", style: "" });
      return;
    }
    const g =
      ref.garments.find((x) => lc(x.name) === lc(o.garmentType)) ||
      ref.garments.find((x) => lc(x.name) !== "" && lc(o.garmentType).indexOf(lc(x.name)) >= 0);
    const p: Partial<Run> = { orderId: String(o.id), orderNo: String(o.orderNo || ""), customer: String(o.client || ""), style: String(o.styleName || "") };
    if (g) {
      p.garmentId = g.id;
      p.garment = g.name;
      p.smv = g.smv;
    }
    patch(lineId, p);
  };

  const pickGarment = (lineId: string, id: string) => {
    const g = ref.garments.find((x) => x.id === id);
    if (!g) patch(lineId, { garmentId: "", garment: "", smv: "" });
    else patch(lineId, { garmentId: g.id, garment: g.name, smv: g.smv });
  };

  const save = async (lineId: string, name: string, apply: boolean) => {
    setMsg("");
    setErr("");
    try {
      const res = await api<{ hourlyTarget: number | null }>("/ext/run", {
        method: "PUT",
        body: JSON.stringify({ date: day, lineId, ...runs[lineId], applyTarget: apply }),
      });
      setMsg(name + " saved." + (res.hourlyTarget !== null && res.hourlyTarget !== undefined ? " Target for today set to " + res.hourlyTarget + " per hour." : ""));
    } catch (e: any) {
      setErr(e.message);
    }
  };

  if (!cfg) return <div className="p-6 text-sm text-gray-500">{err || "Loading..."}</div>;

  return (
    <div className="max-w-4xl p-4 md:p-6">
      <h1 className="mb-1 text-xl font-semibold">Line setup</h1>
      <p className="mb-4 text-sm text-gray-600">
        Set the order, garment and operators on each line for today. The suggested goal is operators x 60 x efficiency / SMV per hour.
        The SMV comes from the garment type in Reference data, which the time study keeps up to date.
      </p>
      {err ? <div className="mb-3 rounded border border-red-300 bg-red-50 p-2 text-sm text-red-800">{err}</div> : null}
      {msg ? <div className="mb-3 rounded border border-green-300 bg-green-50 p-2 text-sm text-green-800">{msg}</div> : null}
      {ref.garments.length === 0 ? (
        <div className="mb-3 rounded border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900">
          No garment types yet. An admin can import them from the home page, Reference data.
        </div>
      ) : null}
      {(cfg.lines || []).map((l) => {
        const r = runs[l.id] || blank;
        const s = suggest(r);
        const manual = (() => {
          const g = l.garmentId ? (cfg.garments || []).find((x) => x.id === l.garmentId) : null;
          return num(g ? g.target : l.target);
        })();
        return (
          <div key={l.id} className="mb-4 rounded border border-gray-200 bg-white p-4">
            <div className="mb-2 text-sm font-semibold">{l.name}</div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <label className="block text-xs text-gray-600">
                Order on this line
                <select className={inp} value={r.orderId} onChange={(e) => pickOrder(l.id, e.target.value)}>
                  <option value="">No order selected</option>
                  {openOrders.map((o) => (
                    <option key={o.id} value={String(o.id)}>
                      {(o.orderNo || "No PO") + " | " + (o.client || "") + " | " + (o.styleName || "") + " | " + (o.garmentType || "")}
                    </option>
                  ))}
                  {r.orderId && !openOrders.some((o) => String(o.id) === r.orderId) ? <option value={r.orderId}>{r.orderNo + " | " + r.customer}</option> : null}
                </select>
              </label>
              <label className="block text-xs text-gray-600">
                Garment type
                <select className={inp} value={r.garmentId} onChange={(e) => pickGarment(l.id, e.target.value)}>
                  <option value="">Select garment type</option>
                  {ref.garments.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name + (g.smv ? " (" + g.smv + " min)" : " (no SMV)")}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-xs text-gray-600">
                SMV (minutes)
                <input className={inp} type="number" value={r.smv} onChange={(e) => patch(l.id, { smv: e.target.value })} />
              </label>
              <label className="block text-xs text-gray-600">
                Operators today
                <input className={inp} type="number" value={r.operators} onChange={(e) => patch(l.id, { operators: e.target.value })} />
              </label>
              <label className="block text-xs text-gray-600">
                Minutes in the working day
                <input className={inp} type="number" value={r.minutes} onChange={(e) => patch(l.id, { minutes: e.target.value })} />
              </label>
              <label className="block text-xs text-gray-600">
                Planned efficiency %
                <input className={inp} type="number" value={r.efficiency} onChange={(e) => patch(l.id, { efficiency: e.target.value })} />
              </label>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-1 text-sm">
              <span>Current target: <b>{manual}</b> per hour</span>
              {s ? (
                <span>
                  Suggested goal: <b>{s.hourly}</b> per hour, <b>{s.daily}</b> for the day
                </span>
              ) : (
                <span className="text-gray-500">Enter SMV, operators and minutes to see the suggested goal.</span>
              )}
            </div>
            <div className="mt-3 flex gap-3">
              <button className="rounded border border-gray-300 bg-white px-3 py-1.5 text-sm" onClick={() => save(l.id, l.name, false)}>
                Save
              </button>
              <button
                className="rounded px-3 py-1.5 text-sm text-white disabled:opacity-40"
                style={{ background: red }}
                disabled={!s}
                onClick={() => save(l.id, l.name, true)}
              >
                Save and use suggested goal
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
