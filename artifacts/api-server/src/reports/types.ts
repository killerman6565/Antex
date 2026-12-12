// One report: what it is called, which module it belongs to, its columns and filters, and a function that returns every row. The router does the filtering by search text,
// sorting, grouping with subtotals, paging and CSV, so every report behaves the same way.
export type ColType = "text" | "number" | "money" | "date" | "pct";
export type Col = { key: string; label: string; type?: ColType; sum?: boolean };
export type FilterDef = { key: string; label: string; type: "text" | "date" | "select"; options?: string[] };
export type Report = {
  key: string; title: string; module: string; group: "standard" | "insight"; description: string; perm: string;
  columns: Col[]; filters: FilterDef[]; defaultSort?: { key: string; dir: "asc" | "desc" };
  run: (f: Record<string, string>) => Promise<Record<string, any>[]>;
};
export const FROM_TO: FilterDef[] = [{ key: "from", label: "From", type: "date" }, { key: "to", label: "To", type: "date" }];
