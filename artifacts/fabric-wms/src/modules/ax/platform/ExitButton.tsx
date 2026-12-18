import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation } from "wouter";
import { LogOut } from "lucide-react";

// The way out of the full-screen modes (tablet, workshop tablet, factory-floor screen): a small, faint icon in a corner and a confirmation, so it is never hit by accident.
// It goes back to the office screens. shortcut: no PIN, anyone standing at the screen can leave; add one when Antex wants the tablets locked to the floor.
export function ExitButton({ colour = "#ffffff", label = "Leave this screen", className = "" }: { colour?: string; label?: string; className?: string }) {
  const [, go] = useLocation(); const [open, setOpen] = useState(false); const stay = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (open) stay.current?.focus(); }, [open]);
  useEffect(() => { if (!open) return; const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); }; document.addEventListener("keydown", esc); return () => document.removeEventListener("keydown", esc); }, [open]);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label={label} title={label} className={"flex h-11 w-11 shrink-0 items-center justify-center rounded-full opacity-40 hover:opacity-100 focus-visible:opacity-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 " + className} style={{ color: colour }}>
        <LogOut size={18} aria-hidden />
      </button>
      {open && createPortal(
        <div role="dialog" aria-modal="true" aria-label={label} className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 text-gray-900 shadow-xl">
            <h2 className="text-xl font-bold">Leave this screen?</h2>
            <p className="mt-1 text-base text-gray-700">You go back to the Antex office screens. Anyone signed in on this tablet is signed out.</p>
            <div className="mt-4 grid grid-cols-2 gap-3">
              <button ref={stay} type="button" onClick={() => setOpen(false)} className="min-h-[56px] rounded-xl border-2 border-gray-300 text-lg font-bold">Stay</button>
              <button type="button" onClick={() => { try { sessionStorage.removeItem("ax.tablet.op"); } catch { /* storage may be blocked */ } setOpen(false); go("/"); }} className="min-h-[56px] rounded-xl bg-green-700 text-lg font-bold text-white">Leave</button>
            </div>
          </div>
        </div>, document.body)}
    </>
  );
}
