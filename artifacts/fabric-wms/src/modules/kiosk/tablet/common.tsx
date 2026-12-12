import { useState } from "react";
import { Done } from "@/modules/kiosk/tablet/ui";
import { useLang } from "@/lib/i18n";

// Shared by every floor tablet: the props each gets from the station page, a loading line, the message when no name is set, and the green tick or red cross that follows a save.
export type TabletProps = { who: string; setHomeHandler: (fn: (() => void) | null) => void };
export const Loading = () => { const { t } = useLang(); return <div className="flex h-full items-center justify-center text-3xl text-gray-500">{t("Loading…")}</div>; };
export const needName = "Touch the name button at the top and put your name in first.";

export function useDone() {
  const [done, setDone] = useState<{ text: string; error?: boolean } | null>(null);
  const el = done ? <Done text={done.text} error={done.error} onDone={() => setDone(null)} /> : null;
  return { el, say: (text: string, error?: boolean) => setDone({ text, error }) };
}
