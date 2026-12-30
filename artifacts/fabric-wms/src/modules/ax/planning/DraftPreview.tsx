import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Btn, Notice } from "@/components/erp";
import { axApi, send, dueDay, fmtDateTime } from "../shared";

// What "Draft the plan" would do, shown before it does it. The server makes the real draft and undoes it, so this is exactly what Make the draft will give.
type Preview = { placed: number; splits: number; late: number; skipped: { no: string; reason: string }[];
  jobs: { no: string; customer: string; product: string; machine: string; start: string; end: string; due: string | null; late: boolean }[]; moved: { no: string; machine: string; from: string; to: string }[] };

export default function DraftPreview({ dept, deptName, onClose, onMake }: { dept: string; deptName: string; onClose: () => void; onMake: () => void | Promise<void> }) {
  const [data, setData] = useState<Preview | null>(null); const [bad, setBad] = useState(""); const [busy, setBusy] = useState(false); const box = useRef<HTMLDivElement>(null);
  useEffect(() => { axApi<Preview>("/plan/draft", send("POST", { dept, preview: true })).then(setData).catch((e) => setBad(e.message || "Could not work out the draft.")); }, [dept]);
  useEffect(() => { box.current?.focus(); }, []);
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4" onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={"Draft plan for " + deptName} className="w-full max-w-3xl rounded-xl bg-white p-4 shadow-xl">
        <h2 className="text-lg font-semibold">Draft plan for {deptName}</h2>
        {bad && <Notice>{bad}</Notice>}
        {!data && !bad && <p className="py-4 text-sm text-gray-600" role="status">Working it out...</p>}
        {data && <>
          <p className="mt-1 text-sm">{data.placed ? <>This would put <b>{data.placed}</b> {data.placed === 1 ? "job" : "jobs"} on machines{data.splits ? ", " + data.splits + " split across machines" : ""}. <b>{data.late}</b> would still finish late. Nothing has changed yet.</> : "Nothing is waiting to be planned."}</p>
          {data.jobs.length > 0 && <div className="mt-2 max-h-72 overflow-auto"><table className="w-full text-left text-sm"><thead className="text-xs uppercase text-gray-500"><tr><th className="py-1 pr-2">Job</th><th className="py-1 pr-2">Customer</th><th className="py-1 pr-2">Machine</th><th className="py-1 pr-2">Finishes</th><th className="py-1">Due</th></tr></thead>
            <tbody>{data.jobs.map((j) => <tr key={j.no} className="border-t border-gray-100"><td className="py-1 pr-2 font-medium">{j.no}</td><td className="py-1 pr-2">{j.customer}</td><td className="py-1 pr-2">{j.machine}</td><td className="py-1 pr-2">{fmtDateTime(j.end)}</td><td className={"py-1 " + (j.late ? "font-semibold text-red-700" : "")}>{j.due ? dueDay(j.due) : "-"}{j.late ? ", late" : ""}</td></tr>)}</tbody></table></div>}
          {data.moved.length > 0 && <div className="mt-2 rounded border border-amber-300 bg-amber-50 p-2 text-sm"><b>Jobs already planned that would move:</b> {data.moved.map((m) => m.no + " on " + m.machine + " to " + fmtDateTime(m.to)).join(", ")}</div>}
          {data.skipped.length > 0 && <div className="mt-2 rounded border border-amber-300 bg-amber-50 p-2 text-sm"><b>Cannot be placed:</b> {data.skipped.map((s) => s.no + " (" + s.reason + ")").join("; ")}</div>}
        </>}
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <Btn kind="plain" onClick={onClose}>Cancel</Btn>
          {data && data.placed > 0 && <Btn disabled={busy} onClick={async () => { setBusy(true); await onMake(); }}>{busy ? "Drafting..." : "Make the draft"}</Btn>}
        </div>
      </div>
    </div>, document.body);
}
