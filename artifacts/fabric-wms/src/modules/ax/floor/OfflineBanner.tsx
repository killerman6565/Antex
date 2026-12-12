import { useQueue, dismissRefused } from "./offline";
import { useTab } from "./ui";

// Shown on the tablet when saves are waiting for the signal, or one was refused after waiting. Nothing shows when everything has been sent.
export default function OfflineBanner() {
  const { t } = useTab(); const q = useQueue();
  if (q.waiting === 0 && q.online && q.refused.length === 0) return null;
  return (
    <div role="status" className={"flex flex-wrap items-center gap-3 border-b-4 px-3 py-2 text-xl " + (q.refused.length ? "border-red-600 bg-red-50 text-red-900" : "border-amber-500 bg-amber-100 text-amber-900")}>
      {!q.online && <b>⚠ {t("No signal")}.</b>}
      {q.waiting > 0 && <span className="font-semibold">{q.waiting === 1 ? t("1 save is waiting to be sent") : t("{} saves are waiting to be sent", q.waiting)}</span>}
      {q.waiting > 0 && <button type="button" disabled={q.sending} onClick={() => void q.retry()} className="min-h-[56px] rounded-xl border-2 border-amber-800 bg-white px-5 text-xl font-bold disabled:opacity-50">{q.sending ? t("Sending...") : t("Try again now")}</button>}
      {!q.online && q.waiting === 0 && <span>{t("You can keep working. Saves are kept on this tablet.")}</span>}
      {q.refused.map((r, i) => <span key={i} className="basis-full">✕ {t("Not accepted")}: {r.message}</span>)}
      {q.refused.length > 0 && <button type="button" onClick={dismissRefused} className="min-h-[56px] rounded-xl border-2 border-red-800 bg-white px-5 text-xl font-bold">{t("Done")}</button>}
    </div>
  );
}
