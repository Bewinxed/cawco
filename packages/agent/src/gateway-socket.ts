/**
 * THE GATEWAY'S PORT OUTLIVES THE AGENT. Every session's harness reaches
 * CawCo's tools at one loopback port (core ports.ts `mcpGatewayPort`), and
 * the agent restarts under them at every install. Held by the agent itself,
 * the port closed with it, and every call and reconnect made until the next
 * agent bound it again was refused: Claude Code fails a call whose resumption
 * is refused at once (measured, 2.1.345, mcp-resume.ts). So the service
 * manager holds the port, as it holds the dashboard's (cli service.ts, the
 * agent's `sockets`): systemd's `cawco-agent.socket`, the LaunchAgent's
 * `Sockets` entry. It hands the listening socket to each agent it starts,
 * and a connection made while none runs waits in the socket's backlog for
 * the next one rather than being refused ("A connection that arrives while
 * the service restarts waits in a socket's backlog for the new process",
 * service-manager units.ts `sockets`).
 *
 * Bun's HTTP server answers on no descriptor it is handed; its net layer
 * does (apps/dashboard inherited-relay.ts). So each connection on the handed
 * socket is accepted by net and piped whole into the gateway's HTTP server,
 * which listens on a unix socket of this process's own. An agent started
 * with no socket handed (by hand, a checkout's run, a test fleet) binds the
 * port itself.
 */
import { randomUUID } from "node:crypto";
import { chmodSync, mkdirSync, rmSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { GATEWAY_SOCKET } from "@cawco/core/ports";
import { handedSockets, noSocketHanded } from "@cawco/core/socket-activation";

/** The listening sockets handed to this agent for the gateway; undefined when none was. */
export const handedGateway = (): number[] | undefined => {
  try {
    return handedSockets(GATEWAY_SOCKET);
  } catch (error) {
    if (noSocketHanded(error)) {
      return undefined;
    }
    throw error;
  }
};

/** What the gateway's listener is stopped by, whichever way it listens. */
export interface GatewayListener {
  stop: (closeActiveConnections?: boolean) => void;
}

/** Each connection on `client` piped whole, both ways, into the HTTP server at `path`; either side's end or failure ends the other. */
const pipeInto = (path: string, client: net.Socket): void => {
  const server = net.createConnection({ path, allowHalfOpen: true });
  client.on("error", () => server.destroy());
  server.on("error", () => client.destroy());
  client.on("close", () => server.destroy());
  server.on("close", () => client.destroy());
  client.pipe(server);
  server.pipe(client);
};

/**
 * `fetch` answering every connection on the handed sockets `fds`, through
 * an HTTP server on a unix socket only this user can reach.
 */
export const serveHanded = async (
  fds: readonly number[],
  fetch: (request: Request) => Promise<Response>
): Promise<GatewayListener> => {
  const dir = join(tmpdir(), `cawco-gateway-${process.pid}-${randomUUID()}`);
  mkdirSync(dir, { mode: 0o700 });
  const path = join(dir, "http.sock");
  // No idle limit, as on the port itself: a long call's stream may go
  // minutes without a byte (Bun's own default cuts it at 10 s).
  const http = Bun.serve({
    unix: path,
    fetch: (request, server) => {
      server.timeout(request, 0);
      return fetch(request);
    },
  });
  chmodSync(path, 0o600);
  const listeners = await Promise.all(
    fds.map(
      (fd) =>
        new Promise<net.Server>((resolve, reject) => {
          const listener = net.createServer({ allowHalfOpen: true }, (client) =>
            pipeInto(path, client)
          );
          listener.once("error", reject);
          listener.listen({ fd }, () => resolve(listener));
        })
    )
  );
  return {
    stop: (closeActiveConnections) => {
      for (const listener of listeners) {
        listener.close();
      }
      http.stop(closeActiveConnections);
      rmSync(dir, { recursive: true, force: true });
    },
  };
};
