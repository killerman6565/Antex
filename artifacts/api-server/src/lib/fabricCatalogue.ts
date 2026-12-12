import { settingsDb, rollsDb } from "./stores/index.js";

// Fabric catalogue. A fabric QUALITY (e.g. Lauren) has one or more COLOURS.
// The flat fabric "type" name used everywhere else in the app (stock, pricing,
// thresholds, dashboards) is "<quality> <colour>", e.g. "Lauren White".
// Qualities and colours are archived, never deleted, so history stays linked.
export type FabricColour = { colour: string; code: string; archived?: boolean };
export type FabricQuality = {
  id: string;
  quality: string;
  code: string;
  cat: string;
  customer: string;
  composition: string;
  supplier: string;
  archived?: boolean;
  colours: FabricColour[];
};

// Defaults reflect the BMA stores book of 01/10/2026.
export const DEFAULT_CATALOGUE: FabricQuality[] = [
  { id: "q_kiki", quality: "Kiki", code: "KI", cat: "knit", customer: "Savanna Sportswear", composition: "95% polyester 5% spandex, P/D poly spun span knit 160gsm", supplier: "TA (import)", colours: [{ colour: "Black", code: "BK" }] },
  { id: "q_lauren", quality: "Lauren", code: "LA", cat: "knit", customer: "Savanna Sportswear", composition: "90% polyester 10% spandex dobby knit", supplier: "TA (import)", colours: [{ colour: "White", code: "WH" }, { colour: "Black", code: "BK" }, { colour: "Pink", code: "PK" }, { colour: "Blue", code: "BL" }] },
  { id: "q_jay", quality: "Jay", code: "JA", cat: "knit", customer: "Savanna Sportswear", composition: "", supplier: "", colours: [{ colour: "Jet Black", code: "BK" }] },
  { id: "q_basil", quality: "Basil", code: "BA", cat: "knit", customer: "Savanna Sportswear", composition: "Birdseye knit", supplier: "", colours: [{ colour: "Black", code: "BK" }] },
  { id: "q_jess", quality: "Jess", code: "JE", cat: "knit", customer: "Savanna Sportswear", composition: "Textured knit", supplier: "", colours: [{ colour: "Seafoam", code: "SF" }] },
  { id: "q_scuba", quality: "Scuba", code: "SC", cat: "knit", customer: "Savanna Sportswear", composition: "Scuba jacquard mesh", supplier: "", colours: [{ colour: "Black", code: "BK" }] },
  { id: "q_swim", quality: "Swimwear", code: "SW", cat: "swim", customer: "Savanna Sportswear", composition: "80% nylon 20% spandex", supplier: "Baywood Technologies", colours: [{ colour: "Black", code: "BK" }] },
  { id: "q_conti", quality: "Conti", code: "CT", cat: "woven", customer: "Harbour Workwear", composition: "Cotton twill CJ54/I", supplier: "Dagama Textile Company", colours: [{ colour: "Navy", code: "NV" }] },
  { id: "q_hestosj", quality: "Harbour SJ", code: "HS", cat: "knit", customer: "Harbour Workwear", composition: "Single jersey 180g combed cotton S1673", supplier: "Hammarsdale Knitting Company", colours: [{ colour: "Royal Blue", code: "RB" }, { colour: "Sky Blue", code: "SB" }] },
];

export async function getCatalogue(): Promise<FabricQuality[]> {
  const list = await settingsDb.get<FabricQuality[]>("fabric-catalogue");
  return Array.isArray(list) && list.length ? list : DEFAULT_CATALOGUE;
}

export function typeName(q: FabricQuality, c: FabricColour): string {
  return (q.quality + " " + c.colour).trim();
}

export function flatTypes(cat: FabricQuality[], includeArchived = false): string[] {
  const out: string[] = [];
  for (const q of cat) {
    if (q.archived && !includeArchived) continue;
    for (const c of q.colours || []) {
      if (c.archived && !includeArchived) continue;
      out.push(typeName(q, c));
    }
  }
  return out;
}

export function lookupType(cat: FabricQuality[], name: string): { q: FabricQuality; c: FabricColour } | null {
  const n = String(name || "").trim().toLowerCase();
  for (const q of cat) {
    for (const c of q.colours || []) {
      if (typeName(q, c).toLowerCase() === n) return { q, c };
    }
  }
  return null;
}

export function cleanCode(s: string, max = 4): string {
  return String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, max);
}

function pad(n: number, w: number): string {
  return String(n).padStart(w, "0");
}

const ID_RE = /^[A-Z0-9]+-[A-Z0-9]+-\d{2,}-\d{4,}$/;

// Roll ID = QUALITY-COLOUR-LOT-SEQUENCE, e.g. LA-BK-03-0012.
// LOT is a short index per quality/colour that maps to the full supplier dye
// lot stored on the roll (roll.colour). "00" = opening stock or unknown lot.
// SEQUENCE counts up per quality/colour and never reuses a number.
// catalogue: pass the catalogue when it is already loaded, so a receiving of many rolls reads it once and not once per roll.
export async function genRollCode(type: string, lot: string, catalogue?: FabricQuality[]): Promise<{ rollId: string; colCode: string; fabricCat: string }> {
  const cat = catalogue || (await getCatalogue());
  const hit = lookupType(cat, type);
  const qc = hit ? cleanCode(hit.q.code) || "OT" : cleanCode(type, 2) || "OT";
  const cc = hit ? cleanCode(hit.c.code) || "XX" : "XX";
  const prefix = qc + "-" + cc + "-";
  const family = (await rollsDb.findByRollIdPrefix(prefix)).filter((r: any) => ID_RE.test(String(r.rollId || "").replace(/-REM\d+$/, "")));

  const lotKey = String(lot || "").trim().toUpperCase();
  let lotIdx = "00";
  if (lotKey && lotKey !== "OPENING" && lotKey !== "UNKNOWN") {
    const match = family.find((r: any) => !r.isRemnant && String(r.colour || "").trim().toUpperCase() === lotKey);
    if (match) {
      lotIdx = String(match.rollId).split("-")[2];
    } else {
      let maxLot = 0;
      for (const r of family) {
        const v = parseInt(String(r.rollId).split("-")[2], 10);
        if (!isNaN(v) && v > maxLot) maxLot = v;
      }
      lotIdx = pad(maxLot + 1, 2);
    }
  }

  let maxSeq = 0;
  for (const r of family) {
    const v = parseInt(String(r.rollId).split("-")[3], 10);
    if (!isNaN(v) && v > maxSeq) maxSeq = v;
  }
  return { rollId: prefix + lotIdx + "-" + pad(maxSeq + 1, 4), colCode: qc, fabricCat: hit ? hit.q.cat : "other" };
}
