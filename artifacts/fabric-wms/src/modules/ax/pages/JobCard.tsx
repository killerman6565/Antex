import { useEffect } from "react";
import { Link } from "wouter";
import { PageHead, Btn, Card, Notice, useLoad } from "@/components/erp";
import { openAndPrint } from "@/lib/printKit";
import { axApi, useLookups, RiskPill, fmtM, fmtNum, fmtDateTime, dueDay, minutesText, fmtQty, fmtDay } from "../shared";
import { RunLabelButton } from "../RunLabelButton";
import { normJob, finishVsDue } from "../planning/axis";
import { RATE_SRC } from "../planning/Gantt";
import { Advanced, useMode } from "../mode";
import { SHEET_CSS, sheetBody, type CardData } from "../planning/sheet";

const FRIENDLY: Record<string, string> = { running: "Running", stopped: "Stopped", planned: "Planned", draft: "Draft", queued: "Unplanned", ready: "Ready", done: "Done", cancelled: "Cancelled" };

// The set-up sheet as the operator sees it on the tablet: big rows, one setting each. Values are entered on the tablet, so this is a preview.
function TabletPreview({ d }: { d: CardData }) {
  const row = "flex min-h-[56px] items-center justify-between gap-3 border-b border-gray-200 px-4 py-2";
  return (
    <div className="mx-auto w-full max-w-[460px] rounded-[28px] border-[10px] border-gray-800 bg-white shadow-lg" aria-label="Set-up sheet as it appears on the tablet">
      <div className="rounded-t-[16px] bg-primary px-4 py-3 text-primary-foreground"><div className="text-xs opacity-80">Set-up sheet</div><div className="text-lg font-bold">{d.job.no} · {d.job.machine || "No machine yet"}</div></div>
      <div className="px-4 py-2 text-sm text-gray-600">{d.job.productName}</div>
      {d.setup.fields.length === 0 ? <div className={row + " text-gray-500"}>No settings for this department.</div> : d.setup.fields.map((f) => { const val = d.setup.values[f.key]; return (
        <div key={f.key} className={row}><span className="text-base font-medium">{f.label}</span><span className={"rounded bg-gray-100 px-3 py-1.5 text-right text-lg font-semibold " + (val ? "" : "text-muted-foreground")}>{val ? val + (f.unit ? " " + f.unit : "") : "Enter"}</span></div>); })}
      <div className="bg-gray-100 px-4 py-1.5 text-xs font-semibold uppercase text-gray-600">Record this run</div>
      {d.setup.resultFields.map((f) => { const val = d.setup.values[f.key]; return (
        <div key={f.key} className={row}><span className="text-base">{f.label}</span><span className={"min-w-[5rem] rounded border border-gray-300 px-3 py-1.5 text-right text-lg " + (val ? "font-semibold" : "text-muted-foreground")}>{val ? val + (f.unit ? " " + f.unit : "") : f.unit || "Enter"}</span></div>); })}
      <div className="p-4"><div className="rounded-lg bg-primary py-3.5 text-center text-lg font-bold text-primary-foreground">Start the job</div></div>
    </div>
  );
}

