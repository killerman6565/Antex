// Order Management talks to /api/om on the platform API. The platform fetch wrapper adds the Clerk token.
export function omFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const target = typeof input === "string" && input.startsWith("/api/") ? "/api/om" + input.slice(4) : input;
  return fetch(target, init);
}
