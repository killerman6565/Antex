import { useLookups } from "../shared";

// Small helpers the care screens share.
export const MODE_GROUPS: Record<string, string> = { knit: "Knitting machine", weave: "Loom", braid: "Braider", warp: "Warper", wind: "Winder", "": "Any machine" };
/** A value from a datetime-local input (local clock, which is South African time on the factory PCs) as an ISO string for the API. */
export const isoOf = (v: string) => (v ? new Date(v).toISOString() : undefined);
/** Now as the text a datetime-local input wants. */
export const localNow = (offsetMin = 0) => { const d = new Date(Date.now() + offsetMin * 60000); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
export const mins = (m: number) => (m < 60 ? m + " min" : Math.floor(m / 60) + " h " + String(m % 60).padStart(2, "0") + " min");

/** Every machine that can break (packing stations are left out). */
export function useCareMachines() {
  const { lookups, err, deptName } = useLookups();
  return { machines: (lookups?.machines || []).filter((m) => m.active && m.kind !== "packing"), err, deptName };
}

export function MachineSelect({ value, onChange, id, label = "Machine", allowAll }: { value: string; onChange: (v: string) => void; id: string; label?: string; allowAll?: boolean }) {
  const { machines, deptName } = useCareMachines();
  const depts = [...new Set(machines.map((m) => m.dept))];
  return (
    <label className="block text-sm" htmlFor={id}><span className="mb-0.5 block text-xs font-medium text-gray-500">{label}</span>
      <select id={id} className="w-full rounded border border-gray-300 bg-white px-2 py-1.5 text-sm" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{allowAll ? "All machines" : "Choose a machine"}</option>
        {depts.map((d) => <optgroup key={d} label={deptName(d)}>{machines.filter((m) => m.dept === d).map((m) => <option key={m.code} value={m.code}>{m.code}{m.name && m.name !== m.code ? " · " + m.name.replace(/ \(.*\)$/, "") : ""}</option>)}</optgroup>)}
      </select>
    </label>
  );
}
