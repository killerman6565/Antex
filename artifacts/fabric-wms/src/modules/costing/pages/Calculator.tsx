import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { api } from "../lib/api";
import { BLOCKS, DEFAULT_SETTINGS, calc, fmtR, inp, minuteRate, newProposal, uid, type CostSettings, type Proposal, type ProposalPhoto, type Row } from "../lib/calc";
import { ProposalPrint } from "../components/ProposalPrint";
import { ActualHint } from "../components/ActualHint";
import { uploadPhoto } from "@/lib/uploadPhoto";

const red = "#006600";
const STATUSES = ["Draft", "Costed", "Sent", "Approved", "Rejected"];
const TERMS = ["7 days", "14 days", "30 days", "60 days", "COD"];
const VALID = ["7", "14", "30", "60", "90"];

function Section(props: { title: string; total: number; on: boolean; onToggle: () => void; children: any }) {
  return (
    <div className="mb-3 rounded border border-gray-200 bg-white">
      <div className="flex items-center justify-between border-b border-gray-100 px-3 py-2">
        <label className="flex items-center gap-2 text-sm font-semibold">
          <input type="checkbox" checked={props.on} onChange={props.onToggle} />
          {props.title}
        </label>
        <span className="text-sm text-gray-600">{props.on ? fmtR(props.total) : "Excluded"}</span>
      </div>
      {props.on && <div className="p-3">{props.children}</div>}
    </div>
  );
}

function Lbl(props: { label: string; children: any }) {
  return (
    <label className="block text-xs text-gray-600">
      {props.label}
      {props.children}
    </label>
  );
}

const MAX_PHOTOS = 4;

function PhotosBlock(props: { photos: ProposalPhoto[]; onChange: (p: ProposalPhoto[]) => void }) {
  const { photos, onChange } = props;
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const cover = photos.some((x) => x.cover) ? photos.findIndex((x) => x.cover) : 0;
  const add = async (files: FileList | null) => {
    if (!files) return;
    setBusy(true);
    setErr("");
    let next = photos.slice();
    try {
      for (const f of Array.from(files)) {
        if (next.length >= MAX_PHOTOS) break;
        const objectPath = await uploadPhoto(f, 1600);
        next = [...next, { objectPath, caption: "", cover: next.length === 0 }];
        onChange(next);
      }
    } catch (e: any) {
      setErr(e.message || "The photo did not upload");
    }
    setBusy(false);
  };
  const remove = (i: number) => {
    const rest = photos.filter((_, j) => j !== i);
    if (rest.length && !rest.some((x) => x.cover)) rest[0] = { ...rest[0], cover: true };
    onChange(rest);
  };
  return (
    <div className="mb-3 rounded border border-gray-200 bg-white">
      <div className="flex items-center justify-between border-b border-gray-100 px-3 py-2">
        <span className="text-sm font-semibold">Photos</span>
        <span className="text-sm text-gray-600">{photos.length} of {MAX_PHOTOS}</span>
      </div>
      <div className="p-3">
        {err && <div className="mb-2 rounded border border-red-300 bg-red-50 p-2 text-xs text-red-800">{err}</div>}
        {photos.length === 0 && <div className="mb-2 text-xs text-gray-500">Add sample photos or tech pack pages. They print on the proposal. Without photos the proposal prints as before.</div>}
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {photos.map((ph, i) => (
            <div key={ph.objectPath} className="rounded border border-gray-200 p-2">
              <img src={"/api/storage" + ph.objectPath} alt={ph.caption || "Proposal photo"} className="h-28 w-full rounded object-cover" />
              <input
                className={inp + " mt-2"}
                placeholder="Caption"
                value={ph.caption}
                onChange={(e) => onChange(photos.map((x, j) => (j === i ? { ...x, caption: e.target.value } : x)))}
              />
              <div className="mt-2 flex items-center justify-between text-xs">
                <label className="flex items-center gap-1">
                  <input type="radio" name="proposal-cover" checked={i === cover} onChange={() => onChange(photos.map((x, j) => ({ ...x, cover: j === i })))} />
                  Cover
                </label>
                <button type="button" className="text-gray-500 hover:text-red-700" onClick={() => remove(i)}>Remove</button>
              </div>
            </div>
          ))}
        </div>
        {photos.length < MAX_PHOTOS && (
          <label className="mt-3 inline-block cursor-pointer text-xs" style={{ color: red }}>
            {busy ? "Uploading..." : "+ Add photos"}
            <input type="file" accept="image/*" multiple className="hidden" disabled={busy} onChange={(e) => { add(e.target.files); e.target.value = ""; }} />
          </label>
        )}
      </div>
    </div>
  );
}

