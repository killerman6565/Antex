import { useState } from "react";
import { Link } from "wouter";
import { Btn, Card, Notice, inputCls, useLoad } from "@/components/erp";
import { axApi, fmtM, send } from "../shared";
import { PasteModal } from "./paste";

// How much the app knows about what it is making now. Each gap lists its busiest products, with the box to type the figure in right there.
type Item = { code: string; name: string; dept: string; unit?: string; busyM: number; packaging: string; packs?: { gpm: number; packs: number; agree: boolean } | null };
type Fact = { key: string; label: string; help: string; have: number; of: number; missing: Item[] };
type Ready = { pct: number | null; products: number; facts: Fact[]; materials: { code: string; name: string; products: number }[]; kinds: { key: string; name: string; tareG: number; products: number }[] };
const number = (s: string) => Number(s.replace(/\s/g, "").replace(",", "."));
const enc = encodeURIComponent;

/** One line: what it is, a box, Save. `extra` is a one-tap answer beside it. */
function Row({ title, sub, unit, onSave, extra }: { title: string; sub: string; unit?: string; onSave?: (n: number) => Promise<unknown>; extra?: React.ReactNode }) {
  const [v, setV] = useState(""); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); const n = number(v); if (!(n > 0)) { setErr("Type a number above 0."); return; }
    setBusy(true); setErr(""); try { await onSave!(n); setV(""); } catch (x: any) { setErr(x.message || "Could not save"); } finally { setBusy(false); }
  };
  return (
    <li className="flex flex-wrap items-center gap-2 border-t border-gray-100 py-2 first:border-t-0">
      <div className="min-w-0 flex-1 basis-48"><div className="truncate text-sm font-medium">{title}</div><div className="truncate text-xs text-gray-500">{sub}</div>{err ? <div className="text-xs text-red-700" role="alert">{err}</div> : null}</div>
      {extra}
      {onSave ? <form className="flex items-center gap-1" onSubmit={save}>
        <input aria-label={(unit || "Value") + " for " + title} className={inputCls + " min-h-[40px] !w-24"} inputMode="decimal" value={v} onChange={(e) => setV(e.target.value)} placeholder={unit} />
        <Btn type="submit" kind="plain" className="min-h-[40px]" disabled={busy || !v.trim()}>Save</Btn>
      </form> : null}
    </li>
  );
}

function CopyRecipe({ code, onDone }: { code: string; onDone: () => void }) {
  const [from, setFrom] = useState(""); const [err, setErr] = useState("");
  const copy = async (e: React.FormEvent) => {
    e.preventDefault(); setErr("");
    try {
      const r = await axApi<{ lines: { code: string; kgPer100m: number }[] }>("/materials/recipes/" + enc(from.trim()));
      if (!r.lines.length) { setErr("That product has no recipe."); return; }
      await axApi("/materials/recipes/" + enc(code), send("PUT", { lines: r.lines.map((l) => ({ code: l.code, kgPer100m: l.kgPer100m })) })); onDone();
    } catch (x: any) { setErr(x.message || "Could not copy"); }
  };
  return (
    <form className="flex flex-wrap items-center gap-1" onSubmit={copy}>
      <input aria-label={"Copy the recipe for " + code + " from product code"} className={inputCls + " min-h-[40px] !w-36"} value={from} onChange={(e) => setFrom(e.target.value)} placeholder="Like product code" />
      <Btn type="submit" kind="plain" className="min-h-[40px]" disabled={!from.trim()}>Copy</Btn>
      <Link href={"/materials?tab=recipes&product=" + enc(code)} className="px-1 text-sm text-primary underline">Type it in</Link>
      {err ? <span className="text-xs text-red-700" role="alert">{err}</span> : null}
    </form>
  );
}

