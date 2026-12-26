// A test's own server on 127.0.0.1: listenLoopback starts an http or https server on port 0 and answers the port, closeServer ends it with its open connections.
/** The members of node's http.Server and https.Server these helpers use; either one fits. */
export type LoopbackServer = {
  readonly once: (event: 'error', listener: (error: Error) => void) => unknown;
  readonly listen: (port: number, host: string, listening: () => void) => unknown;
  readonly address: () => string | { readonly port: number } | null;
  readonly closeAllConnections: () => void;
  readonly close: (closed: () => void) => unknown;
};

/** Listens on 127.0.0.1 port 0 and answers the port the system gave. */
export const listenLoopback = async (server: LoopbackServer): Promise<number> => {
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      resolve();
    });
  });
  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('the server has no TCP address');
  }
  return address.port;
};

/** Drops the open connections (a browser keeps them alive), then waits for the server to close. */
export const closeServer = async (server: LoopbackServer): Promise<void> =>
  new Promise((resolve) => {
    server.closeAllConnections();
    server.close(() => {
      resolve();
    });
  });
