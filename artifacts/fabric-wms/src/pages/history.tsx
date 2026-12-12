import { useState } from "react";
import { useGetHistory, getGetHistoryQueryKey } from "@workspace/api-client-react";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Search, Download, ScrollText } from "lucide-react";
import { formatDateTime } from "@/lib/utils";
import { format } from "date-fns";

// Complete set matching all types the backend can produce
const TX_TYPES = [
  "RECEIPT",
  "ISSUE",
  "RETURN",
  "QUALITY",
  "REMNANT",
  "TRANSFER",
  "RELOCATE",
  "STOCKTAKE",
  "DISCREPANCY",
  "ADJUSTMENT",
];

const TYPE_COLOURS: Record<string, string> = {
  RECEIPT:     "bg-green-100 text-green-800 border-green-200",
  ISSUE:       "bg-blue-100 text-blue-800 border-blue-200",
  RETURN:      "bg-blue-100 text-blue-800 border-blue-200",
  QUALITY:     "bg-orange-100 text-orange-800 border-orange-200",
  REMNANT:     "bg-slate-100 text-slate-800 border-slate-200",
  TRANSFER:    "bg-amber-100 text-amber-800 border-amber-200",
  RELOCATE:    "bg-blue-100 text-blue-800 border-blue-200",
  STOCKTAKE:   "bg-green-100 text-green-800 border-green-200",
  DISCREPANCY: "bg-red-100 text-red-800 border-red-200",
  ADJUSTMENT:  "bg-red-100 text-red-800 border-red-200",
};

function typeColour(t: string) {
  return TYPE_COLOURS[t] ?? "bg-muted text-muted-foreground";
}

function exportCSV(rows: any[]) {
  const headers = ["Date/Time", "Roll ID", "Type", "Qty (m)", "Balance (m)", "Operator", "Notes"];
  const esc = (v: any) => {
    const s = String(v ?? "");
    return s.includes(",") || s.includes('"') || s.includes("\n")
      ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = rows.map(r => [
    esc(r.date),
    esc(r.rollId),
    esc(r.type),
    typeof r.qty === "number" ? r.qty.toFixed(1) : "",
    typeof r.balance === "number" ? r.balance.toFixed(1) : "",
    esc(r.operator),
    esc(r.notes),
  ].join(","));
  const csv = [headers.join(","), ...lines].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `fabric-history-${format(new Date(), "yyyy-MM-dd")}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export default function History() {
  const [search, setSearch] = useState("");
  const [type, setType] = useState<string>("ALL");

  const queryParams = {
    ...(search ? { search } : {}),
    ...(type !== "ALL" ? { type } : {}),
  };

  const { data: history, isLoading } = useGetHistory(queryParams, {
    query: { queryKey: getGetHistoryQueryKey(queryParams) },
  });

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Transaction Log</h1>
          <p className="text-muted-foreground text-sm">Immutable ledger of all inventory movements.</p>
        </div>
        <Button
          variant="outline"
          size="sm"
          className="gap-2 shrink-0"
          disabled={!history || history.length === 0}
          onClick={() => history && exportCSV(history)}
        >
          <Download className="h-4 w-4" />
          Export CSV
        </Button>
      </div>

      <Card>
        <CardContent className="p-4 flex flex-col sm:flex-row gap-4 items-center">
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search by Roll ID, operator, notes..."
              className="pl-9"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <Select value={type} onValueChange={setType}>
            <SelectTrigger className="w-[180px]">
              <SelectValue placeholder="Transaction Type" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All Types</SelectItem>
              {TX_TYPES.map(t => (
                <SelectItem key={t} value={t}>
                  {t}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {/* Row count shown once loaded */}
          {!isLoading && history !== undefined && (
            <span className="text-sm text-muted-foreground shrink-0">
              {history.length.toLocaleString()} {history.length === 1 ? "entry" : "entries"}
            </span>
          )}
        </CardContent>
      </Card>

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/50">
                <TableHead className="w-[180px]">Date / Time</TableHead>
                <TableHead className="w-[120px]">Roll ID</TableHead>
                <TableHead className="w-[140px]">Type</TableHead>
                <TableHead className="text-right">Qty (m)</TableHead>
                <TableHead className="text-right">Balance</TableHead>
                <TableHead>Operator</TableHead>
                <TableHead>Notes</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow>
                  <TableCell colSpan={7} className="h-32 text-center text-muted-foreground">
                    Loading ledger...
                  </TableCell>
                </TableRow>
              ) : !history || history.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="h-40 text-center">
                    <div className="flex flex-col items-center gap-3 text-muted-foreground">
                      <ScrollText className="h-8 w-8 opacity-20" />
                      <p className="text-sm font-medium">No transactions match your filters</p>
                      {(search || type !== "ALL") && (
                        <p className="text-xs">Try clearing the search or type filter.</p>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ) : (
                history.map((entry) => (
                  <TableRow key={entry.id} className="hover:bg-muted/30 font-mono text-sm">
                    <TableCell className="text-muted-foreground text-xs">
                      {formatDateTime(entry.date)}
                    </TableCell>
                    <TableCell className="font-semibold text-foreground">{entry.rollId}</TableCell>
                    <TableCell>
                      <Badge
                        variant="outline"
                        className={`text-[11px] h-5 px-1.5 rounded-sm ${typeColour(entry.type)}`}
                      >
                        {entry.type}
                      </Badge>
                    </TableCell>
                    <TableCell
                      className={`text-right font-semibold ${
                        (entry.qty as number) > 0
                          ? "text-green-600"
                          : (entry.qty as number) < 0
                          ? "text-red-600"
                          : ""
                      }`}
                    >
                      {(entry.qty as number) > 0 ? "+" : ""}
                      {(entry.qty as number) !== 0
                        ? (entry.qty as number).toFixed(1)
                        : "-"}
                    </TableCell>
                    <TableCell className="text-right">
                      {(entry.balance as number).toFixed(1)}
                    </TableCell>
                    <TableCell className="font-sans text-xs">{entry.operator}</TableCell>
                    <TableCell
                      className="font-sans text-xs text-muted-foreground truncate max-w-[240px]"
                      title={entry.notes ?? ""}
                    >
                      {entry.notes}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </Card>
    </div>
  );
}
