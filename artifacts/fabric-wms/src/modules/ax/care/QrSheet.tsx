import { AntexLogo } from "../brand/logo";
import { useMemo, useState } from "react";
import { Btn, Notice } from "@/components/erp";
import { qrSvg } from "@/lib/qr";
import { DeptButtons } from "../shared";
import { useCareMachines } from "./common";
import { useLookups } from "../shared";

// A printable sheet of QR labels, one for each machine. The QR holds /tablet?machine=CODE: scanning it with the tablet camera opens that machine's screen.
const base = () => window.location.origin + String(import.meta.env.BASE_URL || "/").replace(/\/$/, "");
export default function QrSheet() {
  const { machines, err } = useCareMachines(); const { lookups } = useLookups(); const [dept, setDept] = useState(""); const [picked, setPicked] = useState<string[]>([]);
  const list = machines.filter((m) => !dept || m.dept === dept);
  const shown = picked.length ? list.filter((m) => picked.includes(m.code)) : list;
  const labels = useMemo(() => shown.map((m) => ({ m, svg: qrSvg(base() + "/tablet?machine=" + encodeURIComponent(m.code), { level: "M", quiet: 2 }) })), [shown]);
  const toggle = (c: string) => setPicked((p) => (p.includes(c) ? p.filter((x) => x !== c) : [...p, c]));
  return (
    <div>
      <div className="mb-3 space-y-2 print:hidden">
        <Notice>{err}</Notice>
        <div className="flex flex-wrap items-center gap-2">{lookups && <DeptButtons value={dept} onChange={(d) => { setDept(d); setPicked([]); }} departments={lookups.departments} />}<Btn onClick={() => window.print()} disabled={!shown.length}>Print {shown.length} label{shown.length === 1 ? "" : "s"}</Btn>{picked.length > 0 && <Btn kind="plain" onClick={() => setPicked([])}>Print all again</Btn>}</div>
        <p className="text-sm text-gray-600">Stick one on each machine. The tablet camera opens that machine when it scans the code. To print only some, tick them below (nothing ticked prints the whole department).</p>
        <div className="flex max-h-32 flex-wrap gap-1 overflow-y-auto rounded-xl border border-gray-200 bg-white shadow-sm p-2">{list.map((m) => <label key={m.code} className="flex items-center gap-1 rounded border border-gray-200 px-2 py-0.5 text-xs"><input type="checkbox" checked={picked.includes(m.code)} onChange={() => toggle(m.code)} />{m.code}</label>)}</div>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 print:grid-cols-3 print:gap-1">
        {labels.map(({ m, svg }) => (
          <div key={m.code} className="break-inside-avoid rounded border border-gray-400 p-2 text-center" style={{ pageBreakInside: "avoid" }}>
            <div className="mx-auto w-32" dangerouslySetInnerHTML={{ __html: svg }} role="img" aria-label={"QR code for " + m.code} />
            <div className="mt-1 text-2xl font-bold">{m.code}</div><div className="mt-0.5 flex justify-center"><AntexLogo height={12} colour="#000000" /></div><div className="text-xs text-gray-700">{m.name.replace(/ \(.*\)$/, "")}</div>
          </div>
        ))}
      </div>
      {!labels.length && <div className="rounded-xl border border-gray-200 bg-white shadow-sm p-6 text-sm text-gray-600">No machines to print.</div>}
    </div>
  );
}
