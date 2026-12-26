/** Bun's net layer adopts fds; its HTTP layer (1.4.2) does not. */
import { randomUUID } from "node:crypto";
import { chmodSync, mkdirSync, rmSync } from "node:fs";
import type { IncomingMessage, Server } from "node:http";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { endProcess, listenOrEnd } from "@cawco/core/listeners";

const HEADER = "x-cawco-relay-token";

/** The client a relayed connection came from, as its listening socket accepted it. */
interface Peer {
  address: string | undefined;
  port: number | undefined;
}

/** What {@link listenInherited} gives the server's stop: stop taking connections, then hang up the ones relayed. */
interface InheritedRelay {
  destroy: () => void;
  stopAccepting: () => void;
}

const peers = new Map<string, Peer>();
const channels = new WeakMap<net.Socket, Peer>();

/** First-request nonce binds the HTTP socket to its real accepted peer. */
export function applyRelayPeer(request: IncomingMessage): Peer {
  let peer = channels.get(request.socket);
  if (!peer) {
    const token = request.headers[HEADER];
    peer = typeof token === "string" ? peers.get(token) : undefined;
    if (!peer) {
      throw new Error("Unrecognised private dashboard relay connection");
    }
    channels.set(request.socket, peer);
    Object.defineProperty(request.socket, "remoteAddress", {
      value: peer.address,
      configurable: true,
    });
    Object.defineProperty(request.socket, "remotePort", {
      value: peer.port,
      configurable: true,
    });
  }
  // Never accept a caller's address/nonce header, including on keep-alive requests.
  delete request.headers[HEADER];
  request.headers["x-cawco-peer-address"] = peer.address;
  return peer;
}

/** `httpServer` answering on every inherited listening socket in `fds`, each relayed into it. */
export async function listenInherited(
  httpServer: Server,
  fds: readonly number[],
  ready: () => void
): Promise<InheritedRelay> {
  const dir = join(tmpdir(), `cawco-dashboard-${process.pid}-${randomUUID()}`);
  mkdirSync(dir, { mode: 0o700 });
  const path = join(dir, "http.sock");
  await listenOrEnd(httpServer, path, "[cawco] the dashboard's own socket");
  chmodSync(path, 0o600);
  const tunnels = new Set<net.Socket>();
  const relay = (client: net.Socket): void => {
    const token = randomUUID();
    peers.set(token, {
      address: client.remoteAddress,
      port: client.remotePort,
    });
    const upstream = net.createConnection({ path, allowHalfOpen: true });
    tunnels.add(client);
    client.pause();
    const finish = () => {
      peers.delete(token);
      tunnels.delete(client);
    };
    client.on("close", finish);
    client.on("error", () => upstream.destroy());
    upstream.on("error", () => client.destroy());
    upstream.on("close", () => {
      if (!upstream.readableEnded) {
        client.destroy();
      }
    });
    client.on("close", () => upstream.destroy());
    // Parse only the first HTTP header. Bodies, upgrades and later messages are opaque.
    let header = Buffer.alloc(0);
    const first = (chunk: Buffer): void => {
      header = Buffer.concat([header, chunk]);
      const end = header.indexOf("\r\n\r\n");
      if (end < 0) {
        if (header.length > 65_536) {
          client.destroy(new Error("HTTP header too large"));
          upstream.destroy();
        }
        return;
      }
      client.pause();
      client.removeListener("data", first);
      const lines = header.subarray(0, end).toString("latin1").split("\r\n");
      const clean = lines.filter(
        (line, i) => i === 0 || !line.toLowerCase().startsWith(`${HEADER}:`)
      );
      const forwarded = Buffer.concat([
        Buffer.from(
          `${clean.join("\r\n")}\r\n${HEADER}: ${token}\r\n\r\n`,
          "latin1"
        ),
        header.subarray(end + 4),
      ]);
      const start = () => {
        client.pipe(upstream);
        client.resume();
      };
      if (upstream.write(forwarded)) {
        start();
      } else {
        upstream.once("drain", start);
      }
    };
    client.on("data", first);
    client.on("end", () => upstream.end());
    upstream.pipe(client);
    upstream.once("connect", () => client.resume());
  };
  let listening = 0;
  const listeners = fds.map((fd) => {
    const listener = net.createServer({ allowHalfOpen: true }, relay);
    listener.on("error", (error) =>
      endProcess(`[cawco] the dashboard's listening socket ${fd}`, error)
    );
    listener.listen({ fd }, () => {
      listening += 1;
      if (listening === fds.length) {
        ready();
      }
    });
    return listener;
  });
  process.once("exit", () => rmSync(dir, { recursive: true, force: true }));
  return {
    stopAccepting: () => {
      for (const listener of listeners) {
        listener.close();
      }
    },
    destroy: () => {
      for (const socket of tunnels) {
        socket.destroy();
      }
    },
  };
}
