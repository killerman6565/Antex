import { useEffect, useState } from "react";
import { Notice, inputCls, useLoad } from "@/components/erp";
import { useConfirm } from "@/components/confirm";
import { axApi, fmtNum } from "../shared";
import { issueYarn } from "./issue";
import { Big } from "../floor/ui";

type BJob = { id: number; no: string; productCode: string; customer: string; metres: number; machine: string; status: string; kind?: string };
type Line = { code: string; name: string; needKg: number; issuedKg: number; toIssueKg: number; onHand: number; short: boolean };

/** Issue to machine: pick the job, see the suggested kg for each material, confirm the kg and issue. Uses the same issue call as the material page. */
export function IssuePanel({ onDone }: { onDone: () => void }) {
  const { ask: sure, dialog } = useConfirm();
  const board = useLoad<{ jobs: BJob[]; queue: BJob[] }>(() => axApi("/plan/board"), []);
  const [jobId, setJobId] = useState(""); const [kg, setKg] = useState<Record<string, string>>({}); const [busy, setBusy] = useState(false); const [err, setErr] = useState(""); const [ok, setOk] = useState("");
  const jobs = [...(board.data?.jobs || []), ...(board.data?.queue || [])].filter((j) => j.kind !== "prep" && !["done", "cancelled"].includes(j.status));
  const job = jobs.find((j) => String(j.id) === jobId);
  const plan = useLoad<{ lines: Line[]; hasBom: boolean }>(() => (jobId ? axApi("/materials/job/" + jobId) : Promise.resolve({ lines: [], hasBom: true })), [jobId]);
  useEffect(() => { setKg(Object.fromEntries((plan.data?.lines || []).map((l) => [l.code, l.toIssueKg > 0 ? String(l.toIssueKg) : ""]))); }, [plan.data]);
  const issue = async () => {
    setErr(""); setOk(""); setBusy(true); let n = 0;
    try {
      for (const l of plan.data?.lines || []) {
        const q = Number((kg[l.code] || "").replace(",", ".")); if (!(q > 0)) continue;
        if (await issueYarn(sure, { code: l.code, qty: q, jobId })) n++; // one at a time: a failure names the material and the ones before it are already saved
      }
      setOk(n ? "Issued to " + (job?.machine || job?.no) + "." : "Enter the kg to issue."); if (n) { onDone(); plan.reload(); }
    } catch (e: any) { setErr(e.message + (n ? " (" + n + " earlier line" + (n === 1 ? "" : "s") + " were saved.)" : "")); }
    setBusy(false);
  };
  const lines = plan.data?.lines || [];
  return (
    <div>{dialog}
      <label className="block text-xs font-medium text-gray-500">Job
        <select className={inputCls + " mt-0.5 !min-h-[48px] !text-base"} value={jobId} onChange={(e) => { setJobId(e.target.value); setOk(""); setErr(""); }}>
          <option value="">Choose the job</option>{jobs.map((j) => <option key={j.id} value={j.id}>{(j.machine || "No machine") + " | " + j.no + " | " + j.productCode + " | " + fmtNum(j.metres) + " m"}</option>)}
        </select>
      </label>
      <Notice>{err || plan.err}</Notice>
      {job && plan.data && !plan.data.hasBom && <p className="mt-3 text-sm text-gray-600">This product has no recipe yet, so there is no suggested kg. Fill it in under Recipes.</p>}
      {lines.length > 0 && (
        <table className="mt-3 w-full text-sm">
          <thead><tr className="border-b border-gray-200 text-xs text-gray-500"><th className="p-2 text-left font-normal">Material</th><th className="p-2 text-right font-normal">Suggested kg</th><th className="p-2 text-right font-normal">Issued kg</th><th className="p-2 text-right font-normal">Issue now (kg)</th></tr></thead>
          <tbody>{lines.map((l) => (
            <tr key={l.code} className="border-t border-gray-100">
              <td className="p-2 font-semibold">{l.name}{l.short && <div className="text-xs font-normal text-red-700">Not enough on hand ({fmtNum(l.onHand, 1)} kg)</div>}</td>
              <td className="whitespace-nowrap p-2 text-right tabular-nums">{fmtNum(l.needKg, 1)}</td><td className="whitespace-nowrap p-2 text-right tabular-nums">{fmtNum(l.issuedKg, 1)}</td>
              <td className="p-2 text-right"><input aria-label={"Kg to issue, " + l.name} className={inputCls + " !w-24 !text-right"} inputMode="decimal" value={kg[l.code] ?? ""} onChange={(e) => setKg({ ...kg, [l.code]: e.target.value })} /></td>
            </tr>))}
          </tbody>
        </table>
      )}
      {lines.length > 0 && <p className="mt-3 rounded-lg bg-green-50 p-3 text-sm text-green-900"><strong>Suggested</strong> = metres x grams per metre x (1 + allowance). Waste shows at the end of the run.</p>}
      {ok && <p className="mt-3 text-sm font-semibold text-green-800" role="status">{ok}</p>}
      <div className="mt-3"><Big kind="primary" icon="✓" disabled={busy || !lines.length} onClick={issue}>{busy ? "Issuing..." : "Issue"}</Big></div>
    </div>
  );
}
