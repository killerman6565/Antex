import { omFetch } from "@/modules/om/lib/omFetch";
import { useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Paperclip, Trash2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";

type Att = { id: number; orderId: string; stepKey: string; filename: string; size: number; uploadedAt: string };
const KEY = ["/api/cp-attachments"];
const MAX = 5 * 1024 * 1024;

export function CourierDocs({ orderId, stepKey }: { orderId: string; stepKey: string }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const input = useRef<HTMLInputElement>(null);
  const { data = [] } = useQuery<Att[]>({
    queryKey: [...KEY, orderId],
    queryFn: async () => {
      const r = await omFetch("/api/cp-attachments?orderIds=" + encodeURIComponent(orderId), { credentials: "include" });
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    },
  });
  const mine = data.filter((a) => a.orderId === orderId && a.stepKey === stepKey);
  const onError = (e: Error) => toast({ title: "Could not save the document", description: e.message, variant: "destructive" });

  const upload = useMutation({
    mutationFn: async (f: File) => {
      if (f.size > MAX) throw new Error("The file is larger than 5 MB");
      const r = await omFetch("/api/cp-attachments/" + encodeURIComponent(orderId) + "/" + encodeURIComponent(stepKey), {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/octet-stream", "X-Filename": encodeURIComponent(f.name), "X-Mime": f.type || "application/octet-stream" },
        body: f,
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error((d as any).message || "Upload failed");
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
    onError,
  });
  const remove = useMutation({
    mutationFn: async (id: number) => {
      const r = await omFetch("/api/cp-attachments/" + id, { method: "DELETE", credentials: "include" });
      if (!r.ok) throw new Error("Delete failed");
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
    onError,
  });

  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      {mine.map((a) => (
        <span key={a.id} className="inline-flex items-center gap-1 rounded border bg-muted/40 px-2 py-1">
          <Paperclip className="h-3 w-3" />
          <a className="underline" href={"/api/cp-attachments/file/" + a.id} target="_blank" rel="noreferrer">{a.filename}</a>
          <span className="text-muted-foreground">{Math.max(1, Math.round(a.size / 1024))} KB</span>
          <button
            className="text-muted-foreground hover:text-destructive"
            aria-label="Remove document"
            onClick={() => window.confirm("Remove this document?") && remove.mutate(a.id)}
          >
            <Trash2 className="h-3 w-3" />
          </button>
        </span>
      ))}
      <button className="rounded border px-2 py-1 text-muted-foreground hover:bg-muted" onClick={() => input.current?.click()} disabled={upload.isPending}>
        {upload.isPending ? "Uploading..." : mine.length ? "Add another courier document" : "Attach courier document"}
      </button>
      <input
        ref={input}
        type="file"
        accept="application/pdf,image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) upload.mutate(f);
          e.target.value = "";
        }}
      />
    </div>
  );
}
