// Plain-words explanations of the short names used on screens. Hover (or press and hold) a column heading or field label that matches one of these and the explanation shows.
// Match is on the whole text of the label, ignoring case, brackets and a trailing "%".
const G: Record<string, string> = {
  "reject rate": "Rejected product as a share of everything made.",
  "rework rate": "Product done again as a share of everything made.",
  otif: "On time and in full: the share of orders delivered by the date and in the quantity agreed.",
  wip: "Work in progress: work that has been started and not yet finished.",
  "lead time": "Days from the start of a job to its finish.",
  "days of stock": "How many days the stock on hand would last at the current rate of use.",
  "landed cost": "The price of a material with freight, duty and other costs to get it to the factory.",
  changeover: "The time a machine is not running while it is set up for the next product.",
  uptime: "The time a machine ran, as a share of the time it should have run.",
};
const norm = (s: string) => s.toLowerCase().replace(/\(.*?\)/g, "").replace(/[%:]/g, "").replace(/\s+/g, " ").trim();
export function explain(label: unknown): string {
  return typeof label === "string" ? G[norm(label)] || "" : "";
}
