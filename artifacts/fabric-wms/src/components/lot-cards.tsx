import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Camera } from "lucide-react";
import { uploadPhoto } from "@/lib/uploadPhoto";
import { AuthenticatedAssetLink, AuthenticatedImage } from "@/components/authenticated-asset";

export type LotCard = {
  key: string;
  supplier: string;
  type: string;
  lot: string;
  photoPath: string;
  note: string;
  deliveryRef: string;
  by: string;
  date: string;
};

export function useLotCards() {
  return useQuery<LotCard[]>({
    queryKey: ["lot-cards"],
    queryFn: async () => {
      const r = await fetch("/api/lot-cards");
      const j = await r.json();
      return Array.isArray(j) ? j : [];
    },
  });
}

export function lotKey(supplier: string, type: string, lot: string): string {
  return (supplier + "|" + type + "|" + lot).toLowerCase();
}

export async function saveLotCard(card: { supplier: string; type: string; lot: string; photoPath?: string; note?: string; deliveryRef?: string; by?: string }) {
  const r = await fetch("/api/lot-cards", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(card) });
  if (!r.ok) {
    let m = "Could not save the dye lot card";
    try { m = (await r.json()).error || m; } catch (e) { /* keep default */ }
    throw new Error(m);
  }
  return r.json();
}

// Shown in the Receive dialog: one card for each dye lot in the delivery, with a swatch photo.
export function LotCardsSection({ delivery }: { delivery: any }) {
  const qc = useQueryClient();
  const { data: cards = [] } = useLotCards();
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});

  const supplier = String((delivery && delivery.supplier) || "");
  const ref = String((delivery && delivery.ref) || "");
  const seen: Record<string, boolean> = {};
  const pairs: { type: string; lot: string }[] = [];
  ((delivery && delivery.rolls) || []).forEach((r: any) => {
    const type = String(r.type || "").trim();
    const lot = String(r.lot || "").trim();
    const k = lotKey(supplier, type, lot);
    if (type && lot && !seen[k]) { seen[k] = true; pairs.push({ type, lot }); }
  });

  if (!pairs.length) return null;

  async function onFile(type: string, lot: string, file: File | undefined) {
    if (!file) return;
    const k = lotKey(supplier, type, lot);
    setBusy(k);
    setMsg(null);
    try {
      const path = await uploadPhoto(file);
      await saveLotCard({ supplier, type, lot, photoPath: path, deliveryRef: ref, note: notes[k] });
      await qc.invalidateQueries({ queryKey: ["lot-cards"] });
    } catch (e: any) {
      setMsg(e.message || "Upload failed");
    }
    setBusy(null);
  }

  async function onNote(type: string, lot: string) {
    const k = lotKey(supplier, type, lot);
    if (notes[k] === undefined) return;
    try {
      await saveLotCard({ supplier, type, lot, note: notes[k], deliveryRef: ref });
      await qc.invalidateQueries({ queryKey: ["lot-cards"] });
    } catch (e: any) {
      setMsg(e.message || "Could not save the note");
    }
  }

  return (
    <div className="rounded-md border p-3 space-y-3">
      <div>
        <div className="text-sm font-semibold">Dye lot cards</div>
        <p className="text-xs text-muted-foreground">Fold a piece of each dye lot onto a card, then photograph it here. The photos build a record of supplier shade changes. They save as soon as you add them.</p>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        {pairs.map((p) => {
          const k = lotKey(supplier, p.type, p.lot);
          const card = cards.find((c) => c.key === k);
          return (
            <div key={k} className="rounded-md border p-2 flex gap-3">
              <div className="h-24 w-24 shrink-0 rounded bg-muted flex items-center justify-center overflow-hidden">
                {card && card.photoPath ? (
                  <AuthenticatedAssetLink path={card.photoPath} target="_blank" rel="noreferrer">
                    <AuthenticatedImage path={card.photoPath} alt="Dye lot swatch" className="h-24 w-24 object-cover" />
                  </AuthenticatedAssetLink>
                ) : (
                  <Camera className="h-6 w-6 text-muted-foreground" />
                )}
              </div>
              <div className="min-w-0 flex-1 space-y-1">
                <div className="text-sm font-medium truncate">{p.type}</div>
                <div className="text-xs text-muted-foreground">Dye lot {p.lot}</div>
                <input
                  className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                  placeholder="Shade note (optional)"
                  value={notes[k] !== undefined ? notes[k] : (card ? card.note : "")}
                  onChange={(e) => setNotes({ ...notes, [k]: e.target.value })}
                  onBlur={() => onNote(p.type, p.lot)}
                />
                <label className="inline-flex h-8 cursor-pointer items-center gap-2 rounded-md border px-3 text-xs hover:bg-muted">
                  <Camera className="h-4 w-4" />
                  {busy === k ? "Uploading" : card && card.photoPath ? "Replace photo" : "Add photo"}
                  <input type="file" accept="image/*" capture="environment" className="hidden" disabled={busy === k} onChange={(e) => { onFile(p.type, p.lot, e.target.files ? e.target.files[0] : undefined); e.target.value = ""; }} />
                </label>
              </div>
            </div>
          );
        })}
      </div>
      {msg ? <div className="text-sm text-red-600">{msg}</div> : null}
    </div>
  );
}
