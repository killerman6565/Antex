import { Link } from "wouter";
import { Inspections } from "@/modules/om/components/qms/Inspections";

// Where the checks are done and where failures are followed up, on one page: the forms across the top, a red tile to raise a non-conformance,
// and one list below with inspections and non-conformances together (a non-conformance is red and opens its own page). The quality
// dashboard is the backbone; this page feeds it. The checks are also reachable where the work is done (Quality for this order on the
// critical path), and rejects and reworks are entered at End of shift in the Production Robot. Reason codes, tick-sheets and audit sheets
// are set up in Settings, Quality.
export default function Qms() {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-2xl font-semibold">Inspections</h1>
          <p className="text-sm text-muted-foreground">The checks done on the way from inbound fabric to dispatch, and what happens when one fails.</p>
        </div>
        <div className="flex gap-3 text-sm">
          <Link href="/quality/dashboard" className="underline">Quality dashboard</Link>
          <Link href="~/settings#quality" className="underline">Settings, Quality</Link>
        </div>
      </div>
      <Inspections />
    </div>
  );
}