import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ShieldAlert } from "lucide-react";

const inp = "h-9 rounded-md border border-input bg-background px-2 text-sm";
// Quality defects only. A remnant is not a defect: it is cut and reused, so it never goes to quarantine.
const REASONS = ["Fabric flaw", "Shade variation", "Shortage or short roll", "Damaged in storage", "Inspection failed", "Other"];
const DECISIONS = ["Cut up for binding", "Sell at discount", "Return to supplier (claim)", "Write off", "Rework or repair"];
const OVERDUE_DAYS = 14;
const TAG = /\[Q\|([^\]]*)\]/;

type QInfo = { reason: string; since: string; from: string; decision: string; decidedOn: string; note: string };

function clean(s: string): string {
  return String(s || "").replace(/[|\[\]]/g, " ").trim();
}

function parse(notes: string): QInfo | null {
  const m = TAG.exec(notes || "");
  if (!m) return null;
  const p = m[1].split("|");
  return { reason: p[0] || "", since: p[1] || "", from: p[2] || "", decision: p[3] || "", decidedOn: p[4] || "", note: p[5] || "" };
}

function build(q: QInfo): string {
  return "[Q|" + [q.reason, q.since, q.from, q.decision, q.decidedOn, q.note].map(clean).join("|") + "]";
}

function withTag(notes: string, q: QInfo): string {
  const base = (notes || "").replace(TAG, "").trim();
  return (base ? base + " " : "") + build(q);
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function daysSince(d: string): number {
  if (!d) return 0;
  return Math.max(0, Math.floor((Date.now() - new Date(d).getTime()) / 86400000));
}

function fmt(d: string): string {
  if (!d) return "";
  const p = d.split("-");
  return p.length === 3 ? p[2] + "/" + p[1] + "/" + p[0] : d;
}

async function call(url: string, method: string, body: any): Promise<any> {
  const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) {
    let m = "Request failed";
    try { m = (await r.json()).error || m; } catch (e) { /* keep default */ }
    throw new Error(m);
  }
  return r.json();
}