export default function JobCard({ id, print }: { id: string; print?: boolean }) {
  const { lookups } = useLookups(); const { mode } = useMode();
  const { data, err } = useLoad<{ card: any; mats: CardData["materials"] }>(async () => {
    const [card, mats] = await Promise.all([axApi("/plan/jobs/" + id + "/card"), axApi("/materials/job/" + id).catch(() => null)]);
    return { card, mats };
  }, [id]);
  const pack = Number(lookups?.settings.packLeadDays ?? 1), buf = Number(lookups?.settings.bufferDays ?? 1);
  const card = data?.card;
  const job = card ? normJob(card.job, new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Johannesburg" }), pack, buf) : null;
  const pk = card?.product ? lookups?.packaging.find((p) => p.key === card.product.packaging) : null;
  const d: CardData | null = card && job ? { job: { ...job, pieceWeightGpm: card.pieceWeightGpm }, product: card.product, setup: card.setup, checklists: card.checklists, prep: card.prep, materials: data!.mats, packagingName: pk ? pk.name + " (tare " + pk.tareG + " g, est.)" : card.product?.packaging || "" } : null;

  // /print opens the print dialog once the card has loaded (after the layout has painted)
  useEffect(() => { if (print && d) { const t = window.setTimeout(() => window.print(), 600); return () => window.clearTimeout(t); } return undefined; }, [print, !!d]); // eslint-disable-line react-hooks/exhaustive-deps
  const doPrint = () => { if (d && !openAndPrint("Job card " + d.job.no, SHEET_CSS, sheetBody(d))) alert("The print window was blocked. Allow pop-ups for this site and try again."); };

  if (err) return <div className="p-4"><Notice>{err}</Notice><Link href="/planning" className="text-sm text-primary underline">Back to planning</Link></div>;
  if (!d || !job) return <div className="p-6 text-sm text-gray-500" role="status">Loading the job card...</div>;
  if (print) return <div className="mx-auto max-w-[210mm] bg-white p-3"><style>{SHEET_CSS}</style><div className="noprint"><Btn onClick={() => window.print()}>Print</Btn> <Link href={"/planning/job/" + id} className="ml-2 text-sm text-primary underline">Back to the job card</Link></div><div dangerouslySetInnerHTML={{ __html: sheetBody(d) }} /></div>;

  const f = finishVsDue(job, pack), p = card.product, m = d.materials;
  const kv = (k: string, v: React.ReactNode) => <><dt className="text-gray-500">{k}</dt><dd>{v || <span className="text-muted-foreground">Not set</span>}</dd></>;
  return (
    <div>
      <PageHead title={"Job card " + job.no} sub={job.productName}>
        <Link href={"/planning?dept=" + job.dept} className="inline-flex min-h-[40px] pointer-coarse:min-h-12 items-center rounded border border-gray-300 px-3 text-sm font-medium hover:bg-gray-50">Back to planning</Link>
        {job.orderId ? <Link href={"/orders/" + job.orderId} className="inline-flex min-h-[40px] pointer-coarse:min-h-12 items-center rounded border border-gray-300 px-3 text-sm font-medium hover:bg-gray-50">Open order</Link> : null}
        <Btn onClick={doPrint}>Print job card</Btn>
        <RunLabelButton jobId={Number(id)} size={lookups?.settings.labelSize} />
      </PageHead>
      <div className={"grid gap-3 " + (mode === "advanced" ? "lg:grid-cols-[minmax(0,1fr)_480px]" : "")}>
        <div className="space-y-3">
          <Card title="Job">
            <div className="mb-2 flex flex-wrap items-center gap-2"><RiskPill risk={job.risk} /><span className="rounded bg-gray-100 px-2 py-0.5 text-xs">{FRIENDLY[job.status] || job.status}</span>{job.kind === "prep" && <span className="rounded bg-gray-200 px-2 py-0.5 text-xs">Prep job: {job.prepType}</span>}<span className="text-xs text-gray-600">{f.line}</span></div>
            <dl className="grid grid-cols-[9rem_1fr] gap-x-3 gap-y-1 text-sm md:grid-cols-[9rem_1fr_9rem_1fr]">
              {kv("Order", job.orderNo)}{kv("Customer", job.customer)}{kv("Product", job.productCode)}{card.cord ? kv("Made from", card.cord.productCode + ", " + fmtM(card.cord.metres) + " on " + card.cord.no + (card.cord.status === "done" ? " (ready)" : card.cord.due ? " (needed by " + fmtDay(card.cord.due) + ")" : "")) : null}{card.cordFor ? kv("Cord for", card.cordFor.no + ", " + card.cordFor.productCode) : null}{p?.unit === "each" && p.pieceLenCm ? kv("Pieces", fmtQty(job.metres, p.pieceLenCm) + " of " + p.pieceLenCm + " cm") : null}{kv("Metres", fmtM(job.metres) + (job.producedM ? ", made " + fmtM(job.producedM) + " (" + job.pct + "%)" : ""))}
              {kv("Machine", job.machine ? job.machine + ", " + job.heads + (job.heads === 1 ? " head" : " heads") : "")}{kv("Due", job.dueIso ? dueDay(job.dueIso) : "")}
              {kv("Starts", fmtDateTime(job.plannedStart))}{kv("Finishes", fmtDateTime(job.plannedEnd))}
              {kv("Run rate", job.rateMpm === null ? "" : job.rateMpm + " m/min a head, " + (RATE_SRC[job.rateSource] || job.rateSource))}{kv("Packaging", d.packagingName)}
              {kv("Weight per metre", card.pieceWeightGpm ? card.pieceWeightGpm + " g" : "")}{kv("Box quantity", p?.boxQty ? fmtM(p.boxQty) : "")}{kv("Width", p?.widthMm ? p.widthMm + " mm" : "")}{kv("Route", p?.route)}
            </dl>
          </Card>
          <Card title="Raw materials required">
            {!m ? <p className="text-sm text-gray-500">Could not load the materials for this job.</p> : m.lines.length === 0 ? <p className="text-sm text-gray-600">{m.setupYarnKg ? "Yarn to issue (from the set-up sheet): " + fmtNum(m.setupYarnKg, 1) + " kg." : "No bill of materials is set for this product. Add it under Settings."}</p> : (
              <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left text-xs text-gray-500"><th scope="col">Material</th><th scope="col" className="px-2 text-right">Need</th><th scope="col" className="px-2 text-right">Issued</th><th scope="col" className="px-2 text-right">To issue</th><th scope="col" className="px-2 text-right">On hand</th><th scope="col" className="px-2">Stock</th></tr></thead><tbody>
                {m.lines.map((l) => <tr key={l.code} className="border-t border-gray-100"><td className="py-1">{l.name}<span className="block text-xs text-gray-500">{l.code}</span></td><td className="text-right">{fmtNum(l.needKg, 1)} kg</td><td className="text-right">{fmtNum(l.issuedKg, 1)} kg</td><td className="text-right font-medium">{fmtNum(l.toIssueKg, 1)} kg</td><td className="text-right">{fmtNum(l.onHand, 1)} kg</td><td>{l.short ? <span className="rounded bg-red-100 px-1.5 py-0.5 text-xs font-medium text-red-800">Short</span> : <span className="rounded bg-green-100 px-1.5 py-0.5 text-xs font-medium text-green-800">Enough</span>}</td></tr>)}
              </tbody></table></div>)}
          </Card>
          <Advanced><Card title="Prep jobs feeding this job">
            {card.prep.length === 0 ? <p className="text-sm text-gray-600">No warping or winding jobs feed this one.</p> : <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left text-xs text-gray-500"><th scope="col">Job</th><th scope="col">Step</th><th scope="col">Machine</th><th scope="col">Starts</th><th scope="col">Finishes</th><th scope="col">Beams (est.)</th><th scope="col">Status</th></tr></thead><tbody>
              {card.prep.map((x: any) => <tr key={x.id} className="border-t border-gray-100"><td className="py-1"><Link href={"/planning/job/" + x.id} className="font-medium text-primary hover:underline">{x.no}</Link></td><td>{x.prepType}</td><td>{x.machine}</td><td>{fmtDateTime(x.plannedStart)}</td><td>{fmtDateTime(x.plannedEnd)}</td><td>{x.beams ? x.beams.beams + " (" + minutesText(x.beams.minutes) + ")" : ""}</td><td className="capitalize">{x.status}</td></tr>)}
            </tbody></table></div>}
          </Card></Advanced>
          <Card title="Checklist">
            {card.checklists.length === 0 ? <p className="text-sm text-gray-600">No checklist for this department.</p> : (["setup", "end"] as const).map((t) => { const l = card.checklists.filter((c: any) => c.trigger === t); return l.length ? <div key={t} className="mb-2"><div className="text-xs font-semibold text-gray-500">{t === "setup" ? "At set-up" : "At the end of the job"}</div><ul className="mt-1 space-y-1 text-sm">{l.map((c: any) => <li key={c.code} className="flex gap-2"><span className="mt-0.5 inline-block h-4 w-4 shrink-0 rounded border-2 border-gray-700" aria-hidden="true" />{c.text}{c.times?.length ? <span className="text-xs text-gray-500"> ({c.times.join(", ")})</span> : null}</li>)}</ul></div> : null; })}
          </Card>
          <Advanced><Card title="Progress and notes">
            <p className="mb-2 text-sm text-gray-700">{card.runs.length} {card.runs.length === 1 ? "run" : "runs"}, {card.stops.length} {card.stops.length === 1 ? "stop" : "stops"}, {fmtM(card.output.reduce((s: number, o: any) => s + Number(o.metres || 0), 0))} packed, {fmtNum(card.rejects.reduce((s: number, r: any) => s + Number(r.kg || 0), 0), 1)} kg rejected.</p>
            {card.events.length === 0 ? <p className="text-sm text-gray-500">Nothing has happened on this job yet.</p> : <ul className="max-h-60 space-y-1 overflow-auto text-xs">{card.events.map((e: any, i: number) => <li key={i}><span className="text-gray-500">{fmtDateTime(e.at)} · {e.who}:</span> {e.text}</li>)}</ul>}
          </Card></Advanced>
        </div>
        <Advanced><div>
          <h2 className="mb-2 text-sm font-semibold">Set-up sheet as it appears on the tablet</h2>
          <TabletPreview d={d} />
          <p className="mt-2 text-xs text-gray-500">{card.setup.by ? "Last set up by " + card.setup.by + (card.setup.at ? " on " + fmtDateTime(card.setup.at) : "") + ". " : ""}Settings come from the product and what the setter recorded on this job. Values are entered on the tablet at the machine.</p>
        </div></Advanced>
      </div>
    </div>
  );
}
