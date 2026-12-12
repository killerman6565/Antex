import { AgendaItems, KpiList, MeetingList, ReasonCodes, TickSheets } from "./Registers";

// Settings, Quality: the lists that tell the quality dashboard and the inspection forms what to measure and what to ask.
export default function QualitySettings() {
  return (
    <div className="space-y-10">
      <section>
        <h2 className="mb-2 text-base font-semibold">What is measured, and who owns it</h2>
        <KpiList />
      </section>
      <section>
        <h2 className="mb-2 text-base font-semibold">Reason codes</h2>
        <ReasonCodes />
      </section>
      <section>
        <h2 className="mb-2 text-base font-semibold">Tick-sheets and audit sheets</h2>
        <TickSheets />
      </section>
      <section>
        <h2 className="mb-2 text-base font-semibold">Meetings</h2>
        <MeetingList />
      </section>
      <section>
        <h2 className="mb-2 text-base font-semibold">Meeting agendas</h2>
        <AgendaItems />
      </section>
    </div>
  );
}
