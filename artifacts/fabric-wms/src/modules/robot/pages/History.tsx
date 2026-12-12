import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { BAND_CLASS, band, cfgForDay, expectedUnits, factoryStats, fmtDay, lineStats, pct, type Config, type DayData, type HistoryRow } from "../lib/calc";

export default function History() {
  const [cfg, setCfg] = useState<Config | null>(null);
  const [rows, setRows] = useState<HistoryRow[]>([]);
  const [open, setOpen] = useState("");
  const [detail, setDetail] = useState<DayData | null>(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    Promise.all([api<Config>("/config"), api<HistoryRow[]>("/history")])
      .then((r) => {
        setCfg(r[0]);
        setRows(r[1]);
      })
      .catch((e) => setErr(e.message));
  }, []);

  if (!cfg) return <div className="p-6 text-sm text-gray-500">{err || "Loading"}</div>;

  const days = Array.from(new Set(rows.map((r) => r.day))).sort().reverse();
  const cutoff = new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10);

  const toggle = (d: string) => {
    if (open === d) {
      setOpen("");
      return;
    }
    setOpen(d);
    setDetail(null);
    if (d >= cutoff) api<DayData>("/day?date=" + d).then(setDetail).catch((e) => setErr(e.message));
  };

  return (
    <div className="p-4 md:p-6">
      <h1 className="mb-1 text-xl font-semibold">History</h1>
      <div className="mb-3 text-sm text-gray-500">Daily totals are kept for 90 days. Hourly detail is kept for 7 days.</div>
      {err && <div className="mb-3 rounded border border-red-300 bg-red-50 p-2 text-sm text-red-800">{err}</div>}
      {days.length === 0 && <div className="text-sm text-gray-500">No scores recorded yet.</div>}
      {days.length > 0 && (
        <div className="overflow-x-auto rounded border border-gray-200 bg-white">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left text-xs  text-gray-500">
              <tr>
                <th className="p-2">Day</th>
                {cfg.lines.map((l) => (
                  <th key={l.id} className="p-2 text-right">{l.name}</th>
                ))}
                <th className="p-2 text-right">Factory</th>
              </tr>
            </thead>
            <tbody>
              {days.map((d) => {
                const dr = rows.filter((r) => r.day === d);
                let out = 0;
                let tgt = 0;
                dr.forEach((r) => {
                  out += r.total;
                  tgt += expectedUnits(r);
                });
                const fe = tgt > 0 ? out / tgt : null;
                return (
                  <>
                    <tr key={d} className="cursor-pointer border-t border-gray-100 hover:bg-gray-50" onClick={() => toggle(d)}>
                      <td className="p-2">{fmtDay(d)}</td>
                      {cfg.lines.map((l) => {
                        const r = dr.find((x) => x.lineId === l.id);
                        const e = r && expectedUnits(r) > 0 ? r.total / expectedUnits(r) : null;
                        return (
                          <td key={l.id} className={"p-2 text-right " + BAND_CLASS[band(e, cfg)]}>
                            {pct(e)}
                            <div className="text-xs text-gray-500">{r ? r.total : ""}</div>
                          </td>
                        );
                      })}
                      <td className={"p-2 text-right font-semibold " + BAND_CLASS[band(fe, cfg)]}>{pct(fe)}</td>
                    </tr>
                    {open === d && (
                      <tr key={d + "x"} className="bg-gray-50">
                        <td className="p-2" colSpan={cfg.lines.length + 2}>
                          {d < cutoff && <div className="text-xs text-gray-500">Hourly detail is no longer kept for this day.</div>}
                          {d >= cutoff && !detail && <div className="text-xs text-gray-500">Loading</div>}
                          {d >= cutoff && detail && (
                            <table className="w-full text-xs">
                              {/* the hours of that day from the shift calendar */}
                              <thead>
                                <tr className="text-gray-500">
                                  <th className="p-1 text-left">Line</th>
                                  {cfgForDay(cfg, d).slots.map((s) => (
                                    <th key={s.id} className="p-1 text-right">{s.label}</th>
                                  ))}
                                  <th className="p-1 text-right">Total</th>
                                </tr>
                              </thead>
                              <tbody>
                                {cfg.lines.map((l) => {
                                  const st = lineStats(l.id, cfgForDay(cfg, d), detail);
                                  return (
                                    <tr key={l.id}>
                                      <td className="p-1">{l.name}</td>
                                      {cfgForDay(cfg, d).slots.map((s) => (
                                        <td key={s.id} className="p-1 text-right">{st.vals[s.id] !== undefined ? st.vals[s.id] : ""}</td>
                                      ))}
                                      <td className="p-1 text-right font-semibold">{st.total}</td>
                                    </tr>
                                  );
                                })}
                                <tr>
                                  <td className="p-1 font-semibold">Factory</td>
                                  {cfgForDay(cfg, d).slots.map((s) => {
                                    const fs = factoryStats(cfgForDay(cfg, d), detail);
                                    return <td key={s.id} className="p-1 text-right">{pct(fs.perSlot[s.id])}</td>;
                                  })}
                                  <td className="p-1 text-right font-semibold">{factoryStats(cfgForDay(cfg, d), detail).out}</td>
                                </tr>
                              </tbody>
                            </table>
                          )}
                        </td>
                      </tr>
                    )}
                  </>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