function RowsEditor(props: { rows: Row[]; onChange: (r: Row[]) => void; itemLabel: string }) {
  const { rows, onChange } = props;
  const upd = (id: string, k: string, v: string) => onChange(rows.map((r) => (r.id === id ? { ...r, [k]: v } : r)));
  return (
    <div className="space-y-1">
      {rows.map((r) => (
        <div key={r.id} className="grid grid-cols-[1fr_90px_70px_28px] gap-1">
          <input className={inp} placeholder={props.itemLabel} value={r.item} onChange={(e) => upd(r.id, "item", e.target.value)} />
          <input className={inp} type="number" placeholder="Cost R" value={r.cost} onChange={(e) => upd(r.id, "cost", e.target.value)} />
          <input className={inp} type="number" placeholder="Qty" value={r.qty} onChange={(e) => upd(r.id, "qty", e.target.value)} />
          <button className="text-gray-400 hover:text-red-700" onClick={() => onChange(rows.filter((x) => x.id !== r.id))}>x</button>
        </div>
      ))}
      <button className="text-xs" style={{ color: red }} onClick={() => onChange([...rows, { id: uid(), item: "", cost: "", qty: "1" }])}>
        + Add row
      </button>
    </div>
  );
}

export default function Calculator(props: { params?: { id?: string } }) {
  const id = props.params && props.params.id;
  const [, navigate] = useLocation();
  const [s, setS] = useState<CostSettings>(DEFAULT_SETTINGS);
  const [p, setP] = useState<Proposal | null>(null);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [mms, setMms] = useState<{ customers: string[]; products: any[]; prices: Record<string, any>; fabrics: string[] }>({ customers: [], products: [], prices: {}, fabrics: [] });

  // Customers, products, fabric prices and fabric types come from the MMS. Everything stays free text.
  useEffect(() => {
    const get = (u: string, d: any) => fetch(u).then((r) => (r.ok ? r.json() : d)).catch(() => d);
    Promise.all([get("/api/settings/customers", []), get("/api/settings/products", []), get("/api/pricing", {}), get("/api/settings/fabric-types", [])]).then((r) => {
      const prods = Array.isArray(r[1]) ? r[1] : r[1] && Array.isArray(r[1].products) ? r[1].products : [];
      setMms({ customers: Array.isArray(r[0]) ? r[0] : [], products: prods, prices: r[2] && typeof r[2] === "object" ? r[2] : {}, fabrics: Array.isArray(r[3]) ? r[3] : [] });
    });
  }, []);

  useEffect(() => {
    let live = true;
    setP(null);
    api<Partial<CostSettings>>("/settings?effective=1")
      .then((saved) => {
        const full = { ...DEFAULT_SETTINGS, ...saved };
        if (!live) return;
        setS(full);
        if (id) {
          return api<Proposal>("/proposals/" + id).then((r) => {
            if (live) setP(r);
          });
        }
        setP(newProposal(full));
      })
      .catch((e) => setErr(e.message));
    return () => {
      live = false;
    };
  }, [id]);

  if (!p) return <div className="p-6 text-sm text-gray-500">{err || "Loading"}</div>;

  const c = calc(p, s);
  const priceOf = (name: string) => {
    const e = mms.prices[name];
    const v = e && typeof e === "object" ? e.price : e;
    return typeof v === "number" ? v : 0;
  };
  const prods = mms.products.filter((x) => !p.customer || x.customer === p.customer);
  const pickProduct = (id: string) => {
    const x = mms.products.find((y) => String(y.id) === id);
    if (!x) return;
    const price = x.fabricType ? priceOf(x.fabricType) : 0;
    setP((prev) =>
      prev
        ? {
            ...prev,
            customer: prev.customer || x.customer || "",
            garmentType: x.garmentType || prev.garmentType,
            fabricRows: [{ id: uid(), desc: x.fabricType || "", costPerM: price ? String(price) : "", rating: x.yieldMetres ? String(x.yieldMetres) : "" }],
          }
        : prev,
    );
  };
  const set = (k: keyof Proposal, v: any) => setP((prev) => (prev ? { ...prev, [k]: v } : prev));
  const toggle = (k: string) => set("blocks", { ...p.blocks, [k]: !p.blocks[k] });
  const text = (label: string, k: keyof Proposal, type?: string) => (
    <Lbl label={label}>
      <input className={inp} type={type || "text"} value={String(p[k] === undefined ? "" : p[k])} onChange={(e) => set(k, e.target.value)} />
    </Lbl>
  );

  const save = async (): Promise<Proposal> => {
    const body = { ...p, finalCost: c.finalCost, totalValue: c.orderValue };
    const saved = await api<Proposal>("/proposals/" + p.id, { method: "PUT", body: JSON.stringify(body) });
    setP(saved);
    return saved;
  };

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setMsg("");
    setErr("");
    try {
      await fn();
    } catch (e: any) {
      setErr(e.message);
    }
    setBusy(false);
  };

  const onSave = () =>
    run(async () => {
      await save();
      setMsg("Saved");
      if (!id) navigate("/p/" + p.id);
    });

  const onPush = () =>
    run(async () => {
      if (!window.confirm("Accept this proposal and create the order in Order Management?")) return;
      await save();
      const r = await api<Proposal>("/proposals/" + p.id + "/push", { method: "POST" });
      setP(r);
      setMsg("Order created in Order Management with customer, style, colour, garment, quantity and due date filled in. Its order number is Awaiting PO: when the customer's PO arrives, open the order in Order Management and type the PO number over it.");
    });

  const rate = p.rateOverride !== "" ? Number(p.rateOverride) || 0 : minuteRate(s);

  return (
    <div className="p-4 md:p-6">
      <ProposalPrint p={p} s={s} />
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">{id ? "Costing proposal" : "New costing proposal"}</h1>
        <button className="text-sm text-gray-600 hover:underline" onClick={() => navigate("/")}>Back to proposals</button>
      </div>
      {err && <div className="mb-3 rounded border border-red-300 bg-red-50 p-2 text-sm text-red-800">{err}</div>}
      {msg && <div className="mb-3 rounded border border-green-300 bg-green-50 p-2 text-sm text-green-800">{msg}</div>}

      <div className="grid gap-4 lg:grid-cols-[1fr_300px]">
        <div>
          <div className="mb-3 rounded border border-gray-200 bg-white p-3">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <Lbl label="Customer">
                <input className={inp} list="mms-customers" value={p.customer} onChange={(e) => set("customer", e.target.value)} placeholder="Pick or type a new customer" />
                <datalist id="mms-customers">
                  {mms.customers.map((x) => (
                    <option key={x} value={x} />
                  ))}
                </datalist>
              </Lbl>
              <Lbl label="MMS product (optional)">
                <select className={inp} value="" onChange={(e) => pickProduct(e.target.value)}>
                  <option value="">Fill garment, fabric and yield</option>
                  {prods.map((x) => (
                    <option key={String(x.id)} value={String(x.id)}>{(x.customer ? x.customer + " " : "") + (x.garmentType || "")}</option>
                  ))}
                </select>
              </Lbl>
              {text("Style", "style")}
              {text("Garment type", "garmentType")}
              {text("Colours", "colour")}
              {text("Size range", "sizeRange")}
              {text("Units", "units", "number")}
              {text("Delivery date", "dueDate", "date")}
              <Lbl label="Status">
                <select className={inp} value={p.status} onChange={(e) => set("status", e.target.value)}>
                  {STATUSES.map((x) => <option key={x}>{x}</option>)}
                </select>
              </Lbl>
              <Lbl label="Payment terms">
                <select className={inp} value={p.paymentTerms} onChange={(e) => set("paymentTerms", e.target.value)}>
                  {TERMS.map((x) => <option key={x}>{x}</option>)}
                </select>
              </Lbl>
              <Lbl label="Valid for (days)">
                <select className={inp} value={p.validityDays} onChange={(e) => set("validityDays", e.target.value)}>
                  {VALID.map((x) => <option key={x}>{x}</option>)}
                </select>
              </Lbl>
            </div>
          </div>

          <ActualHint style={p.style} customer={p.customer} />
          <Section title="Fabric" total={c.fabric} on={!!p.blocks.fabric} onToggle={() => toggle("fabric")}>
            <datalist id="mms-fabrics">
              {mms.fabrics.map((x) => (
                <option key={x} value={x} />
              ))}
            </datalist>
            <div className="space-y-1">
              {p.fabricRows.map((r) => {
                const upd = (k: string, v: string) => set("fabricRows", p.fabricRows.map((x) => (x.id === r.id ? { ...x, [k]: v } : x)));
                return (
                  <div key={r.id} className="grid grid-cols-[1fr_100px_100px_28px] gap-1">
                    <input className={inp} list="mms-fabrics" placeholder="Fabric" value={r.desc} onChange={(e) => { const v = e.target.value; const pr = priceOf(v); set("fabricRows", p.fabricRows.map((x) => (x.id === r.id ? { ...x, desc: v, costPerM: pr && !x.costPerM ? String(pr) : x.costPerM } : x))); }} />
                    <input className={inp} type="number" placeholder="Cost per m (R)" value={r.costPerM} onChange={(e) => upd("costPerM", e.target.value)} />
                    <input className={inp} type="number" placeholder="m per unit" value={r.rating} onChange={(e) => upd("rating", e.target.value)} />
                    <button className="text-gray-400 hover:text-red-700" onClick={() => set("fabricRows", p.fabricRows.filter((x) => x.id !== r.id))}>x</button>
                  </div>
                );
              })}
              <button className="text-xs" style={{ color: red }} onClick={() => set("fabricRows", [...p.fabricRows, { id: uid(), desc: "", costPerM: "", rating: "" }])}>+ Add fabric</button>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
              {text("Shrinkage %", "shrinkage", "number")}
              {text("Freight (USD, total)", "freightUSD", "number")}
              {text("Exchange rate (R per USD)", "exchangeRate", "number")}
              {text("Duty (R, total)", "duty", "number")}
            </div>
          </Section>

          <Section title="Trims and labels" total={c.trims} on={!!p.blocks.trims} onToggle={() => toggle("trims")}>
            <RowsEditor rows={p.trimRows} itemLabel="Trim or label" onChange={(r) => set("trimRows", r)} />
          </Section>

          <Section title="Outwork" total={c.outwork} on={!!p.blocks.outwork} onToggle={() => toggle("outwork")}>
            <RowsEditor rows={p.outworkRows} itemLabel="Outwork item" onChange={(r) => set("outworkRows", r)} />
          </Section>

          <Section title="Packaging" total={c.packaging} on={!!p.blocks.packaging} onToggle={() => toggle("packaging")}>
            <RowsEditor rows={p.packRows} itemLabel="Packaging item" onChange={(r) => set("packRows", r)} />
          </Section>

          <Section title="Pattern and markers" total={c.pattern} on={!!p.blocks.pattern} onToggle={() => toggle("pattern")}>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{text("Total cost (R), spread over units", "patternTotal", "number")}</div>
          </Section>

          <Section title="CMT (sewing)" total={c.cmt} on={!!p.blocks.cmt} onToggle={() => toggle("cmt")}>
            <div className="space-y-1">
              {p.cmtRows.map((r) => {
                const upd = (k: string, v: string) => set("cmtRows", p.cmtRows.map((x) => (x.id === r.id ? { ...x, [k]: v } : x)));
                return (
                  <div key={r.id} className="grid grid-cols-[1fr_100px_28px] gap-1">
                    <input className={inp} placeholder="Operation" value={r.op} onChange={(e) => upd("op", e.target.value)} />
                    <input className={inp} type="number" placeholder="SMV" value={r.smv} onChange={(e) => upd("smv", e.target.value)} />
                    <button className="text-gray-400 hover:text-red-700" onClick={() => set("cmtRows", p.cmtRows.filter((x) => x.id !== r.id))}>x</button>
                  </div>
                );
              })}
              <button className="text-xs" style={{ color: red }} onClick={() => set("cmtRows", [...p.cmtRows, { id: uid(), op: "", smv: "" }])}>+ Add operation</button>
              {(s.garments || []).some((g) => g.smv) ? (
                <select
                  className={inp}
                  value=""
                  onChange={(e) => {
                    const g = (s.garments || []).find((x) => x.id === e.target.value);
                    if (g) set("cmtRows", [{ id: uid(), op: g.name + " (takt study)", smv: g.smv }]);
                  }}
                >
                  <option value="">Fill SMV from a garment study...</option>
                  {(s.garments || [])
                    .filter((g) => g.smv)
                    .map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name} ({g.smv} min)
                      </option>
                    ))}
                </select>
              ) : null}
            </div>
            <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
              <Lbl label={"Minute rate (R). Factory rate " + fmtR(minuteRate(s))}>
                <input className={inp} type="number" placeholder="Use factory rate" value={p.rateOverride} onChange={(e) => set("rateOverride", e.target.value)} />
              </Lbl>
            </div>
            <div className="mt-2 text-xs text-gray-600">Total SMV {c.smv.toFixed(2)} x {fmtR(rate)} per minute</div>
          </Section>

          <Section title="Transport" total={c.transport} on={!!p.blocks.transport} onToggle={() => toggle("transport")}>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{text("Total transport (R), spread over units", "transportTotal", "number")}</div>
          </Section>

          <Section title="Merchandiser and finance" total={c.merch + c.finance} on={!!p.blocks.finance} onToggle={() => toggle("finance")}>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              {text("Merchandiser cost per unit (R)", "merchandiser", "number")}
              {text("Finance charge %", "financePct", "number")}
            </div>
          </Section>

          <PhotosBlock photos={p.photos || []} onChange={(x) => set("photos", x)} />

          <div className="mb-3 rounded border border-gray-200 bg-white p-3">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              {text("Reject allowance %", "rejectRate", "number")}
              {text("Margin %", "markup", "number")}
            </div>
            <Lbl label="Notes on the proposal">
              <textarea className="mt-1 w-full rounded border border-gray-300 p-2 text-sm" rows={3} value={p.notes} onChange={(e) => set("notes", e.target.value)} />
            </Lbl>
          </div>
        </div>

        <div className="lg:sticky lg:top-4 lg:self-start">
          <div className="rounded border-2 bg-white p-4" style={{ borderColor: red }}>
            <div className="text-xs  text-gray-500">Price per unit</div>
            <div className="text-3xl font-semibold">{fmtR(c.finalCost)}</div>
            <div className="mt-1 text-sm text-gray-600">Order value {fmtR(c.orderValue)} for {c.units} units</div>
            <table className="mt-3 w-full text-xs">
              <tbody>
                {([
                  ["Fabric", c.fabric],
                  ["Trims and labels", c.trims],
                  ["Outwork", c.outwork],
                  ["Packaging", c.packaging],
                  ["Pattern and markers", c.pattern],
                  ["CMT", c.cmt],
                  ["Transport", c.transport],
                  ["Reject allowance", c.reject],
                  ["Margin", c.markup],
                  ["Merchandiser and finance", c.merch + c.finance],
                ] as [string, number][]).map((l) => (
                  <tr key={l[0]} className="border-t border-gray-100">
                    <td className="py-1">{l[0]}</td>
                    <td className="py-1 text-right">{fmtR(l[1])}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <label className="mt-3 flex items-center gap-2 text-xs text-gray-700">
              <input type="checkbox" checked={p.showInternal} onChange={(e) => set("showInternal", e.target.checked)} />
              Show cost breakdown on the PDF
            </label>
            <div className="mt-3 grid gap-2">
              <button disabled={busy} className="rounded px-3 py-2 text-sm text-white disabled:opacity-50" style={{ background: red }} onClick={onSave}>Save</button>
              <button className="rounded border border-gray-300 px-3 py-2 text-sm" onClick={() => window.print()}>Print or save as PDF</button>
              <button disabled={busy || !id || !!p.pushedOrderId} className="rounded border px-3 py-2 text-sm disabled:opacity-50" style={{ borderColor: red, color: red }} onClick={onPush}>
                {p.pushedOrderId ? "Pushed to Order Management" : "Accept proposal and create order"}
              </button>
              {!id && <div className="text-xs text-gray-500">Save first to enable the push.</div>}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
