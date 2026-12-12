import { useState } from "react";
import { CircleHelp } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { helpFor } from "@/lib/help";

// The Help button in the top bar. Opens a guide for the page you are on: what it is for, what is on it, what to fill in,
// the order to do things in, and things worth knowing. A solid white pill so it stands out on the dark bar.
export function HelpButton({ moduleKey, location }: { moduleKey: string; location: string }) {
  const [open, setOpen] = useState(false);
  const entry = helpFor(moduleKey, location);
  if (!entry) return null;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 rounded-md border border-white/40 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-white/10"
        aria-label="Help for this page"
        title="Help for this page"
        data-testid="help-button"
      >
        <CircleHelp size={16} />
        <span>Help</span>
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{entry.title}</DialogTitle>
            <DialogDescription className="text-sm text-foreground">{entry.summary}</DialogDescription>
          </DialogHeader>
          {entry.sections && entry.sections.length > 0 && (
            <div>
              <div className="mb-1 text-sm font-semibold">What is on this page</div>
              <dl className="space-y-1.5 text-sm">
                {entry.sections.map((s, i) => (
                  <div key={i}>
                    <dt className="inline font-medium">{s.name}. </dt>
                    <dd className="inline text-muted-foreground">{s.text}</dd>
                  </div>
                ))}
              </dl>
            </div>
          )}
          {entry.fields && entry.fields.length > 0 && (
            <div>
              <div className="mb-1 text-sm font-semibold">What to fill in</div>
              <dl className="space-y-1.5 text-sm">
                {entry.fields.map((s, i) => (
                  <div key={i}>
                    <dt className="inline font-medium">{s.name}. </dt>
                    <dd className="inline text-muted-foreground">{s.text}</dd>
                  </div>
                ))}
              </dl>
            </div>
          )}
          {entry.steps && entry.steps.length > 0 && (
            <div>
              <div className="mb-1 text-sm font-semibold">How to</div>
              <ol className="list-decimal space-y-1 pl-5 text-sm">
                {entry.steps.map((s, i) => <li key={i}>{s}</li>)}
              </ol>
            </div>
          )}
          {entry.insight && entry.insight.length > 0 && (
            <div>
              <div className="mb-1 text-sm font-semibold">What to look for</div>
              <ul className="list-disc space-y-1 pl-5 text-sm">
                {entry.insight.map((s, i) => <li key={i}>{s}</li>)}
              </ul>
            </div>
          )}
          {entry.tips && entry.tips.length > 0 && (
            <div>
              <div className="mb-1 text-sm font-semibold">Good to know</div>
              <ul className="list-disc space-y-1 pl-5 text-sm">
                {entry.tips.map((s, i) => <li key={i}>{s}</li>)}
              </ul>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
