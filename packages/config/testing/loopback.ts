// loopbackFetch: the one fetch of test code, to a server the test started itself on 127.0.0.1 (its daemon, a fake server, its browser's DevTools).
/** The deadline of one request to a test's own server: a hung server fails the call, never the whole run. */
export const LOOPBACK_TIMEOUT_MS = 15_000;

/** `fetch` of `path` on 127.0.0.1:`port`, `init` passed through as it is; its signal is required (TS-REV-6). */
export const loopbackFetch = async (
  port: number,
  path: string,
  init: RequestInit & { readonly signal: AbortSignal },
): Promise<Response> => {
  // Concatenated after the port, `@host/x` or `//host/x` would reach another host.
  if (!path.startsWith('/') || path.startsWith('//')) {
    throw new RangeError(`loopbackFetch: the path must start with one '/', got ${path}`);
  }
  return fetch(`http://127.0.0.1:${String(port)}${path}`, init);
};
