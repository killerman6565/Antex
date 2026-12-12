import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { apiJson, fmtM } from "@/lib/jobTypes";
import { AuthenticatedAssetLink, AuthenticatedImage } from "@/components/authenticated-asset";
import {
  buildClaimMessage, buildMonthlyMessage, mailtoUrl, whatsappUrl, whatsappDigits, monthLabel,
  type ClaimItem, type ScoreLike,
} from "@/lib/claimEmail";
import { Mail, MessageCircle, Copy, Download, Loader2, FileWarning } from "lucide-react";

const lbl = "text-xs text-muted-foreground mb-1 block";

export function ClaimDialog({ score, month, onClose }: { score: ScoreLike; month: string; onClose: () => void }) {
  const supplier = score.supplier;
  const { toast } = useToast();
  const qc = useQueryClient();
  const [mode, setMode] = useState<"CLAIM" | "MONTHLY">("CLAIM");
  const [items, setItems] = useState<ClaimItem[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [contactName, setContactName] = useState("");
  const [email, setEmail] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [cc, setCc] = useState("");
  const [signature, setSignature] = useState("");
  const [note, setNote] = useState("");
  const [remember, setRemember] = useState(true);
  const [mentionPhotos, setMentionPhotos] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    (async () => {
      try {
        const [cand, contacts, settings] = await Promise.all([
          apiJson("/api/claims/candidates?supplier=" + encodeURIComponent(supplier)),
          apiJson("/api/settings/supplier-contacts"),
          apiJson("/api/settings/claim-settings"),
        ]);
        setItems(cand.items);
        setSelected(new Set<string>(cand.items.filter((i: ClaimItem) => !i.claimed).map((i: ClaimItem) => i.key)));
        const c = contacts && contacts[supplier];
        if (c) {
          setContactName(c.contact || "");
          setEmail(c.email || "");
          setWhatsapp(c.whatsapp || "");
        }
        setCc(settings.cc || "");
        setSignature(settings.signature || "");
      } catch (e: any) {
        setError(e.message);
      }
      setLoading(false);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const chosen = items.filter((i) => selected.has(i.key));
  const photos = Array.from(new Map(chosen.filter((i) => i.photoPath).map((i) => [i.photoPath, i] as [string, ClaimItem])).values());
  const claimValue = chosen.reduce((s, i) => s + i.value, 0);

  const msg = useMemo(() => {
    if (mode === "CLAIM") return buildClaimMessage({ supplier, contactName, items: chosen, note, signature, photosAttached: mentionPhotos && photos.length > 0 });
    return buildMonthlyMessage({ supplier, contactName, score, month, signature });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, supplier, contactName, items, selected, note, signature, mentionPhotos, month]);

  function toggle(key: string) {
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(key)) n.delete(key);
      else n.add(key);
      return n;
    });
  }

  async function send(channel: "email" | "whatsapp") {
    setError("");
    if (mode === "CLAIM" && chosen.length === 0) { setError("Tick at least one issue to claim."); return; }
    if (channel === "email" && !email.trim()) { setError("Enter the supplier's email address."); return; }
    if (channel === "whatsapp" && whatsappDigits(whatsapp).length < 9) { setError("Enter the supplier's WhatsApp number."); return; }
    setBusy(true);
    try {
      await apiJson("/api/claims", { method: "POST", body: { supplier, kind: mode, channel, keys: chosen.map((i) => i.key), subject: msg.subject, note } });
      if (remember) {
        await apiJson("/api/settings/supplier-contacts", { method: "POST", body: { supplier, contact: contactName, email, whatsapp } });
        await apiJson("/api/settings/claim-settings", { method: "POST", body: { cc, signature } });
      }
      qc.invalidateQueries({ queryKey: ["/api/claims"] });
      if (channel === "email") window.location.href = mailtoUrl(email, cc, msg.subject, msg.body);
      else window.open(whatsappUrl(whatsapp, msg.subject + "\n\n" + msg.body), "_blank");
      toast({ title: "Opened for sending", description: "Attach any photos or the PDF, then send it from your own app." });
      onClose();
    } catch (e: any) {
      setError(e.message);
    }
    setBusy(false);
  }

  async function copyText() {
    try {
      await navigator.clipboard.writeText(msg.subject + "\n\n" + msg.body);
      toast({ title: "Copied", description: "Paste it into your email or WhatsApp." });
    } catch {
      setError("Could not copy. Select the text in the preview and copy it by hand.");
    }
  }

  const tooLong = mailtoUrl(email || "x@x.com", cc, msg.subject, msg.body).length > 1900;

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-3xl max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Mail className="h-4 w-4" /> Send to {supplier}</DialogTitle>
          <DialogDescription>Pick what to send. It opens in your own email or WhatsApp, ready to send. Photos and PDFs cannot be attached automatically, so attach them yourself.</DialogDescription>
        </DialogHeader>

        <div className="flex gap-2">
          <Button size="sm" variant={mode === "CLAIM" ? "default" : "outline"} onClick={() => setMode("CLAIM")}>Claim for issues</Button>
          <Button size="sm" variant={mode === "MONTHLY" ? "default" : "outline"} onClick={() => setMode("MONTHLY")}>Monthly report ({monthLabel(month)})</Button>
        </div>

        {mode === "CLAIM" && (
          <div className="space-y-2">
            {loading && <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Finding open issues…</div>}
            {!loading && items.length === 0 && (
              <div className="rounded-md border p-4 text-sm text-muted-foreground flex items-start gap-2">
                <FileWarning className="h-4 w-4 mt-0.5 shrink-0" />
                No open issues for this supplier. Fabric flaws and shading write-offs, short lengths and missing rolls appear here automatically.
              </div>
            )}
            {items.map((i) => (
              <label key={i.key} className={"flex items-start gap-3 rounded-md border p-2.5 text-sm cursor-pointer " + (selected.has(i.key) ? "bg-muted/40" : "")}>
                <input type="checkbox" className="mt-1" checked={selected.has(i.key)} onChange={() => toggle(i.key)} />
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="outline" className="text-[11px]">{i.kind}</Badge>
                    <span className="font-medium">{i.type}</span>
                    <span className="font-mono text-xs">{fmtM(i.metres)}</span>
                    {i.claimed && <Badge className="text-[11px] bg-slate-100 text-slate-600 border border-slate-200">already claimed</Badge>}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {[i.rollId ? "Roll " + i.rollId : "", i.lot ? "lot " + i.lot : "", i.dn ? "DN " + i.dn : "", i.po ? "PO " + i.po : "", i.orderNo ? "order " + i.orderNo : ""].filter((x) => x).join(" · ")}
                  </div>
                </div>
              </label>
            ))}
            {chosen.length > 0 && <div className="text-xs text-muted-foreground">{chosen.length} selected · {fmtM(chosen.reduce((s, i) => s + i.metres, 0))} · about R{Math.round(claimValue).toLocaleString("en-GB")} at your cost price (not shown in the email)</div>}

            {photos.length > 0 && (
              <div className="rounded-md border p-3 space-y-2">
                <div className="text-sm font-semibold">Photos to attach</div>
                <div className="flex flex-wrap gap-3">
                  {photos.map((p) => (
                    <div key={p.photoPath} className="w-28 text-center">
                      <AuthenticatedImage path={p.photoPath} alt={p.rollId} className="h-20 w-28 object-cover rounded border" />
                      <AuthenticatedAssetLink path={p.photoPath} download target="_blank" rel="noreferrer" className="text-[11px] underline inline-flex items-center gap-1 mt-1"><Download className="h-3 w-3" /> {p.rollId || "photo"}</AuthenticatedAssetLink>
                    </div>
                  ))}
                </div>
                <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={mentionPhotos} onChange={(e) => setMentionPhotos(e.target.checked)} /> Say "Photos are attached" in the message</label>
              </div>
            )}
          </div>
        )}

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div><label className={lbl}>Contact name</label><Input className="h-9" value={contactName} onChange={(e) => setContactName(e.target.value)} /></div>
          <div><label className={lbl}>Email</label><Input className="h-9" type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
          <div><label className={lbl}>WhatsApp number</label><Input className="h-9" value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} placeholder="082 123 4567" /></div>
          <div><label className={lbl}>Copy to (cc)</label><Input className="h-9" value={cc} onChange={(e) => setCc(e.target.value)} /></div>
          <div className="col-span-2 md:col-span-2"><label className={lbl}>Signed off as</label><Input className="h-9" value={signature} onChange={(e) => setSignature(e.target.value)} /></div>
          {mode === "CLAIM" && <div className="col-span-2 md:col-span-2"><label className={lbl}>Extra line (optional)</label><Input className="h-9" value={note} onChange={(e) => setNote(e.target.value)} /></div>}
        </div>
        <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Remember these contact details for next time</label>

        <div>
          <label className={lbl}>Preview</label>
          <div className="text-xs font-semibold mb-1">{msg.subject}</div>
          <textarea readOnly className="w-full rounded-md border bg-muted/30 p-2 text-xs font-mono h-56" value={msg.body} />
          {tooLong && <div className="text-xs text-amber-700 mt-1">This message is long. If your email app cuts it off, use Copy text and paste it instead.</div>}
        </div>

        {error && <div className="text-sm text-destructive">{error}</div>}

        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button variant="outline" onClick={copyText}><Copy className="h-4 w-4 mr-1" /> Copy text</Button>
          <Button variant="outline" disabled={busy} onClick={() => send("whatsapp")}><MessageCircle className="h-4 w-4 mr-1" /> WhatsApp</Button>
          <Button disabled={busy} onClick={() => send("email")}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <><Mail className="h-4 w-4 mr-1" /> Open in email</>}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// One small tile for the scorecard: how many claims went out, not a tracker.
