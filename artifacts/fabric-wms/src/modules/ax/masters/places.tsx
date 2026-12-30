import { useState } from "react";
import { Btn, Field, Notice, Table, inputCls, useLoad } from "@/components/erp";
import { axApi, send, fmtM } from "../shared";

// Settings, Stock places. Durban is kept by scanning every box. A place run by someone else is kept by quantity: goods sent
// there add to its balance, its own despatch notes and counts take from it.
export type Place = { key: string; name: string; mode: "scan" | "quantity"; active: boolean };
export type PlacesData = { places: Place[]; stock: { warehouse: string; productCode: string; qty: number; unit: string; pieceLenCm?: number | null }[] };

export default function Places() {
  const { data, err, reload } = useLoad<PlacesData>(() => axApi("/places"), []);
  const [name, setName] = useState(""); const [msg, setMsg] = useState(""); const [busy, setBusy] = useState(false);
  const [renaming, setRenaming] = useState<{ key: string; name: string } | null>(null);
  const act = async (fn: () => Promise<unknown>, after?: () => void) => {
    setMsg(""); setBusy(true);
    try { await fn(); after?.(); reload(); } catch (e: any) { setMsg(e.message || "Did not work"); } finally { setBusy(false); }
  };
  const held = (key: string) => (data?.stock || []).filter((s) => s.warehouse === key);
  return (
    <div>
      <p className="mb-3 max-w-2xl text-sm text-gray-600">Where finished goods are kept. Durban is scanned box by box. Another place, such as the agent in Cape Town, only keeps a quantity for each product.</p>
      <Notice>{err || msg}</Notice>
      {!data && !err ? <p className="text-sm text-gray-500" role="status">Loading...</p> : null}
      {data ? (
        <Table head={["Place", "How it is kept", "Holding", "Status", ""]} empty="No places.">
          {data.places.map((p) => {
            const lines = held(p.key);
            return (
              <tr key={p.key} className={"border-t border-gray-100 " + (p.active ? "" : "text-muted-foreground")}>
                <td className="p-2 font-medium">{renaming?.key === p.key
                  ? <span className="flex flex-wrap items-center gap-2"><input aria-label={"New name for " + p.name} className={inputCls + " !w-48"} value={renaming.name} maxLength={40} onChange={(e) => setRenaming({ key: p.key, name: e.target.value })} /><Btn type="button" disabled={busy || !renaming.name.trim()} onClick={() => act(() => axApi("/places/" + p.key, send("PUT", { name: renaming.name.trim() })), () => setRenaming(null))}>Save</Btn><Btn kind="plain" type="button" onClick={() => setRenaming(null)}>Leave it</Btn></span>
                  : p.name}</td>
                <td className="p-2">{p.mode === "scan" ? "Every box, by scan" : "By quantity"}</td>
                <td className="p-2">{p.mode === "scan" ? "See Stock" : lines.length ? lines.length + (lines.length === 1 ? " product, " : " products, ") + fmtM(lines.filter((l) => l.unit === "m").reduce((s, l) => s + l.qty, 0)) : "Nothing"}</td>
                <td className="p-2">{p.active ? "On" : "Off"}</td>
                <td className="p-2"><div className="flex flex-wrap gap-2">
                  <Btn kind="plain" type="button" onClick={() => setRenaming({ key: p.key, name: p.name })} aria-label={"Rename " + p.name}>Rename</Btn>
                  {p.mode === "quantity" ? <Btn kind="plain" type="button" disabled={busy} onClick={() => act(() => axApi("/places/" + p.key, send("PUT", { active: !p.active })))} aria-label={(p.active ? "Switch off " : "Switch on ") + p.name}>{p.active ? "Switch off" : "Switch on"}</Btn> : null}
                </div></td>
              </tr>
            );
          })}
        </Table>
      ) : null}
      <form className="mt-4 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (name.trim()) void act(() => axApi("/places", send("POST", { name: name.trim() })), () => setName("")); }}>
        <Field label="Add a place kept by quantity"><input className={inputCls + " !w-64"} value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="e.g. Johannesburg agent" /></Field>
        <Btn type="submit" disabled={busy || !name.trim()}>Add</Btn>
      </form>
    </div>
  );
}
