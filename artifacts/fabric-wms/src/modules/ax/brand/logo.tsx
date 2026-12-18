// The Antex mark as on their box label: three bars (outline, hatched, solid) and ANTEX CC in heavy italic.
// One vector, two uses: <AntexLogo /> on screen and antexLogoSvg() for the HTML of labels and printed documents.
// shortcut: redrawn from the label in the proposal, not from Antex's artwork file. Swap the paths below when they send the original.
const VB = "0 0 392 100";
const inner = (c: string, id: string) =>
  `<defs><pattern id="${id}" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="4.5" height="9" fill="${c}"/></pattern></defs>` +
  `<rect x="3" y="5" width="25" height="90" fill="none" stroke="${c}" stroke-width="6"/>` +
  `<rect x="46" y="5" width="25" height="90" fill="url(#${id})" stroke="${c}" stroke-width="6"/>` +
  `<rect x="89" y="2" width="27" height="96" fill="${c}"/>` +
  `<text x="138" y="82" font-family="'Arial Black','Helvetica Neue',Arial,sans-serif" font-weight="900" font-style="italic" font-size="84" textLength="252" lengthAdjust="spacingAndGlyphs" fill="${c}">ANTEX CC</text>`;

let n = 0;
/** The logo as an SVG string for print HTML. height is in CSS units, for example "8mm" or "28px". */
export function antexLogoSvg(height = "10mm", colour = "#000"): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${VB}" style="height:${height};width:auto;display:inline-block;vertical-align:middle" role="img" aria-label="Antex">${inner(colour, "ax-h" + n++)}</svg>`;
}

/** The logo on screen. colour defaults to the surrounding text colour. */
export function AntexLogo({ height = 28, colour = "currentColor", className = "" }: { height?: number; colour?: string; className?: string }) {
  const id = "ax-hatch-" + colour.replace(/[^a-z0-9]/gi, "");
  return <svg viewBox={VB} height={height} style={{ height, width: "auto" }} className={className} role="img" aria-label="Antex" dangerouslySetInnerHTML={{ __html: inner(colour, id) }} />;
}
