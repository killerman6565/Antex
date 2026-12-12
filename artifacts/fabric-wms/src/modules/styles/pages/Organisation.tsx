import { useState } from "react";
import { plmApi, send } from "@/lib/erpApi";
import { PageHead, Btn, Card, Notice, Field, inputCls, useLoad } from "@/components/erp";

const LISTS: { key: string; label: string; one: string; dates?: boolean }[] = [
  { key: "seasons", label: "Seasons", one: "season", dates: true },
  { key: "divisions", label: "Divisions", one: "division" },
  { key: "departments", label: "Departments", one: "department" },
  { key: "categories", label: "Categories", one: "category" },
];

function ListCard({ def, rows, onChanged, onError }: { def: (typeof LISTS)[number]; rows: any[]; onChanged: () => void; onError: (m: string) => void }) {
  const [name, setName] = useState("");
  const [starts, setStarts] = useState("");
  const [ends, setEnds] = useState("");
  const add = async () => {
    try { await plmApi("/organisation/" + def.key, send("POST", { name, starts, ends })); setName(""); setStarts(""); setEnds(""); onChanged(); }
    catch (e: any) { onError(e.message); }
  };
  const toggle = async (r: any) => {
    try { await plmApi("/organisation/" + def.key + "/" + r.id, send("PUT", { active: !r.active })); onChanged(); }
    catch (e: any) { onError(e.message); }
  };
  return (
    <Card title={def.label}>
      <ul className="mb-3 divide-y divide-gray-100 text-sm">
        {rows.map((r) => (
          <li key={r.id} className="flex items-center justify-between py-1.5">
            <span className={r.active ? "" : "text-gray-400 line-through"}>
              <span className="mr-2 rounded bg-gray-100 px-1.5 py-0.5 text-xs text-gray-600">{r.code}</span>{r.name}
              {def.dates && r.starts && <span className="ml-2 text-xs text-gray-500">{String(r.starts).slice(0, 10)} to {String(r.ends || "").slice(0, 10)}</span>}
            </span>
            <button className="text-xs text-gray-500 hover:text-gray-900" onClick={() => toggle(r)}>{r.active ? "Switch off" : "Switch on"}</button>
          </li>
        ))}
        {rows.length === 0 && <li className="py-1.5 text-gray-500">None yet.</li>}
      </ul>
      <div className="flex flex-wrap items-end gap-2">
        <Field label={"New " + def.one} className="min-w-[10rem] flex-1"><input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} /></Field>
        {def.dates && <Field label="Starts"><input className={inputCls} type="date" value={starts} onChange={(e) => setStarts(e.target.value)} /></Field>}
        {def.dates && <Field label="Ends"><input className={inputCls} type="date" value={ends} onChange={(e) => setEnds(e.target.value)} /></Field>}
        <Btn onClick={add} disabled={!name.trim()}>Add</Btn>
      </div>
    </Card>
  );
}

export default function Organisation() {
  const org = useLoad(() => plmApi("/organisation"));
  const [msg, setMsg] = useState("");
  const [scaleName, setScaleName] = useState("");
  const [scaleSizes, setScaleSizes] = useState("");

  const addScale = async () => {
    setMsg("");
    try { await plmApi("/size-scales", send("POST", { name: scaleName, sizes: scaleSizes })); setScaleName(""); setScaleSizes(""); org.reload(); }
    catch (e: any) { setMsg(e.message); }
  };

  return (
    <div className="p-4 md:p-6">
      <PageHead title="Seasons, sizes and lists" sub="The lists every style and job is filed under. Switch an entry off instead of deleting it, so old records keep their wording." />
      <Notice>{org.err || msg}</Notice>
      {org.data === null && !org.err && <div className="text-sm text-gray-500">Loading</div>}
      {org.data && (
        <div className="grid gap-4 lg:grid-cols-2">
          {LISTS.map((d) => <ListCard key={d.key} def={d} rows={org.data[d.key] || []} onChanged={org.reload} onError={setMsg} />)}
          <Card title="Size scales" className="lg:col-span-2">
            <ul className="mb-3 divide-y divide-gray-100 text-sm">
              {(org.data.sizeScales || []).map((s: any) => (
                <li key={s.id} className="py-1.5"><span className="font-medium">{s.name}</span><span className="ml-3 text-gray-600">{s.sizes.join("  ")}</span></li>
              ))}
              {(org.data.sizeScales || []).length === 0 && <li className="py-1.5 text-gray-500">None yet.</li>}
            </ul>
            <div className="flex flex-wrap items-end gap-2">
              <Field label="Name" className="min-w-[10rem]"><input className={inputCls} value={scaleName} onChange={(e) => setScaleName(e.target.value)} /></Field>
              <Field label="Sizes, separated by commas" className="min-w-[14rem] flex-1"><input className={inputCls} placeholder="S, M, L, XL" value={scaleSizes} onChange={(e) => setScaleSizes(e.target.value)} /></Field>
              <Btn onClick={addScale} disabled={!scaleName.trim() || !scaleSizes.trim()}>Add size scale</Btn>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
