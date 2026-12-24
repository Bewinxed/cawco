/**
 * Where the SSH connections the hub holds to the machines it added over SSH
 * (ssh-tunnels.ts) bring their machines in: a listener on this host's
 * loopback for each such machine, which carries every request and socket on
 * to the hub's own port, marked as having come through a machine's forward
 * and named by the address the person gave its add.
 *
 * What arrives here is held to the hub's own mode, as a request over the
 * tailnet is (hub-auth.ts `classify`): any local user of a machine reaches
 * its forward, as any local user of a tailnet machine reaches the hub's
 * tailnet address, so the two are one rule. The mark says which add's
 * forward a request came through, so the hub reads the door's address and
 * record from it alone: a secret this process made at start and keeps in
 * memory, set here on every request and socket and refused from anyone else.
 *
 * Every connection through a forward reaches the hub from this host's
 * loopback, so its own address names no machine. Each add's listener says
 * the host of the SSH target the person gave it instead
 * (core `CLIENT_ADDRESS_HEADER`, which the hub reads beside the door's mark,
 * client-address.ts `clientAddressOf`): the machine waiting to be admitted, a log
 * line, a pairing asked from it all name that host, never 127.0.0.1.
 *
 * The machine's agent carries its loopback's dashboard and preview ports
 * here too (agent hub-loopback.ts), each request naming the hub's port it
 * is for ({@link HUB_PORT_HEADER}), as it carries them to the hub's own
 * ports over the tailnet. Such a request goes to that listener on this
 * host: the dashboard's, or a preview port's while the preview server
 * holds it; one naming any other port is refused. It goes as the
 * machine sent it, with none of the door's headers set or passed on, the
 * dashboard's saying in `X-Forwarded-For` which host it came from:
 * neither listener grants anything by a caller's address, and through
 * the tailnet's HTTPS every browser reaches them from this host's
 * loopback already (tailnet-https.ts), so a request through the door is
 * to them what the same request over the tailnet is.
 *
 * Every request goes on as the machine sent it, its body streamed, the
 * answer's bytes untouched: the agent's hub loopback carries the hub the
 * same way (agent hub-loopback.ts).
 */
import {
  CLIENT_ADDRESS_HEADER,
  DASHBOARD_RELAY_HEADER,
} from "@cawco/core/dashboard-relay";
import { HUB_PORT_HEADER } from "@cawco/core/ports";
import {
  causeOf,
  forwardRequest,
  type PreviewSocket,
  previewFailed,
  previewWebSocket,
  proxyHeaders,
  upgradePreview,
} from "@cawco/preview/proxy";
import type { Server } from "bun";
import { problemResponse } from "elysia/error";
import { DASHBOARD_PORT, HUB_PORT } from "./config";
import { processSecret } from "./hub-self";
import type { HubLifetimeShape } from "./lifetime";

/** The header that says a request came in through a machine's SSH forward. */
export const SSH_FORWARD_HEADER = "x-cawco-ssh-forward";

/**
 * Which SSH add's forward a request came through: the record's id
 * (ssh-tunnels.ts), set by the door beside its mark and read only with it,
 * so the hub knows a connection is the machine an add is joining.
 */
export const SSH_RECORD_HEADER = "x-cawco-ssh-record";

const HOP = "ssh door";

const mark = processSecret();

/** Whether `value` is this process's own forward mark. */
export const viaSshForward = mark.is;

/**
 * The host an SSH target names, as the person typed it: `user@host` without
 * the user, a `Host` from `~/.ssh/config` as it is.
 */
const targetHost = (target: string): string =>
  target.slice(target.lastIndexOf("@") + 1);

/** What the hub answers a request it could not carry on to `to`. */
const unreachable = (to: string, cause: string): Response =>
  problemResponse(
    {
      status: 502,
      code: "hub-did-not-answer",
      detail: `The hub did not answer at ${to} (${cause}).\n`,
    },
    {}
  );

/** A listener's `http` scheme, which its socket's URL names `ws`. */
const HTTP_SCHEME = /^http/u;

/** The door's own headers: set only on what it carries to the hub. */
const DOOR_HEADERS = [
  CLIENT_ADDRESS_HEADER,
  DASHBOARD_RELAY_HEADER,
  SSH_RECORD_HEADER,
  SSH_FORWARD_HEADER,
  HUB_PORT_HEADER,
];

/** A request's headers as a listener named by {@link HUB_PORT_HEADER} reads them: the machine's, none of the door's. */
const unmarked = (from: Headers): Headers => {
  const headers = proxyHeaders(from);
  for (const name of DOOR_HEADERS) {
    headers.delete(name);
  }
  return headers;
};

/** What the door answers a request for a port it carries nothing to. */
const refusedPort = (named: string): Response =>
  problemResponse(
    {
      status: 403,
      code: "door-port-refused",
      detail: `The hub's door for SSH forwards carries the dashboard's port ${DASHBOARD_PORT} and each preview port the preview server holds, not ${JSON.stringify(named)}.\n`,
    },
    {}
  );

