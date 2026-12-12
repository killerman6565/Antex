// Page profiles for everything the system prints. Factories have two kinds of printer: an A4 laser printer and a label printer, so every document is designed for one of these.
// A template picks a profile and uses its page css; openAndPrint (lib/orderForms.ts) then makes sure nothing runs off the page.
//
//   A4 portrait    the default for documents (job card, purchase order, invoice, delivery note)
//   A4 landscape   wide tables (the Board, the skills matrix, reports)
//   A5             short documents (put-away slip, goods received note); print two to an A4 sheet with { twoUp: true }
//   labels         roll and trim labels, bundle tickets, carton labels: 100 x 150 mm, 100 x 50 mm and 50 x 25 mm on a label printer, or several to an A4 sheet on plain paper
export type PageProfile = "a4" | "a4-landscape" | "a5" | "label-100x150" | "label-100x50" | "label-50x25";

export const PAGE_CSS: Record<PageProfile, string> = {
  "a4": "@page{size:A4 portrait;margin:12mm}",
  "a4-landscape": "@page{size:A4 landscape;margin:10mm}",
  "a5": "@page{size:A5 portrait;margin:8mm}",
  "label-100x150": "@page{size:100mm 150mm;margin:3mm}",
  "label-100x50": "@page{size:100mm 50mm;margin:2mm}",
  "label-50x25": "@page{size:50mm 25mm;margin:1mm}",
};

/** Labels on plain A4 paper: how many fit across and down for a label size, so a sheet of labels can be printed on any printer. */
export const LABELS_PER_A4: Record<"label-100x150" | "label-100x50" | "label-50x25", { across: number; down: number }> = {
  "label-100x150": { across: 2, down: 1 },
  "label-100x50": { across: 2, down: 5 },
  "label-50x25": { across: 3, down: 10 },
};

/** The css for a sheet of labels on A4 paper: a grid of cells the size of the label. Put one label's html in each `.lbl`. */
export function labelSheetCss(profile: "label-100x150" | "label-100x50" | "label-50x25"): string {
  const [w, h] = profile === "label-100x150" ? [100, 150] : profile === "label-100x50" ? [100, 50] : [50, 25];
  const g = LABELS_PER_A4[profile];
  // A4 is landscape for the 100 x 150 labels so two sit across the sheet
  const page = profile === "label-100x150" ? "@page{size:A4 landscape;margin:6mm}" : "@page{size:A4 portrait;margin:6mm}";
  return page + ".sheet{display:grid;grid-template-columns:repeat(" + g.across + "," + w + "mm);grid-auto-rows:" + h + "mm;gap:0}.lbl{width:" + w + "mm;height:" + h + "mm;overflow:hidden;box-sizing:border-box;border:0.2mm dashed #bbb;padding:1.5mm;page-break-inside:avoid}";
}
