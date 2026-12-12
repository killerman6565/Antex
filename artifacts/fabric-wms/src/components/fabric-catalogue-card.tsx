import { useEffect, useMemo, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tag, Plus, X, RotateCcw, Archive, Loader2 } from "lucide-react";
import { useFabricCatalogue, typeName, type FabricQuality, type FabricColour } from "@/lib/useFabricCatalogue";
import { useCustomers } from "@/lib/useCustomers";

const CATS = ["knit", "woven", "swim", "other"];

function toCode(s: string, n = 4): string {
  return String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, n);
}
function newId(): string {
  return "q_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6);
}
function cloneCatalogue(list: FabricQuality[]): FabricQuality[] {
  return list.map((q) => ({ ...q, colours: (q.colours || []).map((c) => ({ ...c })) }));
}

const selectClass = "h-8 rounded-md border border-input bg-background px-2 text-sm";

export function FabricCatalogueCard() {
  const { catalogue, save, saving } = useFabricCatalogue();
  const { customers } = useCustomers();
  const [draft, setDraft] = useState<FabricQuality[]>([]);
  const [dirty, setDirty] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [newColour, setNewColour] = useState<Record<string, { colour: string; code: string }>>({});
  const [newQ, setNewQ] = useState({ quality: "", code: "", customer: "", cat: "knit" });

  useEffect(() => {
    if (!dirty) setDraft(cloneCatalogue(catalogue));
  }, [catalogue, dirty]);

  // Names that already exist on the server are locked: renaming would orphan
  // existing rolls, prices and history. Archive and add a new one instead.
  const savedKeys = useMemo(() => {
    const s = new Set<string>();
    for (const q of catalogue) {
      s.add(q.id);
      for (const c of q.colours || []) s.add(q.id + "|" + c.colour.toLowerCase());
    }
    return s;
  }, [catalogue]);

  const problems = useMemo(() => {
    const out: string[] = [];
    const qCodes = new Map<string, string>();
    for (const q of draft) {
      if (q.archived) continue;
      if (!q.code) out.push(q.quality + ": quality code missing");
      else if (qCodes.has(q.code)) out.push("Quality code " + q.code + " is used by both " + qCodes.get(q.code) + " and " + q.quality);
      else qCodes.set(q.code, q.quality);
      const cCodes = new Set<string>();
      for (const c of q.colours) {
        if (c.archived) continue;
        if (!c.code) out.push(typeName(q, c) + ": colour code missing");
        else if (cCodes.has(c.code)) out.push(q.quality + ": colour code " + c.code + " is used twice");
        cCodes.add(c.code);
      }
    }
    return out;
  }, [draft]);

  function updateQ(id: string, patch: Partial<FabricQuality>) {
    setDraft((d) => d.map((q) => (q.id === id ? { ...q, ...patch } : q)));
    setDirty(true);
  }
  function updateC(id: string, idx: number, patch: Partial<FabricColour>) {
    setDraft((d) => d.map((q) => (q.id === id ? { ...q, colours: q.colours.map((c, i) => (i === idx ? { ...c, ...patch } : c)) } : q)));
    setDirty(true);
  }
  function removeUnsavedColour(id: string, idx: number) {
    setDraft((d) => d.map((q) => (q.id === id ? { ...q, colours: q.colours.filter((_, i) => i !== idx) } : q)));
    setDirty(true);
  }
  function addColour(id: string) {
    const nc = newColour[id];
    if (!nc || !nc.colour.trim()) return;
    setDraft((d) => d.map((q) => (q.id === id ? { ...q, colours: [...q.colours, { colour: nc.colour.trim(), code: toCode(nc.code || nc.colour, 2) }] } : q)));
    setNewColour((p) => ({ ...p, [id]: { colour: "", code: "" } }));
    setDirty(true);
  }
  function removeUnsavedQuality(id: string) {
    setDraft((d) => d.filter((q) => q.id !== id));
    setDirty(true);
  }
  function addQuality() {
    if (!newQ.quality.trim()) return;
    setDraft((d) => [...d, { id: newId(), quality: newQ.quality.trim(), code: toCode(newQ.code || newQ.quality, 2), cat: newQ.cat, customer: newQ.customer, composition: "", supplier: "", colours: [] }]);
    setNewQ({ quality: "", code: "", customer: "", cat: "knit" });
    setDirty(true);
  }
  function onSave() {
    if (problems.length) return;
    save(draft);
    setDirty(false);
  }

  const visible = draft.filter((q) => showArchived || !q.archived);

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <CardTitle className="text-sm font-medium flex items-center gap-2 text-muted-foreground">
            <Tag className="h-4 w-4" />
            Fabric Catalogue
          </CardTitle>
          <div className="flex items-center gap-2">
            <label className="text-xs text-muted-foreground flex items-center gap-1.5">
              <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
              Show archived
            </label>
            {dirty && <Button type="button" size="sm" variant="outline" onClick={() => setDirty(false)}>Discard</Button>}
            <Button type="button" size="sm" disabled={!dirty || saving || problems.length > 0} onClick={onSave}>
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Save catalogue"}
            </Button>
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          Each fabric quality has one or more colours. The fabric name used across the app is quality + colour (e.g. Lauren White).
          The codes build the roll ID: QUALITY-COLOUR-LOT-NUMBER, e.g. LA-BK-01-0012. Saved names are locked and can only be archived,
          so existing rolls and history stay linked. This card saves when you press Save catalogue.
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        {problems.length > 0 && (
          <div className="text-xs text-destructive space-y-0.5">
            {problems.map((p) => <div key={p}>{p}</div>)}
          </div>
        )}

        {visible.map((q) => {
          const isSavedQ = savedKeys.has(q.id);
          return (
            <div key={q.id} className={"rounded-md border p-3 space-y-2" + (q.archived ? " opacity-60" : "")}>
              <div className="grid grid-cols-2 md:grid-cols-6 gap-2 items-center">
                <Input className="h-8 md:col-span-2" value={q.quality} disabled={isSavedQ} placeholder="Quality name" onChange={(e) => updateQ(q.id, { quality: e.target.value })} />
                <Input className="h-8 font-mono" value={q.code} placeholder="Code" title="Quality code (2 to 4 letters)" onChange={(e) => updateQ(q.id, { code: toCode(e.target.value) })} />
                <select className={selectClass} value={q.customer} onChange={(e) => updateQ(q.id, { customer: e.target.value })}>
                  <option value="">Customer…</option>
                  {customers.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
                <select className={selectClass} value={q.cat} onChange={(e) => updateQ(q.id, { cat: e.target.value })}>
                  {CATS.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
                {isSavedQ ? (
                  <Button type="button" size="sm" variant="ghost" onClick={() => updateQ(q.id, { archived: !q.archived })}>
                    {q.archived ? <><RotateCcw className="h-3.5 w-3.5 mr-1" />Restore</> : <><Archive className="h-3.5 w-3.5 mr-1" />Archive</>}
                  </Button>
                ) : (
                  <Button type="button" size="sm" variant="ghost" onClick={() => removeUnsavedQuality(q.id)}>
                    <X className="h-3.5 w-3.5 mr-1" />Remove
                  </Button>
                )}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                <Input className="h-8" value={q.composition} placeholder="Composition" onChange={(e) => updateQ(q.id, { composition: e.target.value })} />
                <Input className="h-8" value={q.supplier} placeholder="Supplier" onChange={(e) => updateQ(q.id, { supplier: e.target.value })} />
              </div>
              <div className="flex flex-wrap gap-2 items-center">
                {q.colours.map((c, idx) => {
                  if (c.archived && !showArchived) return null;
                  const isSavedC = savedKeys.has(q.id + "|" + c.colour.toLowerCase());
                  return (
                    <Badge key={q.id + "_" + idx} variant="outline" className={"text-sm font-normal py-1 pl-2.5 pr-1 flex items-center gap-1.5" + (c.archived ? " opacity-50 line-through" : "")}>
                      {c.colour}
                      <input
                        className="w-10 bg-transparent font-mono text-xs border-b border-input outline-none"
                        value={c.code}
                        title="Colour code"
                        onChange={(e) => updateC(q.id, idx, { code: toCode(e.target.value) })}
                      />
                      <button
                        type="button"
                        className="hover:text-destructive rounded-full p-0.5"
                        title={isSavedC ? (c.archived ? "Restore colour" : "Archive colour") : "Remove colour"}
                        onClick={() => (isSavedC ? updateC(q.id, idx, { archived: !c.archived }) : removeUnsavedColour(q.id, idx))}
                      >
                        {c.archived ? <RotateCcw className="h-3 w-3" /> : <X className="h-3 w-3" />}
                      </button>
                    </Badge>
                  );
                })}
                <Input
                  className="h-8 w-32"
                  placeholder="New colour"
                  value={newColour[q.id]?.colour || ""}
                  onChange={(e) => { const v = e.target.value; setNewColour((p) => ({ ...p, [q.id]: { colour: v, code: p[q.id]?.code || "" } })); }}
                  onKeyDown={(e) => { if (e.key === "Enter") addColour(q.id); }}
                />
                <Input
                  className="h-8 w-16 font-mono"
                  placeholder="Code"
                  value={newColour[q.id]?.code || ""}
                  onChange={(e) => { const v = toCode(e.target.value); setNewColour((p) => ({ ...p, [q.id]: { colour: p[q.id]?.colour || "", code: v } })); }}
                  onKeyDown={(e) => { if (e.key === "Enter") addColour(q.id); }}
                />
                <Button type="button" size="sm" variant="outline" onClick={() => addColour(q.id)}>
                  <Plus className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          );
        })}

        <div className="flex flex-wrap items-center gap-2 pt-1 border-t">
          <Input className="h-8 w-44 mt-3" placeholder="New fabric quality" value={newQ.quality} onChange={(e) => { const v = e.target.value; setNewQ((p) => ({ ...p, quality: v })); }} />
          <Input className="h-8 w-20 font-mono mt-3" placeholder="Code" value={newQ.code} onChange={(e) => { const v = toCode(e.target.value); setNewQ((p) => ({ ...p, code: v })); }} />
          <select className={selectClass + " mt-3"} value={newQ.customer} onChange={(e) => { const v = e.target.value; setNewQ((p) => ({ ...p, customer: v })); }}>
            <option value="">Customer…</option>
            {customers.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <select className={selectClass + " mt-3"} value={newQ.cat} onChange={(e) => { const v = e.target.value; setNewQ((p) => ({ ...p, cat: v })); }}>
            {CATS.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <Button type="button" size="sm" className="mt-3" onClick={addQuality}>
            <Plus className="h-3.5 w-3.5 mr-1" />Add quality
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
