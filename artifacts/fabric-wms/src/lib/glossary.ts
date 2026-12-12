// Plain-words explanations of the short names used on screens. Hover (or press and hold) a column heading or field label that matches one of these and the explanation shows.
// Match is on the whole text of the label, ignoring case, brackets and a trailing "%".
const G: Record<string, string> = {
  smv: "Standard minute value: the minutes a trained operator should take to make one garment. Efficiency is measured against it.",
  "standard minutes": "The minutes of work earned: units made times the minutes one unit should take.",
  "on standard": "Efficiency measured on standard minutes, after taking off lost time the line could not control.",
  "efficiency on standard": "Standard minutes earned divided by the minutes people were at work, less lost time outside the line's control.",
  oee: "Good units times the SMV, divided by the minutes people were at work. Good units are the output less rejects and reworks. The same as efficiency multiplied by quality.",
  "gross efficiency": "Standard minutes earned (units times SMV) divided by the minutes people were at work. Nothing is taken off for lost time.",
  availability: "The share of the minutes at work that were not lost to recorded stoppages.",
  performance: "Standard minutes earned divided by the minutes at work that were not lost to stoppages.",
  quality: "Good units divided by total output. Good units are the output less rejects and reworks. Also called first time right.",
  "quality first time right": "Good units divided by total output. Good units are the output less rejects and reworks.",
  "reject rate": "Rejected units divided by total output.",
  "rework rate": "Reworked units divided by total output.",
  dhu: "Defects per hundred units examined. Lower is better.",
  aql: "Acceptable quality level: the share of defects in a sample that a customer will accept, used to pass or fail a lot.",
  otif: "On time and in full: the share of orders delivered by the date and in the quantity agreed.",
  wip: "Work in progress: cut work that has been started and not yet finished.",
  grv: "Goods received voucher: the record that an order for materials or trims arrived, and how much.",
  asn: "Advance shipping notice: what a supplier says is on its way, before it arrives.",
  ppo: "Production purchase order: an order placed with a contractor to make garments.",
  cmt: "Cut, make and trim: a contractor sews garments from cloth and trims you supply.",
  rtv: "Return to vendor: sending materials back to the supplier for credit.",
  copq: "Cost of poor quality: what rejects, rework and returns cost in rand.",
  nc: "Non-conformance: something that did not meet the standard and needs a fix that is checked.",
  sku: "Stock keeping unit: one style in one colour and one size.",
  "present minutes": "Minutes people were at work: people at work times the hours scored.",
  "off-standard minutes": "Lost minutes for reasons the line could not fix, such as a power cut.",
  takt: "The time one garment must be finished in to meet customer demand.",
  "lead time": "Days from the start of a job step to its finish.",
  "cash cycle": "Days to get paid, plus days of stock, less days to pay suppliers: how long cash is tied up.",
  "landed cost": "The price of a material with freight, duty and other costs to get it to the factory.",
  "days of stock": "How many days the stock on hand would last at the current rate of use.",
  "unaccounted": "Time people were at work that nobody can explain: slower than standard, waiting, or not recorded.",
  "changeover": "The time lost changing a line from one style to the next.",
  "critical path": "The steps a job must go through, in order, each with a target date.",
  "projection": "A customer's forecast for a month. Orders use it up as they arrive.",
};
const norm = (s: string) => s.toLowerCase().replace(/\(.*?\)/g, "").replace(/[%:]/g, "").replace(/\s+/g, " ").trim();
export function explain(label: unknown): string {
  return typeof label === "string" ? G[norm(label)] || "" : "";
}
