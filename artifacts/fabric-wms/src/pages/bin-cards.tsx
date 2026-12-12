import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Printer } from "lucide-react";
import { LOGO_URL } from "@/lib/brand";

const LEVELS: Record<number, string> = { 1: "Ground", 2: "Middle", 3: "Top" };

type Line = { type: string; rolls: number; metres: number; oldest: number };
type OldLine = { fabric: string; rolls: number; note: string };
export type BinCard = { old: OldLine[]; name: string; row: string; rack: number; level: number; depth: number | null; capacity: number; rolls: number; metres: number; lines: Line[] };

function esc(s: any): string {
  return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function pad(n: number): string {
  return n < 10 ? "0" + n : String(n);
}

function parseDate(s: string): number {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(s || "");
  if (m) return new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1])).getTime();
  const t = Date.parse(s || "");
  return isNaN(t) ? 0 : t;
}

function fmtDate(t: number): string {
  if (!t) return "";
  const d = new Date(t);
  return pad(d.getDate()) + "/" + pad(d.getMonth() + 1) + "/" + d.getFullYear();
}

function r1(n: number): number {
  return Math.round(n * 10) / 10;
}

function oldHtml(c: BinCard): string {
  if (!c.old || !c.old.length) return "";
  let rows = "";
  c.old.forEach(function (o) {
    rows += "<tr><td>" + esc(o.fabric) + "</td><td class='n'>" + (o.rolls || "") + "</td><td>" + esc(o.note) + "</td></tr>";
  });
  return "<div class='lh'>Old stock or cancelled orders (not in the stores book, counts are estimates)</div><table class='st'><thead><tr><th>Fabric</th><th>Rolls</th><th>Note</th></tr></thead><tbody>" + rows + "</tbody></table>";
}

function cardHtml(c: BinCard): string {
  const level = LEVELS[c.level] || "Level " + c.level;
  const dims = c.depth ? c.depth + " m deep x 1.5 m wide" : "";
  let rows = "";
  c.lines.forEach(function (l) {
    rows += "<tr><td>" + esc(l.type) + "</td><td class='n'>" + l.rolls + "</td><td class='n'>" + r1(l.metres) + "</td><td>" + esc(fmtDate(l.oldest)) + "</td></tr>";
  });
  if (!c.lines.length) rows = "<tr><td colspan='4' class='empty'>Empty</td></tr>";
  let log = "";
  for (let i = 0; i < 9; i++) log += "<tr><td></td><td></td><td></td><td></td><td></td><td></td></tr>";
  return (
    "<section class='card'>" +
    "<div class='top'><img class='logo' src='" + esc(LOGO_URL) + "' onerror=\"this.style.display='none'\"/><div class='t'>BIN STOCK CARD</div><div class='d'>Printed " + esc(fmtDate(Date.now())) + "</div></div>" +
    "<div class='big'>" + esc(c.name) + "</div>" +
    "<div class='loc'>Row " + esc(c.row) + " | Rack " + c.rack + " | " + esc(level) + " level" + (dims ? " | " + dims : "") + "</div>" +
    "<table class='st'><thead><tr><th>Fabric</th><th>Rolls</th><th>Metres</th><th>Oldest roll received</th></tr></thead><tbody>" + rows +
    "<tr class='tot'><td>Total</td><td class='n'>" + c.rolls + "</td><td class='n'>" + r1(c.metres) + "</td><td></td></tr></tbody></table>" +
    oldHtml(c) + "<div class='lh'>Manual log (use if the system is down, then capture in the app)</div>" +
    "<table class='log'><thead><tr><th>Date</th><th>Roll ID</th><th>In / Out</th><th>Metres</th><th>Balance</th><th>Initials</th></tr></thead><tbody>" + log + "</tbody></table>" +
    "</section>"
  );
}

