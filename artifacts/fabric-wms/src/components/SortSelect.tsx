// One small control for choosing how a list is ordered. Every list keeps a sensible default (work still to do: soonest due first; history: newest first; stock: oldest first, because the oldest is issued first),
// and this lets a person change it for the list in front of them.
export type SortOption = { value: string; label: string };
export function SortSelect({ value, onChange, options, className = "", label = "Sort" }: { value: string; onChange: (v: string) => void; options: SortOption[]; className?: string; label?: string }) {
  return (
    <label className={"inline-flex items-center gap-1.5 text-sm text-gray-600 " + className}>
      <span className="whitespace-nowrap">{label}</span>
      <select aria-label={label} data-testid="sort-select" className="h-9 rounded-md border border-gray-300 bg-white px-2 text-sm text-gray-900" value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </label>
  );
}
