// Shared by the pages that answer questions: a question with its answer in a sentence, and a line with one button.
import type { ReactNode } from "react";
import { Card } from "@/components/erp";

export type Answer = "bad" | "warn" | "good" | "info";
const TONE: Record<Answer, string> = { bad: "text-red-700", warn: "text-amber-800", good: "text-green-800", info: "text-gray-900" };
export const LINE_BTN = "inline-flex min-h-[44px] pointer-coarse:min-h-12 shrink-0 items-center rounded-md border border-gray-300 bg-white px-3 text-sm font-medium hover:bg-gray-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary";

export const Line = ({ children, action }: { children: ReactNode; action?: ReactNode }) => <li className="flex flex-wrap items-center justify-between gap-2 py-2"><div className="min-w-0 flex-1 text-sm">{children}</div>{action}</li>;

export const Question = ({ title, answer, tone, children, lines }: { title: string; answer: string; tone: Answer; children?: ReactNode; lines?: ReactNode }) => (
  <Card title={title}>
    <p className={"mb-1 text-base font-semibold " + TONE[tone]}>{answer}</p>
    {children}
    {lines && <ul className="divide-y divide-gray-100">{lines}</ul>}
  </Card>
);
