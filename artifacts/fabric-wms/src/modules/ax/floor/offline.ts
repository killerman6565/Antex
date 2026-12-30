import { useEffect, useState } from "react";
import { axApi } from "../shared";

// The tablet's offline queue. A save that cannot reach the server (no signal, or the browser says it is offline) is kept in this browser, one entry for each action with its own id,
// and sent again in order when the signal returns. The id goes to the server as an Idempotency-Key, so an entry that did get through just before the signal dropped is answered
// from the first time and never counted twice (middlewares/idempotency.ts keeps the answer for a week).
// The limit, plainly: only saves wait. Reads (the machine screen, the job card, who is signed in) need the network, and a screen that depends on the answer of a queued save
// (a stop id to restart, the new total on the job) shows what was typed until the signal is back. Entries wait in this browser's storage: clearing the browser's data loses them.
const STORE = "ax.offline.queue";
export type Item = { id: string; path: string; method: string; body: string | null; at: number; tries: number };
type Refused = { path: string; message: string };
const listeners = new Set<() => void>();
let flushing = false, timer: number | undefined; let refused: Refused[] = [];

// Paths (after /api/ax) that may wait: start, stop, resume, output, reject, waste, finish, and the calls and breakdowns raised from the tablet.
const QUEUEABLE = [/^\/floor\/jobs\/\d+\/(start|setup|output|finish)$/, /^\/floor\/checklists\/[^/]+$/, /^\/floor\/machines\/[^/]+\/stop$/, /^\/floor\/stops\/\d+\/resume$/, /^\/floor\/(rejects|waste)$/, /^\/calls$/, /^\/care\/breakdowns$/, /^\/care\/breakdowns\/\d+\/close$/];
export const canQueue = (path: string) => QUEUEABLE.some((r) => r.test(path.split("?")[0]));

const read = (): Item[] => { try { return JSON.parse(localStorage.getItem(STORE) || "[]"); } catch { return []; } };
const write = (l: Item[]) => { try { localStorage.setItem(STORE, JSON.stringify(l.slice(-500))); } catch { /* storage full or blocked: the entry cannot be kept */ } listeners.forEach((f) => f()); };
const uuid = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2, 12)).replace(/[^A-Za-z0-9-]/g, "");
export const pending = () => read().length;
// a request that hangs on a weak signal is cut after 20 s and kept in the queue (the Idempotency-Key makes a retry safe even if the server did get it)
const SLOW_MS = 20_000;
const slow = (): AbortSignal | undefined => (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(SLOW_MS) : undefined);
const isNetwork = (e: unknown) => (typeof navigator !== "undefined" && navigator.onLine === false) || e instanceof TypeError || ["TimeoutError", "AbortError"].includes((e as { name?: string } | null)?.name || "");

/** Same as axApi. A write on the list above that cannot reach the server is queued and answered with { queued: true } so the screen can carry on. */
export async function tabletApi<T = any>(path: string, init?: RequestInit): Promise<T> {
  const method = String((init && init.method) || "GET").toUpperCase();
  if (method === "GET" || !canQueue(path)) return axApi<T>(path, init);
  const id = uuid(), body = (init && (init.body as string)) || null;
  const item: Item = { id, path, method, body, at: Date.now(), tries: 0 };
  // anything already waiting goes first, so the entries reach the server in the order they were made
  if (pending() > 0) { enqueue(item); void flush(); return { queued: true } as T; }
  try { return await axApi<T>(path, { ...init, signal: slow(), headers: { ...((init && init.headers) || {}), "Idempotency-Key": id } }); }
  catch (e) { if (!isNetwork(e)) throw e; enqueue(item); return { queued: true } as T; }
}
function enqueue(i: Item) { write([...read(), i]); arm(); }
function arm() { if (timer === undefined && typeof window !== "undefined") timer = window.setInterval(() => { if (pending() === 0) { window.clearInterval(timer); timer = undefined; return; } void flush(); }, 15_000); }

/** Sends what is waiting, oldest first. Stops at the first entry that cannot get through (still offline, or the server is down) and keeps everything in order. */
export async function flush(): Promise<void> {
  if (flushing) return; flushing = true; listeners.forEach((f) => f());
  try {
    for (;;) {
      const list = read(), next = list[0]; if (!next) break;
      try {
        // when it was pressed and what this tablet's clock says now: the server works out the real time from the two, so a wrong clock does no harm
        const body = JSON.stringify({ ...(next.body ? JSON.parse(next.body) : {}), at: next.at, deviceNow: Date.now() });
        const r = await fetch("/api/ax" + next.path, { method: next.method, headers: { "Content-Type": "application/json", "Idempotency-Key": next.id }, body, signal: slow() });
        if (r.status >= 500 || r.status === 408 || r.status === 429) { write(list.map((x, i) => (i === 0 ? { ...x, tries: x.tries + 1 } : x))); break; }
        // a 4xx means the server read it and said no (the machine was already stopped, say): it is not sent again, and the person is told
        if (r.status >= 400) { let m = "The server did not accept it."; try { m = (await r.json()).error || m; } catch { /* keep the default */ } refused = [...refused, { path: next.path, message: m }].slice(-5); }
        write(read().slice(1));
      } catch { break; }
    }
  } finally { flushing = false; listeners.forEach((f) => f()); }
}
export const dismissRefused = () => { refused = []; listeners.forEach((f) => f()); };

if (typeof window !== "undefined") {
  window.addEventListener("online", () => { void flush(); });
  if (pending() > 0) { arm(); void flush(); }
}

/** For the banner: how many saves are waiting, whether the browser says it is online, whether a send is under way, and anything the server refused. */
export function useQueue() {
  const [, tick] = useState(0); const [online, setOnline] = useState(typeof navigator === "undefined" ? true : navigator.onLine);
  useEffect(() => {
    const f = () => tick((n) => n + 1); listeners.add(f); const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener("online", on); window.addEventListener("offline", off);
    return () => { listeners.delete(f); window.removeEventListener("online", on); window.removeEventListener("offline", off); };
  }, []);
  return { waiting: pending(), online, sending: flushing, refused, retry: flush };
}
