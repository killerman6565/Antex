/** setInterval that does nothing while the tab is hidden and runs once as soon as it is shown again. Clear it with window.clearInterval as usual. */
export function visibleInterval(fn: () => void, ms: number): number {
  let missed = false;
  const id = window.setInterval(() => { if (document.hidden) { missed = true; return; } missed = false; fn(); }, ms);
  const onShow = () => { if (!document.hidden && missed) { missed = false; fn(); } };
  document.addEventListener("visibilitychange", onShow);
  const orig = window.clearInterval.bind(window);
  // remove the listener when this interval is cleared
  const clear = () => document.removeEventListener("visibilitychange", onShow);
  intervals.set(id, clear);
  void orig;
  return id;
}
const intervals = new Map<number, () => void>();
const realClear = window.clearInterval.bind(window);
window.clearInterval = ((id?: number) => { if (id !== undefined && intervals.has(id)) { intervals.get(id)!(); intervals.delete(id); } realClear(id as number); }) as typeof window.clearInterval;
