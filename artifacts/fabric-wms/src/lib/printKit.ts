import { sayHtml } from "@/lib/words";
// Page profiles for everything the system prints. Factories have two kinds of printer: an A4 laser printer and a label printer, so every document is designed for one of these.
// A template picks a profile and uses its page css; openAndPrint (below) then makes sure nothing runs off the page.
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

const esc = (s: unknown) => String(s === undefined || s === null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// The printable area of the page the css asks for, in millimetres: A3, A4 or A5 (portrait or landscape) or a label size written as "size: 100mm 150mm", less the margin.
// Every printed document goes through here, so the same fitting rules apply to all of them.
function printArea(css: string): { w: number; h: number } {
  const margin = css.match(/@page\s*\{[^}]*?margin:\s*([0-9.]+)mm/i);
  const m = margin ? parseFloat(margin[1]) : 10;
  const custom = css.match(/@page\s*\{[^}]*?size:\s*([0-9.]+)mm\s+([0-9.]+)mm/i);
  if (custom) return { w: parseFloat(custom[1]) - 2 * m, h: parseFloat(custom[2]) - 2 * m };
  const size = css.match(/@page\s*\{[^}]*?size:\s*(A3|A4|A5)\s*(landscape|portrait)?/i);
  const kind = size ? size[1].toUpperCase() : "A4";
  const landscape = !!size && (size[2] || "").toLowerCase() === "landscape";
  const [short, long] = kind === "A3" ? [297, 420] : kind === "A5" ? [148, 210] : [210, 297];
  return { w: (landscape ? long : short) - 2 * m, h: (landscape ? short : long) - 2 * m };
}

/**
 * Opens a print window and prints.
 *  - Nothing is ever wider than the page: if the content is wider than the printable width it is shrunk to fit (it used to run off the right edge).
 *  - With fit, a one-page form is also shrunk to fit one page in height.
 *  - With twoUp, a short document (less than half a page) is printed twice on the one sheet with a cut line, for the copy that goes with the goods and the copy kept in the office,
 *    instead of using a third of a sheet and wasting the rest.
 */
export function openAndPrint(title: string, css: string, html: string, opts: { fit?: boolean; twoUp?: boolean } = {}): boolean {
  const body = sayHtml(html);
  const w = window.open("", "_blank");
  if (!w) return false;
  w.document.open();
  w.document.write("<!doctype html><html><head><meta charset='utf-8'><title>" + esc(title) + "</title><style>img{max-width:100%}table{max-width:100%}" + css + "</style></head><body><div id='doc'>" + body + "</div></body></html>");
  w.document.close();
  w.focus();
  setTimeout(() => {
    try {
      const mm = 96 / 25.4;
      const area = printArea(css);
      const b = w.document.body;
      const have = Math.floor(area.h * mm) - 4;
      b.style.width = Math.floor(area.w * mm) + "px";
      // too wide for the page: shrink the whole document to the page width
      const wide = Math.max(b.scrollWidth, w.document.documentElement.scrollWidth);
      if (wide > Math.floor(area.w * mm) + 2) {
        const z = Math.max(0.4, (area.w * mm) / wide);
        (b.style as any).zoom = String(z);
        b.style.width = Math.floor((area.w * mm) / z) + "px";
      }
      if (opts.twoUp) {
        const doc = w.document.getElementById("doc");
        if (doc && b.scrollHeight * (Number((b.style as any).zoom) || 1) <= have / 2) {
          doc.innerHTML = "<div style='height:" + Math.floor(have / 2 / (Number((b.style as any).zoom) || 1)) + "px;overflow:hidden'>" + doc.innerHTML + "</div><div style='border-top:1px dashed #888;margin:2mm 0;text-align:center;font-size:9px;color:#888'>cut here</div><div style='height:" + Math.floor(have / 2 / (Number((b.style as any).zoom) || 1)) + "px;overflow:hidden'>" + doc.innerHTML + "</div>";
        }
      }
      if (opts.fit) {
        const need = b.scrollHeight;
        if (need > have) {
          const z0 = Number((b.style as any).zoom) || 1;
          const z = Math.max(0.5, (have / need) * z0);
          (b.style as any).zoom = String(z);
          b.style.width = Math.floor((area.w * mm) / z) + "px";
        }
      }
      w.print();
    } catch {
      /* the person can print from the window */
    }
  }, 400);
  return true;
}
