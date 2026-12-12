import { BRAND_NAME } from "@/lib/brand";
import { useCallback, useEffect, useState } from "react";
import { Link } from "wouter";
import { api } from "../lib/api";
import { SkillsImport } from "../components/SkillsImport";
import { emptyRef, fetchRef, type RefData } from "@/lib/ref";
import { forgetCached } from "@/lib/dataCache";
import { usePermissions } from "@/lib/permissions";
import { SyncJobsImport } from "@/components/SyncJobsImport";

const red = "hsl(var(--primary))";
const box = "mb-4 rounded border border-gray-200 bg-white p-4";

type BenchmarkOut = {
  garments: { name: string; status: "added" | "replaced" | "kept"; operations: number; smv: number; hourly: number; noSkill: string[] }[];
  libraryAdded: string[];
  notBenchmarked: string[];
};
type Check = { label: string; ok: boolean; detail: string; fix: string; href?: string };

// Settings, Data: the starting data the apps need before they are useful, and the tools to load it. Each item says whether it is done and
// where to do it. Used to sit on the Skills matrix and Takt times pages; it is here so setting the factory up is one place.
export default function DataImports() {
  const { isAdmin } = usePermissions();
  const [ref, setRef] = useState<RefData>(emptyRef());
  const [taktGarments, setTaktGarments] = useState<{ id: string; name: string }[]>([]);
  const [takt, setTakt] = useState<Record<string, unknown[]>>({});
  const [ready, setReady] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [bench, setBench] = useState<BenchmarkOut | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [r, c, t] = await Promise.all([fetchRef(), api<{ garments: { id: string; name: string }[] }>("/config"), api<{ garments: Record<string, unknown[]> }>("/takt")]);
      setRef(r);
      setTaktGarments((c && c.garments) || []);
      setTakt((t && t.garments) || {});
    } catch (e: any) {
      setErr(e.message);
    }
    setReady(true);
  }, []);
  useEffect(() => { load(); }, [load]);

  if (!isAdmin) return null;

  const withStudy = taktGarments.filter((g) => (takt[g.id] || []).length > 0).length;
  const activePeople = ref.operators.filter((o) => o.active);
  const skilled = activePeople.filter((o) => Object.values(ref.skills.levels[o.id] || {}).some((l) => Number(l) > 0)).length;
  const priced = ref.garments.filter((g) => parseFloat(g.price || "") > 0).length;
  const checks: Check[] = [
    { label: "Time studies", ok: taktGarments.length > 0 && withStudy === taktGarments.length, detail: withStudy + " of " + taktGarments.length + " garment types have times", fix: "Load the factory data above, or load benchmark times below for any garment without a study.", href: "/robot/takt" },
    { label: "Skills matrix", ok: activePeople.length > 0 && skilled === activePeople.length, detail: skilled + " of " + activePeople.length + " operators have skill levels", fix: "Import the skills matrix from Excel below.", href: "/robot/skills" },
    { label: "Machine register", ok: (ref.machineRegister || []).length > 0, detail: (ref.machineRegister || []).length + " machine types in the register", fix: "Load the factory data above.", href: "#machines" },
    { label: "Birthday calendar", ok: (ref.birthdays || []).length > 0, detail: (ref.birthdays || []).length + " birthdays", fix: "Load the factory data above.", href: "#operators" },
    { label: "Garment prices", ok: ref.garments.length > 0 && priced === ref.garments.length, detail: priced + " of " + ref.garments.length + " garment types have a price", fix: "Type the price per garment in Garment types. Costing and the cost of poor quality use it.", href: "#garments" },
  ];

  const loadBenchmark = async () => {
    if (!window.confirm("Fill the time study of every garment type that has none with benchmark operations and times? Garments that already have your own times are not touched.")) return;
    setMsg("");
    setErr("");
    setBench(null);
    setBusy(true);
    try {
      const r = await api<BenchmarkOut>("/takt/benchmark", { method: "POST" });
      forgetCached();
      await load();
      setBench(r);
      const written = r.garments.filter((g) => g.status !== "kept").length;
      setMsg("Benchmark times written for " + written + " garment types. " + r.libraryAdded.length + " new operations were added to the library.");
    } catch (e: any) {
      setErr(e.message);
    }
    setBusy(false);
  };

  return (
    <div>
      {err && <div className="mb-3 rounded border border-red-300 bg-red-50 p-2 text-sm text-red-800">{err}</div>}
      {msg && <div className="mb-3 rounded border border-green-300 bg-green-50 p-2 text-sm text-green-800">{msg}</div>}

      <div className={box}>
        <div className="mb-1 text-sm font-semibold">What the apps need before they are useful</div>
        <p className="mb-2 text-xs text-gray-500">Anything marked "to do" leaves a screen empty or a number blank somewhere else in the app.</p>
        {!ready ? <div className="text-sm text-gray-500">Checking...</div> : (
          <ul className="divide-y divide-gray-100 text-sm">
            {checks.map((c) => (
              <li key={c.label} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 py-1.5">
                <span className={"inline-block w-14 rounded px-2 py-0.5 text-center text-xs font-medium " + (c.ok ? "bg-green-100 text-green-800" : "bg-amber-100 text-amber-900")}>{c.ok ? "Done" : "To do"}</span>
                <span className="font-medium">{c.label}</span>
                <span className="text-xs text-gray-600">{c.detail}</span>
                {!c.ok && <span className="text-xs text-gray-500">{c.fix}</span>}
                {c.href && (c.href.startsWith("#") ? <a href={c.href} className="ml-auto text-xs underline">Open</a> : <Link href={c.href} className="ml-auto text-xs underline">Open</Link>)}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className={box}>
        <div className="mb-1 text-sm font-semibold">Benchmark times</div>
        <p className="mb-2 text-sm text-gray-600">
          For any garment type with no time study: a benchmark breakdown of operations from the {BRAND_NAME} skills matrix, with standard times set inside published industry ranges. Garments that already have times are not touched. Replace the estimates with measured times as they arrive (Production Robot, Takt times).
        </p>
        <button className="rounded border px-3 py-1.5 text-sm disabled:opacity-40" style={{ borderColor: red, color: red }} disabled={busy} onClick={loadBenchmark}>{busy ? "Loading..." : "Load benchmark times"}</button>
        {bench && (
          <div className="mt-3 text-xs text-gray-700">
            <div className="mb-1">
              {bench.garments.filter((g) => g.status === "kept").length > 0 && "Kept (own times): " + bench.garments.filter((g) => g.status === "kept").map((g) => g.name).join(", ") + ". "}
              {bench.notBenchmarked.length > 0 && "No benchmark for: " + bench.notBenchmarked.join(", ") + "."}
            </div>
            <table className="w-full max-w-3xl text-left">
              <thead className="text-gray-500"><tr><th className="pr-3">Garment</th><th className="pr-3">Operations</th><th className="pr-3">SMV</th><th className="pr-3">Per hour</th><th>Nobody skilled for</th></tr></thead>
              <tbody>
                {bench.garments.filter((g) => g.status !== "kept").map((g) => (
                  <tr key={g.name} className="border-t border-gray-100">
                    <td className="pr-3">{g.name}</td><td className="pr-3">{g.operations}</td><td className="pr-3">{g.smv.toFixed(2)}</td><td className="pr-3">{g.hourly}</td><td>{g.noSkill.length ? g.noSkill.join(", ") : "none"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {isAdmin && <SyncJobsImport />}

      <SkillsImport data={ref} onDone={async (m) => { setErr(""); setMsg(m); forgetCached(); await load(); }} onError={(m) => { if (m) setMsg(""); setErr(m); }} />
    </div>
  );
}
