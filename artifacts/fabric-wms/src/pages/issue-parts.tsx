import { z } from "zod";
import { RollThumb } from "@/components/roll-thumb";
import { Badge } from "@/components/ui/badge";
import { ChevronRight } from "lucide-react";

// The form shapes, reason lists and the roll row used by the Issue and return page.

export const issueSchema = z.object({
  qty: z.coerce.number().min(0.1, "Must issue at least 0.1m"),
  operator: z.string().min(1, "Operator required"),
  cutOrder: z.string().optional(),
  date: z.string().min(1, "Date required"),
});

export const RETURN_REASONS = [
  "Shading Issue",
  "Fabric Flaw",
  "Remnant",
  "Rework",
  "Incorrect Material",
  "Line Stoppage",
  "Incorrect Meterage Issue / Used",
] as const;

export const QUALITY_REASONS = new Set(["Shading Issue", "Fabric Flaw", "Remnant"]);

export const returnSchema = z.object({
  qty: z.coerce.number().min(0.1, "Must return at least 0.1m"),
  operator: z.string().min(1, "Operator required"),
  reason: z.string().min(1, "Reason required"),
  notes: z.string().optional(),
  date: z.string().min(1, "Date required"),
});

export const STATUS_COLORS: Record<string, string> = {
  ok: "bg-green-100 text-green-800 border-green-200 dark:bg-green-900/30 dark:text-green-400",
  low: "bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-900/30 dark:text-amber-400",
  out: "bg-red-100 text-red-800 border-red-200 dark:bg-red-900/30 dark:text-red-400",
};

export function RollRow({ roll, onSelect }: { roll: any; onSelect: () => void }) {
  const STATUS_COLORS: Record<string, string> = {
    ok: "bg-green-100 text-green-800 border-green-200",
    low: "bg-amber-100 text-amber-800 border-amber-200",
    out: "bg-red-100 text-red-800 border-red-200",
  };
  const LOC_COLORS: Record<string, string> = {
    Verulam: "bg-green-100 text-green-800 border-green-200",
    Durban: "bg-amber-100 text-amber-800 border-amber-200",
    Umkomaas: "bg-blue-100 text-blue-800 border-blue-200",
  };

  return (
    <button
      type="button"
      onClick={onSelect}
      className="w-full flex items-center justify-between px-4 py-3 text-left hover:bg-muted/40 transition-colors group"
    >
      <div className="flex items-center gap-3 flex-1 min-w-0">
        <RollThumb photoPath={roll.photoPath} rollId={roll.rollId} size="sm" />
        <span className="font-mono font-semibold text-sm shrink-0">{roll.rollId}</span>
        <span className="text-sm text-muted-foreground truncate">{roll.type} · {roll.colour}</span>
      </div>
      <div className="flex items-center gap-3 shrink-0">
        <Badge variant="outline" className={`text-[11px] font-semibold  h-5 ${STATUS_COLORS[roll.status] || ""}`}>
          {roll.status}
        </Badge>
        <span className="font-mono text-sm font-semibold">{roll.remain}m</span>
        <ChevronRight className="h-4 w-4 text-muted-foreground group-hover:text-foreground transition-colors" />
      </div>
    </button>
  );
}
