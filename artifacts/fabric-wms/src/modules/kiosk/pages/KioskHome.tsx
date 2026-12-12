import { Link, Redirect } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { usePerms, usePermissions } from "@/lib/permissions";
import { KioskShell } from "@/modules/kiosk/KioskModule";
import { Pic } from "@/modules/kiosk/tablet/pic";

// A tablet signed in with a station goes straight to it. Anyone else (an administrator, or the demo) picks a station.
type Station = { id: string; name: string; kind: string; lineId: string };
const KIND: Record<string, string> = { line: "Sewing line", cutting: "Cutting table", examining: "Examining table", packing: "Packing station", gate: "Gate", store: "Fabric store", trims: "Trims store", quality: "Quality inspector", workshop: "Workshop" };
const EMOJI: Record<string, string> = { line: "🧵", cutting: "✂️", examining: "🔍", packing: "🎁", gate: "🚚", store: "📦", trims: "🏷️", quality: "✅", workshop: "🔧" };
export default function KioskHome() {
  const perms = usePerms(); const { isAdmin } = usePermissions();
  const st = useQuery<Station[]>({ queryKey: ["kiosk-stations"], queryFn: async () => { const r = await fetch("/api/kiosk/stations"); if (!r.ok) throw new Error("Stations could not be read"); return r.json(); } });
  const mine = (perms as any).stationId as string | undefined;
  if (mine) return <Redirect to={"/s/" + mine} />;
  // A supervisor with their own sign-in says which line they are on once; the tablet remembers it until they choose another ("Change line" in the header, or ?change=1).
  const changing = typeof window !== "undefined" && /[?&]change=1/.test(window.location.search);
  let remembered = "";
  try { remembered = localStorage.getItem("bma-kiosk-station") || ""; } catch { /* not kept */ }
  // The Tablet tab inside a module opens this with ?kind=line (or cutting, store...): only those stations are offered, and a single one opens at once.
  const kind = typeof window !== "undefined" ? (new URLSearchParams(window.location.search).get("kind") || "") : "";
  const list = (st.data || []).filter((s) => !kind || kind.split(",").includes(s.kind));
  if (kind && list.length === 1) return <Redirect to={"/s/" + list[0].id} />;
  if (!kind && !changing && remembered && st.data && st.data.some((s) => s.id === remembered)) return <Redirect to={"/s/" + remembered} />;
  return (
    <KioskShell title="Kiosk">
      <h1 className="mb-1 text-xl font-semibold">Which line or station are you on?</h1>
      <p className="mb-4 text-sm text-gray-600">Pick your line (or station). The tablet remembers it, so you only do this once per shift. A tablet signed in for one station opens it by itself.</p>
      {st.isError && <div className="rounded border border-red-300 bg-red-50 p-3 text-sm text-red-800">{String((st.error as Error).message)}</div>}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        {list.map((s) => <Link key={s.id} href={"/s/" + s.id} onClick={() => { try { localStorage.setItem("bma-kiosk-station", s.id); } catch { /* not kept */ } }} className="block rounded-lg border-2 border-gray-300 bg-white p-5 text-center hover:border-primary" data-testid="station-tile"><div className="flex justify-center"><Pic e={EMOJI[s.kind] || "🔸"} className="h-12 w-12" /></div><div className="text-xl font-semibold">{s.name}</div><div className="text-sm text-gray-500">{KIND[s.kind] || s.kind}</div></Link>)}
      </div>
      {list.length === 0 && st.isSuccess && <p className="text-sm text-gray-500">No stations yet. An administrator sets them up under Stations.</p>}
      {isAdmin && <p className="mt-6 text-sm"><Link href="/admin" className="text-primary underline" data-testid="stations-admin-link">Set up stations</Link></p>}
    </KioskShell>
  );
}
