import { useState } from "react";
import { Btn, Notice, Table, useLoad } from "@/components/erp";
import { axApi, fmtDateTime, send } from "../shared";
import { Modal } from "../reports/kit";

// Facts straight from Excel: paste, look at what will change, save. The last save can be taken back.
type Look = { lines: number; same: number; total: number; ignored: string[]; problems: { line: number; message: string }[]; problemCount: number; changes: { code: string; what: string; from: number | string | null; to: number | string }[] };
type Last = { id: number; at: string; by: string; summary: string } | null;
const show = (v: number | string | null) => (v === null || v === "" ? "nothing" : String(v));

export function PasteModal({ onClose, onDone, initial = "" }: { onClose: () => void; onDone: () => void; initial?: string }) {
  const [text, setText] = useState(initial); const [look, setLook] = useState<Look | null>(null); const [err, setErr] = useState(""); const [ok, setOk] = useState(""); const [busy, setBusy] = useState(false); const [stamp, setStamp] = useState(0);
  const last = useLoad<Last>(() => axApi("/imports/last"), [stamp]);
  const run = async (fn: () => Promise<void>) => { setBusy(true); setErr(""); setOk(""); try { await fn(); } catch (e: any) { setErr(e.message || "That did not work"); } finally { setBusy(false); } };
  const file = async (f: File | undefined) => { if (f) { setText(await f.text()); setLook(null); } };
  const check = () => run(async () => setLook(await axApi<Look>("/imports/preview", send("POST", { text }))));
  const save = () => run(async () => {
    const r = await axApi<{ changed: number; leftOut: number }>("/imports", send("POST", { text }));
    setOk("Saved " + r.changed + " change" + (r.changed === 1 ? "" : "s") + "." + (r.leftOut ? " " + r.leftOut + " line" + (r.leftOut === 1 ? " was" : "s were") + " left out." : "")); setLook(null); setText(""); setStamp((s) => s + 1); onDone();
  });
  const undo = () => run(async () => {
    const r = await axApi<{ back: number; kept: string[] }>("/imports/" + last.data!.id + "/undo", send("POST", {}));
    setOk("Taken back: " + r.back + " value" + (r.back === 1 ? "" : "s") + " put back as before." + (r.kept.length ? " Left alone because somebody changed them since: " + r.kept.slice(0, 10).join(", ") + "." : "")); setStamp((s) => s + 1); onDone();
  });
  return (
    <Modal title="Paste from Excel" onClose={onClose} wide>
      <p className="text-sm text-gray-600">Copy the cells in Excel, headings and all, and paste them here. Start with a column called <strong>code</strong>, then any of: grams a metre, speed, tapes, price, packaging, piece length, material and kg per 100 m. For yarn prices use <strong>material</strong> and <strong>price per kg</strong>. Empty cells are left alone.</p>
      <textarea aria-label="Cells pasted from Excel" className="mt-3 h-40 w-full rounded border border-gray-300 p-2 font-mono text-xs" value={text} onChange={(e) => { setText(e.target.value); setLook(null); }} placeholder={"code\tgrams a metre\tspeed\nBC100NAT\t7,8\t3,5"} spellCheck={false} />
      <input type="file" accept=".csv,.txt,text/csv" aria-label="Or choose a CSV file" className="mt-2 block text-sm" onChange={(e) => file(e.target.files?.[0])} />
      <Notice>{err}</Notice>
      {ok ? <p className="mt-2 text-sm font-semibold text-green-800" role="status">{ok}</p> : null}
      {look && (
        <div className="mt-3">
          <p className="text-sm font-medium">{look.total} change{look.total === 1 ? "" : "s"} from {look.lines} line{look.lines === 1 ? "" : "s"}.{look.same ? " " + look.same + " already as typed." : ""}{look.ignored.length ? " Columns not used: " + look.ignored.join(", ") + "." : ""}</p>
          {look.problemCount > 0 && <div className="mt-2 max-h-32 overflow-y-auto rounded border border-red-300 bg-red-50 p-2 text-sm text-red-800"><div className="font-semibold">{look.problemCount} line{look.problemCount === 1 ? "" : "s"} will be left out:</div>{look.problems.map((x) => <div key={x.line}>Line {x.line}: {x.message}</div>)}</div>}
          {look.changes.length > 0 && <div className="mt-2 max-h-64 overflow-y-auto">
            <Table head={["Code", "What", "Now", "Becomes"]}>{look.changes.map((c, i) => <tr key={i} className="border-t border-gray-100"><td className="p-2">{c.code}</td><td className="p-2">{c.what}</td><td className="p-2 text-gray-500">{show(c.from)}</td><td className="p-2 font-medium">{show(c.to)}</td></tr>)}</Table>
          </div>}
          {look.total > look.changes.length && <p className="mt-1 text-xs text-gray-500">The first {look.changes.length} are shown.</p>}
        </div>
      )}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs text-gray-600">{last.data ? <>Last saved: {last.data.summary}, {fmtDateTime(last.data.at)}. <button type="button" className="min-h-[40px] font-semibold text-primary underline" disabled={busy} onClick={undo}>Undo it</button></> : null}</div>
        <div className="flex gap-2">
          <Btn kind="plain" type="button" onClick={onClose}>Close</Btn>
          {look && look.total > 0 ? <Btn type="button" disabled={busy} onClick={save}>{busy ? "Saving..." : "Save " + look.total + " change" + (look.total === 1 ? "" : "s")}</Btn>
            : <Btn type="button" disabled={busy || !text.trim()} onClick={check}>{busy ? "Reading..." : "Check it"}</Btn>}
        </div>
      </div>
    </Modal>
  );
}
