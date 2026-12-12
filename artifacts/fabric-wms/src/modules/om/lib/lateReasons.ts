// The late reasons list is set in Control Panel > Late reasons and comes with the config. This default is only used
// until the config has loaded. Keep it in step with DEFAULT_LATE_REASONS in api-server/src/om/controlPanel.ts.
export const DEFAULT_LATE_REASONS = [
  "Knock-on from an earlier step",
  "Customer approval late",
  "Sample or fit rejected",
  "Pattern rework",
  "Material late from supplier",
  "Trims late",
  "Line capacity full",
  "Machine breakdown",
  "Labour shortage",
  "Quality failure or rework",
  "Transport or booking delay",
  "Other",
];

export const KNOCK_ON_REASON = "Knock-on from an earlier step";

// The supplier scorecard and dashboard group late reasons by supplier. Old order reasons stay in these sets so
// earlier orders still count, and the shared-list wording is included.
export const MATERIAL_REASONS = ["Material delay", "Material shortage", "Reject material", "Material late from supplier"];
export const TRIM_REASONS = ["Trims shortage", "Trims delay", "Trims late"];

/** The reasons to offer: the shared list, plus a reason already saved that is no longer on it. */
export function reasonOptions(list: string[] | undefined, current?: string | null): string[] {
  const base = list && list.length ? list : DEFAULT_LATE_REASONS;
  return current && !base.includes(current) ? [current, ...base] : base;
}
