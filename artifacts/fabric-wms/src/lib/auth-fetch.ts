import { setAuthTokenGetter, type AuthTokenGetter } from "@workspace/api-client-react";

let clerkTokenGetter: AuthTokenGetter | null = null;
let clerkTokenRefresher: AuthTokenGetter | null = null;

/**
 * Register Clerk's active session token for both generated API calls and
 * direct same-origin /api fetches used throughout the app. The optional
 * refresher asks Clerk for a brand new token (not the cached one), used for
 * the single retry after a 401.
 */
export function setClerkTokenGetter(getter: AuthTokenGetter | null, refresher?: AuthTokenGetter | null): void {
  clerkTokenGetter = getter;
  clerkTokenRefresher = refresher ?? null;
  setAuthTokenGetter(getter);
}

// A server that has just woken up, or a page that was left open until the
// session token expired, answers the first request or two with an error. Reads
// are safe to repeat, so wait and try again before anyone sees "failed to load".
const GATEWAY_STATUSES = new Set([502, 503, 504]);
const RETRY_DELAYS_MS = [1000, 2500, 5000];

type FetchFn = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export interface ApiFetchDeps {
  nativeFetch: FetchFn;
  origin: string;
  getToken: () => AuthTokenGetter | null;
  getRefresher: () => AuthTokenGetter | null;
  onAccessDenied: () => void;
  sleep?: (ms: number) => Promise<void>;
}

export function createApiFetch(deps: ApiFetchDeps): FetchFn {
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));

  return async (input, init) => {
    const requestUrl =
      typeof input === "string"
        ? new URL(input, deps.origin)
        : input instanceof URL
          ? input
          : new URL((input as Request).url);

    const isApiRequest =
      requestUrl.origin === deps.origin &&
      (requestUrl.pathname === "/api" || requestUrl.pathname.startsWith("/api/"));

    if (!isApiRequest) {
      return deps.nativeFetch(input, init);
    }

    const isRequestObject = typeof input !== "string" && !(input instanceof URL);
    const method = (init?.method ?? (isRequestObject ? (input as Request).method : "GET")).toUpperCase();
    const isRead = method === "GET" || method === "HEAD";
    // A Request object's body can only be sent once, so only repeat those that carry none.
    const canRepeat = isRead || !isRequestObject;

    const baseHeaders = new Headers(isRequestObject ? (input as Request).headers : undefined);
    new Headers(init?.headers).forEach((value, key) => baseHeaders.set(key, value));
    const callerSetAuth = baseHeaders.has("authorization");

    const attempt = async (fresh: boolean): Promise<Response> => {
      const headers = new Headers(baseHeaders);
      const getter = fresh ? (deps.getRefresher() ?? deps.getToken()) : deps.getToken();
      if (!callerSetAuth || fresh) {
        if (getter) {
          const token = await getter();
          if (token) headers.set("Authorization", `Bearer ${token}`);
        }
      }
      return deps.nativeFetch(input, { ...init, headers });
    };

    let response: Response | null = null;
    let networkError: unknown = null;
    try {
      response = await attempt(false);
    } catch (err) {
      networkError = err;
    }

    // Signed in, but the token was missing or had just expired: ask for a new one, once.
    if (response && response.status === 401 && canRepeat && deps.getToken()) {
      try {
        const again = await attempt(true);
        if (again.status !== 401) response = again;
      } catch {
        // keep the first answer
      }
    }

    // Waking server or dropped connection: wait and try the read again.
    if (isRead) {
      for (const delay of RETRY_DELAYS_MS) {
        const failed = networkError !== null || (response !== null && GATEWAY_STATUSES.has(response.status));
        if (!failed) break;
        await sleep(delay);
        try {
          response = await attempt(false);
          networkError = null;
        } catch (err) {
          networkError = err;
        }
      }
    }

    if (networkError !== null) throw networkError;
    const finalResponse = response as Response;
    if (finalResponse.status === 403 && requestUrl.pathname !== "/api/auth/permissions") {
      deps.onAccessDenied();
    }
    return finalResponse;
  };
}

if (typeof window !== "undefined") {
  window.fetch = createApiFetch({
    nativeFetch: window.fetch.bind(window),
    origin: window.location.origin,
    getToken: () => clerkTokenGetter,
    getRefresher: () => clerkTokenRefresher,
    onAccessDenied: () => window.dispatchEvent(new Event("argento:access-denied")),
  });
}
