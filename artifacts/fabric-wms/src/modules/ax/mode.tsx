import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

// Basic and advanced: every module has a short way from A to B (basic) and a fuller way that pays back for people who set up more (advanced).
// The choice is kept per device. Basic is the default so a new person sees the short way first. Pages wrap the extra parts in <Advanced>.
export type Mode = "basic" | "advanced";
const KEY = "ax.mode";
const Ctx = createContext<{ mode: Mode; setMode: (m: Mode) => void }>({ mode: "basic", setMode: () => undefined });

export function ModeProvider({ children }: { children: ReactNode }) {
  const [mode, setM] = useState<Mode>(() => (localStorage.getItem(KEY) === "advanced" ? "advanced" : "basic"));
  useEffect(() => { const on = (e: StorageEvent) => { if (e.key === KEY) setM(e.newValue === "advanced" ? "advanced" : "basic"); }; window.addEventListener("storage", on); return () => window.removeEventListener("storage", on); }, []);
  return <Ctx.Provider value={{ mode, setMode: (m) => { localStorage.setItem(KEY, m); setM(m); } }}>{children}</Ctx.Provider>;
}
export const useMode = () => useContext(Ctx);
/** Shows its children only in advanced mode. Use `else` for what basic mode shows instead. */
export function Advanced({ children, otherwise = null }: { children: ReactNode; otherwise?: ReactNode }) { return <>{useMode().mode === "advanced" ? children : otherwise}</>; }
/** The switch in the top bar. */
export function ModeToggle() {
  const { mode, setMode } = useMode();
  const on = mode === "advanced";
  return (
    <button type="button" role="switch" aria-checked={on} onClick={() => setMode(on ? "basic" : "advanced")} title={on ? "Showing every option. Switch to the short way." : "Showing the short way. Switch to show every option."}
      className={"min-h-[44px] pointer-coarse:min-h-12 rounded-md border px-3 py-1.5 text-sm font-medium " + (on ? "border-gray-300 bg-white font-semibold text-primary hover:bg-gray-100" : "border-gray-300 bg-white text-gray-700 hover:bg-gray-100")}>
      {on ? "Advanced" : "Basic"}
    </button>
  );
}
