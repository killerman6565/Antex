import { useEffect, useMemo, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { omApi, plmApi, send } from "@/lib/erpApi";
import { Btn, Notice, inputCls } from "@/components/erp";
import { JobSummaryCard, forgetJobSummary, useJobSummary } from "@/components/JobSummaryCard";

// Colours and sizes of a job. Units per colour and size are typed here; the job's own total is the sum (so on a job with sizes the
// old single quantity is read-only). Counts that come from the floor (cut, on line, off line ...) are kept when a cell is changed.

type Cw = { colour: string; units: { size: string; ordered: number }[] };

export function JobSizesDialog({ orderId, orderNo, onClose, onSaved }: { orderId: string | null; orderNo?: string; onClose: () => void; onSaved?: () => void }) {
  return (
    <Dialog open={!!orderId} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-5xl overflow-y-auto">
        <DialogHeader><DialogTitle className="font-display text-2xl">Colours and sizes: {orderNo}</DialogTitle></DialogHeader>
        {orderId && <Editor orderId={orderId} onSaved={() => { onSaved && onSaved(); }} />}
      </DialogContent>
    </Dialog>
  );
}

function Editor({ orderId, onSaved }: { orderId: string; onSaved: () => void }) {
  const [colours, setColours] = useState<string[]>([]);
  const [sizes, setSizes] = useState<string[]>([]);
  const [grid, setGrid] = useState<Record<string, string>>({});
  const [scales, setScales] = useState<any[]>([]);
  const [msg, setMsg] = useState("");
  const [ok, setOk] = useState("");
  const [n, setN] = useState(0);
  const [newSize, setNewSize] = useState("");
  const [newColour, setNewColour] = useState("");
  const summary = useJobSummary(orderId);

  useEffect(() => {
    let live = true;
    omApi("/jobs/" + orderId + "/units").then((u: any) => {
      if (!live) return;
      const cs: string[] = u.colourways.map((c: any) => c.colour);
      const zs: string[] = [];
      const g: Record<string, string> = {};
      u.colourways.forEach((c: any, ci: number) => c.units.forEach((x: any) => { if (!zs.includes(x.size)) zs.push(x.size); g[ci + "|" + x.size] = String(x.ordered); }));
      setColours(cs); setSizes(zs); setGrid(g);
    }).catch((e) => setMsg(e.message));
    plmApi("/size-scales").then((s) => live && setScales(s)).catch(() => undefined);
    return () => { live = false; };
  }, [orderId, n]);

  const total = useMemo(() => Object.values(grid).reduce((a, v) => a + (Number(v) || 0), 0), [grid]);
  const colTotal = (ci: number) => sizes.reduce((a, z) => a + (Number(grid[ci + "|" + z]) || 0), 0);
  const rowTotal = (z: string) => colours.reduce((a, _c, ci) => a + (Number(grid[ci + "|" + z]) || 0), 0);

  const applyScale = (id: string) => {
    const sc = scales.find((s) => s.id === id); if (!sc) return;
    // Keep what is typed for sizes that are in the new scale; drop the rest (and the ALL row).
    const g: Record<string, string> = {};
    colours.forEach((_c, ci) => sc.sizes.forEach((z: string) => { if (grid[ci + "|" + z] !== undefined) g[ci + "|" + z] = grid[ci + "|" + z]; }));
    setSizes(sc.sizes); setGrid(g);
  };
  const spread = () => {
    const was = total || summary.data?.units.ordered || 0;
    if (!sizes.length || !colours.length) return;
    const g: Record<string, string> = {};
    const per = Math.floor(was / (sizes.length * colours.length));
    let left = was - per * sizes.length * colours.length;
    colours.forEach((_c, ci) => sizes.forEach((z) => { g[ci + "|" + z] = String(per + (left > 0 ? 1 : 0)); if (left > 0) left--; }));
    setGrid(g);
  };

  const save = async () => {
    setMsg(""); setOk("");
    try {
      const colourways: Cw[] = colours.map((colour, ci) => ({ colour, units: sizes.map((size) => ({ size, ordered: Number(grid[ci + "|" + size]) || 0 })) }));
      await omApi("/jobs/" + orderId + "/units", send("PUT", { colourways }));
      forgetJobSummary(orderId); setOk("Saved. The job now has " + total.toLocaleString("en-ZA") + " units."); setN(n + 1); onSaved();
    } catch (e: any) { setMsg(e.message); }
  };

  const cell = "w-20 rounded border border-gray-300 px-1.5 py-1 text-right text-sm";
  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_20rem]">
      <div>
        <Notice>{msg}</Notice><Notice kind="ok">{ok}</Notice>
        <div className="mb-3 flex flex-wrap items-end gap-2">
          <label className="text-sm"><span className="mb-0.5 block text-xs font-medium  text-gray-500">Size scale</span>
            <select className={inputCls + " !w-auto"} defaultValue="" onChange={(e) => e.target.value && applyScale(e.target.value)}>
              <option value="">Choose a scale to fill the sizes</option>
              {scales.map((s) => <option key={s.id} value={s.id}>{s.name}: {s.sizes.join(" ")}</option>)}
            </select>
          </label>
          <Btn kind="plain" onClick={spread}>Spread the total evenly</Btn>
        </div>
        <div className="overflow-x-auto">
          <table className="text-sm" data-testid="size-matrix">
            <thead><tr><th className="p-1 text-left text-xs  text-gray-500">Size</th>{colours.map((c, ci) => <th key={ci} className="p-1 text-xs  text-gray-500">{c || "(no colour)"}</th>)}<th className="p-1 text-xs  text-gray-500">Total</th></tr></thead>
            <tbody>
              {sizes.map((z) => (
                <tr key={z} className="border-t border-gray-100">
                  <td className="p-1 font-medium">{z}</td>
                  {colours.map((_c, ci) => <td key={ci} className="p-1"><input className={cell} type="number" min={0} value={grid[ci + "|" + z] ?? ""} onChange={(e) => setGrid({ ...grid, [ci + "|" + z]: e.target.value })} aria-label={"units " + z + " " + colours[ci]} /></td>)}
                  <td className="p-1 text-right tabular-nums text-gray-600">{rowTotal(z)}</td>
                </tr>
              ))}
              <tr className="border-t-2 border-gray-300 font-semibold"><td className="p-1">Total</td>{colours.map((_c, ci) => <td key={ci} className="p-1 text-right tabular-nums">{colTotal(ci)}</td>)}<td className="p-1 text-right tabular-nums">{total}</td></tr>
            </tbody>
          </table>
        </div>
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <input className={inputCls + " !w-28"} placeholder="New size" value={newSize} onChange={(e) => setNewSize(e.target.value)} />
          <Btn kind="plain" disabled={!newSize.trim() || sizes.includes(newSize.trim())} onClick={() => { setSizes([...sizes, newSize.trim()]); setNewSize(""); }}>Add size</Btn>
          <input className={inputCls + " !w-36"} placeholder="New colour" value={newColour} onChange={(e) => setNewColour(e.target.value)} />
          <Btn kind="plain" disabled={!newColour.trim() || colours.includes(newColour.trim())} onClick={() => { setColours([...colours, newColour.trim()]); setNewColour(""); }}>Add colour</Btn>
          {sizes.length > 0 && <Btn kind="danger" onClick={() => setSizes(sizes.slice(0, -1))}>Remove last size</Btn>}
        </div>
        <div className="mt-4 flex items-center gap-3">
          <Btn onClick={save} disabled={!colours.length || !sizes.length}>Save sizes</Btn>
          <span className="text-sm text-gray-600">Total {total.toLocaleString("en-ZA")} units</span>
        </div>
        <p className="mt-2 text-xs text-gray-500">A job with no sizes has one row called ALL. Typing sizes here replaces it, and the job's ordered quantity becomes the total of this table.</p>
      </div>
      <div className="rounded border border-gray-200 bg-gray-50 p-3"><JobSummaryCard key={n} orderId={orderId} /></div>
    </div>
  );
}
