import { useMemo, useState } from "react";
import { Link } from "wouter";
import { FileText, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { printScorecard } from "@/lib/qmsPrint";
import { useQualityActions } from "@/modules/om/hooks/use-quality";
import { dmy, iso, useLiveKpis, useRecords } from "./qmsApi";
import { kpiTone, unitText } from "./Registers";

export type ScoreRow = {
  key: string;
  name: string;
  owner: string;
  value: number | null;
  latest: string;
  target: string;
  baseline: string;
  unit: string;
  definition: string;
  detail: string;
  state: "good" | "bad" | "none";
  hasSource: boolean;
};

// The KPI list with each KPI's latest value, worked out from the app's own records.
export function useScoreRows(): ScoreRow[] {
  const { data: kpis = [] } = useRecords("kpis");
  const { live } = useLiveKpis();
  return useMemo(
    () =>
      kpis.map((k) => {
        const l = k.live ? live[k.live] : undefined;
        const value = l ? l.value : null;
        const tone = kpiTone(value, k.target, k.direction);
        return {
          key: String(k.id),
          name: String(k.kpi),
          owner: String(k.owner || ""),
          value,
          latest: value === null ? "" : value + unitText(k.unit),
          target: k.target ? k.target + unitText(k.unit) : "",
          baseline: String(k.baseline || ""),
          unit: String(k.unit || ""),
          definition: String(k.definition || ""),
          detail: l ? l.text : "no data source yet",
          state: tone === "text-green-800" ? "good" : tone === "text-red-700" ? "bad" : "none",
          hasSource: !!l,
        } as ScoreRow;
      }),
    [kpis, live],
  );
}

const groupByOwner = (rows: ScoreRow[]) => {
  const m = new Map<string, ScoreRow[]>();
  for (const r of rows) m.set(r.owner || "No owner yet", [...(m.get(r.owner || "No owner yet") || []), r]);
  return Array.from(m.entries()).sort((a, b) => (a[0] === "No owner yet" ? 1 : b[0] === "No owner yet" ? -1 : a[0].localeCompare(b[0])));
};

// The backbone of the quality system: every KPI with its owner, latest value and target, so everyone knows what they are measured on.
// The printout has two empty columns next to each number, for the meeting: why it moved, and what will be done.
export function Scorecard({ busy, onA3 }: { busy: boolean; onA3: (r: ScoreRow) => void }) {
  const rows = useScoreRows();
  const { toast } = useToast();
  const groups = groupByOwner(rows);

  const { data: actions = [] } = useQualityActions();

  const print = () => {
    const today = iso(new Date());
    const open = actions.filter((a) => a.status === "open").sort((a, b) => String(a.due || "9999").localeCompare(String(b.due || "9999")));
    const act = (a: (typeof open)[number]) => ({ id: a.id, problem: a.problem || a.value || "", due: a.due || "", late: !!a.due && a.due < today });
    const first = (s: string) => String(s || "").trim().toLowerCase().split(/\s+/)[0] || "";
    const ok = printScorecard({
      date: today,
      groups: groups.map(([owner, list]) => ({
        owner,
        rows: list.map((r) => ({ name: r.name, latest: r.latest || "no data yet", target: r.target || "to set", baseline: r.baseline, definition: r.definition, detail: r.detail, state: r.state })),
        // An action belongs to a person when its owner field starts with the same first name (owners are written as "Sihle" or "Sihle Dlamini").
        actions: open.filter((a) => first(a.owner) && first(a.owner) === first(owner)).map(act),
      })),
      openActions: open.map((a) => ({ ...act(a), owner: a.owner || "" })),
    });
    if (!ok) toast({ title: "Allow pop-ups to print", variant: "destructive" });
  };

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 pb-2">
        <div>
          <CardTitle className="text-base">Scorecard: who is measured on what</CardTitle>
          <p className="mt-0.5 max-w-3xl text-xs text-muted-foreground">
            Every number here is worked out from what the factory records. Each owner explains their own numbers at the quality meeting and decides what to do about them. The printout is made to hand round: a cover page, then a page for each owner with room beside every number, then the open actions and a page for what the meeting agrees.
          </p>
        </div>
        <div className="flex gap-2">
          <Button type="button" size="sm" className="gap-1.5" onClick={print}><Printer className="h-3.5 w-3.5" /> Print scorecard</Button>
        </div>
      </CardHeader>
      <CardContent>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs  text-muted-foreground">
              <tr><th className="py-1 pr-3">KPI</th><th className="py-1 pr-3 text-right">Latest</th><th className="py-1 pr-3 text-right">Target</th><th className="py-1 pr-3 text-right">Baseline</th><th className="py-1 pr-3">Based on</th></tr>
            </thead>
            <tbody>
              {groups.map(([owner, list]) => (
                <GroupRows key={owner} owner={owner} list={list} busy={busy} onA3={onA3} />
              ))}
              {rows.length === 0 && <tr><td colSpan={5} className="py-4 text-center text-muted-foreground">No KPIs yet. Add them in Settings, Quality.</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="mt-2 text-xs text-muted-foreground">Owners, targets and wording are set in <Link href="~/settings#quality" className="underline">Settings, Quality</Link>. Targets stay blank until there is a baseline.</div>
      </CardContent>
    </Card>
  );
}

function GroupRows({ owner, list, busy, onA3 }: { owner: string; list: ScoreRow[]; busy: boolean; onA3: (r: ScoreRow) => void }) {
  return (
    <>
      <tr className="border-t bg-muted/40"><td colSpan={5} className="px-2 py-1 text-xs font-semibold">{owner}</td></tr>
      {list.map((r) => (
        <tr key={r.key} className="border-t align-top">
          <td className="py-1.5 pr-3 font-medium" title={r.definition}>{r.name}</td>
          <td className={"py-1.5 pr-3 text-right text-base font-semibold " + (r.state === "bad" ? "text-red-700" : r.state === "good" ? "text-green-800" : r.latest ? "" : "text-muted-foreground")}>{r.latest || (r.hasSource ? "no records yet" : "no source yet")}</td>
          <td className="py-1.5 pr-3 text-right">{r.target || <span className="text-muted-foreground">to set</span>}</td>
          <td className="py-1.5 pr-3 text-right text-xs">{r.baseline || <span className="text-muted-foreground">-</span>}</td>
          <td className="py-1.5 pr-3 text-xs text-muted-foreground">{r.detail}</td>

        </tr>
      ))}
    </>
  );
}

// The meeting agendas, as a pop-up. The meetings are held in person, so this is all the app needs to hold.
export function AgendaButton() {
  const [open, setOpen] = useState(false);
  const { data: meetings = [] } = useRecords("meetings");
  const { data: agendas = [] } = useRecords("agendas");
  const [name, setName] = useState("Weekly quality review");
  const meeting = meetings.find((m) => m.meeting === name) || meetings[0];
  const items = agendas.filter((a) => meeting && a.meeting === meeting.meeting).sort((a, b) => Number(a.no) - Number(b.no));
  const mins = items.reduce((s, a) => s + (Number(a.mins) || 0), 0);
  return (
    <>
      <Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)}>Meeting agendas</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Quality meeting agendas</DialogTitle>
            <DialogDescription>The meetings are held in person. This is the agenda to follow. Bring the printed scorecard.</DialogDescription>
          </DialogHeader>
          <select className="h-9 rounded-md border border-input bg-background px-2 text-sm" value={meeting ? meeting.meeting : name} onChange={(e) => setName(e.target.value)}>
            {meetings.map((m) => <option key={m.id}>{m.meeting}</option>)}
          </select>
          {meeting && (
            <div className="grid gap-x-6 gap-y-1 rounded-lg border bg-muted/30 p-3 text-sm md:grid-cols-2">
              <div><b>Purpose.</b> {meeting.purpose}</div>
              <div><b>When.</b> {meeting.when}</div>
              <div><b>Chair.</b> {meeting.chair}</div>
              <div><b>Attendees.</b> {meeting.attendees}</div>
              <div className="md:col-span-2"><b>Record.</b> {meeting.record} <span className="text-muted-foreground">Total {mins} minutes.</span></div>
            </div>
          )}
          <table className="w-full text-sm">
            <thead className="text-left text-xs  text-muted-foreground"><tr><th className="py-1 pr-2">#</th><th className="py-1 pr-2">Item</th><th className="py-1 pr-2">Lead</th><th className="py-1 pr-2">Min</th><th className="py-1 pr-2">Bring</th><th className="py-1">Output</th></tr></thead>
            <tbody>
              {items.map((a) => (
                <tr key={a.id} className="border-t align-top">
                  <td className="py-1.5 pr-2">{a.no}</td><td className="py-1.5 pr-2 font-medium">{a.item}</td><td className="py-1.5 pr-2">{a.lead}</td><td className="py-1.5 pr-2">{a.mins}</td><td className="py-1.5 pr-2 text-muted-foreground">{a.input}</td><td className="py-1.5 text-muted-foreground">{a.output}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="text-xs text-muted-foreground">Edit the agendas in Settings, Quality. Today is {dmy(iso(new Date()))}.</div>
        </DialogContent>
      </Dialog>
    </>
  );
}

// The scorecard behind a button, next to the meeting agendas: the graphs come first on the dashboard and the KPIs open on demand.
export function ScorecardButton({ busy, onA3 }: { busy: boolean; onA3: (r: ScoreRow) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)}>KPI scorecard</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[92vh] max-w-6xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>KPI scorecard</DialogTitle>
            <DialogDescription>Who is measured on what. Print it for the meeting: there is room beside every number for what went right or wrong and what will be done.</DialogDescription>
          </DialogHeader>
          <Scorecard busy={busy} onA3={onA3} />
        </DialogContent>
      </Dialog>
    </>
  );
}
