import { useMemo, useState } from "react";
import { Btn, Notice } from "@/components/erp";
import { qrSvg } from "@/lib/qr";
import { AntexLogo } from "../brand/logo";
import { axApi, send } from "../shared";

// Sign-in badges to print and keep in a sleeve. The QR holds /tablet#badge=...: the tablet camera or a barcode scanner signs the person in with no PIN.
// A badge says who did the work, like the PIN. It is not a lock: print a new one if it is lost, and the old one stops working.
const base = () => window.location.origin + String(import.meta.env.BASE_URL || "/").replace(/\/$/, "");
type Badge = { clock: string; name: string; dept: string; badge: string };

export default function BadgeSheet({ clocks, onClose }: { clocks: string[]; onClose: () => void }) {
  const [list, setList] = useState<Badge[] | null>(null); const [bad, setBad] = useState(""); const [busy, setBusy] = useState(false);
  const make = async (renew: boolean) => {
    setBusy(true); setBad("");
    try { setList(await axApi<Badge[]>("/people/badges", send("POST", { clocks, renew }))); } catch (e: any) { setBad(e.message || "Could not make the badges."); } finally { setBusy(false); }
  };
  const labels = useMemo(() => (list || []).map((p) => ({ p, svg: qrSvg(base() + "/tablet#badge=" + p.badge, { level: "M", quiet: 2 }) })), [list]);
  return (
    <div className="space-y-3">
      <div className="space-y-3 print:hidden">
        {bad && <Notice>{bad}</Notice>}
        <p className="text-sm text-gray-700">Badges for {clocks.length} {clocks.length === 1 ? "person" : "people"}. Each one signs its owner in on a tablet, with no PIN. Keep them like keys.</p>
        <div className="flex flex-wrap gap-2">
          {!list && <Btn disabled={busy || !clocks.length} onClick={() => make(false)}>{busy ? "Making..." : "Make the badges"}</Btn>}
          {list && <Btn onClick={() => window.print()}>Print {list.length} badge{list.length === 1 ? "" : "s"}</Btn>}
          {list && <Btn kind="plain" disabled={busy} onClick={() => make(true)}>Replace these badges (the old ones stop working)</Btn>}
          <Btn kind="plain" onClick={onClose}>Back to people</Btn>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 print:grid-cols-3 print:gap-1">
        {labels.map(({ p, svg }) => (
          <div key={p.clock} className="break-inside-avoid rounded border border-gray-400 p-2 text-center" style={{ pageBreakInside: "avoid" }}>
            <div className="mx-auto w-32" dangerouslySetInnerHTML={{ __html: svg }} role="img" aria-label={"Badge for " + p.name} />
            <div className="mt-1 text-lg font-bold">{p.name}</div><div className="text-sm text-gray-700">Clock {p.clock}</div>
            <div className="mt-0.5 flex justify-center"><AntexLogo height={12} colour="#000000" /></div>
          </div>
        ))}
      </div>
    </div>
  );
}
