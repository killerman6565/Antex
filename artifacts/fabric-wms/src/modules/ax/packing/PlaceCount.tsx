import { useState } from "react";
import { Link } from "wouter";
import { PageHead, Btn, Field, Notice, Table, inputCls, useLoad } from "@/components/erp";
import { useConfirm } from "@/components/confirm";
import { axApi, send, fmtNum, fmtRand, fmtDateTime } from "../shared";
import { printCountSheet } from "../labels";

// The count the agent sends once a month, typed beside what the system thinks is there. Posting sets each product to the
// count and keeps the difference, who posted it and why. The first count is the opening stock.
type Row = { productCode: string; productName: string; qty: number; unit: string; price?: number | null; pieceLenCm?: number | null };
/** The balance as it is counted: pieces for something sold by the piece. */
const onShelf = (r: Row) => (r.pieceLenCm ? Math.round((r.qty * 100) / r.pieceLenCm) : r.qty);
const unitOf = (r: Row) => (r.pieceLenCm ? "pieces" : r.unit);
type Hist = { id: number; day: string; at: string; who: string; reason: string; productCode: string; diff: number; unit: string; pieceLenCm?: number | null };
type Data = { place: { key: string; name: string }; rows: Row[]; history: Hist[] };
const num = (s: string) => Number(s.replace(/\s/g, "").replace(",", "."));