export default function ReadyTab() {
  const [stamp, setStamp] = useState(0); const [open, setOpen] = useState(""); const [paste, setPaste] = useState(false);
  const { data, err } = useLoad<Ready>(() => axApi("/ready"), [stamp]);
  if (!data) return err ? <Notice>{err}</Notice> : <p className="text-sm text-gray-500" role="status">Loading...</p>;
  const done = () => setStamp((s) => s + 1);
  const put = (path: string, body: unknown) => axApi(path, send("PUT", body)).then(done);
  const product = (code: string, body: unknown) => put("/products/" + enc(code), body);
  const sub = (i: Item) => i.code + " · " + (i.busyM ? fmtM(i.busyM) + " on order or made lately" : "on order");
  const list = (f: Fact) => {
    if (f.key === "yarnPrice" && data.materials.length) return data.materials.map((m) => <Row key={m.code} title={m.name || m.code} sub={m.code + " · used by " + m.products + " of these products"} unit="R a kg" onSave={(n) => put("/costing/prices/" + enc(m.code), { pricePerKg: n })} />);
    if (f.key === "yarnPrice") return f.missing.map((i) => <Row key={i.code} title={i.name || i.code} sub={sub(i) + " · needs a recipe first"} />);
    const rows = f.missing.map((i) => {
      if (f.key === "weight") return <Row key={i.code} title={i.name || i.code} sub={sub(i) + (i.packs ? " · " + i.packs.packs + " weighed pack" + (i.packs.packs === 1 ? "" : "s") + " say " + i.packs.gpm + " g" : "")} unit="g a metre" onSave={(n) => product(i.code, { pieceWeightGpm: n })}
        extra={i.packs ? <Btn type="button" className="min-h-[40px]" onClick={() => product(i.code, { pieceWeightGpm: i.packs!.gpm })}>{"Accept " + i.packs.gpm + (i.packs.agree ? "" : " (packs differ)")}</Btn> : null} />;
      if (f.key === "speed") return <Row key={i.code} title={i.name || i.code} sub={sub(i)} unit="m a minute" onSave={(n) => product(i.code, { runRateMpm: n })} />;
      if (f.key === "tapes") return <Row key={i.code} title={i.name || i.code} sub={sub(i)} unit="tapes" onSave={(n) => product(i.code, { tapesAcross: n })} extra={<Btn type="button" kind="plain" className="min-h-[40px]" onClick={() => product(i.code, { tapesChecked: true })}>1 is right</Btn>} />;
      if (f.key === "sellPrice") return <Row key={i.code} title={i.name || i.code} sub={sub(i)} unit={i.unit === "each" ? "R a piece" : "R a metre"} onSave={(n) => product(i.code, { pricePerM: n })} />;
      if (f.key === "recipe") return <Row key={i.code} title={i.name || i.code} sub={sub(i)} extra={<CopyRecipe code={i.code} onDone={done} />} />;
      return <Row key={i.code} title={i.name || i.code} sub={sub(i) + (i.packaging ? " · weigh an empty one, above" : " · no packaging chosen")} extra={<Link href={"/masters/products?q=" + enc(i.code)} className="text-sm text-primary underline">Open the product</Link>} />;
    });
    if (f.key === "packaging") return [...data.kinds.map((k) => <Row key={"k" + k.key} title={"An empty " + k.name} sub={k.products + " of these products · we assume " + k.tareG + " g (est.)"} unit="grams" onSave={(n) => put("/packaging/" + enc(k.key), { tareG: n, est: false })} />), ...rows.filter((_r, n) => !f.missing[n].packaging)];
    return rows;
  };
  return (
    <div className="max-w-3xl">
      <Card className="mb-3 p-4">
        {data.pct === null ? <p className="text-sm">Nothing is on order or has been made in the last 90 days, so there is nothing to check yet.</p> : (<>
          <p className="text-2xl font-semibold">The app knows {data.pct}% of what it needs</p>
          <div className="mt-2 h-2 overflow-hidden rounded bg-gray-100" role="img" aria-label={data.pct + " percent"}><div className="h-full bg-primary" style={{ width: data.pct + "%" }} /></div>
          <p className="mt-2 text-sm text-gray-600">It counts only the {data.products} product{data.products === 1 ? "" : "s"} on open orders or made in the last 90 days, busiest first.</p>
        </>)}
        <Btn type="button" className="mt-3 min-h-[44px]" onClick={() => setPaste(true)}>Paste from Excel</Btn>
      </Card>
      {paste && <PasteModal onClose={() => setPaste(false)} onDone={done} />}
      {data.facts.filter((f) => f.of > 0).map((f) => { const left = f.of - f.have; return (
        <Card key={f.key} className="mb-2">
          <button type="button" className="flex min-h-[48px] w-full items-center justify-between gap-3 px-3 py-2 text-left" aria-expanded={open === f.key} disabled={!left} onClick={() => setOpen(open === f.key ? "" : f.key)}>
            <span className="min-w-0"><span className="block text-sm font-semibold">{f.label}</span><span className="block text-xs text-gray-500">{f.help}</span></span>
            <span className={"shrink-0 text-sm font-medium " + (left ? "text-amber-800" : "text-green-800")}>{left ? left + " to go" : "All known"}</span>
          </button>
          {open === f.key && left ? <><ul className="border-t border-gray-100 px-3 pb-2">{list(f)}</ul>{left > f.missing.length && f.key !== "yarnPrice" && f.key !== "packaging" ? <p className="px-3 pb-2 text-xs text-gray-500">The {f.missing.length} busiest are shown. More appear as these are filled in.</p> : null}</> : null}
        </Card>); })}
    </div>
  );
}
