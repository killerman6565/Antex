import { poText } from "@workspace/production-calc/antex";
import { AntexLogo } from "../brand/logo";
import { useEffect, useState } from "react";

// The customer's own page: open orders for one customer, read only. Reached by a private link; it shows nothing else.
type Line = { product: string; description: string; orderedM: number; packedM: number; dispatchedM: number; notSentM?: number };
type Ord = { no: string; po: string; due: string | null; stage: string; predictedDelivery: string | null; late: boolean; orderedM: number; packedM: number; dispatchedM: number; lines: Line[]; notSentM?: number };
const WORD: Record<string, string> = { waiting: "Order received", planned: "Planned", running: "Being made", made: "Made, being packed", packed: "Packed, ready to go", dispatched: "Sent" };
const m = (n: number) => n.toLocaleString("en-ZA", { maximumFractionDigits: 0 }) + " m";
const d = (s: string | null) => (s ? new Date(s + "T12:00:00").toLocaleDateString("en-ZA", { weekday: "short", day: "numeric", month: "short", year: "numeric" }) : "No date yet");

export default function PublicStatus({ token }: { token: string }) {
  const [data, setData] = useState<{ customer: string; asAt: string; orders: Ord[] } | null>(null); const [err, setErr] = useState("");
  useEffect(() => { // the link is the key: keep it out of search engines and out of the Referer header
    const tags = [["robots", "noindex, nofollow"], ["referrer", "no-referrer"]].map(([n, c]) => Object.assign(document.createElement("meta"), { name: n, content: c })); document.head.append(...tags); return () => tags.forEach((t) => t.remove());
  }, []);
  useEffect(() => {
    fetch("/api/ax/public/status/" + encodeURIComponent(token)).then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error || "This link is not valid."); setData(j); }).catch((e) => setErr(e.message));
  }, [token]);
  return (
    <main className="mx-auto max-w-3xl p-4">
      <h1 className="sr-only">Antex</h1><AntexLogo height={34} colour="#006600" />
      {err ? <p role="alert" className="mt-4 rounded border border-red-300 bg-red-50 p-3 text-red-800">{err}</p> : !data ? <p className="mt-4 text-gray-600">Loading...</p> : (
        <>
          <p className="mt-1 text-lg">Your open orders, {data.customer}</p>
          <p className="text-xs text-gray-500">As at {new Date(data.asAt).toLocaleString("en-ZA", { timeZone: "Africa/Johannesburg" })}. Dates are estimates until an order is packed.</p>
          {data.orders.length === 0 ? <p className="mt-4 rounded-xl border border-gray-200 bg-white shadow-sm p-4">You have no open orders with us right now.</p> : null}
          <ul className="mt-3 space-y-3">
            {data.orders.map((o) => (
              <li key={o.no} className={"rounded-lg border bg-white p-3 " + (o.late ? "border-red-400" : "border-gray-200")}>
                <div className="flex flex-wrap items-baseline justify-between gap-2"><b className="text-base">{o.no}{o.po ? " (your " + poText(o.po) + ")" : ""}</b><span className={"rounded px-2 py-0.5 text-sm font-medium " + (o.late ? "bg-red-100 text-red-800" : "bg-green-100 text-green-800")}>{o.late ? "Late" : "On track"}</span></div>
                <div className="text-sm">{o.stage === "dispatched" && o.notSentM ? "Closed" : WORD[o.stage] || o.stage}. Due {d(o.due)}{o.predictedDelivery ? ". Expected " + d(o.predictedDelivery) : ""}.</div>
                <div className="mt-1 text-sm text-gray-700">Ordered {m(o.orderedM)}, packed {m(o.packedM)}, sent {m(o.dispatchedM)}.{o.notSentM ? <b> {m(o.notSentM)} will not be sent.</b> : null}</div>
                <ul className="mt-2 border-t border-gray-100 pt-2 text-sm">{o.lines.map((l, i) => <li key={i} className="flex justify-between gap-2"><span>{l.product} <span className="text-gray-500">{l.description}</span></span><span className="whitespace-nowrap">{m(l.packedM)} of {m(l.orderedM)} packed{l.notSentM ? ", " + m(l.notSentM) + " will not be sent" : ""}</span></li>)}</ul>
              </li>
            ))}
          </ul>
        </>
      )}
    </main>
  );
}