/** A request's headers as the hub reads them from the door: marked, and named by `address`, nothing the machine said in either's place. */
const marked = (from: Headers, address: string, record: string): Headers => {
  const headers = proxyHeaders(from);
  headers.set(CLIENT_ADDRESS_HEADER, address);
  headers.set(SSH_RECORD_HEADER, record);
  headers.set(SSH_FORWARD_HEADER, mark.value);
  return headers;
};

export interface SshDoor {
  /** Its listener closes: the add's record went. */
  readonly close: (id: string) => void;
  /**
   * The port on this host's loopback the forward of record `id` goes to,
   * its listener opened on the first ask and kept: every request through it
   * named by the host of `target`, the SSH target the person gave.
   */
  readonly port: (id: string, target: string) => number;
}

/** A port as {@link HUB_PORT_HEADER} names it: decimal digits alone. */
const PORT_TEXT = /^\d{1,5}$/u;

/**
 * The door for the hub at `127.0.0.1:HUB_PORT`. `previewAt` is where this
 * host dials the preview listener on a port, or null when the preview
 * server holds none there (preview.ts `servedAt`).
 */
export const createSshDoor = (
  lifetime: HubLifetimeShape,
  previewAt: (port: number) => string | null
): SshDoor => {
  const listeners = new Map<string, Server<PreviewSocket>>();
  const hub = `http://127.0.0.1:${HUB_PORT}`;

  /** The listener `named` (a {@link HUB_PORT_HEADER} value) is carried to, as `http://host:port`; null for any port but the dashboard's and a held preview port. */
  const listenerAt = (named: string): string | null => {
    if (!PORT_TEXT.test(named)) {
      return null;
    }
    const port = Number(named);
    return port === DASHBOARD_PORT
      ? `http://127.0.0.1:${DASHBOARD_PORT}`
      : previewAt(port);
  };

  /**
   * Where a request through record `record`'s forward goes, and with what
   * headers: the listener its {@link HUB_PORT_HEADER} names, unmarked; the
   * hub, marked and named by `address`, when it names none; or the refusal
   * of any other port.
   */
  const destination = (
    request: Request,
    address: string,
    record: string
  ): { headers: Headers; to: string } | Response => {
    const named = request.headers.get(HUB_PORT_HEADER);
    if (named === null) {
      return { to: hub, headers: marked(request.headers, address, record) };
    }
    const to = listenerAt(named);
    if (to === null) {
      return refusedPort(named);
    }
    const headers = unmarked(request.headers);
    if (Number(named) === DASHBOARD_PORT) {
      headers.set("x-forwarded-for", address);
    }
    return { to, headers };
  };

  const open = (address: string, record: string): Server<PreviewSocket> =>
    Bun.serve<PreviewSocket>({
      hostname: "127.0.0.1",
      port: 0,
      // No idle limit of its own: a request waits here as long as the hub
      // takes to answer it, and the hub's own server times it (its
      // `idleTimeout`, and the routes that lift it). At Bun's 10 s default
      // the door cut a build's download while the hub fetched the archive
      // from its release host ("Bun.serve() timed out a request after 10
      // seconds"); the machine's fetch then sent the request again with the
      // same proof, which the hub had taken already, and it was refused as
      // anonymous (2026-10-23, both VPSes added over SSH: "The hub could not
      // supply the build: 401").
      idleTimeout: 0,
      websocket: previewWebSocket,
      async fetch(request, door) {
        const url = new URL(request.url);
        const at = `${url.pathname}${url.search}`;
        const going = destination(request, address, record);
        if (going instanceof Response) {
          return going;
        }
        const { to, headers } = going;
        if (request.headers.get("upgrade")?.toLowerCase() === "websocket") {
          const refused = await upgradePreview(
            request,
            door,
            `${to.replace(HTTP_SCHEME, "ws")}${at}`,
            headers,
            { hop: HOP, instanceId: null }
          );
          return (
            refused &&
            problemResponse({
              status: refused.status,
              code: "websocket-upgrade-failed",
              detail: refused.why,
            })
          );
        }
        try {
          const answer = await forwardRequest(`${to}${at}`, request, headers);
          return new Response(answer.body, {
            status: answer.status,
            statusText: answer.statusText,
            headers: proxyHeaders(answer.headers),
          });
        } catch (error) {
          previewFailed(HOP, null, `${to} didn't answer: ${causeOf(error)}`);
          return unreachable(to, causeOf(error));
        }
      },
      error(error) {
        previewFailed(HOP, null, causeOf(error));
        return unreachable(hub, causeOf(error));
      },
    });

  lifetime.onClose(() => {
    for (const listener of listeners.values()) {
      listener.stop(true);
    }
    listeners.clear();
  });

  return {
    port: (id, target) => {
      if (lifetime.closed()) {
        throw new Error(
          "The hub is closing: its door for SSH forwards is shut."
        );
      }
      const held = listeners.get(id);
      if (held?.port) {
        return held.port;
      }
      const made = open(targetHost(target), id);
      listeners.set(id, made);
      if (!made.port) {
        throw new Error("The hub's door for SSH forwards opened on no port.");
      }
      return made.port;
    },
    close: (id) => {
      listeners.get(id)?.stop(true);
      listeners.delete(id);
    },
  };
};
