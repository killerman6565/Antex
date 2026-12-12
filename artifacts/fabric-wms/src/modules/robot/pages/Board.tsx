import { CallsStrip } from "../components/CallsStrip";
import { visibleInterval } from "@/lib/visibleInterval";
import { useEffect, useState } from "react";
import { Link } from "wouter";
import { ClipboardPen, Pencil, Sunrise, Tv } from "lucide-react";
import Dashboard from "./Dashboard";
import { LinesNotice } from "../components/LinesNotice";
import { TodayOee } from "../components/TodayOee";
import { api, tvApi } from "../lib/api";
import { BAND_CLASS, band, cfgForDay, factoryStats, fmtDay, grossRatio, lineStats, onStandardRatio, pct, todayStr, type Config, type DayData, type Line, type MinutesRow } from "../lib/calc";
import { useProductionDay } from "../lib/useProductionDay";

const red = "#006600";

function pt(cx: number, cy: number, r: number, deg: number) {
  const a = (deg * Math.PI) / 180;
  return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
}

function arc(from: number, to: number) {
  const a = pt(100, 100, 80, 180 + 180 * from);
  const b = pt(100, 100, 80, 180 + 180 * to);
  return "M " + a[0] + " " + a[1] + " A 80 80 0 0 1 " + b[0] + " " + b[1];
}

function Gauge(props: { value: number | null; cfg: Config }) {
  const redEnd = Math.min(1, Math.max(0, Number(props.cfg.redBelow) / 100 || 0));
  const greenStart = Math.min(1, Math.max(redEnd, Number(props.cfg.greenFrom) / 100 || 0));
  const v = props.value === null ? 0 : Math.min(1, Math.max(0, props.value));
  const n = pt(100, 100, 68, 180 + 180 * v);
  return (
    <svg viewBox="0 0 200 120" className="w-full">
      <path d={arc(0, redEnd)} stroke="#b91c1c" strokeWidth="16" fill="none" />
      <path d={arc(redEnd, greenStart)} stroke="#f59e0b" strokeWidth="16" fill="none" />
      <path d={arc(greenStart, 1)} stroke="#15803d" strokeWidth="16" fill="none" />
      <line x1="100" y1="100" x2={n[0]} y2={n[1]} stroke="#111" strokeWidth="4" strokeLinecap="round" />
      <circle cx="100" cy="100" r="6" fill="#111" />
    </svg>
  );
}

