import type { ReactNode } from "react";

// A field or column name with a one-sentence explanation that shows when the pointer rests on it. The dotted underline tells
// the person there is an explanation. Used in Settings so nobody has to guess what SMV, yield or price mean.
export function Tip({ text, children }: { text: string; children: ReactNode }) {
  return (
    <span title={text} className="cursor-help border-b border-dotted border-gray-400">
      {children}
    </span>
  );
}
