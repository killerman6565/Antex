import { HelpTip } from "@/components/help-tip";

/** A small "i" next to a field. Tap it (or press Enter) to read the tip; Escape or tapping away closes it. Usage: <label>Tare <Tip text="The weight of the empty spool." /></label> */
export function Tip({ text }: { text: string; label?: string }) {
  return <HelpTip text={text} />;
}
