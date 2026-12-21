import { useEffect, useRef, useState } from "react";
import { Btn, Notice, inputCls } from "@/components/erp";
import { axApi, send } from "../shared";

const b64 = (f: File) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => no(new Error("Could not read " + f.name)); r.readAsDataURL(f); });

// Proof of delivery: the receiver signs on the screen (finger or mouse), or a scan of the signed paper is added. Either one is enough.
export default function Sign({ dispatchId, already, onSaved }: { dispatchId: number; already?: string; onSaved: () => void }) {
  const cv = useRef<HTMLCanvasElement>(null); const drawing = useRef(false); const inked = useRef(false);
  const [name, setName] = useState(""); const [file, setFile] = useState<File | null>(null); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  useEffect(() => { const c = cv.current; if (!c) return; const x = c.getContext("2d")!; x.lineWidth = 2.5; x.lineCap = "round"; x.strokeStyle = "#000"; }, []);
  const pos = (e: React.PointerEvent) => { const r = cv.current!.getBoundingClientRect(); return [(e.clientX - r.left) * (cv.current!.width / r.width), (e.clientY - r.top) * (cv.current!.height / r.height)]; };
  const down = (e: React.PointerEvent) => { drawing.current = true; cv.current!.setPointerCapture(e.pointerId); const [x, y] = pos(e); const c = cv.current!.getContext("2d")!; c.beginPath(); c.moveTo(x, y); };
  const move = (e: React.PointerEvent) => { if (!drawing.current) return; const [x, y] = pos(e); const c = cv.current!.getContext("2d")!; c.lineTo(x, y); c.stroke(); inked.current = true; };
  const clear = () => { const c = cv.current!; c.getContext("2d")!.clearRect(0, 0, c.width, c.height); inked.current = false; };
  const save = async () => {
    setErr("");
    if (!name.trim()) { setErr("Write the name of the person who received it."); return; }
    if (!inked.current && !file) { setErr("Sign in the box, or add a scan of the signed copy."); return; }
    if (file && file.size > 1_500_000) { setErr("That file is too big (1.5 MB at most)."); return; }
    setBusy(true);
    try { await axApi("/dispatch/" + dispatchId + "/sign", send("POST", { signedBy: name.trim(), signature: inked.current ? cv.current!.toDataURL("image/png") : undefined, signedCopy: file ? await b64(file) : undefined, signedCopyName: file?.name })); onSaved(); }
    catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <div className="rounded-xl border border-gray-200 bg-white shadow-sm p-3">
      <h2 className="mb-1 font-semibold">Proof of delivery{already ? " (signed by " + already + ", sign again to replace)" : ""}</h2>
      <Notice>{err}</Notice>
      <label htmlFor="sg-name" className="mb-0.5 block text-xs text-gray-500">Received by (name)</label>
      <input id="sg-name" className={inputCls + " mb-2 h-11"} value={name} onChange={(e) => setName(e.target.value)} />
      <div className="mb-1 text-xs text-gray-500">Signature</div>
      <canvas ref={cv} width={600} height={180} aria-label="Signature box" className="w-full max-w-xl touch-none rounded border-2 border-dashed border-gray-400 bg-white" onPointerDown={down} onPointerMove={move} onPointerUp={() => { drawing.current = false; }} onPointerLeave={() => { drawing.current = false; }} />
      <div className="mt-2 flex flex-wrap items-center gap-2"><Btn kind="plain" onClick={clear}>Clear</Btn><label className="text-sm">Or add a scan of the signed copy <input type="file" accept="image/*,application/pdf" className="block text-sm" onChange={(e) => setFile(e.target.files?.[0] || null)} /></label></div>
      <Btn className="mt-2 min-h-[44px] pointer-coarse:min-h-12" disabled={busy} onClick={save}>{busy ? "Saving..." : "Save the signature"}</Btn>
    </div>
  );
}