export function printCards(list: BinCard[]) {
  const w = window.open("", "_blank", "width=1000,height=800");
  if (!w) { alert("Allow pop-ups for this site to print."); return; }
  const css =
    "@page{size:A4 landscape;margin:10mm}*{box-sizing:border-box}body{font-family:Arial,Helvetica,sans-serif;margin:0;color:#000}" +
    ".card{page-break-after:always;padding:2mm}.card:last-child{page-break-after:auto}" +
    ".top{display:flex;align-items:center;justify-content:space-between}.logo{height:34px}.t{font-size:16px;font-weight:bold}.d{font-size:11px;color:#444}" +
    ".big{font-size:64px;font-weight:bold;line-height:1.1;margin:6px 0 0}.loc{font-size:14px;margin-bottom:8px}" +
    "table{width:100%;border-collapse:collapse}th,td{border:1px solid #000;padding:4px 6px;font-size:13px;text-align:left}th{background:#eee}" +
    ".n{text-align:right}.empty{text-align:center;color:#666}.tot td{font-weight:bold;background:#f6f6f6}" +
    ".lh{font-size:12px;font-weight:bold;margin:10px 0 3px}.log td{height:22px}";
  w.document.write("<!doctype html><html><head><meta charset='utf-8'><title>Bin cards</title><style>" + css + "</style></head><body>" + list.map(cardHtml).join("") + "</body></html>");
  w.document.close();
  w.focus();
  setTimeout(function () { w.print(); }, 400);
}

/** One card for each bin, from the bins and rolls the API gives. Used by this page and by the fabric store tablet. */
export function buildBinCards(bins: any[], rolls: any[]): BinCard[] {
  return bins.map((b: any) => {
    const mine = rolls.filter((r: any) => String(r.storageLoc || "").toLowerCase() === String(b.name).toLowerCase() && r.remain > 0);
    const map: Record<string, Line> = {};
    mine.forEach((r: any) => {
      const k = String(r.type || "Unknown");
      if (!map[k]) map[k] = { type: k, rolls: 0, metres: 0, oldest: 0 };
      map[k].rolls += 1;
      map[k].metres += Number(r.remain) || 0;
      const t = parseDate(r.date);
      if (t && (!map[k].oldest || t < map[k].oldest)) map[k].oldest = t;
    });
    const lines = Object.keys(map).map((k) => map[k]).sort((a, b2) => b2.metres - a.metres);
    return {
      old: Array.isArray(b.oldStock) ? b.oldStock : [],
      name: b.name, row: b.row, rack: b.rack, level: b.level, depth: b.depth || null, capacity: b.capacity,
      rolls: mine.length, metres: mine.reduce((a: number, r: any) => a + (Number(r.remain) || 0), 0), lines,
    };
  });
}

