import { useState } from "react";
import { createPortal } from "react-dom";
import { send } from "../shared";
import { Phone } from "lucide-react";
import { ActionTile, Big, useTab, useAct, Banner } from "../floor/ui";
import { tabletApi } from "../floor/offline";

// The big Call button on every tablet screen: choose who is needed, one tap. The call shows on the bell in the app and on the floor screen.
const KINDS: { key: string; word: string; icon: string; kind: "primary" | "plain" | "danger" | "amber" | "blue" }[] = [
  { key: "supervisor", word: "Supervisor", icon: "☎", kind: "blue" }, { key: "maintenance", word: "Maintenance", icon: "⚙", kind: "danger" },
  { key: "stores", word: "Stores", icon: "▣", kind: "primary" }, { key: "quality", word: "Quality", icon: "✔", kind: "amber" }, { key: "yarn", word: "Yarn out", icon: "◎", kind: "plain" },
];

export default function CallButton({ machine = "", tile }: { machine?: string; tile?: boolean }) {
  const { t, op } = useTab(); const [open, setOpen] = useState(false); const [sent, setSent] = useState(""); const a = useAct();
  const call = (key: string, word: string) => a.run(async () => {
    const r = await tabletApi<{ queued?: boolean }>("/calls", send("POST", { kind: key, machine, operator: op.label }));
    setSent(r.queued ? t("Saved on this tablet. It will be sent when there is signal.") : t("Call sent: {}", t(word)));
    window.setTimeout(() => { setSent(""); setOpen(false); }, 2200);
  });
  return (
    <>
      {tile ? <ActionTile icon={Phone} title={t("Call someone")} sub={t("Supervisor, stores, mechanic")} onClick={() => { setOpen(true); setSent(""); a.setErr(""); }} /> : <Big kind="danger" icon="☎" onClick={() => { setOpen(true); setSent(""); a.setErr(""); }} className="!min-h-[56px] !py-1 !text-lg">{t("Call")}</Big>}
      {open && createPortal(
        <div role="dialog" aria-modal="true" aria-label={t("Call for help")} className="fixed inset-0 z-40 overflow-y-auto bg-gray-100 p-3" onKeyDown={(e) => e.key === "Escape" && setOpen(false)}>
          <div className="mx-auto max-w-[800px]">
            <div className="mb-3 flex items-center gap-3"><h2 className="flex-1 text-3xl font-bold">{t("Who do you need?")}{machine ? " · " + machine : ""}</h2><Big icon="✕" onClick={() => setOpen(false)}>{t("Cancel")}</Big></div>
            <Banner err={a.err} />
            {sent && <div role="status" className="mb-3 rounded-xl border-4 border-green-700 bg-green-50 p-4 text-3xl font-bold">✔ {sent}</div>}
            <div className="grid gap-3 sm:grid-cols-2">{KINDS.map((k) => <Big key={k.key} kind={k.kind} icon={k.icon} disabled={a.busy || !!sent} onClick={() => void call(k.key, k.word)} className="!min-h-[96px] !text-3xl">{t(k.word)}</Big>)}</div>
          </div>
        </div>, document.body)}
    </>
  );
}
