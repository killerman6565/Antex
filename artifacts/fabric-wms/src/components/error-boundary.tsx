import { Component, type ErrorInfo, type ReactNode } from "react";
import { useLocation } from "wouter";

// After a new version is published, a page that was open can ask for a file that no longer exists, and the screen goes blank.
// One reload fetches the new version. It is only tried once in 30 seconds, so a real fault can never loop.
export function reloadOnce(): boolean {
  // With no signal a reload only loads nothing: stay on the page the person is using (a tablet keeps its entries and sends them later).
  if (typeof navigator !== "undefined" && navigator.onLine === false) return false;
  try {
    const last = Number(window.sessionStorage.getItem("argento-reload-at") || 0);
    if (Date.now() - last < 30_000) return false;
    window.sessionStorage.setItem("argento-reload-at", String(Date.now()));
  } catch {
    /* storage can be blocked: reload anyway, once per page load */
  }
  window.location.reload();
  return true;
}

const STALE = /dynamically imported module|importing a module script|Loading chunk|Loading CSS chunk|Failed to fetch dynamically/i;

type Props = { children: ReactNode; resetKey?: string };
type State = { error: Error | null };

// Without this, any error while drawing a page leaves the whole screen blank. With it the person sees a message and a way out.
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };
  // A page that fails the first time it is drawn (the sign-in or its data not quite ready) is drawn once more before the person sees
  // an error. If it fails again the message appears.
  private failures = 0;
  private timer: number | null = null;

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[page error]", error, info.componentStack);
    if (STALE.test(String(error && error.message))) {
      reloadOnce();
      return;
    }
    this.failures += 1;
    if (this.failures === 1) this.timer = window.setTimeout(() => this.setState({ error: null }), 400);
  }

  componentDidUpdate(prev: Props) {
    if (prev.resetKey !== this.props.resetKey) {
      this.failures = 0;
      if (this.state.error) this.setState({ error: null });
    }
  }

  componentWillUnmount() {
    if (this.timer) window.clearTimeout(this.timer);
  }

  render() {
    if (!this.state.error) return this.props.children;
    const stale = STALE.test(String(this.state.error.message));
    if (!stale && this.failures <= 1) return <div className="p-6 text-sm text-gray-500">Loading...</div>;
    return (
      <div className="mx-auto mt-16 max-w-md rounded-lg border bg-white p-6 text-center shadow-sm" role="alert">
        <div className="text-lg font-semibold">{stale ? "A new version is ready" : "This page could not be shown"}</div>
        <p className="mt-2 text-sm text-gray-600">
          {stale ? "The app was updated while this page was open. Reload to get the new version." : "Something went wrong while drawing this page. Your data is safe. Try again, or use the menu to go somewhere else."}
        </p>
        <div className="mt-4 flex justify-center gap-2">
          <button className="rounded border px-3 py-1.5 text-sm hover:bg-gray-50" onClick={() => this.setState({ error: null })}>Try again</button>
          <button className="rounded px-3 py-1.5 text-sm text-white" style={{ background: "hsl(var(--primary))" }} onClick={() => window.location.reload()}>Reload</button>
        </div>
        {!stale && <div className="mt-3 break-words text-xs text-muted-foreground">{String(this.state.error.message).slice(0, 160)}</div>}
      </div>
    );
  }
}

// Clears itself when the person goes to another page.
export function PageBoundary({ children }: { children: ReactNode }) {
  const [loc] = useLocation();
  return <ErrorBoundary resetKey={loc}>{children}</ErrorBoundary>;
}
