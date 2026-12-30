import { useState } from "react";
import { Btn, Notice, Table } from "@/components/erp";
import { axApi, send } from "../shared";
import { Modal } from "../reports/kit";

// Sage codes: paste their customer or item list, look at the suggested matches, tick what is right, save. Names that are only alike are never ticked for you.
type Match = { key: string; name: string; sageCode: string; sageName: string; how: "code" | "exact" | "close"; score: number };
type Look = { lines: number; already: number; total: number; matches: Match[]; unmatched: { key: string; name: string }[]; unusedCount: number; unused: { code: string; name: string }[] };
const HOW = { code: "Same code", exact: "Same name", close: "Names are alike" };
const SHOWN = 600;

export function SageModal({ kind, onClose, onDone }: { kind: "customers" | "products"; onClose: () => void; onDone: () => void }) {
  const [text, setText] = useState(""); const [look, setLook] = useState<Look | null>(null); const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [err, setErr] = useState(""); const [ok, setOk] = useState(""); const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<void>) => { setBusy(true); setErr(""); setOk(""); try { await fn(); } catch (e: any) { setErr(e.message || "That did not work"); } finally { setBusy(false); } };
  const match = async (t: string) => { const r = await axApi<Look>("/sage/match", send("POST", { kind, text: t })); setLook(r); setTicked(new Set(r.matches.filter((m) => m.how !== "close").map((m) => m.key))); };
  const file = async (f: File | undefined) => { if (f) { setText(await f.text()); setLook(null); } };
  const save = () => run(async () => {
    const r = await axApi<{ saved: number }>("/sage/accept", send("POST", { kind, pairs: look!.matches.filter((m) => ticked.has(m.key)).map((m) => ({ key: m.key, sageCode: m.sageCode })) }));
    await match(text); setOk("Saved " + r.saved + " Sage code" + (r.saved === 1 ? "" : "s") + "."); onDone();
  });
  const flip = (k: string) => setTicked((s) => { const n = new Set(s); if (!n.delete(k)) n.add(k); return n; });
  const download = () => {
    const cell = (v: string) => '"' + (/^[=+\-@]/.test(v) ? "'" : "") + v.replace(/"/g, '""') + '"';
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["\ufeffOurs,Name\r\n" + look!.unmatched.map((u) => cell(u.key) + "," + cell(u.name)).join("\r\n")], { type: "text/csv" })); a.download = kind + "-without-sage-code.csv"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const close = look?.matches.filter((m) => m.how === "close") || [];
  const rows = look ? [...close, ...look.matches.filter((m) => m.how !== "close")] : []; // the ones to check come first
  return (
    <Modal title={"Sage codes for " + kind} onClose={onClose} wide>
      <p className="text-sm text-gray-600">In Sage, export the {kind === "customers" ? "customer" : "item"} list with the code and the name, then paste it here or choose the CSV file.{kind === "products" ? " Products are matched by the same code or exactly the same name." : ""}</p>
      <textarea aria-label="List from Sage" className="mt-3 h-32 w-full rounded border border-gray-300 p-2 font-mono text-xs" value={text} onChange={(e) => { setText(e.target.value); setLook(null); }} placeholder={"Code\tName\nACM001\tAcme Textiles"} spellCheck={false} />
      <input type="file" accept=".csv,.txt,text/csv" aria-label="Or choose a CSV file" className="mt-2 block text-sm" onChange={(e) => file(e.target.files?.[0])} />
      <Notice>{err}</Notice>
      {ok ? <p className="mt-2 text-sm font-semibold text-green-800" role="status">{ok}</p> : null}
      {look && (
        <div className="mt-3">
          <p className="text-sm font-medium" role="status">{look.matches.length} suggested from {look.lines} line{look.lines === 1 ? "" : "s"}. {look.already} of {look.total} already have a code. {look.unmatched.length} with no match. {look.unusedCount} Sage line{look.unusedCount === 1 ? "" : "s"} not used.</p>
          {close.length > 0 && <div className="mt-2 flex flex-wrap items-center gap-2 text-sm"><span>{close.length} only look alike: check those, they are not ticked.</span><Btn kind="plain" type="button" onClick={() => setTicked(new Set(look.matches.map((m) => m.key)))}>Tick all</Btn></div>}
          {rows.length > 0 && <div className="mt-2 max-h-72 overflow-y-auto">
            <Table head={["", "Ours", "In Sage", "Sage code", "Why"]}>{rows.slice(0, SHOWN).map((m) => <tr key={m.key} className="border-t border-gray-100"><td className="p-2"><input type="checkbox" className="h-5 w-5" aria-label={"Match " + m.name + " to " + m.sageName} checked={ticked.has(m.key)} onChange={() => flip(m.key)} /></td><td className="p-2">{m.name}</td><td className="p-2">{m.sageName}</td><td className="p-2 font-mono text-xs">{m.sageCode}</td><td className={"p-2 text-xs " + (m.how === "close" ? "font-semibold text-amber-800" : "text-gray-500")}>{HOW[m.how]}</td></tr>)}</Table>
          </div>}
          {rows.length > SHOWN && <p className="mt-1 text-xs text-gray-500">The first {SHOWN} are shown; all the ticked ones are saved.</p>}
          {look.unmatched.length > 0 && <details className="mt-3 text-sm"><summary className="cursor-pointer font-medium">No match ({look.unmatched.length})</summary>
            <ul className="mt-1 max-h-40 overflow-y-auto rounded border border-gray-200 p-2">{look.unmatched.slice(0, SHOWN).map((u) => <li key={u.key}>{u.name || u.key}</li>)}</ul>
            <button type="button" className="mt-1 text-sm underline" onClick={download}>Download the list</button></details>}
        </div>
      )}
      <div className="mt-4 flex flex-wrap justify-end gap-2"><Btn kind="plain" type="button" onClick={onClose}>Close</Btn>
        {!look ? <Btn type="button" disabled={busy || !text.trim()} onClick={() => run(() => match(text))}>{busy ? "Looking..." : "Find matches"}</Btn>
          : <Btn type="button" disabled={busy || !ticked.size} onClick={save}>{busy ? "Saving..." : "Save " + ticked.size + " code" + (ticked.size === 1 ? "" : "s")}</Btn>}</div>
    </Modal>
  );
}