export default function Board(props: { tv?: boolean; tvKey?: string }) {
  const tv = !!props.tv;
  const [cfg, setCfg] = useState<Config | null>(null);
  
  const [data, setData] = useState<DayData | null>(null);
  // The minutes behind each line's efficiency (earned, at work, lost outside the line's control). Without them the board shows units against target as before.
  const [mins, setMins] = useState<MinutesRow[]>([]);
  const [err, setErr] = useState("");
  const [day, setDay] = useState(todayStr());
  // "" follows today (and rolls over at midnight); a date looks back at that day, where scores can be entered or corrected.
  const [picked, setPicked] = useState("");
  useProductionDay(cfg, day, (d) => setDay(d), !picked);

  useEffect(() => {
    let live = true;
    const load = () => {
      const d = picked || todayStr();
      setDay(d);
      Promise.all(
        (props.tvKey
          ? [tvApi<Config>("/config", props.tvKey), tvApi<DayData>("/day?date=" + d, props.tvKey)]
          : [api<Config>("/config"), api<DayData>("/day?date=" + d)]) as [Promise<Config>, Promise<DayData>],
      )
        .then((r) => {
          if (!live) return;
          setCfg(r[0]);
          setData(r[1]);
          setErr("");
        })
        .catch((e) => live && setErr(e.message));
      (props.tvKey ? tvApi<{ rows: MinutesRow[] }>("/minutes?date=" + d, props.tvKey) : api<{ rows: MinutesRow[] }>("/minutes?date=" + d))
        .then((m) => live && setMins(m.rows || []))
        .catch(() => undefined);
    };
    load();
    const t = visibleInterval(load, 30000);
    return () => {
      live = false;
      window.clearInterval(t);
    };
  }, [picked]);

  if (!cfg || !data) return <div className="p-6 text-sm text-gray-500">{err || "Loading"}</div>;

  // The hours of today from the shift calendar (a short Friday has fewer), each with its own length.
  const dcfg = cfgForDay(cfg, day);
  const fs = factoryStats(dcfg, data);
  const rows = dcfg.lines
    .map((l) => ({ line: l, st: lineStats(l.id, dcfg, data) }))
    .sort((a, b) => (b.st.running === null ? -1 : b.st.running) - (a.st.running === null ? -1 : a.st.running));
  // Headline: efficiency on standard minutes when there are minutes for today, otherwise units against target.
  const std = onStandardRatio(mins);
  const gross = grossRatio(mins);
  const headline = std !== null ? std : fs.running;
  const stdOf = (lineId: string) => onStandardRatio(mins.filter((m) => m.lineId === lineId));
  if (tv) return <TvLayout cfg={dcfg} data={data} day={day} rows={rows} fs={fs} err={err} std={std} stdOf={stdOf} tvKey={props.tvKey} />;
  const big = tv ? "text-2xl" : "text-base";

  return (
    <div className={(tv ? "min-h-screen bg-white p-6 " : "p-4 md:p-6 ") + "text-gray-900"}>
      <div className="mb-3 flex items-end justify-between">
        <div>
          <div className={(tv ? "text-4xl" : "text-xl") + " font-semibold"} style={{ color: red }}>Production board</div>
          <div className="flex flex-wrap items-center gap-2 text-sm text-gray-500">
            {!tv && (
              <input type="date" className="h-8 rounded border border-gray-300 bg-white px-2 text-sm text-gray-900" value={day} max={todayStr()} data-testid="board-date"
                onChange={(e) => e.target.value && setPicked(e.target.value >= todayStr() ? "" : e.target.value)} />
            )}
            {tv && fmtDay(day)}
            {picked && <button type="button" className="underline" onClick={() => setPicked("")} data-testid="board-today">Back to today</button>}
            {picked && <span className="rounded bg-amber-100 px-2 py-0.5 text-xs text-amber-800">Looking back at {fmtDay(day)}</span>}
            {err ? " (connection lost, showing last data)" : ""}
          </div>
        </div>
        {!tv && (
          <div className="flex flex-wrap gap-2">
            {!picked && <Link
              href="/morning"
              className="h-9 inline-flex items-center gap-2 rounded-md border px-3 text-sm font-semibold hover:bg-red-50"
              style={{ borderColor: red, color: red }}
              data-testid="start-lines"
            >
              <Sunrise className="h-4 w-4" /> Start your lines
            </Link>}
            <Link
              href={picked ? "/end-of-shift?date=" + picked : "/end-of-shift"}
              className="h-9 inline-flex items-center gap-2 rounded-md border border-input bg-background px-3 text-sm font-medium hover:bg-muted"
            >
              <ClipboardPen className="h-4 w-4" /> End of shift
            </Link>
            <Link
              href={picked ? "/entry?date=" + picked : "/entry"}
              className="h-9 inline-flex items-center gap-2 rounded-md px-3 text-sm font-medium text-white"
              style={{ background: red }}
            >
              <Pencil className="h-4 w-4" /> {picked ? "Enter or correct scores" : "Enter scores"}
            </Link>
            <button
              type="button"
              className="h-9 inline-flex items-center gap-2 rounded-md border border-input bg-background px-3 text-sm font-medium hover:bg-muted"
              onClick={() => window.open(window.location.origin + "/robot/tv", "_blank")}
            >
              <Tv className="h-4 w-4" /> Open TV view
            </button>
          </div>
        )}
      </div>

      <CallsStrip lines={dcfg.lines} />
      {!tv && <LinesNotice robotLines={cfg.lines.length} />}

      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <div className="overflow-x-auto rounded border border-gray-200">
          <table className={"w-full " + big}>
            <thead className="bg-gray-50 text-left text-xs  text-gray-500">
              <tr>
                <th className="p-2">Line</th>
                {dcfg.slots.map((s) => (
                  <th key={s.id} className="p-2 text-right" title={(s.start && s.end ? s.start + " to " + s.end + ", " : "") + (s.minutes !== undefined ? s.minutes + " minutes" : "")}>{s.label}{s.minutes !== undefined && s.minutes !== 60 && <div className="text-[11px] font-normal normal-case text-gray-400">{s.minutes} min</div>}</th>
                ))}
                <th className="p-2 text-right">Total</th>
                <th className="p-2 text-right">Target</th>
                <th className="p-2 text-right" title="Units made over units expected">Eff</th>
                <th className="p-2 text-right" title="Standard minutes earned over minutes at work, less lost time outside the line's control">Std min</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ line, st }, i) => {
                const t = data.targets[line.id];
                return (
                  <tr key={line.id} className="border-t border-gray-100">
                    <td className="p-2 font-semibold">
                      {i + 1}. {line.name}
                      <div className="text-xs font-normal text-gray-500">{t && t.garment ? t.garment + ", " : ""}{t ? t.target : 0} per hour</div>
                      <div className={"text-[11px] font-normal " + (data.targetSource && data.targetSource[line.id] === "setup" ? "text-green-700" : "text-amber-700")} data-testid={"target-source-" + line.id}>{data.targetSource && data.targetSource[line.id] === "setup" ? "From the balance of the people on the line" : "Garment's fixed pace: lines not started"}</div>
                    </td>
                    {dcfg.slots.map((s) => {
                      const v = st.vals[s.id];
                      const w = s.minutes !== undefined ? s.minutes / 60 : 1;
                      const e = v !== undefined && st.target > 0 ? v / (st.target * w) : null;
                      return (
                        <td key={s.id} className="p-2 text-right">
                          {v !== undefined ? v : ""}
                          <div className={"text-xs " + BAND_CLASS[band(e, cfg)]}>{pct(e)}</div>
                        </td>
                      );
                    })}
                    <td className="p-2 text-right font-semibold">{st.total}</td>
                    <td className="p-2 text-right text-gray-500">{Math.round(st.dailyTarget)}</td>
                    <td className={"p-2 text-right " + BAND_CLASS[band(st.running, cfg)]}>{pct(st.running)}</td>
                    <td className={"p-2 text-right font-semibold " + BAND_CLASS[band(stdOf(line.id), cfg)]}>{pct(stdOf(line.id))}</td>
                  </tr>
                );
              })}
              <tr className="border-t-2 border-gray-300 bg-gray-50">
                <td className="p-2 font-semibold">Factory</td>
                {dcfg.slots.map((s) => (
                  <td key={s.id} className={"p-2 text-right font-semibold " + BAND_CLASS[band(fs.perSlot[s.id], cfg)]}>{pct(fs.perSlot[s.id])}</td>
                ))}
                <td className="p-2 text-right font-semibold">{fs.out}</td>
                <td className="p-2 text-right text-gray-500">{Math.round(fs.dailyTarget)}</td>
                <td className={"p-2 text-right " + BAND_CLASS[band(fs.running, cfg)]}>{pct(fs.running)}</td>
                <td className={"p-2 text-right font-semibold " + BAND_CLASS[band(std, cfg)]}>{pct(std)}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div className="rounded border border-gray-200 p-4 text-center">
          <div className="text-xs  text-gray-500">Factory health</div>
          <Gauge value={headline} cfg={cfg} />
          <div className={(tv ? "text-6xl" : "text-4xl") + " font-semibold " + BAND_CLASS[band(headline, cfg)]}>{pct(headline) || "No scores yet"}</div>
          <div className="mt-1 text-xs text-gray-500">
            {std !== null
              ? "On standard minutes: minutes earned over minutes at work, less lost time outside the line's control. The colour follows this."
              : "Units made over units expected for the hours scored. Standard minutes appear once a line has a run and scores."}
          </div>
          {std !== null && (
            <div className="mt-3 grid grid-cols-2 gap-2 text-sm text-gray-600">
              <div><div className="text-xs  text-gray-500">Gross</div><div className="font-medium">{pct(gross)}</div></div>
              <div><div className="text-xs  text-gray-500">Units vs target</div><div className="font-medium">{pct(fs.running) || "--"}</div></div>
            </div>
          )}
          <div className="mt-3 text-sm text-gray-600">End of day so far {pct(fs.eod)}</div>
        </div>
      </div>

      {/* OEE, lost time and quality for today, from End of shift. Not on the TV view. */}
      {!props.tvKey && <TodayOee cfg={cfg} day={day} />}

      {/* The whole production dashboard under the board: output, OEE, what lost time cost, every stop. Not on the public TV view. */}
      {!props.tvKey && <div className="mt-6 border-t border-gray-200 pt-2" data-testid="board-dashboard"><Dashboard /></div>}
    </div>
  );
}

