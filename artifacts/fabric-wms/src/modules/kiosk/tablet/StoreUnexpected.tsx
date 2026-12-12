import { useEffect, useState } from "react";
import { SignaturePad } from "@/components/signature-pad";
import { useLang } from "@/lib/i18n";
import { Tile, TileGrid, PagedTiles, NumPad, Step } from "@/modules/kiosk/tablet/ui";
import { Pic, Lead } from "@/modules/kiosk/tablet/pic";
import { BinPicker, ChecksStep, LotPhotosStep, LabelsAfterReceive, emptyQc, lotPairs, saveLotPhotos, call, j } from "@/modules/kiosk/tablet/StoreFlows";

// A delivery nobody told the store about: it arrives at the gate with no expected delivery to tick off. The supplier, the delivery note, then
// each fabric and dye lot with a list of its rolls (metres of every roll, one bin), the same four checks, a photo of each dye lot and the same two signatures as an expected delivery.
// On the server it is an empty expected delivery received with every roll as an "extra", so each roll shows up as a difference
// ("not on the delivery list") for the manager, and everything else (rolls, history, quarantine on a failed check) is the ordinary receive.
// After the receive the labels for the new rolls open straight away (the receive answers with the new Roll IDs).
type Say = (text: string, error?: boolean) => void;
type Roll = { type: string; lot: string; metres: string; loc: string };
const needName = "Touch the name button at the top and put your name in first.";

const ROWS = ["1234567890", "QWERTYUIOP", "ASDFGHJKL", "ZXCVBNM"];
/** Letters and numbers for a name or a delivery note number: big keys, a capital at the start of each word. */
export function TextPad({ value, onChange, onOk, label, okLabel = "Next", skipLabel, onSkip }: { value: string; onChange: (v: string) => void; onOk: () => void; label: string; okLabel?: string; skipLabel?: string; onSkip?: () => void }) {
  const { t } = useLang();
  const press = (k: string) => { if (value.length < 40) onChange(value + (/[A-Z]/.test(k) && value !== "" && !value.endsWith(" ") ? k.toLowerCase() : k)); };
  const key = "rounded-2xl border-4 border-gray-300 bg-white text-3xl font-semibold active:bg-gray-200";
  return (
    <div className="flex h-full min-h-0 flex-col gap-2" data-testid="textpad">
      <div className="flex shrink-0 items-center justify-between rounded-2xl border-4 border-gray-300 bg-white px-5 py-2">
        <div className="text-lg font-semibold text-gray-600">{t(label)}</div>
        <div className="min-h-[3rem] truncate text-4xl font-semibold" data-testid="textpad-value">{value || "…"}</div>
      </div>
      <div className="grid min-h-0 flex-1 gap-2" style={{ gridTemplateRows: "repeat(5, minmax(0, 1fr))" }}>
        {ROWS.map((r) => <div key={r} className="grid min-h-0 gap-2" style={{ gridTemplateColumns: "repeat(" + r.length + ", minmax(0, 1fr))" }}>
          {r.split("").map((k) => <button key={k} type="button" className={key} onClick={() => press(k)}>{k}</button>)}</div>)}
        <div className="grid min-h-0 grid-cols-[1fr_3fr_1fr_2fr] gap-2">
          {onSkip ? <button type="button" className={key + " text-xl"} onClick={onSkip}>{t(skipLabel || "Skip")}</button> : <span />}
          <button type="button" className={key + " text-xl"} onClick={() => onChange(value + " ")} aria-label={t("Space")}>{t("Space")}</button>
          <button type="button" className={key} onClick={() => onChange(value.slice(0, -1))} aria-label={t("Delete the last letter")}>⌫</button>
          <button type="button" className="rounded-2xl border-4 border-green-700 bg-green-600 text-2xl font-semibold text-white active:bg-green-700 disabled:opacity-40" disabled={!value.trim()} onClick={onOk} data-testid="textpad-ok"><Lead className="h-7 w-7">{"✅ " + t(okLabel)}</Lead></button>
        </div>
      </div>
    </div>
  );
}

const Loading = () => { const { t } = useLang(); return <div className="flex h-full items-center justify-center text-3xl text-gray-500">{t("Loading…")}</div>; };
const bigGreen = "h-16 w-full shrink-0 rounded-2xl border-4 border-green-700 bg-green-600 text-3xl font-semibold text-white disabled:opacity-40";

