import { useEffect, useState } from "react";
import { axApi } from "./shared";
import { asLabelSize, printRunLabel, type RunLabel } from "./labels";
import { Big, useTab } from "./floor/ui";

/**
 * Print the run label of a job. The label is fetched when the button shows, so printing happens on the tap itself and a pop-up blocker does not stop it.
 * When it cannot be made the reason shows instead of a dead button.
 */
export function RunLabelButton({ jobId, size, big }: { jobId: number; size?: unknown; big?: boolean }) {
  const [d, setD] = useState<{ label?: RunLabel; why?: string } | null>(null); const [msg, setMsg] = useState("");
  useEffect(() => { let live = true; setD(null); setMsg(""); axApi<{ label?: RunLabel; why?: string }>("/packing/run-label/" + jobId).then((r) => { if (live) setD(r); }).catch(() => {}); return () => { live = false; }; }, [jobId]);
  if (!d) return null;
  if (!d.label) return <p className={big ? "text-lg text-gray-600" : "text-sm text-gray-600"}>{d.why}</p>;
  const print = () => setMsg(printRunLabel(d.label!, asLabelSize(size)) ? "" : "The label did not print (a pop-up was blocked or the sticker size was not confirmed).");
  return (
    <div>
      {big ? <BigPrint onClick={print} /> : <button type="button" className="min-h-[40px] rounded-lg border border-gray-300 bg-white px-3 text-sm font-medium hover:bg-gray-50 pointer-coarse:min-h-12" onClick={print}>Print run label</button>}
      {msg && <p className="mt-1 text-sm text-red-700" role="alert">{msg}</p>}
    </div>
  );
}
function BigPrint({ onClick }: { onClick: () => void }) { const { t } = useTab(); return <Big kind="blue" className="w-full" onClick={onClick}>{t("Print run label")}</Big>; }
