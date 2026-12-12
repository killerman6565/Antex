// The 5S audit sheet as it is printed at BMA. Five sections of five questions, each scored 0 to 4.
// The left edge of the photographed sheet was cut off, so the start of some questions is reconstructed from the
// visible text. Edit the wording here if the printed sheet reads differently.

export type S5Section = { key: string; name: string; subtitle: string; questions: string[] };

export const S5_SCORES: { n: number; label: string }[] = [
  { n: 4, label: "Total compliance" },
  { n: 3, label: "Significant compliance" },
  { n: 2, label: "Some compliance" },
  { n: 1, label: "Very little compliance" },
  { n: 0, label: "No compliance" },
];

export const S5_SECTIONS: S5Section[] = [
  {
    key: "sort",
    name: "Sort",
    subtitle: "Determine status needed and improve the rest",
    questions: [
      "Have all unnecessary items (tools, equipment, boxes etc.) been removed from the area?",
      "Are remaining items (tools, equipment, trolleys etc.) neatly arranged?",
      "Is equipment in the most convenient location? Are tools at hand and workstations easy to access?",
      "Do cupboards, storage cabinets and other enclosed areas only contain essential items?",
      "Is the quarantine area properly managed? (no quarantine area, score zero)",
    ],
  },
  {
    key: "set",
    name: "Set in order",
    subtitle: "A place for everything and everything in its place",
    questions: [
      "Are storage areas clearly defined with location indicators etc. fully marked?",
      "Are shadow boards, tool lockers and other storage systems used where possible?",
      "Are walkways and storage clean, unobstructed and clearly marked?",
      "Are personal belongings stored in the lockers provided? (if no lockers, must be stored tidily in an allocated area)",
      "Safety equipment: are fire extinguishers and other equipment in place and correct?",
    ],
  },
  {
    key: "shine",
    name: "Shine",
    subtitle: "Organising and sorting, or try to keep it organised",
    questions: [
      "Is the area kept clean, tidy and in a good state of repair?",
      "Is equipment clean and tidy, free from build up of dust or visible leaks or preventable spillages?",
      "Are the bins properly maintained and regularly emptied?",
      "Station condition: are all items present? (if no station, score zero)",
      "Is cleaning equipment clean and of a good and presentable standard?",
    ],
  },
  {
    key: "standardise",
    name: "Standardise",
    subtitle: "Make sure standards are maintained",
    questions: [
      "Is lighting and heating adequate for the work conducted? Any roof leaks?",
      "Have buffer levels been established, clearly marked and in use?",
      "Is information vital for work to be carried out available? (SOPs, schedules, clean and check sheets etc.)",
      "Are notice boards up to date and relevant? (not including the 5S notice board)",
      "Workplace standards: are these up to date and relevant for the area?",
    ],
  },
  {
    key: "sustain",
    name: "Sustain",
    subtitle: "Maintaining standards and constantly seeking to improve",
    questions: [
      "Is a board available and used? Are audit results displayed? (not limited to 5S)",
      "Is the board up to date and regularly reviewed? (if no board exists = 0)",
      "Have improvement action suggestions been actioned?",
      "Has the standard in the area been properly policed and maintained or improved?",
      "Employees: can the people in the area explain the benefits of 5S?",
    ],
  },
];

export const S5_PER_SECTION = 5;
export const S5_MAX = S5_SECTIONS.length * S5_PER_SECTION * 4;

export type S5Data = {
  area: string;
  day: string;
  auditor: string;
  who: string;
  company: string;
  scores: (number | null)[][];
  comments: string[];
  subtotals: number[];
  total: number;
  complete: boolean;
};

export const emptyScores = (): (number | null)[][] => S5_SECTIONS.map(() => Array.from({ length: S5_PER_SECTION }, () => null));
export const emptyComments = (): string[] => S5_SECTIONS.map(() => "");

export function subtotal(row: (number | null)[]): number {
  return row.reduce<number>((a, v) => a + (v === null ? 0 : v), 0);
}

export function totalOf(scores: (number | null)[][]): number {
  return scores.reduce((a, row) => a + subtotal(row), 0);
}

export function answeredOf(scores: (number | null)[][]): number {
  return scores.reduce((a, row) => a + row.filter((v) => v !== null).length, 0);
}
