import { Register, type Col } from "./Register";
import { useRecords } from "./qmsApi";

// The lists behind the quality dashboard and the inspection forms. They are edited in Settings, Quality.

export function kpiTone(value: number | null, target: string, direction: string): string {
  const t = parseFloat(target);
  if (value === null || !Number.isFinite(t)) return "text-muted-foreground";
  const ok = direction === "lower" ? value <= t : value >= t;
  return ok ? "text-green-800" : "text-red-700";
}

export const unitText = (unit: string) => (unit === "%" ? "%" : unit === "m per garment" ? " m" : "");

const KPI_COLS: Col[] = [
  { key: "kpi", label: "KPI" },
  { key: "owner", label: "Owner", type: "person", hint: "who is measured on it" },
  { key: "target", label: "Target", hint: "blank until there is a baseline" },
  { key: "baseline", label: "Baseline", hint: "where it started" },
  { key: "definition", label: "How it is measured", type: "area" },
  { key: "source", label: "Data source", inTable: false },
  { key: "unit", label: "Unit", type: "select", options: ["%", "count", "units", "m per garment"], inTable: false },
  { key: "direction", label: "Better when", type: "select", options: ["higher", "lower"], inTable: false },
  { key: "live", label: "Worked out by the app", type: "select", options: ["fit", "pps", "dc", "inbound", "material", "inline", "eol", "rework", "reject", "embell", "final", "shortage", "rbaMajor", "rbaMinor", "overdue"], inTable: false, hint: "blank means no data source yet" },
];

export function KpiList() {
  return (
    <Register
      kind="kpis"
      cols={KPI_COLS}
      addLabel="Add KPI"
      intro="What the quality dashboard measures, and who is measured on it. Each KPI has one owner and, once there is a baseline, a target. The number itself is worked out by the app from its own records (approvals, inspections, the production scoreboard, the fabric stores, DC rejects and RBA findings), so only the owner, target and wording are set here."
    />
  );
}

export function ReasonCodes() {
  return (
    <Register
      kind="reasons"
      cols={[{ key: "reason", label: "Reason code" }]}
      addLabel="Add reason code"
      intro="One list of reasons used by every form: inspection defects, the daily quality log and non-conformances. The same reason means the same thing at receiving, on the line and at final inspection, so they can be counted together."
    />
  );
}

export function TickSheets() {
  return (
    <Register
      kind="checklists"
      cols={[
        { key: "name", label: "Tick-sheet or audit sheet" },
        { key: "key", label: "Short name", inTable: false, hint: "used to order the buttons, leave as it is" },
        { key: "cp", label: "Control point", hint: "optional, for example CP-25", inTable: false },
        { key: "items", label: "Items", type: "area", hint: "one per line", inTable: false },
      ]}
      addLabel="Add tick-sheet"
      intro="The tick-sheets used in Inspections, including the internal audit sheets (an audit is a tick-sheet about whether a procedure is being followed). One item per line. The wording is a starting point: change it to match the factory's own sheets and every new inspection uses it."
      extra={[{ label: "Items", render: (r) => String(r.items || "").split("\n").filter((x) => x.trim()).length }]}
    />
  );
}

export function MeetingList() {
  return (
    <Register
      kind="meetings"
      cols={[
        { key: "meeting", label: "Meeting" },
        { key: "when", label: "When" },
        { key: "chair", label: "Chair" },
        { key: "attendees", label: "Attendees", type: "area" },
        { key: "purpose", label: "Purpose", type: "area", inTable: false },
        { key: "record", label: "Record kept", type: "area", inTable: false },
      ]}
      addLabel="Add meeting"
      intro="The quality meetings. They are held in person; the app only holds the agenda, shown from the Meeting agendas button on the quality dashboard."
    />
  );
}

export function AgendaItems() {
  const { data: meetings = [] } = useRecords("meetings");
  return (
    <Register
      kind="agendas"
      cols={[
        { key: "meeting", label: "Meeting", type: "select", options: meetings.map((m) => m.meeting) },
        { key: "no", label: "#", type: "number" },
        { key: "item", label: "Item" },
        { key: "lead", label: "Lead" },
        { key: "mins", label: "Mins", type: "number" },
        { key: "input", label: "Bring", type: "area" },
        { key: "output", label: "Output", type: "area" },
      ]}
      filterKey="meeting"
      addLabel="Add agenda item"
      intro="The agenda items of each meeting: who leads, how long, what to bring and what must come out."
    />
  );
}
