import { useEffect, useState } from "react";
import { Link, useParams } from "wouter";
import { api } from "../lib/api";
import { fmtDay } from "../lib/calc";
import { S5_MAX, S5_SCORES, S5_SECTIONS, answeredOf, subtotal, totalOf, type S5Data } from "../lib/s5";
import { Check } from "lucide-react";

type Prev = { id: string; day: string; total: number; complete: boolean } | null;
type Doc = { id: string; created: string; updated: string; data: S5Data; prev: Prev };

const red = "#006600";
const inp = "h-8 w-full rounded border border-gray-300 bg-white px-2 text-sm";
const btn = "rounded border border-gray-300 bg-white px-3 py-1.5 text-sm hover:bg-gray-50 disabled:opacity-40";
const printCss = [
  "@page { size: A4 landscape; margin: 10mm; }",
  "@media print { .s5-sheet { max-width: none !important; padding: 0 !important; } .s5-sheet input, .s5-sheet textarea { border-color: transparent !important; background: transparent !important; } .s5-sheet { font-size: 11px; } }",
].join(" ");

export default function S5Edit() {
  const params = useParams<{ id: string }>();
  const id = params.id;
  const [d, setD] = useState<S5Data | null>(null);
  const [prev, setPrev] = useState<Prev>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  useEffect(() => {
    api<Doc>("/ext/s5/" + id)
      .then((x) => {
        setD(x.data);
        setPrev(x.prev);
      })
      .catch((e) => setErr(e.message));
  }, [id]);

  const set = (patch: Partial<S5Data>) => {
    setD((p) => (p ? { ...p, ...patch } : p));
    setDirty(true);
    setMsg("");
  };

  const setScore = (si: number, qi: number, v: number) => {
    if (!d) return;
    const scores = d.scores.map((row) => row.slice());
    scores[si][qi] = scores[si][qi] === v ? null : v;
    set({ scores });
  };

  const setComment = (si: number, v: string) => {
    if (!d) return;
    const comments = d.comments.slice();
    comments[si] = v;
    set({ comments });
  };

  const save = async () => {
    if (!d) return;
    setSaving(true);
    setErr("");
    setMsg("");
    try {
      const r = await api<{ ok: boolean; prev: Prev }>("/ext/s5/" + id, { method: "PUT", body: JSON.stringify({ data: d }) });
      setPrev(r.prev);
      setDirty(false);
      setMsg("Saved.");
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setSaving(false);
    }
  };

  if (!d) return <div className="p-6 text-sm text-gray-500">{err || "Loading..."}</div>;

  const total = totalOf(d.scores);
  const answered = answeredOf(d.scores);
  const diff = prev ? total - prev.total : null;

  return (
    <div className="s5-sheet max-w-5xl p-4 md:p-6">
      <style>{printCss}</style>
      <div className="no-print mb-3 flex flex-wrap items-center gap-2">
        <Link href="/s5" className="text-sm underline">All 5S audits</Link>
        <div className="ml-auto flex items-center gap-2">
          {msg && <span className="text-sm text-green-700">{msg}</span>}
          <button className={btn} onClick={() => window.print()}>Print</button>
          <button className="rounded px-4 py-1.5 text-sm text-white disabled:opacity-40" style={{ background: red }} disabled={!dirty || saving || !d.area.trim() || !d.day} onClick={save}>{saving ? "Saving..." : "Save"}</button>
        </div>
      </div>
      {err && <div className="no-print mb-3 rounded border border-red-300 bg-red-50 p-2 text-sm text-red-800">{err}</div>}

      <div className="mb-3 flex flex-wrap items-start gap-4">
        <div className="min-w-[260px] flex-1">
          <div className="mb-2 text-2xl font-semibold">5S audit</div>
          <div className="grid grid-cols-[110px_1fr] items-center gap-x-2 gap-y-1 text-sm">
            <span className="text-gray-600">Company</span>
            <input className={inp} value={d.company} onChange={(e) => set({ company: e.target.value })} />
            <span className="text-gray-600">Area audited</span>
            <input className={inp} value={d.area} onChange={(e) => set({ area: e.target.value })} />
          </div>
        </div>
        <div className="min-w-[260px] flex-1">
          <div className="grid grid-cols-[130px_1fr] items-center gap-x-2 gap-y-1 text-sm">
            <span className="text-gray-600">Audit completed by</span>
            <input className={inp} value={d.auditor} onChange={(e) => set({ auditor: e.target.value })} />
            <span className="text-gray-600">Team or individual</span>
            <input className={inp} value={d.who} onChange={(e) => set({ who: e.target.value })} />
            <span className="text-gray-600">Date</span>
            <input className={inp} type="date" value={d.day} onChange={(e) => set({ day: e.target.value })} />
          </div>
        </div>
        <table className="text-xs">
          <tbody>
            {S5_SCORES.map((s) => (
              <tr key={s.n}>
                <td className="border border-gray-500 px-2 text-center font-semibold">{s.n}</td>
                <td className="px-2">{s.label}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {S5_SECTIONS.map((sec, si) => {
        const row = d.scores[si];
        return (
          <div key={sec.key} className="mb-3 border border-gray-500">
            <div className="flex items-center justify-between bg-gray-900 px-2 py-1 text-sm font-semibold text-white">
              <span>{si + 1}. {sec.name}: {sec.subtitle}</span>
              <span className="text-xs font-normal">Comments / actions</span>
            </div>
            <div className="flex flex-wrap">
              <table className="min-w-[320px] flex-[2] border-collapse text-sm">
                <thead>
                  <tr>
                    <th />
                    {[0, 1, 2, 3, 4].map((n) => <th key={n} className="w-9 border border-gray-400 bg-gray-50 text-center text-xs">{n}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {sec.questions.map((q, qi) => (
                    <tr key={qi}>
                      <td className="border border-gray-300 px-2 py-1">{q}</td>
                      {[0, 1, 2, 3, 4].map((n) => (
                        <td key={n} className="border border-gray-300 p-0 text-center">
                          <button
                            type="button"
                            className="h-8 w-9 text-base font-semibold"
                            style={{ color: red, background: row[qi] === n ? "#fee2e2" : "transparent" }}
                            aria-label={"Score " + n + " for question " + (qi + 1) + " of " + sec.name}
                            aria-pressed={row[qi] === n}
                            onClick={() => setScore(si, qi, n)}
                          >
                            {row[qi] === n ? <Check className="h-4 w-4" strokeWidth={1.75} aria-hidden /> : ""}
                          </button>
                        </td>
                      ))}
                    </tr>
                  ))}
                  <tr>
                    <td className="px-2 py-1 text-right text-xs font-semibold">Sub total</td>
                    <td colSpan={5} className="border border-gray-400 text-center font-semibold">{subtotal(row)} / 20</td>
                  </tr>
                </tbody>
              </table>
              <div className="min-w-[220px] flex-1 border-l border-gray-300 p-1">
                <textarea className="h-full min-h-[120px] w-full resize-y rounded border border-gray-200 p-2 text-sm" value={d.comments[si]} placeholder="Comments and actions" onChange={(e) => setComment(si, e.target.value)} />
              </div>
            </div>
          </div>
        );
      })}

      <table className="ml-auto border-collapse text-sm">
        <tbody>
          <tr>
            <td className="border border-gray-500 px-3 py-1 text-right font-semibold">This audit score</td>
            <td className="w-28 border border-gray-500 px-3 py-1 text-center text-lg font-semibold">{total} / {S5_MAX}</td>
          </tr>
          <tr>
            <td className="border border-gray-500 px-3 py-1 text-right font-semibold">Last audit score</td>
            <td className="border border-gray-500 px-3 py-1 text-center">{prev ? prev.total + " / " + S5_MAX : "None yet"}</td>
          </tr>
          <tr>
            <td className="border border-gray-500 px-3 py-1 text-right font-semibold">Difference (+/-)</td>
            <td className="border border-gray-500 px-3 py-1 text-center">{diff === null ? "" : (diff > 0 ? "+" : "") + diff}</td>
          </tr>
        </tbody>
      </table>
      <div className="mt-1 text-right text-xs text-gray-500">
        {answered} of {S5_SECTIONS.length * 5} questions scored{prev ? ". Last audit: " + fmtDay(prev.day) : ""}
      </div>
    </div>
  );
}
