import { PageHead } from "@/components/erp";
import { ReportGrid } from "@/components/ReportGrid";

// Every open job with its predicted delivery, the days late, the cause and who should act: the Jobs at risk report, here for the weekly meeting.
export default function Risk() {
  return <div className="p-4 md:p-6"><PageHead title="Jobs at risk" sub="The prediction is the same one the job page and the planning board use." /><ReportGrid reportKey="jobs_at_risk" /></div>;
}
