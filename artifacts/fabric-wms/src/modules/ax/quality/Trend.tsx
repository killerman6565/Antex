import { useLoad } from "@/components/erp";
import { axApi } from "../shared";

type Pt = { value: number; min: number | null; max: number | null; inLimit: boolean; at: string };
/** A small chart of readings over time, limits as dashed lines. Out-of-limit points are red squares, so colour is not the only signal. */
export function Trend({ name, product, days = 30 }: { name: string; product: string; days?: number }) {
  const { data, err } = useLoad<{ unit: string; points: Pt[] }>(() => axApi("/quality/trend?name=" + encodeURIComponent(name) + "&product=" + encodeURIComponent(product) + "&days=" + days), [name, product, days]);
  if (err) return <div className="text-sm text-red-700">{err}</div>;
  if (!data) return <div className="text-sm text-gray-500">Loading...</div>;
  const p = data.points; if (!p.length) return <div className="text-sm text-gray-500">No readings for {name} yet.</div>;
  const W = 320, H = 160, P = 28; const lo = p[0].min, hi = p[0].max; // drawn at its own size, so the words are 12 px on any screen
  const all = [...p.map((x) => x.value), ...(lo !== null ? [lo] : []), ...(hi !== null ? [hi] : [])]; const a = Math.min(...all), b = Math.max(...all), pad = (b - a || 1) * 0.1;
  const y = (v: number) => H - P - ((v - (a - pad)) / (b - a + 2 * pad)) * (H - 2 * P), x = (i: number) => P + (p.length === 1 ? (W - 2 * P) / 2 : (i / (p.length - 1)) * (W - 2 * P));
  return (
    <div className="overflow-x-auto"><svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label={`${name} readings, ${p.length} points, ${p.filter((x) => !x.inLimit).length} out of limits`}>
      {lo !== null && <><line x1={P} x2={W - P} y1={y(lo)} y2={y(lo)} stroke="#b91c1c" strokeDasharray="4 3" /><text x={W - P} y={y(lo) - 2} fontSize="12" textAnchor="end" fill="#b91c1c">min {lo}</text></>}
      {hi !== null && <><line x1={P} x2={W - P} y1={y(hi)} y2={y(hi)} stroke="#b91c1c" strokeDasharray="4 3" /><text x={W - P} y={y(hi) + 10} fontSize="12" textAnchor="end" fill="#b91c1c">max {hi}</text></>}
      <polyline fill="none" stroke="#166534" strokeWidth="1.5" points={p.map((q, i) => `${x(i)},${y(q.value)}`).join(" ")} />
      {p.map((q, i) => q.inLimit ? <circle key={i} cx={x(i)} cy={y(q.value)} r="2.5" fill="#166534"><title>{q.value + " " + data.unit}</title></circle> : <rect key={i} x={x(i) - 3.5} y={y(q.value) - 3.5} width="7" height="7" fill="#dc2626"><title>{q.value + " " + data.unit + " out of limits"}</title></rect>)}
      <text x={P} y={H - 6} fontSize="12" fill="#6b7280">{new Date(p[0].at).toLocaleDateString("en-ZA", { day: "2-digit", month: "short" })}</text>
      <text x={W - P} y={H - 6} fontSize="12" textAnchor="end" fill="#6b7280">{new Date(p[p.length - 1].at).toLocaleDateString("en-ZA", { day: "2-digit", month: "short" })} · {data.unit}</text>
    </svg></div>
  );
}
