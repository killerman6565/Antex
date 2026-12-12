import { DEMO_MODE } from "@/lib/demo";
import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

// "Install app" button. Chrome, Edge and Android Chrome let a page start the install itself (beforeinstallprompt). Safari on
// iPhone and iPad does not, so it gets the two steps to follow. The browser decides where the app is saved: the phone home
// screen, or the Windows desktop and Start menu, with a Pin to taskbar choice where the browser offers one.

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

let deferred: InstallEvent | null = null;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((f) => f());

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferred = e as InstallEvent;
    tell();
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
    tell();
  });
}

function isInstalled(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.matchMedia("(display-mode: standalone)").matches || (window.navigator as any).standalone === true;
  } catch (_e) {
    return false;
  }
}

function platform(): "ios" | "android" | "desktop" {
  const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
  // iPadOS reports itself as a Mac with a touch screen
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && typeof navigator !== "undefined" && navigator.maxTouchPoints > 1)) return "ios";
  if (/Android/i.test(ua)) return "android";
  return "desktop";
}

export function InstallApp(props: { variant?: "page" | "header" }) {
  return <InstallAppInner {...props} />;
}

function InstallAppInner({ variant = "page" }: { variant?: "page" | "header" }) {
  const [, setTick] = useState(0);
  const [help, setHelp] = useState(false);

  useEffect(() => {
    const f = () => setTick((n) => n + 1);
    listeners.add(f);
    return () => {
      listeners.delete(f);
    };
  }, []);

  if (isInstalled()) return null;
  const plat = platform();

  const click = async () => {
    if (deferred) {
      const ev = deferred;
      try {
        await ev.prompt();
        await ev.userChoice;
      } catch (_e) {
        /* the dialog was dismissed */
      }
      deferred = null;
      tell();
      return;
    }
    setHelp(true);
  };

  const cls =
    variant === "header"
      ? "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium text-white/90 transition-colors hover:bg-white/10 hover:text-white"
      : "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-stone-300 bg-white px-5 text-sm font-semibold text-stone-800 transition-colors hover:bg-stone-50";

  return (
    <>
      <button type="button" onClick={click} className={cls} data-testid="button-install-app">
        <Download size={variant === "header" ? 14 : 16} />
        <span className={variant === "header" ? "hidden sm:inline" : ""}>{plat === "ios" ? "Add to Home Screen" : "Install app"}</span>
      </button>

      <Dialog open={help} onOpenChange={setHelp}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Put BMA on your {plat === "desktop" ? "computer" : "home screen"}</DialogTitle>
            <DialogDescription>It opens like an app, in its own window, with the BMA icon.</DialogDescription>
          </DialogHeader>
          {plat === "ios" && (
            <ol className="list-decimal space-y-2 pl-5 text-sm">
              <li>Open this page in Safari (not inside another app).</li>
              <li>Tap the Share button, the square with an arrow pointing up.</li>
              <li>Scroll down and tap <b>Add to Home Screen</b>, then <b>Add</b>.</li>
            </ol>
          )}
          {plat === "android" && (
            <ol className="list-decimal space-y-2 pl-5 text-sm">
              <li>Tap the browser menu, the three dots at the top right.</li>
              <li>Tap <b>Install app</b> (or <b>Add to Home screen</b>), then <b>Install</b>.</li>
            </ol>
          )}
          {plat === "desktop" && (
            <ol className="list-decimal space-y-2 pl-5 text-sm">
              <li>In Chrome or Edge, click the install icon at the right end of the address bar, or open the menu and choose <b>Install BMA</b> (Chrome: Save and share, then Install page as app).</li>
              <li>When it asks, tick <b>Pin to taskbar</b> and <b>Desktop shortcut</b> if they are offered (Edge offers both), then click Install.</li>
              <li>If it was not pinned: open the installed app, right-click its icon on the taskbar and choose <b>Pin to taskbar</b>. A web page cannot pin itself.</li>
              <li>Firefox and Safari on a computer cannot install it. Use Chrome or Edge.</li>
            </ol>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
