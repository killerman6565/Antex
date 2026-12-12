// An offline queue for the screens a person uses on a tablet at the line: the hourly score, why an hour was short, stoppages, the start-of-shift check, a safety report.
// A write that cannot reach the server (no signal, or the browser says it is offline) is kept on the tablet and sent, in order, when the signal returns. Each write carries a key, and the server
// answers a repeat of the same key with its first answer, so an entry that did get through before the signal dropped is never counted twice.
// Only writes that are safe to send late use this (see QUEUEABLE). Anything that needs an answer to carry on (a scan that must match a carton) fails with a clear message instead.
const STORE = "bma-offline-queue";
type Item = { key: string; url: string; method: string; body: string | null; at: number; tries: number };
type Listener = () => void;
const listeners = new Set<Listener>();
let flushing = false; let timer: number | null = null; let failedCount = 0;

// Paths (after /api) that may wait: setting the same hourly score twice is the same as once, and the rest are protected by their key.
export const QUEUEABLE = [/^\/robot\/score$/, /^\/robot\/losses\/hours$/, /^\/robot\/downtime/, /^\/maintenance\/checks$/, /^\/maintenance\/breakdowns$/, /^\/safety\/(incidents|needles)$/, /^\/calls$/];
export const canQueue = (path: string) => QUEUEABLE.some((r) => r.test(path.replace(/^\/api/, "").split("?")[0]));

function read(): Item[] { try { return JSON.parse(localStorage.getItem(STORE) || "[]"); } catch { return []; } }
function write(list: Item[]) { try { localStorage.setItem(STORE, JSON.stringify(list.slice(-500))); } catch { /* storage full or blocked: the entry is lost, which the screen cannot fix */ } listeners.forEach((l) => l()); }
const uuid = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2, 12)).replace(/[^A-Za-z0-9-]/g, "");
export const pending = () => read().length;
export const failed = () => failedCount;
export function subscribe(l: Listener): () => void { listeners.add(l); return () => { listeners.delete(l); }; }
const offline = (e: unknown) => (typeof navigator !== "undefined" && navigator.onLine === false) || e instanceof TypeError;

/** fetch that keeps a queueable write when the network is down. Returns a 202 Response with {queued:true} in that case so the screen carries on. */
export async function queueingFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const method = String(init.method || "GET").toUpperCase();
  if (method === "GET" || !canQueue(url)) return fetch(url, init);
  const key = uuid();
  const headers = { ...((init.headers as Record<string, string>) || {}), "Idempotency-Key": key };
  // Anything already waiting goes first, so entries reach the server in the order they were made.
  if (pending() > 0) { enqueue({ key, url, method, body: (init.body as string) || null, at: Date.now(), tries: 0 }); void flush(); return new Response(JSON.stringify({ queued: true }), { status: 202, headers: { "Content-Type": "application/json" } }); }
  try { return await fetch(url, { ...init, headers }); }
  catch (e) {
    if (!offline(e)) throw e;
    enqueue({ key, url, method, body: (init.body as string) || null, at: Date.now(), tries: 0 });
    return new Response(JSON.stringify({ queued: true }), { status: 202, headers: { "Content-Type": "application/json" } });
  }
}
function enqueue(i: Item) { write([...read(), i]); arm(); }
function arm() { if (timer === null && typeof window !== "undefined") timer = window.setInterval(() => { if (pending() === 0) { if (timer !== null) { window.clearInterval(timer); timer = null; } return; } void flush(); }, 15_000); }

export async function flush(): Promise<void> {
  if (flushing) return; flushing = true;
  try {
    for (;;) {
      const list = read(); const next = list[0]; if (!next) break;
      try {
        const r = await fetch(next.url, { method: next.method, headers: { "Content-Type": "application/json", "Idempotency-Key": next.key }, body: next.body });
        // 4xx means the server read it and said no: send no more of that one, count it so the banner can say so. 5xx: try again later.
        if (r.status >= 500) { write(list.map((x, i) => (i === 0 ? { ...x, tries: x.tries + 1 } : x))); break; }
        if (r.status >= 400) failedCount++;
        write(read().slice(1));
      } catch { break; /* still offline: keep everything, in order */ }
    }
  } finally { flushing = false; listeners.forEach((l) => l()); }
}
export function clearFailed() { failedCount = 0; listeners.forEach((l) => l()); }
if (typeof window !== "undefined") {
  window.addEventListener("online", () => { void flush(); });
  if (pending() > 0) { arm(); void flush(); }
}