export default function Quarantine() {
  const qc = useQueryClient();
  const { data: rolls = [] } = useQuery<any[]>({
    queryKey: ["quarantine-rolls"],
    queryFn: async () => {
      const r = await fetch("/api/rolls");
      const j = await r.json();
      return Array.isArray(j) ? j : (j.rolls || []);
    },
    refetchInterval: 15000,
  });
  const [rollId, setRollId] = useState("");
  const [reason, setReason] = useState(REASONS[0]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [pick, setPick] = useState<Record<string, string>>({});

  const isQ = (r: any) => String(r.storageLoc || "").toUpperCase() === "QUARANTINE";
  const inQ = rolls.filter((r: any) => isQ(r) && r.remain > 0);
  const candidates = rolls.filter((r: any) => !isQ(r) && r.remain > 0);
  const flagged = candidates.filter((r: any) => /inspection failed/i.test(String(r.notes || "")))
  async function moveFlagged(roll: any) {
    setBusy(true)
    setMsg(null)
    try {
      await call("/api/rolls/" + encodeURIComponent(roll.rollId) + "/relocate", "PATCH", { storageLoc: "QUARANTINE", operator: "Stores" })
      await call("/api/rolls/" + encodeURIComponent(roll.rollId), "PATCH", {
        notes: withTag(roll.notes, { reason: "Inspection failed", since: today(), from: roll.storageLoc || "RECEIVING", decision: "", decidedOn: "", note: "" }),
      })
      await refresh()
    } catch (e: any) {
      setMsg(e.message)
    }
    setBusy(false)
  }
  const metres = inQ.reduce((a: number, r: any) => a + (Number(r.remain) || 0), 0);
  const overdue = inQ.filter((r: any) => {
    const q = parse(r.notes);
    return q && !q.decision && daysSince(q.since) > OVERDUE_DAYS;
  }).length;

  async function refresh() {
    await qc.invalidateQueries();
  }

  async function add() {
    const id = rollId.trim().toUpperCase();
    const roll = rolls.find((r: any) => String(r.rollId).toUpperCase() === id);
    if (!roll) { setMsg("Roll " + id + " was not found."); return; }
    setBusy(true);
    setMsg(null);
    try {
      await call("/api/rolls/" + encodeURIComponent(roll.rollId) + "/relocate", "PATCH", { storageLoc: "QUARANTINE", operator: "Stores" });
      await call("/api/rolls/" + encodeURIComponent(roll.rollId), "PATCH", {
        notes: withTag(roll.notes, { reason, since: today(), from: roll.storageLoc || "", decision: "", decidedOn: "", note }),
      });
      setRollId("");
      setNote("");
      await refresh();
    } catch (e: any) {
      setMsg(e.message);
    }
    setBusy(false);
  }

  async function decide(roll: any) {
    const q = parse(roll.notes);
    const d = pick[roll.rollId];
    if (!q || !d) return;
    setBusy(true);
    setMsg(null);
    try {
      await call("/api/rolls/" + encodeURIComponent(roll.rollId), "PATCH", { notes: withTag(roll.notes, { ...q, decision: d, decidedOn: today() }) });
      await refresh();
    } catch (e: any) {
      setMsg(e.message);
    }
    setBusy(false);
  }

  async function release(roll: any) {
    const q = parse(roll.notes);
    setBusy(true);
    setMsg(null);
    try {
      await call("/api/rolls/" + encodeURIComponent(roll.rollId) + "/relocate", "PATCH", { storageLoc: (q && q.from) || "RECEIVING", operator: "Stores" });
      await call("/api/rolls/" + encodeURIComponent(roll.rollId), "PATCH", { notes: (roll.notes || "").replace(TAG, "").trim() });
      await refresh();
    } catch (e: any) {
      setMsg(e.message);
    }
    setBusy(false);
  }

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2"><ShieldAlert className="h-6 w-6" /> Quarantine</h1>
        <p className="text-sm text-muted-foreground">
          Fabric with a quality defect waits here until someone decides what happens to it: a flaw, a shade problem, a shortage, damage, or a failed receiving inspection (those rolls arrive here by themselves). Remnants do not come here: they are cut and reused. A roll with no decision after {OVERDUE_DAYS} days is flagged.
        </p>
      </div>

      {flagged.length > 0 && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-medium flex items-center gap-2 text-muted-foreground"><ShieldAlert className="h-4 w-4" /> Flagged rolls not yet in quarantine ({flagged.length})</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {flagged.map((r: any) => (
              <div key={r.rollId} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-2 text-sm">
                <div>
                  <span className="font-mono font-semibold">{r.rollId}</span> {r.type} {r.colour} - {Math.round((Number(r.remain) || 0) * 10) / 10} m - {r.storageLoc || "no bin"}
                  <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-900">Quality issue</span>
                </div>
                <button type="button" disabled={busy} onClick={() => moveFlagged(r)} className="h-8 rounded-md border px-3 text-xs font-medium hover:bg-muted">Move to quarantine</button>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <div className="grid grid-cols-3 gap-3">
        <div className="rounded-lg border p-3"><div className="text-xs  text-muted-foreground">Rolls in quarantine</div><div className="text-2xl font-mono font-semibold">{inQ.length}</div></div>
        <div className="rounded-lg border p-3"><div className="text-xs  text-muted-foreground">Metres held</div><div className="text-2xl font-mono font-semibold">{Math.round(metres * 10) / 10}</div></div>
        <div className={"rounded-lg border p-3 " + (overdue ? "border-red-300 bg-red-50" : "")}><div className="text-xs  text-muted-foreground">No decision after {OVERDUE_DAYS} days</div><div className="text-2xl font-mono font-semibold">{overdue}</div></div>
      </div>

      <Card>
        <CardHeader><CardTitle className="text-sm font-medium text-muted-foreground">Move a roll to quarantine</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <div className="grid md:grid-cols-4 gap-2">
            <div>
              <input className={inp + " w-full"} list="q-rolls" placeholder="Roll ID" value={rollId} onChange={(e) => setRollId(e.target.value)} />
              <datalist id="q-rolls">
                {candidates.slice(0, 400).map((r: any) => (<option key={r.rollId} value={r.rollId}>{r.type}</option>))}
              </datalist>
            </div>
            <select className={inp} value={reason} onChange={(e) => setReason(e.target.value)}>
              {REASONS.map((r) => (<option key={r} value={r}>{r}</option>))}
            </select>
            <input className={inp + " md:col-span-2"} placeholder="Note, for example 12 m of holes at the end" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <button type="button" disabled={busy || !rollId.trim()} onClick={add} className="h-9 rounded-md bg-primary text-primary-foreground px-4 text-sm font-medium disabled:opacity-50">Move to quarantine</button>
          {msg ? <div className="text-sm text-red-600">{msg}</div> : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-sm font-medium text-muted-foreground">In quarantine</CardTitle></CardHeader>
        <CardContent>
          {inQ.length === 0 ? (
            <div className="text-sm text-muted-foreground">Nothing in quarantine.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs  text-muted-foreground">
                    <th className="py-1 pr-2">Roll</th><th className="py-1 pr-2">Fabric</th><th className="py-1 pr-2 text-right">Metres</th>
                    <th className="py-1 pr-2">Reason</th><th className="py-1 pr-2">Since</th><th className="py-1 pr-2">Decision</th><th className="py-1"></th>
                  </tr>
                </thead>
                <tbody>
                  {inQ.map((r: any) => {
                    const q = parse(r.notes);
                    const age = q ? daysSince(q.since) : 0;
                    const late = q && !q.decision && age > OVERDUE_DAYS;
                    return (
                      <tr key={r.rollId} className={"border-t " + (late ? "bg-red-50" : "")}>
                        <td className="py-1 pr-2 font-mono">{r.rollId}</td>
                        <td className="py-1 pr-2">{r.type}</td>
                        <td className="py-1 pr-2 text-right font-mono">{Math.round((Number(r.remain) || 0) * 10) / 10}</td>
                        <td className="py-1 pr-2">{q ? q.reason : "Not recorded"}{q && q.note ? <div className="text-xs text-muted-foreground">{q.note}</div> : null}</td>
                        <td className="py-1 pr-2">{q ? fmt(q.since) : ""} <span className={"text-xs " + (late ? "text-red-600 font-semibold" : "text-muted-foreground")}>{q ? age + " d" : ""}</span></td>
                        <td className="py-1 pr-2">
                          {q && q.decision ? (
                            <div><span className="font-medium">{q.decision}</span><div className="text-xs text-muted-foreground">{fmt(q.decidedOn)}</div></div>
                          ) : (
                            <div className="flex gap-1">
                              <select className={inp} value={pick[r.rollId] || ""} onChange={(e) => setPick({ ...pick, [r.rollId]: e.target.value })}>
                                <option value="">Choose a decision</option>
                                {DECISIONS.map((d) => (<option key={d} value={d}>{d}</option>))}
                              </select>
                              <button type="button" disabled={busy || !pick[r.rollId]} onClick={() => decide(r)} className="h-9 rounded-md border px-3 text-sm hover:bg-muted disabled:opacity-50">Save</button>
                            </div>
                          )}
                        </td>
                        <td className="py-1">
                          <button type="button" disabled={busy} onClick={() => release(r)} className="h-9 rounded-md border px-3 text-sm hover:bg-muted whitespace-nowrap">Back to stock</button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <p className="text-xs text-muted-foreground mt-3">A write-off decision is a record only. Book the metres off the roll on Issue / Return so stock levels stay correct.</p>
        </CardContent>
      </Card>
    </div>
  );
}
