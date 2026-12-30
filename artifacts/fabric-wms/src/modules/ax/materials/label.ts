import { antexLogoSvg } from "../brand/logo";
import { openAndPrint } from "@/lib/orderForms";
import { PAGE_CSS, type PageProfile } from "@/lib/printKit";
import { code128Svg } from "@/lib/code128";

// The label for one lot of raw material: what it is, the supplier lot, the weight, where it sits, and a barcode of the lot label (RM-000012) so the store can scan it.
export type LotLabel = { label: string; code: string; name: string; lot: string; dyeLot?: string; kg: number; supplier?: string; location?: string; receivedAt?: string | null };
const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const PROFILE: Record<string, PageProfile> = { "100x50": "label-100x50", "100x150": "label-100x150", "50x25": "label-50x25" };

/** Prints `copies` identical labels (one for each pallet or carton). Returns false when the browser blocked the print window. */
export function printLotLabels(l: LotLabel, copies = 1, size = "100x150"): boolean {
  const profile = PROFILE[size] || "label-100x150"; const tiny = profile === "label-50x25", tall = profile === "label-100x150";
  const css = PAGE_CSS[profile] + "body{margin:0;font-family:Arial,sans-serif;color:#000}.l{page-break-after:always;box-sizing:border-box;padding:1mm}.l:last-child{page-break-after:auto}"
    + ".n{font-size:" + (tiny ? 7 : tall ? 16 : 10) + "pt;font-weight:700;line-height:1.15;padding-right:" + (tiny ? "0" : "24mm") + ";max-height:" + (tiny ? "3mm" : tall ? "20mm" : "8.6mm") + ";overflow:hidden}.m{font-size:" + (tiny ? 6 : tall ? 12 : 8) + "pt;line-height:1.25}.kg{font-size:" + (tiny ? 10 : tall ? 30 : 15) + "pt;font-weight:700}.bc svg{width:100%;height:" + (tiny ? "7mm" : tall ? "35mm" : "9mm") + "}";
  const when = l.receivedAt ? new Date(l.receivedAt).toLocaleDateString("en-ZA", { timeZone: "Africa/Johannesburg" }) : "";
  const one = "<div class='l' style='position:relative'>" + (tiny ? "" : "<div style='position:absolute;top:1mm;right:1.5mm'>" + antexLogoSvg(tall ? "7mm" : "4.5mm") + "</div>") + "<div class='n'>" + esc(l.name) + "</div><div class='m'>" + esc(l.code) + "</div>"
    + (tiny ? "" : "<div class='m'>Lot " + esc(l.lot) + (l.dyeLot ? " | Dye lot " + esc(l.dyeLot) : "") + (l.supplier ? " | " + esc(l.supplier) : "") + "</div><div class='m'>" + esc(l.location || "") + (when ? " | Received " + when : "") + "</div>")
    + "<div class='kg'>" + esc(l.kg) + " kg</div><div class='bc'>" + code128Svg(l.label, { module: 2, height: 40 }) + "</div><div class='m' style='text-align:center'>" + esc(l.label) + "</div></div>";
  return openAndPrint("Raw material label " + l.label, css, Array.from({ length: Math.max(1, Math.min(50, copies)) }, () => one).join(""), { fit: copies <= 1 }); // each label is sized to its own sticker; the fit-to-one-page zoom would shrink a run of copies to half size;
}