const TV_COLOUR: Record<string, string> = { none: "#9ca3af", red: "#b91c1c", amber: "#d97706", green: "#15803d" };

// Large layout for the factory TV. Sizes are in viewport units so it fills any screen
// (16:9 or 4:3) and stays readable from the back of the line.
function TvLayout(props: {
  cfg: Config;
  data: DayData;
  day: string;
  rows: { line: Line; st: ReturnType<typeof lineStats> }[];
  fs: ReturnType<typeof factoryStats>;
  err: string;
  std: number | null;
  stdOf: (lineId: string) => number | null;
  tvKey?: string;
}) {
  const { cfg, data, day, fs, err, std, stdOf } = props;
  // A site with many lines does not fit one screen: eight lines at a time, turning over every 15 seconds, with the best and the worst three always shown beside the gauge.
  const PAGE = 8; const all = props.rows; const pages = Math.max(1, Math.ceil(all.length / PAGE)); const [pg, setPg] = useState(0);
  useEffect(() => { if (pages < 2) return; const t = window.setInterval(() => setPg((n) => (n + 1) % pages), 15000); return () => window.clearInterval(t); }, [pages]);
  const rows = all.slice((pg % pages) * PAGE, (pg % pages) * PAGE + PAGE);
  const ranked = all.length > 8 ? [...all.slice(0, 3).map((r, i) => ({ ...r, rank: i + 1 })), ...all.slice(-3).map((r, i) => ({ ...r, rank: all.length - 2 + i }))] : all.map((r, i) => ({ ...r, rank: i + 1 }));
  const headline = std !== null ? std : fs.running;
  const cols = "13vw repeat(" + cfg.slots.length + ", 1fr) 8vw 8vw";
  const cell = { display: "flex", flexDirection: "column" as const, alignItems: "center", justifyContent: "center" };
  const fe = band(headline, cfg);
  return (
    <div style={{ height: "100vh", width: "100vw", overflow: "hidden", display: "flex", flexDirection: "column", background: "#fff", color: "#111", padding: "0.8vw 1.5vw", boxSizing: "border-box" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", borderBottom: "0.3vw solid #006600", paddingBottom: "0.3vw" }}>
        <div style={{ fontSize: "3vw", fontWeight: 700, color: "#006600" }}>Production board</div>
        <div style={{ fontSize: "2vw" }}>{fmtDay(day)}{err ? "  (connection lost)" : ""}{pages > 1 ? "   Lines " + ((pg % pages) * PAGE + 1) + " to " + Math.min(all.length, ((pg % pages) + 1) * PAGE) + " of " + all.length : ""}</div>
      </div>

      <div style={{ fontSize: "1.5vw" }}><CallsStrip tvKey={props.tvKey} lines={cfg.lines} /></div>
      <div style={{ display: "flex", flex: "0 0 33vh", alignItems: "center", gap: "2vw" }}>
        <div style={{ flex: "0 0 26vw" }}>
          <Gauge value={headline} cfg={cfg} />
        </div>
        <div style={{ flex: "0 0 24vw", textAlign: "center" }}>
          <div style={{ fontSize: "1.6vw", color: "#6b7280", textTransform: "" }}>{std !== null ? "Efficiency on standard minutes" : "Factory efficiency"}</div>
          <div style={{ fontSize: "10vw", fontWeight: 700, lineHeight: 1, color: TV_COLOUR[fe] }}>{pct(headline) || "--"}</div>
          {std !== null && <div style={{ fontSize: "1.6vw", color: "#6b7280" }}>Units vs target {pct(fs.running) || "--"}</div>}
        </div>
        <div style={{ flex: 1 }}>
          {ranked.map(({ line, st, rank }) => (
            <div key={line.id} style={{ display: "grid", gridTemplateColumns: "1fr auto", columnGap: "2vw", fontSize: all.length > 8 ? "1.8vw" : "2.4vw", lineHeight: 1.2, maxWidth: "24vw", marginLeft: "auto", marginRight: "auto", borderTop: all.length > 8 && rank === all.length - 2 ? "1px dashed #9ca3af" : undefined }}>
              <span>{rank}. {line.name}</span>
              <span style={{ fontWeight: 700, color: TV_COLOUR[band(stdOf(line.id) !== null ? stdOf(line.id) : st.running, cfg)] }}>{pct(stdOf(line.id) !== null ? stdOf(line.id) : st.running) || "--"}</span>
            </div>
          ))}
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: cols, fontSize: "1.4vw", color: "#6b7280", borderBottom: "1px solid #d1d5db", padding: "0.3vw 0" }}>
        <div>Line</div>
        {cfg.slots.map((s) => (
          <div key={s.id} style={{ textAlign: "center" }}>{s.label}</div>
        ))}
        <div style={{ textAlign: "center" }}>Total</div>
        <div style={{ textAlign: "center" }}>Eff</div>
      </div>

      <div style={{ flex: 1, display: "flex", flexDirection: "column", minHeight: 0 }}>
        {rows.map(({ line, st }) => {
          const t = data.targets[line.id];
          return (
            <div key={line.id} style={{ flex: 1, display: "grid", gridTemplateColumns: cols, borderBottom: "1px solid #e5e7eb", alignItems: "center", minHeight: 0 }}>
              <div style={{ fontSize: "2.2vw", fontWeight: 700 }}>
                {line.name}
                <div style={{ fontSize: "1.1vw", fontWeight: 400, color: "#6b7280" }}>{t ? t.target : 0} per hour</div>
              </div>
              {cfg.slots.map((s) => {
                const v = st.vals[s.id];
                const e = v !== undefined && st.target > 0 ? v / (st.target * (s.minutes !== undefined ? s.minutes / 60 : 1)) : null;
                return (
                  <div key={s.id} style={cell}>
                    <div style={{ fontSize: "3vw", fontWeight: 700, lineHeight: 1 }}>{v !== undefined ? v : ""}</div>
                    <div style={{ fontSize: "1.3vw", fontWeight: 600, color: TV_COLOUR[band(e, cfg)] }}>{pct(e)}</div>
                  </div>
                );
              })}
              <div style={cell}><div style={{ fontSize: "3vw", fontWeight: 700, lineHeight: 1 }}>{st.total}</div><div style={{ fontSize: "1.3vw", visibility: "hidden" }}>.</div></div>
              <div style={cell}><div style={{ fontSize: "3vw", fontWeight: 700, lineHeight: 1, color: TV_COLOUR[band(st.running, cfg)] }}>{pct(st.running)}</div><div style={{ fontSize: "1.3vw", visibility: "hidden" }}>.</div></div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
