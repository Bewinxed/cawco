/**
 * How the agent dials a server somebody else started on a port: a preview's
 * dev server, on this machine or inside a workspace (`bridge-relay.ts`).
 */

/**
 * The name such a server is dialled by. It may listen on 127.0.0.1, on `::1`
 * or on both, as `localhost` resolved for it (Vite, Nuxt and Rsbuild bind
 * whichever comes first). Bun answers this name itself as `[::1, 127.0.0.1]`,
 * asking no resolver or hosts file, and its every connect (`fetch`,
 * `WebSocket`, `Bun.connect`) dials both and keeps the first that opens, so a
 * request is sent once (bun 1.4 dns.rs `localhost_results`, usockets
 * context.c `start_connections`); Chromium does the same. Refused means
 * nothing listens on either.
 */
export const SERVER_HOST = "localhost";

/** Where a server is reached: the unix socket of the bridge into its workspace's network, or this machine's own loopback. */
export type ServerReach = string | "host";

/** A `fetch` of `path` from the server on `port`: its address, and the socket it goes through. */
export const serverRequest = (
  reached: ServerReach,
  port: number,
  path: string
): { url: string; via: { unix?: string } } => ({
  url: `http://${SERVER_HOST}:${port}${path}`,
  via: reached === "host" ? {} : { unix: reached },
});

/** The WebSocket address of `path` on the server on `port`. */
export const serverSocket = (
  reached: ServerReach,
  port: number,
  path: string
): string =>
  reached === "host"
    ? `ws://${SERVER_HOST}:${port}${path}`
    : `ws+unix://${reached}:${path}`;

/** Whether something on this machine's loopback accepts a connection on `port`: opened and closed, nothing sent. */
export const accepts = (port: number): Promise<boolean> =>
  Bun.connect({
    hostname: SERVER_HOST,
    port,
    socket: {
      open: (socket) => {
        socket.end();
      },
      data: () => undefined,
    },
  }).then(
    () => true,
    () => false
  );
