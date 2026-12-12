import { useRecords } from "./qmsApi";

// The agenda of one meeting, from the lists in Settings, Quality. Used in the huddle, so the morning meeting has its agenda in front of it.
export function MeetingAgenda({ match, title }: { match: RegExp; title?: string }) {
  const { data: meetings = [] } = useRecords("meetings");
  const { data: agendas = [] } = useRecords("agendas");
  const meeting = meetings.find((m) => match.test(String(m.meeting)));
  if (!meeting) return null;
  const items = agendas.filter((a) => a.meeting === meeting.meeting).sort((a, b) => Number(a.no) - Number(b.no));
  if (items.length === 0) return null;
  const mins = items.reduce((s, a) => s + (Number(a.mins) || 0), 0);
  return (
    <div className="rounded border border-gray-200 bg-white p-3">
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
        <div className="text-sm font-semibold">{title || meeting.meeting}</div>
        <div className="text-xs text-gray-500">{mins} minutes</div>
      </div>
      {meeting.purpose ? <div className="mb-2 text-xs text-gray-500">{meeting.purpose}</div> : null}
      <table className="w-full text-sm">
        <thead className="text-left text-xs  text-gray-500"><tr><th className="py-1 pr-2">#</th><th className="py-1 pr-2">Item</th><th className="py-1 pr-2">Lead</th><th className="py-1 pr-2 text-right">Min</th><th className="py-1">What comes out</th></tr></thead>
        <tbody>
          {items.map((a) => (
            <tr key={a.id} className="border-t align-top">
              <td className="py-1 pr-2">{a.no}</td><td className="py-1 pr-2 font-medium">{a.item}</td><td className="py-1 pr-2">{a.lead}</td><td className="py-1 pr-2 text-right">{a.mins}</td><td className="py-1 text-xs text-gray-600">{a.output}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
