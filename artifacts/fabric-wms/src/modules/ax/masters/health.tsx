import { useState } from "react";
import { Link } from "wouter";
import { Btn, Card, Notice, useLoad } from "@/components/erp";
import { axApi, send } from "../shared";

type Finding = { key: string; title: string; how: string; ok: boolean; n: number; examples: { text: string; href: string }[] };
type Health = { at: string; problems: number; findings: Finding[] };

export default function HealthTab() {
  const { data, err, setData } = useLoad<Health>(() => axApi("/admin/health"), []);
  const [busy, setBusy] = useState(false); const [said, setSaid] = useState("");
  const now = async () => { setBusy(true); setSaid(""); try { setData(await axApi<Health>("/admin/health", send("POST", {}))); } catch (e) { setSaid(e instanceof Error ? e.message : "The check did not run."); } finally { setBusy(false); } };
  const old = data ? Date.now() - Date.parse(data.at) > 26 * 3600e3 : false;
  return (
    <div className="max-w-3xl">
      <Notice>{err || said}</Notice>
      <Card className="mb-3 p-4">
        <p className="text-2xl font-semibold">{!data ? "Checking..." : data.problems ? data.problems + (data.problems === 1 ? " sum does not add up" : " sums do not add up") : "Everything adds up"}</p>
        {data ? <p className="mt-1 text-sm text-gray-600">Checked {new Date(data.at).toLocaleString("en-ZA", { timeZone: "Africa/Johannesburg", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}. It runs again each night after the backup.</p> : null}
        {old ? <p className="mt-1 text-sm font-medium text-amber-800">That is more than a day old, so the nightly run has not happened. Check now, and tell BMA.</p> : null}
        <Btn type="button" className="mt-3 min-h-[44px]" disabled={busy} onClick={() => void now()}>{busy ? "Checking..." : "Check now"}</Btn>
      </Card>
      {(data?.findings || []).map((f) => (
        <Card key={f.key} className="mb-2 p-3">
          <p className="flex items-start justify-between gap-3"><span className="min-w-0"><span className="block text-sm font-semibold">{f.title}</span><span className="block text-xs text-gray-500">{f.how}</span></span>
            <span className={"shrink-0 text-sm font-medium " + (f.ok ? "text-green-800" : "text-red-700")}>{f.ok ? "Adds up" : f.n + " to look at"}</span></p>
          {f.ok ? null : <ul className="mt-2 space-y-1 border-t border-gray-100 pt-2 text-sm">{f.examples.map((x) => <li key={x.text}><Link href={x.href} className="text-primary underline">{x.text}</Link></li>)}{f.n > f.examples.length ? <li className="text-xs text-gray-500">And {f.n - f.examples.length} more.</li> : null}</ul>}
        </Card>
      ))}
    </div>
  );
}
