import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { kioskApi, send } from "@/lib/erpApi";
import { Tile, PagedTiles, NumPad, Step, Done } from "./ui";
import { Pic } from "./pic";

// Switch department: several departments share one tablet during the day. Pick a department, pick your name, key your four-digit PIN.
// This is NOT a login. The tablet stays signed in with its shared account; a right PIN only sets whose name the tablet records
// (the same bma-kiosk-name the name button sets, so every save already carries it) and opens that department's tablet.
export type TabletDepartment = { key: string; label: string; kind: string; kinds: string[]; stationIds: string[] };
type Person = { userId: string; name: string; hasPin: boolean };
const EMOJI: Record<string, string> = { cutting: "✂️", trims: "🏷️", store: "📦", quality: "🔍", line: "🧵", workshop: "🔧", packing: "🎁", gate: "🚚" };

export function SwitchDepartment({ departments, onWho, onClose, onTypeName }: { departments: TabletDepartment[]; onWho: (name: string) => void; onClose: () => void; onTypeName: () => void }) {
  const [, navigate] = useLocation();
  const [dep, setDep] = useState<TabletDepartment | null>(null);
  const [people, setPeople] = useState<Person[] | null>(null); const [err, setErr] = useState("");
  const [who, setWho] = useState<Person | null>(null); const [pin, setPin] = useState(""); const [wrong, setWrong] = useState(""); const [busy, setBusy] = useState(false);
  const [hello, setHello] = useState("");

  useEffect(() => {
    if (!dep) return; let live = true; setPeople(null); setErr("");
    kioskApi<Person[]>("/people?department=" + encodeURIComponent(dep.key)).then((l) => { if (live) setPeople(l); }).catch((e) => { if (live) { setPeople([]); setErr(e.message); } });
    return () => { live = false; };
  }, [dep]);

  const go = () => {
    if (!dep) return;
    onClose();
    // One station: straight into it. Several (sewing lines, or Quality with its examining table): the list of those stations.
    navigate(dep.stationIds.length === 1 ? "/s/" + dep.stationIds[0] : "/?kind=" + encodeURIComponent(dep.kinds.join(",")));
  };
  const check = async () => {
    if (!who || pin.length !== 4 || busy) return; setBusy(true);
    try { const r = await kioskApi<{ ok: boolean; name: string }>("/pin/verify", send("POST", { userId: who.userId, pin })); onWho(r.name); setHello(r.name); }
    catch (e: any) { setPin(""); setWrong(e.message || "That PIN is not right."); }
    finally { setBusy(false); }
  };

  const back = who ? () => { setWho(null); setPin(""); setWrong(""); } : dep ? () => { setDep(null); setPeople(null); } : onClose;
  const title = who ? who.name : dep ? dep.label : "Switch department";
  return (
    <div className="fixed inset-0 z-[200] bg-gray-100 p-3" data-testid="switch-department">
      <Step title={title} emoji={who ? "🔒" : dep ? EMOJI[dep.key] : "🔁"} onBack={back}
        right={!who && <button type="button" onClick={() => { onClose(); onTypeName(); }} className="h-full rounded-2xl border-4 border-gray-300 bg-white px-5 text-xl font-semibold active:bg-gray-200" data-testid="switch-type-name"><span className="inline-flex items-center gap-2"><Pic e="⌨️" className="h-6 w-6" />Type a name instead</span></button>}>
        {!dep && <PagedTiles items={departments} perPage={8} cols={4} empty="No department has a tablet yet" render={(d) => <Tile key={d.key} emoji={EMOJI[d.key] || "🔸"} label={d.label} onClick={() => setDep(d)} />} />}
        {dep && !who && (people === null ? <div className="flex h-full items-center justify-center text-3xl text-gray-500">Loading…</div>
          : <PagedTiles items={people} perPage={8} cols={4} empty={err || "Nobody is registered in this department yet"}
              render={(p) => <Tile key={p.userId} emoji="👤" label={p.name} sub={p.hasPin ? undefined : "No PIN set"} disabled={!p.hasPin} onClick={() => { setWho(p); setPin(""); setWrong(""); }} />} />)}
        {who && (
          <div className="flex h-full min-h-0 flex-col gap-2">
            {wrong && <div className="flex h-14 shrink-0 items-center justify-center gap-3 rounded-2xl bg-red-600 text-2xl font-semibold text-white" role="alert" data-testid="pin-wrong"><Pic e="❌" className="h-8 w-8" />{wrong}</div>}
            <div className="min-h-0 flex-1"><NumPad value={pin} max={4} mask label="PIN" okLabel="OK" okDisabled={pin.length !== 4 || busy} onChange={(v) => { setWrong(""); setPin(v); }} onOk={check} /></div>
          </div>
        )}
      </Step>
      {hello && <Done text={"Hello, " + hello} onDone={go} />}
    </div>
  );
}
