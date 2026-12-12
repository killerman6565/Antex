import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Warehouse, Loader2 } from "lucide-react";
import { useBins } from "@/lib/useBins";
import { apiJson } from "@/lib/jobTypes";

const lbl = "text-xs text-muted-foreground mb-1 block";

export function BinLayoutCard() {
  const qc = useQueryClient();
  const { data } = useBins();
  const [rows, setRows] = useState("");
  const [racks, setRacks] = useState("");
  const [levels, setLevels] = useState("");
  const [capacity, setCapacity] = useState("");
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (data && !dirty) {
      setRows(data.layout.rows.join(", "));
      setRacks(String(data.layout.racks));
      setLevels(String(data.layout.levels));
      setCapacity(String(data.layout.capacity));
    }
  }, [data, dirty]);

  const rowList = rows.split(/[,\s;]+/).filter((x) => x);
  const nBins = rowList.length * (parseInt(racks, 10) || 0) * (parseInt(levels, 10) || 0);
  const nCap = nBins * (parseInt(capacity, 10) || 0);

  async function save() {
    setSaving(true);
    setMsg("");
    setError("");
    try {
      const out = await apiJson("/api/bins/layout", { method: "POST", body: { rows, racks, levels, capacity } });
      setMsg("Saved: " + out.bins + " bins, room for " + out.capacity + " rolls." + (out.rollsWithoutValidBin > 0 ? " " + out.rollsWithoutValidBin + " rolls are not in a valid bin and need moving." : ""));
      setDirty(false);
      qc.invalidateQueries({ queryKey: ["/api/bins"] });
    } catch (e: any) {
      setError(e.message);
    }
    setSaving(false);
  }

  function field(label: string, value: string, set: (v: string) => void, hint?: string) {
    return (
      <div>
        <label className={lbl}>{label}</label>
        <Input className="h-9" value={value} onChange={(e) => { set(e.target.value); setDirty(true); }} />
        {hint && <div className="text-[11px] text-muted-foreground mt-0.5">{hint}</div>}
      </div>
    );
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-sm font-medium flex items-center gap-2 text-muted-foreground"><Warehouse className="h-4 w-4" /> Storage Bins</CardTitle>
        <p className="text-xs text-muted-foreground">
          Bins are named row-rack-level, e.g. A-3-2 is row A, rack 3, level 2 (level 1 is the floor). Receiving and Cutting are always available as extra locations.
          Capacity per bin is a planning figure: count the rolls on one full shelf and enter that number.
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {field("Rows", rows, setRows, "Letters, e.g. A, B")}
          {field("Racks per row", racks, setRacks)}
          {field("Levels per rack", levels, setLevels, "Floor counts as level 1")}
          {field("Rolls per bin", capacity, setCapacity, "Planning capacity")}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-sm">{nBins} bins · room for {nCap.toLocaleString("en-GB")} rolls</span>
          <Button size="sm" disabled={!dirty || saving} onClick={save}>{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save bin layout"}</Button>
        </div>
        {msg && <div className="text-xs text-muted-foreground">{msg}</div>}
        {error && <div className="text-xs text-destructive">{error}</div>}
      </CardContent>
    </Card>
  );
}
