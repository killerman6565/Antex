import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Database, Download, Loader2 } from "lucide-react";
import { apiJson } from "@/lib/jobTypes";
import { buildXlsx } from "@/lib/xlsxLite";
import { downloadBytes } from "@/lib/importTemplate";

type ExportSheet = { name: string; rows: (string | number | null)[][] };

function stamp(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return p(d.getDate()) + "-" + p(d.getMonth() + 1) + "-" + d.getFullYear() + "_" + p(d.getHours()) + p(d.getMinutes());
}

export function DataExportCard() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<{ at: string; sheets: { name: string; rows: number }[] } | null>(null);

  async function run() {
    if (!window.confirm("This file contains prices and costs. Keep it safe and do not email it around. Continue?")) return;
    setBusy(true);
    setError("");
    try {
      const data: { generatedAt: string; sheets: ExportSheet[] } = await apiJson("/api/export/all");
      const bytes = buildXlsx(
        data.sheets.map((s) => ({
          name: s.name,
          rows: s.rows,
          widths: (s.rows[0] || []).map((_h, c) => Math.min(40, Math.max(10, ...s.rows.slice(0, 200).map((r) => String(r[c] ?? "").length + 2)))),
        }))
      );
      const now = new Date();
      downloadBytes(bytes, "BMA_MMS_export_" + stamp(now) + ".xlsx");
      setDone({ at: now.toLocaleString("en-GB"), sheets: data.sheets.map((s) => ({ name: s.name, rows: Math.max(0, s.rows.length - 1) })) });
    } catch (e: any) {
      setError(e.message || "Export failed");
    }
    setBusy(false);
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-sm font-medium flex items-center gap-2 text-muted-foreground"><Database className="h-4 w-4" /> Data Export</CardTitle>
        <p className="text-xs text-muted-foreground">
          Downloads everything in the system as one Excel file, with a sheet for rolls, history, receivings, discrepancies, jobs, deliveries, claims, products, fabrics, prices and settings.
          Use it as a manual backup (once a week is a good habit) or for your own analysis. It includes prices and costs, so only the owner should hold a copy.
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        <Button onClick={run} disabled={busy}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <><Download className="h-4 w-4 mr-1" /> Download all data (Excel)</>}</Button>
        {error && <div className="text-xs text-destructive">{error}</div>}
        {done && (
          <div className="text-xs text-muted-foreground space-y-1">
            <div>Exported {done.at}. Rows per sheet:</div>
            <div className="flex flex-wrap gap-x-4 gap-y-0.5">{done.sheets.filter((s) => s.name !== "About").map((s) => <span key={s.name}>{s.name}: <b>{s.rows}</b></span>)}</div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
