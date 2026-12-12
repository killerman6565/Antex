// Code 128 (set B) barcode as SVG, no dependencies. Handles printable ASCII, which covers roll IDs such as SJ-WH1-0042-REM1.
// Laser scanners and old handhelds read this where they cannot read a QR code.

// Bar and space widths for symbol values 0 to 106 (start A, B, C are 103 to 105; stop is 106). Each row sums to 11 modules.
const PATTERNS: string[] = [
  "212222", "222122", "222221", "121223", "121322", "131222", "122213", "122312", "132212", "221213",
  "221312", "231212", "112232", "122132", "122231", "113222", "123122", "123221", "223211", "221132",
  "221231", "213212", "223112", "312131", "311222", "321122", "321221", "312212", "322112", "322211",
  "212123", "212321", "232121", "111323", "131123", "131321", "112313", "132113", "132311", "211313",
  "231113", "231311", "112133", "112331", "132131", "113123", "113321", "133121", "313121", "211331",
  "231131", "213113", "213311", "213131", "311123", "311321", "331121", "312113", "312311", "332111",
  "314111", "221411", "431111", "111224", "111422", "121124", "121421", "141122", "141221", "112214",
  "112412", "122114", "122411", "142112", "142211", "241211", "221114", "413111", "241112", "134111",
  "111242", "121142", "121241", "114212", "124112", "124211", "411212", "421112", "421211", "212141",
  "214121", "412121", "111143", "111341", "131141", "114113", "114311", "411113", "411311", "113141",
  "114131", "311141", "411131", "211412", "211214", "211232", "2331112",
];

const START_B = 104;
const STOP = 106;

/** The symbol values (start, characters, check digit, stop) for a text. Throws on characters outside printable ASCII. */
export function code128Values(text: string): number[] {
  const values: number[] = [START_B];
  let sum = START_B;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c < 32 || c > 126) throw new Error("Code 128 set B cannot hold the character at position " + (i + 1));
    const v = c - 32;
    values.push(v);
    sum += v * (i + 1);
  }
  values.push(sum % 103);
  values.push(STOP);
  return values;
}

/** The barcode as an SVG string. width is the narrowest bar in px; height is the bar height in px. */
export function code128Svg(text: string, opts: { module?: number; height?: number; quiet?: number; className?: string } = {}): string {
  const m = opts.module || 2;
  const h = opts.height || 60;
  const quiet = opts.quiet === undefined ? 10 : opts.quiet;
  const values = code128Values(text);
  let x = quiet * m;
  let bars = "";
  for (const v of values) {
    const p = PATTERNS[v];
    for (let i = 0; i < p.length; i++) {
      const w = (p.charCodeAt(i) - 48) * m;
      if (i % 2 === 0) bars += "M" + x + " 0h" + w + "v" + h + "h-" + w + "z";
      x += w;
    }
  }
  const total = x + quiet * m;
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + total + " " + h + '" preserveAspectRatio="none" shape-rendering="crispEdges"' +
    (opts.className ? ' class="' + opts.className + '"' : "") +
    '><rect width="100%" height="100%" fill="#fff"/><path d="' + bars + '" fill="#000"/></svg>'
  );
}

/** Pulls a roll ID out of what a scanner or camera returned: a plain ID, or a link that carries ?rollId=. */
export function rollIdFromScan(raw: string): string {
  const s = String(raw || "").trim();
  if (!s) return "";
  try {
    if (/^https?:\/\//i.test(s)) {
      const u = new URL(s);
      const id = u.searchParams.get("rollId") || u.searchParams.get("roll");
      if (id) return id.trim().toUpperCase();
    }
  } catch {
    /* not a link */
  }
  return s.toUpperCase();
}
