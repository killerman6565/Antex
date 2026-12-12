// Fabric names are quality + colour (e.g. "Lauren White"). This list is only a fallback;
// the live list comes from the Fabric Catalogue in Settings.
export const FABRIC_TYPES = [
  "Kiki Black",
  "Lauren White",
  "Lauren Black",
  "Lauren Pink",
  "Lauren Blue",
  "Jay Jet Black",
  "Basil Black",
  "Jess Seafoam",
  "Scuba Black",
  "Swimwear Black",
  "Conti Navy",
  "Harbour SJ Royal Blue",
  "Harbour SJ Sky Blue",
];

// Dye lots are free text (supplier lot strings such as LOT 059 or BN122779), so there is no fixed list.

export const GARMENT_TYPES = [
  "Boxers/Shorts",
  "T-Shirts",
  "Chinos",
  "Dresses",
  "Jackets",
  "General",
] as const;

export type GarmentType = typeof GARMENT_TYPES[number];
