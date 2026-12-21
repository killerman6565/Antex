import { Component, Suspense, type ReactNode } from "react";
import { useLocation } from "wouter";
import { SkeletonBlock } from "@/components/skeleton-rows";
import { isChunkLoadError } from "@/lib/chunkError";

// The one waiting state, and the one failure state, for a page that is downloaded when it is first opened (every module's pages are lazy). It stands inside the module's Layout, so the menu
// stays put and the grey shapes of a dashboard (tiles, then a chart) show until the page's file arrives.
// If the file cannot be downloaded (no signal, or the app was updated) the person is told so plainly. A browser keeps a failed file failed for the life of the page, so Try again reloads it.
// Any other error is passed on to the page boundary in App.tsx, as before.
type State = { error: Error | null };
class LoadBoundary extends Component<{ children: ReactNode; resetKey: string }, State> {
  state: State = { error: null };
  static getDerivedStateFromError(error: Error): State { return { error }; }
  componentDidUpdate(prev: { resetKey: string }) { if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null }); }
  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    if (!isChunkLoadError(error)) throw error;
    return (
      <div className="mx-auto mt-10 max-w-md rounded-lg border bg-white p-6 text-center shadow-sm" role="alert" data-testid="page-load-failed">
        <p className="text-sm">This page could not load. Check the connection and try again.</p>
        <button type="button" className="mt-4 rounded border px-3 py-1.5 text-sm hover:bg-gray-50" onClick={() => window.location.reload()}>Try again</button>
      </div>
    );
  }
}

export function PageSuspense({ children }: { children: ReactNode }) {
  const [loc] = useLocation();
  return (
    <LoadBoundary resetKey={loc}>
      <Suspense fallback={<div className="p-4 md:p-6" data-testid="page-loading"><SkeletonBlock tiles={4} chartHeight={240} /></div>}>
        {children}
      </Suspense>
    </LoadBoundary>
  );
}
