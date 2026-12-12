import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { api } from "../lib/api";
import type { Config } from "../lib/calc";

// Bundles: a cut order split into numbered bundles by size, with tickets to print. See the run page for scanning and the recon.

type Run = { id: number; code: string; style: string; cutSheet: string; customer: string; colour: string; orderNo: string; bundleSize: number; lineId: string; bundles: number; units: number; onLine: number; offLine: number; perfects: number; rejects: number; createdAt: string };
type SizeRow = { size: string; qty: string };
type OrderLite = { id: string; orderNo: string; client: string; styleName: string; colour: string; orderedQuantity: number; cutQuantity: number; status: string };

const inp = "h-9 w-full rounded border border-gray-300 bg-white px-2 text-sm";
const BRAND = "#006600";
const dmy = (iso: string) => (iso ? iso.slice(8, 10) + "/" + iso.slice(5, 7) + "/" + iso.slice(0, 4) : "");

export default function Bundles() {
  const [, setLocation] = useLocation();
  const [runs, setRuns] = useState<Run[] | null>(null);
  const [err, setErr] = useState("");
  const [open, setOpen] = useState(false);
  const [style, setStyle] = useState("");
  const [cutSheet, setCutSheet] = useState("");
  const [customer, setCustomer] = useState("");
  const [colour, setColour] = useState("");
  const [orderNo, setOrderNo] = useState("");
  const [bundleSize, setBundleSize] = useState("10");
  const [sizes, setSizes] = useState<SizeRow[]>([{ size: "", qty: "" }, { size: "", qty: "" }, { size: "", qty: "" }]);
  const [busy, setBusy] = useState(false);
  const [lineId, setLineId] = useState("");
  const [cfg, setCfg] = useState<Config | null>(null);
  const [orders, setOrders] = useState<OrderLite[]>([]);
  const [orderId, setOrderId] = useState("");

  useEffect(() => {
    api<Config>("/config").then(setCfg).catch(() => undefined);
    fetch("/api/om/orders?scope=recent").then((x) => (x.ok ? x.json() : [])).then((o) => setOrders(Array.isArray(o) ? o : [])).catch(() => undefined);
  }, []);
  const lineName = (id: string) => (cfg && cfg.lines.find((l) => l.id === id)?.name) || "";

  // Picking an order fills what the order already knows. The sizes are not on the order, only the quantity cut, so the first size row is
  // given that quantity to be split and named.
  const pickOrder = (id: string) => {
    setOrderId(id);
    const o = orders.find((x) => x.id === id);
    if (!o) return;
    setStyle(o.styleName || style);
    setOrderNo(o.orderNo || "");
    setCustomer(o.client || "");
    setColour(o.colour || "");
    const qty = o.cutQuantity || o.orderedQuantity || 0;
    if (qty && sizes.every((s) => !s.size.trim() && !s.qty)) setSizes([{ size: "", qty: String(qty) }, ...sizes.slice(1)]);
  };
  const picked = orders.find((x) => x.id === orderId) || null;

  const load = () =>
    api<{ runs: Run[] }>("/bundles")
      .then((d) => setRuns(d.runs))
      .catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []);

  const bs = Math.max(1, Math.floor(Number(bundleSize) || 0));
  const valid = sizes.filter((s) => s.size.trim() && Number(s.qty) > 0);
  const units = valid.reduce((a, s) => a + Math.floor(Number(s.qty)), 0);
  const count = valid.reduce((a, s) => a + Math.ceil(Math.floor(Number(s.qty)) / bs), 0);

  const create = async () => {
    setErr("");
    setBusy(true);
    try {
      const r = await api<{ run: { id: number } }>("/bundles", {
        method: "POST",
        body: JSON.stringify({ style, cutSheet, customer, colour, orderNo, lineId, bundleSize: bs, sizes: valid.map((s) => ({ size: s.size.trim(), qty: Math.floor(Number(s.qty)) })) }),
      });
      setLocation("/bundles/" + r.run.id);
    } catch (e: any) {
      setErr(e.message);
      setBusy(false);
    }
  };

  return (
    <div className="max-w-5xl p-4 md:p-6">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">Bundles</h1>
        <button className="rounded px-3 py-2 text-sm text-white" style={{ background: BRAND }} onClick={() => setOpen((o) => !o)}>{open ? "Close" : "New bundle run"}</button>
      </div>
      <p className="mb-4 text-sm text-gray-600">
        A cut order, split into numbered bundles by size. Print the tickets, scan each bundle on to the line and off it, and the recon works itself out.
      </p>
      {err && <div className="mb-3 rounded border border-red-300 bg-red-50 p-2 text-sm text-red-800">{err}</div>}

      {open && (
        <div className="mb-5 rounded border border-gray-200 bg-white p-4">
          <div className="mb-3 text-sm font-semibold">New bundle run</div>
          <div className="mb-3 grid grid-cols-1 gap-3 md:grid-cols-2">
            <label className="block text-xs text-gray-600">Start from an order (optional)
              <select className={inp} value={orderId} onChange={(e) => pickOrder(e.target.value)}>
                <option value="">Type the details instead</option>
                {orders.filter((o) => o.status !== "Dispatched" && o.status !== "Complete" && o.status !== "Cancelled").map((o) => <option key={o.id} value={o.id}>{o.orderNo} | {o.client} | {o.styleName}</option>)}
              </select>
            </label>
            <label className="block text-xs text-gray-600">Line it will run on (optional)
              <select className={inp} value={lineId} onChange={(e) => setLineId(e.target.value)}>
                <option value="">Not decided yet</option>
                {(cfg ? cfg.lines : []).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
            </label>
          </div>
          {picked && (picked.cutQuantity || picked.orderedQuantity) ? <div className="mb-3 rounded border border-gray-200 bg-gray-50 p-2 text-xs text-gray-600">{picked.orderNo}: {picked.cutQuantity ? picked.cutQuantity.toLocaleString("en-ZA") + " cut" : picked.orderedQuantity.toLocaleString("en-ZA") + " ordered, none cut yet"}. The order does not hold sizes, so the first size row has this quantity: split it into the sizes cut.</div> : null}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
            <label className="block text-xs text-gray-600">Style *<input className={inp} value={style} onChange={(e) => setStyle(e.target.value)} placeholder="e.g. ABC-517" /></label>
            <label className="block text-xs text-gray-600">Cut sheet<input className={inp} value={cutSheet} onChange={(e) => setCutSheet(e.target.value)} /></label>
            <label className="block text-xs text-gray-600">Order (PO)<input className={inp} value={orderNo} onChange={(e) => setOrderNo(e.target.value)} /></label>
            <label className="block text-xs text-gray-600">Customer<input className={inp} value={customer} onChange={(e) => setCustomer(e.target.value)} /></label>
            <label className="block text-xs text-gray-600">Colour<input className={inp} value={colour} onChange={(e) => setColour(e.target.value)} /></label>
            <label className="block text-xs text-gray-600">Units in a bundle<input className={inp} type="number" min={1} max={500} value={bundleSize} onChange={(e) => setBundleSize(e.target.value)} /></label>
          </div>
          <div className="mb-1 mt-4 text-xs font-medium text-gray-600">Sizes and how many were cut, in the order they were cut</div>
          <div className="grid max-w-md grid-cols-[1fr_1fr_24px] gap-2">
            {sizes.map((s, i) => (
              <div key={i} className="contents">
                <input className={inp} placeholder="Size, e.g. 5-6" value={s.size} onChange={(e) => setSizes(sizes.map((x, j) => (j === i ? { ...x, size: e.target.value } : x)))} />
                <input className={inp} type="number" min={1} placeholder="Quantity" value={s.qty} onChange={(e) => setSizes(sizes.map((x, j) => (j === i ? { ...x, qty: e.target.value } : x)))} />
                <button className="text-gray-400 hover:text-red-700" aria-label="Remove size" onClick={() => setSizes(sizes.filter((_, j) => j !== i))}>x</button>
              </div>
            ))}
          </div>
          <button className="mt-2 text-xs underline" style={{ color: BRAND }} onClick={() => setSizes([...sizes, { size: "", qty: "" }])}>+ Add size</button>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button className="rounded px-4 py-2 text-sm text-white disabled:opacity-40" style={{ background: BRAND }} disabled={busy || !style.trim() || valid.length === 0} onClick={create}>
              {busy ? "Creating..." : "Create " + (count ? count + " bundles" : "bundles")}
            </button>
            <span className="text-sm text-gray-600">{units ? units.toLocaleString("en-ZA") + " units in " + count + " bundles of up to " + bs : "Enter the sizes and quantities"}</span>
          </div>
        </div>
      )}

      {!runs ? (
        <div className="text-sm text-gray-500">Loading...</div>
      ) : runs.length === 0 ? (
        <div className="rounded border border-gray-200 bg-white p-4 text-sm text-gray-600">No bundle runs yet. Press New bundle run to make the first.</div>
      ) : (
        <div className="overflow-x-auto rounded border border-gray-200 bg-white">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left text-xs  text-gray-500">
              <tr><th className="px-3 py-2">Run</th><th className="px-3 py-2">Style</th><th className="px-3 py-2">Customer</th><th className="px-3 py-2">Line</th><th className="px-3 py-2">Cut sheet</th><th className="px-3 py-2 text-right">Units</th><th className="px-3 py-2 text-right">On line</th><th className="px-3 py-2 text-right">Off line</th><th className="px-3 py-2 text-right">Rejects</th><th className="px-3 py-2">Made</th></tr>
            </thead>
            <tbody>
              {runs.map((r) => (
                <tr key={r.id} className="border-t border-gray-100 hover:bg-gray-50">
                  <td className="px-3 py-2"><Link href={"/bundles/" + r.id} className="font-medium underline" style={{ color: BRAND }}>{r.code}</Link></td>
                  <td className="px-3 py-2">{r.style}</td>
                  <td className="px-3 py-2">{r.customer || "-"}</td>
                  <td className="px-3 py-2">{lineName(r.lineId) || "-"}</td>
                  <td className="px-3 py-2">{r.cutSheet || "-"}</td>
                  <td className="px-3 py-2 text-right">{r.units.toLocaleString("en-ZA")}</td>
                  <td className="px-3 py-2 text-right">{r.onLine} of {r.bundles}</td>
                  <td className="px-3 py-2 text-right">{r.offLine} of {r.bundles}</td>
                  <td className="px-3 py-2 text-right">{r.rejects}</td>
                  <td className="px-3 py-2 text-gray-500">{dmy(r.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
