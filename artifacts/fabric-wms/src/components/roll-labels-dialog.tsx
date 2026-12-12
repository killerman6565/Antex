import { useEffect, useMemo, useState } from "react";
import { Loader2, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { apiJson } from "@/lib/jobTypes";
import { LABEL_SIZES, labelsDocument, loadLabelSize, packSheets, printLabels, saveLabelSize, type LabelRoll } from "@/lib/rollLabel";

// Previews and prints the heat transfer labels for rolls. Give it Roll IDs (it loads the rolls) or the rolls themselves.
export function RollLabelsDialog({
  rollIds,
  rolls,
  title,
  onClose,
}: {
  rollIds?: string[];
  rolls?: LabelRoll[];
  title?: string;
  onClose: () => void;
}) {
  const [loaded, setLoaded] = useState<LabelRoll[] | null>(rolls || null);
  const [err, setErr] = useState("");
  const [sizeId, setSizeId] = useState(loadLabelSize().id);
  const [blocked, setBlocked] = useState(false);
  const size = LABEL_SIZES.find((s) => s.id === sizeId) || LABEL_SIZES[0];

  useEffect(() => {
    if (rolls || !rollIds) return;
    let gone = false;
    // Each roll once: a repeated ID would waste a sticker.
    const ids = Array.from(new Set(rollIds));
    Promise.all(ids.map((id) => apiJson("/api/rolls/" + encodeURIComponent(id)).catch(() => null)))
      .then((list) => {
        if (gone) return;
        const ok = list.filter(Boolean) as LabelRoll[];
        if (ok.length === 0) setErr("The rolls could not be loaded. Open the roll in Stock and print its label from there.");
        else {
          if (ok.length < ids.length) setErr((ids.length - ok.length) + " roll(s) could not be loaded and are not in the print.");
          setLoaded(ok);
        }
      })
      .catch((e) => !gone && setErr(String(e && e.message ? e.message : e)));
    return () => {
      gone = true;
    };
  }, [rollIds, rolls]);

  const per = size.perSheet || 1;
  const sheets = loaded ? packSheets(loaded, per) : [];
  const [sheetNo, setSheetNo] = useState(0);
  const shown = Math.min(sheetNo, Math.max(0, sheets.length - 1));
  const first = useMemo(() => (sheets.length ? labelsDocument(sheets[shown], size) : ""), [loaded, size, shown]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Printer className="h-4 w-4" /> {title || "Roll labels"}</DialogTitle>
          <DialogDescription>
            One label per roll with the Roll ID, a QR code and a barcode. On the 2 and 3 labels per sheet sizes, different rolls share a sheet in order. In the print window pick the label printer, set the paper size to the label size, margins to None and scale to 100%.
          </DialogDescription>
        </DialogHeader>

        {!loaded && !err && <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading rolls…</div>}
        {err && <div className="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">{err}</div>}

        {loaded && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-end gap-3">
              <label className="text-xs text-muted-foreground">
                Label size
                <select
                  className="mt-1 block h-9 rounded-md border border-input bg-background px-2 text-sm text-foreground"
                  value={sizeId}
                  onChange={(e) => {
                    setSizeId(e.target.value);
                    saveLabelSize(e.target.value);
                  }}
                  data-testid="select-label-size"
                >
                  {LABEL_SIZES.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </label>
              <div className="pb-2 text-sm">
                <b>{loaded.length} label{loaded.length === 1 ? "" : "s"} on {sheets.length} sheet{sheets.length === 1 ? "" : "s"}</b>
                {per > 1 && <> ({per} different rolls per sheet{loaded.length % per ? ", the last sheet has " + (loaded.length % per) : ""}; cut along the dashed lines)</>}
              </div>
            </div>
            {sheets.length > 1 && (
              <div className="flex items-center justify-center gap-3 text-sm">
                <Button variant="outline" size="sm" disabled={shown === 0} onClick={() => setSheetNo(shown - 1)}>Previous sheet</Button>
                <span>Sheet {shown + 1} of {sheets.length}: {sheets[shown].map((r) => r.rollId).join(", ")}</span>
                <Button variant="outline" size="sm" disabled={shown >= sheets.length - 1} onClick={() => setSheetNo(shown + 1)}>Next sheet</Button>
              </div>
            )}
            <div className="flex justify-center rounded bg-muted/40 p-3">
              <iframe title="Label preview" srcDoc={first} style={{ width: size.w * 3.78 + 4, height: (size.perSheet ? (size.pageH || size.h) : size.h) * 3.78 + 4, border: "1px solid #999", background: "#fff" }} />
            </div>
            {blocked && <div className="rounded border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800">The browser blocked the print window. Allow pop-ups for this site and press Print again.</div>}
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Close</Button>
          <Button disabled={!loaded || loaded.length === 0} onClick={() => setBlocked(!printLabels(loaded || [], size))} data-testid="button-print-labels">
            <Printer className="mr-1.5 h-4 w-4" /> Print {loaded ? loaded.length : ""} label{loaded && loaded.length === 1 ? "" : "s"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