export function UnexpectedFlow({ who, say, onExit }: { who: string; say: Say; onExit: () => void }) {
  const { t } = useLang();
  const [stage, setStage] = useState<"supplier" | "newSupplier" | "dn" | "list" | "quality" | "colour" | "lot" | "count" | "lotRolls" | "metres" | "bin" | "checks" | "lots" | "sign">("supplier");
  const [suppliers, setSuppliers] = useState<string[] | null>(null); const [cat, setCat] = useState<any[]>([]);
  const [supplier, setSupplier] = useState(""); const [dn, setDn] = useState(""); const [typed, setTyped] = useState("");
  const [rolls, setRolls] = useState<Roll[]>([]); const [draft, setDraft] = useState({ type: "", lot: "" }); const [lotMetres, setLotMetres] = useState<string[]>([]); const [edit, setEdit] = useState<{ lotIdx: number } | { rollIdx: number } | null>(null);
  const [quality, setQuality] = useState<any>(null); const [num, setNum] = useState("");
  const [qc, setQc] = useState<Record<string, string>>(emptyQc()); const [photos, setPhotos] = useState<Record<string, string>>({}); const [guard, setGuard] = useState<string | null>(null); const [mgr, setMgr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const [labels, setLabels] = useState<{ ids: string[]; ref: string } | null>(null);
  const failed = Object.values(qc).includes("FAIL");

  useEffect(() => {
    // The suppliers already known (the supplier list where there is one, and every supplier that has delivered before), and the fabrics that can be received.
    Promise.all([call<any[]>("/api/receivings").catch(() => []), call<any[]>("/api/purchasing/vendors").catch(() => []), call<any[]>("/api/settings/fabric-catalogue").catch(() => [])]).then(([recs, vend, fabrics]) => {
      const names = new Set<string>();
      for (const v of Array.isArray(vend) ? vend : []) if (v && v.name && v.active !== false) names.add(String(v.name));
      for (const r of Array.isArray(recs) ? recs : []) if (r && r.supplier) names.add(String(r.supplier));
      setSuppliers(Array.from(names).sort((a, b) => a.localeCompare(b)));
      setCat((Array.isArray(fabrics) ? fabrics : []).filter((q) => q && !q.archived && (q.colours || []).some((c: any) => !c.archived)));
    });
  }, []);

  const lastRoll = rolls[rolls.length - 1]; const pairs = lotPairs(rolls);
  const startLot = (type: string, lot: string) => { setDraft({ type, lot }); setNum(""); setStage("count"); };
  const addLotRolls = (loc: string) => { setRolls((rs) => [...rs, ...lotMetres.map((m) => ({ type: draft.type, lot: draft.lot, metres: m, loc }))]); setLotMetres([]); setStage("list"); };

  const submit = async () => {
    if (!who) { say(needName, true); return; }
    setBusy(true); let made: any = null;
    try {
      made = await call("/api/deliveries/unexpected", j("POST", { supplier, dn, createdBy: who }));
      const out = await call<any>("/api/deliveries/" + made.id + "/receive", j("POST", {
        receivedBy: who, guardSignature: guard, managerSignature: mgr, qcColour: qc.qcColour, qcShade: qc.qcShade, qcWidth: qc.qcWidth, qcPackaging: qc.qcPackaging,
        qcNotes: (failed ? "Failed on the store tablet (" + who + "). " : "") + "Not expected: received on the store tablet.",
        items: [], extras: rolls.map((r) => ({ type: r.type, lot: r.lot, metres: Number(r.metres), storageLoc: r.loc })),
      }));
      const noPhoto = await saveLotPhotos(supplier, String(made.ref || ""), who, pairs, photos);
      say(made.ref + " received: " + rolls.length + " roll" + (rolls.length === 1 ? "" : "s") + " from " + supplier + (failed ? ". The rolls are in quarantine." : "") + (noPhoto ? ". " + noPhoto + " dye lot photo" + (noPhoto === 1 ? "" : "s") + " could not be saved." : ""), noPhoto > 0);
      const ids: string[] = Array.isArray(out && out.rollIds) ? out.rollIds : [];
      if (ids.length) setLabels({ ids, ref: String(made.ref || "") }); else onExit();
    } catch (e: any) {
      // The empty delivery made for this is taken away again, so it does not sit in the list of expected deliveries.
      if (made && made.id) await call("/api/deliveries/" + made.id + "/cancel", j("POST", { reason: "Receive failed on the tablet" })).catch(() => undefined);
      say(e.message, true);
    } finally { setBusy(false); }
  };

  if (labels) return <LabelsAfterReceive rollIds={labels.ids} title={labels.ref + " labels"} onExit={onExit} />;

  if (stage === "supplier") {
    if (!suppliers) return <Loading />;
    return <Step title="Who is the delivery from?" emoji="🚚" onBack={onExit}>
      <PagedTiles items={["", ...suppliers]} perPage={8} cols={4} render={(s) => s === ""
        ? <Tile key="new" emoji="✍" label="Another supplier" sub="Type the name" tone="blue" small onClick={() => { setTyped(""); setStage("newSupplier"); }} />
        : <Tile key={s} emoji="🚚" label={s} small onClick={() => { setSupplier(s); setStage("dn"); }} />} />
    </Step>;
  }
  if (stage === "newSupplier") return <Step title="Supplier name" emoji="✍" onBack={() => setStage("supplier")}>
    <TextPad value={typed} onChange={setTyped} label="Supplier" onOk={() => { setSupplier(typed.trim()); setStage("dn"); }} /></Step>;
  if (stage === "dn") return <Step title={supplier + ": delivery note"} emoji="🧾" onBack={() => setStage("supplier")}>
    <TextPad value={dn} onChange={setDn} label="Delivery note number" skipLabel="No delivery note" onSkip={() => { setDn(""); setStage("list"); }} onOk={() => setStage("list")} /></Step>;

  if (stage === "quality") return <Step title="Which fabric?" emoji="🧵" onBack={() => setStage("list")}>
    <PagedTiles items={cat} perPage={8} cols={4} empty="No fabrics are set up" render={(q) => <Tile key={q.id || q.quality} emoji="🧵" label={q.quality} small tone="gray" onClick={() => { setQuality(q); setStage("colour"); }} />} /></Step>;
  if (stage === "colour") return <Step title={(quality && quality.quality) + ": which colour?"} emoji="🎨" onBack={() => setStage("quality")}>
    <PagedTiles items={(((quality && quality.colours) || []) as any[]).filter((c) => !c.archived)} perPage={8} cols={4} render={(c) => <Tile key={c.colour} emoji="🎨" label={c.colour} small tone="gray"
      onClick={() => { setDraft({ type: ((quality && quality.quality) + " " + c.colour).trim(), lot: "" }); setNum(""); setStage("lot"); }} />} />
  </Step>;
  if (stage === "lot") return <Step title={draft.type + ": lot number"} emoji="🏷" onBack={() => setStage("colour")}>
    <div className="grid h-full min-h-0 grid-cols-[2fr_1fr] gap-3">
      <NumPad max={10} value={num} onChange={setNum} label="Lot number on the label" okLabel="Next" onOk={() => startLot(draft.type, num)} />
      <TileGrid cols={1}><Tile emoji="❓" label="No lot number" tone="gray" small onClick={() => startLot(draft.type, "")} /></TileGrid>
    </div></Step>;
  if (stage === "count") return <Step title={draft.type + (draft.lot ? " · lot " + draft.lot : "")} emoji="🧵" onBack={() => setStage(rolls.length && draft.type === (lastRoll && lastRoll.type) ? "list" : "lot")}>
    <NumPad max={3} value={num} onChange={setNum} label="How many rolls in this lot?" okLabel="Next" onOk={() => { const n = Math.min(200, Math.max(1, Number(num) || 1)); setLotMetres(Array.from({ length: n }, () => "")); setNum(""); setStage("lotRolls"); }} /></Step>;
  if (stage === "lotRolls") {
    const all = lotMetres.every((m) => Number(m) > 0);
    return <Step title={draft.type + (draft.lot ? " · lot " + draft.lot : "")} emoji="📏" onBack={() => setStage("count")}>
      <div className="flex h-full min-h-0 flex-col gap-2">
        <div className="min-h-0 flex-1"><PagedTiles items={lotMetres} perPage={4} cols={1} render={(m, i) =>
          <button key={i} type="button" data-testid={"lot-roll-" + (i + 1)} onClick={() => { setEdit({ lotIdx: i }); setNum(m); setStage("metres"); }} className={"flex h-full w-full items-center justify-between rounded-2xl border-4 px-4 text-left text-xl font-semibold " + (Number(m) > 0 ? "border-green-600 bg-green-50" : "border-gray-300 bg-white")}>
            <span>{t("Roll " + (i + 1))}</span><span>{Number(m) > 0 ? m + " m" : t("Touch to count")}</span></button>} /></div>
        <div className="grid h-20 shrink-0 grid-cols-2 gap-2">
          <Tile emoji="🔄" label="Same metres for all" sub="Copy the first roll" small tone="blue" disabled={!(Number(lotMetres[0]) > 0)} onClick={() => setLotMetres(lotMetres.map(() => lotMetres[0]))} />
          <Tile emoji="📍" label="Next: bin" small tone="green" disabled={!all} onClick={() => setStage("bin")} />
        </div>
      </div></Step>;
  }
  if (stage === "metres") {
    const sub = edit && "rollIdx" in edit; const ri = edit && "rollIdx" in edit ? edit.rollIdx : -1; const li = edit && "lotIdx" in edit ? edit.lotIdx : -1;
    const done = () => { if (ri >= 0) { setRolls((rs) => rs.map((r, k) => (k === ri ? { ...r, metres: num } : r))); setStage("list"); } else { setLotMetres((ms) => ms.map((m, k) => (k === li ? num : m))); setStage("lotRolls"); } setEdit(null); };
    return <Step title={sub ? t("Roll " + (ri + 1)) + " · " + rolls[ri].type : t("Roll " + (li + 1)) + " · " + draft.type} emoji="📏" onBack={() => { setEdit(null); setStage(sub ? "list" : "lotRolls"); }}>
      <NumPad decimal max={7} value={num} onChange={setNum} label="Metres on the roll" okLabel="Confirm" onOk={done} /></Step>;
  }
  if (stage === "bin") return <Step title="Where does the lot go?" emoji="📍" onBack={() => setStage("lotRolls")}><BinPicker current={lastRoll ? lastRoll.loc : ""} onPick={addLotRolls} /></Step>;

  if (stage === "checks") return <ChecksStep qc={qc} setQc={setQc} onBack={() => setStage("list")} onNext={() => setStage(pairs.length ? "lots" : "sign")} />;
  if (stage === "lots") return <LotPhotosStep pairs={pairs} photos={photos} setPhoto={(k, p) => setPhotos((x) => ({ ...x, [k]: p }))} say={say} onBack={() => setStage("checks")} onNext={() => setStage("sign")} />;
  if (stage === "sign") return <Step title="Guard and manager sign" emoji="✍" onBack={() => setStage(pairs.length ? "lots" : "checks")}>
    <div className="flex h-full min-h-0 flex-col gap-2">
      <div className="grid min-h-0 flex-1 grid-cols-2 gap-3"><SignaturePad label={t("Guard")} value={guard} onChange={setGuard} /><SignaturePad label={t("Manager")} value={mgr} onChange={setMgr} /></div>
      <button type="button" disabled={!guard || !mgr || busy} data-testid="receive-confirm" className={bigGreen} onClick={submit}><Lead className="h-8 w-8">{"✅ " + t("Receive the delivery")}</Lead></button>
    </div></Step>;

  // the rolls so far: touch a roll to change its metres
  return <Step title={supplier + " · not expected"} emoji="📥" onBack={() => setStage("dn")}>
    <div className="flex h-full min-h-0 flex-col gap-2">
      <div className="min-h-0 flex-1"><PagedTiles items={rolls} perPage={3} cols={1} empty="No rolls yet. Add the first one." render={(r, i) => <div key={i} className="grid h-full grid-cols-[1fr_auto] gap-2">
        <button type="button" data-testid={"roll-row-" + (i + 1)} onClick={() => { setEdit({ rollIdx: i }); setNum(r.metres); setStage("metres"); }} className="flex h-full items-center justify-between rounded-2xl border-4 border-green-600 bg-green-50 px-4 text-left text-xl font-semibold"><span>{t("Roll " + (i + 1) + " · " + r.type)}<span className="block text-base font-normal text-gray-600">{r.lot ? t("lot " + r.lot) : t("no lot number")}</span></span><span className="text-right">{r.metres} m · {r.loc}</span></button>
        <button type="button" aria-label={t("Remove this roll")} onClick={() => setRolls((rs) => rs.filter((_, k) => k !== i))} className="w-20 rounded-2xl border-4 border-gray-300 bg-white text-3xl"><Pic e="❌" className="mx-auto h-8 w-8" /></button>
      </div>} /></div>
      <div className="grid h-20 shrink-0 grid-cols-3 gap-2">
        <Tile emoji="🧵" label="New fabric" small tone="blue" onClick={() => { setDraft({ type: "", lot: "" }); setStage("quality"); }} />
        <Tile emoji="🔄" label="Same fabric again" sub={lastRoll ? lastRoll.type : ""} small tone="blue" disabled={!lastRoll} onClick={() => { if (lastRoll) startLot(lastRoll.type, lastRoll.lot); }} />
        <Tile emoji="🔍" label="Next: checks" small tone="green" disabled={rolls.length === 0} onClick={() => setStage("checks")} />
      </div>
    </div></Step>;
}
