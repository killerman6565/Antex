import { useCallback, useRef, useState, type ReactNode } from "react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { ToastAction } from "@/components/ui/toast";
import { toast } from "@/hooks/use-toast";

// The one way to ask "are you sure?" and the one way to offer an undo (UI rules 45 and 54). It replaces window.confirm, whose "OK" and "Cancel" say nothing about what happens.
//
// Ask only for what is destructive or cannot be undone. The title names the item, and each button names its outcome:
//
//   const { ask, dialog } = useConfirm();
//   ...
//   if (!(await ask({ title: "Delete roll 123?", body: "Its history is kept.", confirm: "Delete roll 123", cancel: "Keep roll", danger: true }))) return;
//   ...
//   return <>{page}{dialog}</>;
//
// For anything that can be put back, do not ask: do it, then call undoable() so a toast offers "Undo" for ten seconds:
//
//   await api.archive(id);
//   undoable({ message: "Style ABC archived", undo: () => api.restore(id) });
export type ConfirmOpts = { title: string; body?: ReactNode; confirm: string; cancel: string; danger?: boolean };

export function useConfirm() {
  const [opts, setOpts] = useState<ConfirmOpts | null>(null);
  const answer = useRef<((ok: boolean) => void) | null>(null);
  const ask = useCallback((o: ConfirmOpts) => new Promise<boolean>((res) => { answer.current?.(false); answer.current = res; setOpts(o); }), []);
  const done = (ok: boolean) => { const r = answer.current; answer.current = null; setOpts(null); r?.(ok); };
  const dialog = (
    <AlertDialog open={opts !== null} onOpenChange={(o) => { if (!o) done(false); }}>
      {opts && (
        <AlertDialogContent data-testid="confirm-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle>{opts.title}</AlertDialogTitle>
            {opts.body && <AlertDialogDescription asChild><div>{opts.body}</div></AlertDialogDescription>}
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2 sm:gap-0">
            <AlertDialogCancel onClick={() => done(false)}>{opts.cancel}</AlertDialogCancel>
            <AlertDialogAction className={opts.danger ? "border-destructive-border bg-destructive text-destructive-foreground" : undefined} onClick={() => done(true)} data-testid="confirm-yes">{opts.confirm}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      )}
    </AlertDialog>
  );
  return { ask, dialog };
}

/** The action has already happened. Show what was done and an Undo button for 10 seconds (or `seconds`). If undo fails, say so in words and leave the record as it is. */
export function undoable({ message, undo, seconds = 10 }: { message: string; undo: () => Promise<unknown> | unknown; seconds?: number }) {
  const t = toast({
    title: message,
    description: "You can undo this for " + seconds + " seconds.",
    duration: seconds * 1000,
    action: (
      <ToastAction altText={"Undo: " + message} className="pointer-coarse:h-12 pointer-coarse:px-5" onClick={async () => { try { await undo(); t.dismiss(); } catch { t.update({ id: t.id, title: "Not undone", description: "Nothing was changed. Check the list and try again." }); } }}>Undo</ToastAction>
    ),
  });
  return t;
}
