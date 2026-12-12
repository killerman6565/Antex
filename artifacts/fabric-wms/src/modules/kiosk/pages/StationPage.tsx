import { useEffect, useState } from "react";
import { Link } from "wouter";
import { KioskShell } from "@/modules/kiosk/KioskModule";
import { Pic } from "@/modules/kiosk/tablet/pic";
import { usePermissions, usePerms } from "@/lib/permissions";
import LineStation from "@/modules/kiosk/pages/LineStation";
import CuttingStation from "@/modules/kiosk/pages/CuttingStation";
import GateStation from "@/modules/kiosk/pages/GateStation";
import ExaminingStation from "@/modules/kiosk/pages/ExaminingStation";
import PackingStation from "@/modules/kiosk/pages/PackingStation";
import LineTablet from "@/modules/kiosk/tablet/LineTablet";
import { CuttingTablet, StoreTablet, WorkshopTablet, GateTablet, PackingTablet, ExaminingTablet } from "@/modules/kiosk/tablet/OtherTablets";
import { TabletFrame } from "@/modules/kiosk/tablet/ui";
import { TrimsTablet } from "@/modules/kiosk/tablet/TrimsTablet";
import { QualityTablet } from "@/modules/kiosk/tablet/QualityTablet";

// One station's screen, chosen by its kind. Every kind is a picture-button tablet screen that fits one screen. Add ?full=1 to a line, cutting, gate, packing or examining station to get the older, fuller page instead. The person at the tablet puts their name in once (the 👤 button); it is kept on the tablet and goes on whatever they do (who sorted, cut, packed, signed).
export const TABLET_KINDS = ["line", "cutting", "store", "trims", "quality", "workshop", "gate", "packing", "examining"];
export default function StationPage({ id }: { id: string }) {
  const [st, setSt] = useState<any>(null); const [err, setErr] = useState("");
  const { isAdmin } = usePermissions(); const stationLocked = !!(usePerms() as any).stationId;
  const [who, setWho] = useState(() => { try { return localStorage.getItem("bma-kiosk-name") || ""; } catch { return ""; } });
  const [homeFn, setHome] = useState<(() => void) | null>(null);
  useEffect(() => { fetch("/api/kiosk/stations?all=1").then((r) => r.json()).then((l: any[]) => { const s = l.find((x) => x.id === id); if (s) setSt(s); else setErr("That station does not exist."); }).catch((e) => setErr(e.message)); }, [id]);
  const save = (v: string) => { setWho(v); try { localStorage.setItem("bma-kiosk-name", v); } catch { /* not kept */ } };
  const full = typeof window !== "undefined" && /[?&]full=1/.test(window.location.search);
  if (!st) return <KioskShell title="Kiosk"><div className="text-sm text-gray-600">{err || "Loading..."}</div></KioskShell>;
  if (TABLET_KINDS.includes(st.kind) && !(full && ["line", "cutting", "gate", "packing", "examining"].includes(st.kind))) {
    const props = { who, setHomeHandler: (fn: (() => void) | null) => setHome(() => fn) };
    return (
      <TabletFrame title={st.name} who={who} onWho={save} onHome={homeFn || undefined} leave={<>
        <Link href="/safety" className="flex h-12 items-center rounded-xl bg-white/20 px-3 text-2xl" aria-label="Report a safety problem" data-testid="kiosk-safety-link"><Pic e="⛑️" className="h-6 w-6" /></Link>
        {!stationLocked && <Link href="/?change=1" className="flex h-12 items-center rounded-xl bg-white/20 px-3 text-2xl" aria-label="Change station" data-testid="change-line" onClick={() => { try { localStorage.removeItem("bma-kiosk-station"); } catch { /* not kept */ } }}><Pic e="🔀" className="h-6 w-6" /></Link>}
        {isAdmin && <Link href="~/" className="flex h-12 items-center rounded-xl bg-white/20 px-3 text-lg font-semibold" data-testid="kiosk-exit">Leave</Link>}</>}>
        {st.kind === "line" && <LineTablet station={st} onHome={() => undefined} {...props} />}
        {st.kind === "cutting" && <CuttingTablet {...props} stationId={String(st.id)} />}
        {st.kind === "store" && <StoreTablet {...props} />}
        {st.kind === "trims" && <TrimsTablet {...props} />}
        {st.kind === "quality" && <QualityTablet {...props} />}
        {st.kind === "workshop" && <WorkshopTablet {...props} />}
        {st.kind === "gate" && <GateTablet {...props} />}
        {st.kind === "packing" && <PackingTablet {...props} />}
        {st.kind === "examining" && <ExaminingTablet {...props} />}
      </TabletFrame>
    );
  }
  return (
    <KioskShell title={st.name}>
      <label className="mb-4 flex items-center gap-2 text-sm">Your name<input aria-label="Your name" className="h-11 w-64 rounded border border-gray-300 px-3 text-base" value={who} onChange={(e) => save(e.target.value)} placeholder="Who is working here" /></label>
      {st.kind === "line" && <LineStation station={st} who={who} />}
      {st.kind === "cutting" && <CuttingStation who={who} />}
      {st.kind === "gate" && <GateStation who={who} />}
      {st.kind === "examining" && <ExaminingStation who={who} />}
      {st.kind === "packing" && <PackingStation who={who} />}
    </KioskShell>
  );
}