export default function BinCards() {
  const { data } = useQuery<{ bins: any[]; rolls: any[] }>({
    queryKey: ["bin-cards"],
    queryFn: async () => {
      const b = await (await fetch("/api/bins")).json();
      const r = await (await fetch("/api/rolls")).json();
      return { bins: b.bins || [], rolls: Array.isArray(r) ? r : (r.rolls || []) };
    },
    refetchInterval: 20000,
  });
  const [onlyStock, setOnlyStock] = useState(true);
  const [rowSel, setRowSel] = useState("ALL");
  const qc = useQueryClient();
  const [editBin, setEditBin] = useState<string | null>(null);
  const [draft, setDraft] = useState<OldLine[]>([]);
  const [saving, setSaving] = useState(false);

  function startEdit(c: BinCard) {
    setEditBin(c.name);
    setDraft(c.old.map((o) => ({ ...o })));
  }

  async function saveEdit() {
    if (!editBin) return;
    setSaving(true);
    const all: Record<string, OldLine[]> = {};
    bins.forEach((b: any) => { if (Array.isArray(b.oldStock) && b.oldStock.length) all[b.name] = b.oldStock; });
    const clean = draft.filter((d) => d.fabric.trim());
    if (clean.length) all[editBin] = clean; else delete all[editBin];
    try {
      await fetch("/api/bins/old-stock", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(all) });
      await qc.invalidateQueries();
      setEditBin(null);
    } catch (e) { /* keep the editor open */ }
    setSaving(false);
  }

  const bins = data ? data.bins : [];
  const rolls = data ? data.rolls : [];
  const cards: BinCard[] = buildBinCards(bins, rolls);
  const shown = cards.filter((c) => (!onlyStock || c.rolls > 0 || c.old.length > 0) && (rowSel === "ALL" || c.row === rowSel));
  const rowsAvail = Array.from(new Set(bins.map((b: any) => b.row)));

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Bin cards</h1>
        <p className="text-sm text-muted-foreground">One printable card for each bin, with what is in it and a manual log for when the system is down. Slide it into the sleeve on the bin.</p>
      </div>
      <Card>
        <CardHeader><CardTitle className="text-sm font-medium text-muted-foreground">Print</CardTitle></CardHeader>
        <CardContent className="flex flex-wrap items-center gap-3">
          <select className="h-9 rounded-md border border-input bg-background px-2 text-sm" value={rowSel} onChange={(e) => setRowSel(e.target.value)}>
            <option value="ALL">All rows</option>
            {rowsAvail.map((r: any) => (<option key={r} value={r}>Row {r}</option>))}
          </select>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={onlyStock} onChange={(e) => setOnlyStock(e.target.checked)} /> Only bins with stock</label>
          <button type="button" disabled={!shown.length} onClick={() => printCards(shown)} className="h-9 rounded-md bg-primary text-primary-foreground px-4 text-sm font-medium flex items-center gap-2 disabled:opacity-50"><Printer className="h-4 w-4" /> Print {shown.length} card{shown.length === 1 ? "" : "s"}</button>
        </CardContent>
      </Card>
      <Card>
        <CardContent className="pt-6">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs  text-muted-foreground"><th className="py-1 pr-2">Bin</th><th className="py-1 pr-2">Contents (stores book)</th><th className="py-1 pr-2">Old stock or cancelled orders</th><th className="py-1 pr-2 text-right">Rolls</th><th className="py-1 pr-2 text-right">Metres</th><th className="py-1"></th></tr></thead>
              <tbody>
                {shown.map((c) => (
                  <tr key={c.name} className="border-t">
                    <td className="py-1 pr-2 font-mono font-semibold">{c.name}</td>
                    <td className="py-1 pr-2">{c.lines.length ? c.lines.map((l) => l.type + " (" + l.rolls + ")").join(", ") : <span className="text-muted-foreground">Empty</span>}</td>
                    <td className="py-1 pr-2 text-muted-foreground">{c.old.length ? c.old.map((o) => o.fabric + (o.rolls ? " (~" + o.rolls + ")" : "")).join(", ") : "None recorded"}</td>
                    <td className="py-1 pr-2 text-right font-mono">{c.rolls}</td>
                    <td className="py-1 pr-2 text-right font-mono">{r1(c.metres)}</td>
                    <td className="py-1 text-right whitespace-nowrap"><button type="button" onClick={() => startEdit(c)} className="h-8 rounded-md border px-3 text-xs hover:bg-muted mr-1">Old stock</button><button type="button" onClick={() => printCards([c])} className="h-8 rounded-md border px-3 text-xs hover:bg-muted">Print card</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
      {editBin ? (
        <Card>
          <CardHeader><CardTitle className="text-sm font-medium text-muted-foreground">Old stock in {editBin}</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            <p className="text-xs text-muted-foreground">Fabric that is physically in this bin but not in the stores book, such as old stock or cancelled orders. It does not count in stock totals and is never allocated to a job.</p>
            {draft.map((d, i) => (
              <div key={i} className="grid grid-cols-12 gap-2">
                <input className="col-span-5 h-9 rounded-md border border-input bg-background px-2 text-sm" placeholder="Fabric" value={d.fabric} onChange={(e) => setDraft(draft.map((x, k) => (k === i ? { ...x, fabric: e.target.value } : x)))} />
                <input className="col-span-2 h-9 rounded-md border border-input bg-background px-2 text-sm text-right" placeholder="Rolls" inputMode="numeric" value={d.rolls ? String(d.rolls) : ""} onChange={(e) => setDraft(draft.map((x, k) => (k === i ? { ...x, rolls: parseInt(e.target.value, 10) || 0 } : x)))} />
                <input className="col-span-4 h-9 rounded-md border border-input bg-background px-2 text-sm" placeholder="Note" value={d.note} onChange={(e) => setDraft(draft.map((x, k) => (k === i ? { ...x, note: e.target.value } : x)))} />
                <button type="button" className="col-span-1 text-muted-foreground hover:text-destructive" onClick={() => setDraft(draft.filter((_, k) => k !== i))}>Remove</button>
              </div>
            ))}
            <div className="flex gap-2">
              <button type="button" className="h-9 rounded-md border px-3 text-sm hover:bg-muted" onClick={() => setDraft(draft.concat([{ fabric: "", rolls: 0, note: "" }]))}>Add a line</button>
              <button type="button" disabled={saving} className="h-9 rounded-md bg-primary text-primary-foreground px-4 text-sm font-medium disabled:opacity-50" onClick={saveEdit}>Save</button>
              <button type="button" className="h-9 rounded-md border px-3 text-sm hover:bg-muted" onClick={() => setEditBin(null)}>Cancel</button>
            </div>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
