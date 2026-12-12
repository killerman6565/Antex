import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { omFetch } from "@/modules/om/lib/omFetch";

export default function Restore() {
  const [msg, setMsg] = useState<string>("");
  const [busy, setBusy] = useState(false);

  async function onFile(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setMsg("");
    try {
      const body = await file.text();
      const res = await omFetch("/api/restore", { method: "POST", headers: { "Content-Type": "application/json" }, body });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || res.statusText);
      setMsg("Restored: " + Object.entries(data.inserted || {}).map(([k, v]) => k + " " + v).join(", "));
    } catch (e: any) {
      setMsg("Restore failed: " + e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-xl p-6">
      <Card className="space-y-3 p-6">
        <h1 className="text-lg font-semibold">Restore Order Management data</h1>
        <p className="text-sm text-muted-foreground">
          Upload the argento-om-backup.json file exported from the standalone app. Orders already present are kept; settings tables are replaced.
        </p>
        <input type="file" accept="application/json,.json" disabled={busy} onChange={(e) => onFile(e.target.files?.[0])} />
        {busy && <Button disabled>Restoring...</Button>}
        {msg && <p className="text-sm">{msg}</p>}
      </Card>
    </div>
  );
}