export default function PlaceCount({ place }: { place: string }) {
  const { data, err, reload } = useLoad<Data>(() => axApi("/places/" + encodeURIComponent(place) + "/count"), [place]);
  const { ask, dialog } = useConfirm();
  const [typed, setTyped] = useState<Record<string, string>>({}); const [extra, setExtra] = useState<{ code: string; qty: string }[]>([]);
  const [reason, setReason] = useState(""); const [msg, setMsg] = useState(""); const [done, setDone] = useState(""); const [busy, setBusy] = useState(false);
  const name = data?.place.name || "";
  const counted = (data?.rows || []).filter((r) => (typed[r.productCode] || "").trim() !== "").map((r) => ({ productCode: r.productCode, qty: num(typed[r.productCode]) }));
  const added = extra.filter((x) => x.code.trim() && x.qty.trim()).map((x) => ({ productCode: x.code.trim(), qty: num(x.qty) }));
  const lines = [...counted, ...added];
  const post = async () => {
    setMsg(""); setDone("");
    if (!reason.trim()) { setMsg("Say why, or where the count came from."); return; }
    if (!lines.length) { setMsg("Type at least one count."); return; }
    if (lines.some((l) => !(l.qty >= 0))) { setMsg("Counts are numbers, 0 or more."); return; }
    if (!(await ask({ title: "Post the count?", body: lines.length + (lines.length === 1 ? " product" : " products") + " will be set to what was counted.", confirm: "Post it", cancel: "Not yet" }))) return;
    setBusy(true);
    try {
      const r = await axApi<{ differences: { diff: number }[] }>("/places/" + encodeURIComponent(place) + "/counts", send("POST", { reason: reason.trim(), lines }));
      setDone("Count posted: " + r.differences.length + " products, " + r.differences.filter((d) => d.diff !== 0).length + " different."); setTyped({}); setExtra([]); setReason(""); reload();
    } catch (e: any) { setMsg(e.message || "Could not post the count"); } finally { setBusy(false); }
  };
  const diffCell = (r: Row) => {
    const t = (typed[r.productCode] || "").trim(); if (!t || !(num(t) >= 0)) return "";
    const d = Math.round((num(t) - onShelf(r)) * 100) / 100; const each = r.pieceLenCm ? r.pieceLenCm / 100 : 1; // the price is per metre
    if (!d) return <span className="text-green-700">agrees</span>;
    return <span className="font-semibold text-red-700">{d > 0 ? "+" : ""}{fmtNum(d)} {unitOf(r)}{r.price ? " (" + (d < 0 ? "-" : "+") + fmtRand(Math.abs(d * each * r.price)) + ")" : ""}</span>;
  };
  return (
    <div>
      <PageHead title={name ? "Count " + name : "Stock count"} sub="Type the agent's despatch notes first, because the count is compared with the balance as it is now.">
        <Link href="/stock" className="rounded border border-gray-300 bg-white px-3 py-2 text-sm font-medium hover:bg-gray-50">&larr; Finished stock</Link>
        {data ? <Btn kind="plain" className="min-h-[44px]" onClick={() => { if (!printCountSheet(data.place.name, data.rows)) setMsg("It did not print: a pop-up was blocked."); }}>Print blank count sheet</Btn> : null}
      </PageHead>
      {dialog}
      <Notice>{err || msg}</Notice>
      {done ? <p className="mb-3 rounded-lg border border-green-300 bg-green-50 p-3 text-sm font-semibold text-green-900" role="status">{done}</p> : null}
      {data ? (
        <>
          <Table head={["Product", "Balance here", "Counted", "Difference"]} empty="Nothing recorded here yet. Add the products below: the first count is the opening stock.">
            {data.rows.map((r) => (
              <tr key={r.productCode + r.unit} className="border-t border-gray-100">
                <td className="p-2"><div className="font-medium">{r.productCode}</div><div className="max-w-xs truncate text-xs text-gray-500">{r.productName}</div></td>
                <td className={"p-2 " + (r.qty < 0 ? "font-semibold text-red-700" : "")}>{fmtNum(onShelf(r))} {unitOf(r)}</td>
                <td className="p-2"><input aria-label={"Counted for " + r.productCode} inputMode="decimal" className={inputCls + " !w-28 text-right"} value={typed[r.productCode] || ""} onChange={(e) => setTyped((v) => ({ ...v, [r.productCode]: e.target.value }))} /></td>
                <td className="p-2">{diffCell(r)}</td>
              </tr>
            ))}
          </Table>
          <div className="mt-3 space-y-2">
            {extra.map((x, i) => (
              <div key={i} className="flex flex-wrap items-center gap-2">
                <input aria-label={"Other product " + (i + 1)} className={inputCls + " !w-full sm:!w-72"} placeholder="Product code" value={x.code} onChange={(e) => setExtra((v) => v.map((y, k) => (k === i ? { ...y, code: e.target.value } : y)))} />
                <input aria-label={"Count of other product " + (i + 1)} inputMode="decimal" className={inputCls + " !w-28 text-right"} placeholder="Counted" value={x.qty} onChange={(e) => setExtra((v) => v.map((y, k) => (k === i ? { ...y, qty: e.target.value } : y)))} />
              </div>
            ))}
            <Btn kind="plain" type="button" onClick={() => setExtra((v) => [...v, { code: "", qty: "" }])}>Add a product that is not listed</Btn>
          </div>
          <div className="mt-3 flex max-w-2xl flex-wrap items-end gap-2">
            <div className="min-w-[14rem] flex-1"><Field label="Why, or where the count came from?"><input className={inputCls} value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder="Agent's month-end count" /></Field></div>
            <Btn type="button" className="min-h-[44px]" disabled={busy || !lines.length} onClick={post}>{busy ? "Posting..." : "Post the count"}</Btn>
          </div>
          {data.history.length ? (
            <div className="mt-5">
              <h2 className="mb-2 text-lg font-display font-semibold">Counts already posted</h2>
              <Table head={["When", "Product", "Difference", "Who", "Why"]} empty="">
                {data.history.map((h) => <tr key={h.id} className="border-t border-gray-100"><td className="p-2">{fmtDateTime(h.at)}</td><td className="p-2">{h.productCode}</td><td className="p-2">{h.diff > 0 ? "+" : ""}{h.pieceLenCm ? fmtNum(Math.round((h.diff * 100) / h.pieceLenCm)) + " pieces" : fmtNum(h.diff) + " " + h.unit}</td><td className="p-2">{h.who}</td><td className="p-2">{h.reason}</td></tr>)}
              </Table>
            </div>
          ) : null}
        </>
      ) : !err ? <p className="text-sm text-gray-500" role="status">Loading...</p> : null}
    </div>
  );
}