export function ClaimsTile({ month }: { month: string }) {
  const { data } = useQuery<{ summary: { claims: number; items: number; metres: number; value: number; monthlyReports: number } }>({
    queryKey: ["/api/claims", month],
    queryFn: () => apiJson("/api/claims?month=" + encodeURIComponent(month)),
  });
  const s = data?.summary;
  return (
    <Card>
      <CardContent className="py-3 flex flex-wrap items-center gap-x-8 gap-y-1">
        <div className="flex items-center gap-2 text-sm font-medium"><Mail className="h-4 w-4 text-muted-foreground" /> Claims sent {month === "ALL" ? "(all time)" : "(" + monthLabel(month) + ")"}</div>
        {s ? (
          <>
            <div className="text-sm"><span className="font-semibold font-mono">{s.claims}</span> claim{s.claims === 1 ? "" : "s"}</div>
            <div className="text-sm"><span className="font-semibold font-mono">{s.items}</span> issue{s.items === 1 ? "" : "s"}</div>
            <div className="text-sm"><span className="font-semibold font-mono">{fmtM(s.metres)}</span></div>
            <div className="text-sm text-muted-foreground">about R{Math.round(s.value).toLocaleString("en-GB")} at cost</div>
            <div className="text-xs text-muted-foreground ml-auto">{s.monthlyReports} monthly report{s.monthlyReports === 1 ? "" : "s"} sent</div>
          </>
        ) : <div className="text-sm text-muted-foreground">Loading…</div>}
      </CardContent>
    </Card>
  );
}
