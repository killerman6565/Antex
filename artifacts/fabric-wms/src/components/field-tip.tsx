import type { ReactNode } from "react";
import { TipPopover } from "@/components/help-tip";

// A field or column name with a one-sentence explanation. The dotted underline tells the person there is an explanation; press or tap the name to read it (a mouse can rest on it too).
// Used in Settings so nobody has to guess what SMV, yield or price mean. Same behaviour as HelpTip, so it works on a tablet.
export function Tip({ text, children }: { text: string; children: ReactNode }) {
  return (
    <TipPopover text={text} className="cursor-help border-b border-dotted border-gray-500 p-0 text-left">
      {children}
    </TipPopover>
  );
}
