import { timingSafeEqual } from "node:crypto";
import {
  type BrowserKey,
  type BrowserListenArgs,
  isBrowserKey,
} from "@cawco/core/browser";
import { PREVIEW_RELAYED_HEADER } from "@cawco/core/browser-gate";
import { boundedRead, Unanswered } from "@cawco/core/effect/bounded";
import { opensAsFile } from "@cawco/core/file-viewer";
import { makeKeyedLock } from "@cawco/core/keyed-lock";
import { type PreviewSource, serverBackOf } from "@cawco/core/preview/protocol";
import { PREVIEW_HELD_HEADER } from "@cawco/core/preview/reach";
import { PREVIEW_PING_PATH } from "@cawco/core/preview/routes";
import type {
  PreviewStartArgs,
  ServingPreview,
  SourceKey,
} from "@cawco/core/preview/upstream";
import { readPage, type SentPage } from "@cawco/preview/encoding";
import {
  asksUpgrade,
  cachePreview,
  causeOf,
  decodedHeaders,
  downResponse,
  errorPageResponse,
  fileViewerOf,
  heldWhileServed,
  loadsDocument,
  notUpYet,
  overlaidPage,
  type PreviewSocket,
  previewFailed,
  previewWebSocket,
  proxyHeaders,
  RELAY_HEADER,
  socketRefusal,
  upgradePreview,
} from "@cawco/preview/proxy";
import type { Server, ServerWebSocket, WebSocketHandler } from "bun";
import { Effect, Exit, Layer, Scope } from "effect";
import { z } from "zod";
import type { AgentPorts } from "./agent-ports";
import { type BrowserPorts, wakeBrowser } from "./browser/browsers";
import { cdpView } from "./browser/shield";
import { type BrowserRecord, portsOf, readBrowser } from "./browser/state";
import { letGo, runFork, runPromise, runSync } from "./daemon-runtime";
import { HMR_PROTOCOL, LateUpdates } from "./late-updates";
import {
  closeBridge,
  portServed,
  previewEnded,
  previewStarting,
  reachWorkspace,
  WorkspaceDown,
  workspaceGone,
} from "./preview-bridge";
import { asThrown, fromPromise } from "./rejected";
import { servedMarks } from "./served-stamp";
import { type ServerReach, serverRequest, serverSocket } from "./server-dial";
import {
  askedAcrossRestarts,
  networkOf,
  servedFiles,
  servedPort,
  sourceEnded,
  sourceUp,
  sourceViewer,
  sourceWakes,
  wakeSource,
} from "./stage";
import { StageRefusal, WorkspaceNotHere } from "./stage-refusal";

/**
 * The listeners this process serves, each with the hub's token for the
 * start that made it and the source key that start named (core
 * `SourceKey`), the source itself held only by the listener that serves
 * it. They outlive the hub connection: a hub that drops and comes back
 * reads them off the register ({@link servingPreviews}) and points an
 * origin at one again only while its key is what the origin's row names.
 */
const previews = new Map<
  string,
  {
    for: SourceKey;
    listener: Server<PreviewSocket>;
    /** What the start opened, its listener and its bridge: closing it stops both. */
    scope: Scope.Closeable;
    /** The workspace network its port is in (stage.ts `networkOf`); none for the host's. */
    network: string | undefined;
    token: string;
  }
>();
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);
/** How long the ping waits for the port's answer. Ours: under the hub's 5 s for the ping's relay (hub preview.ts `PING_RELAY_MS`). */
const PING_ASK_MS = 3000;

/**
 * The headers a proxy in front of the hub adds to name where the browser
 * reached it (Cloudflare sets `X-Forwarded-Proto` to the client's scheme and
 * `CF-Visitor` to it as JSON). The app is told it is reached at its own
 * `http://localhost:<port>` (Host and Origin below), so these go: an app that
 * judges its origin by them (the dashboard's `publicOrigin`) would read
 * `https://localhost:<port>`, refuse the Origin it was given as cross-site and
 * close every WebSocket the page opens (build-box 2026-10-15 20:11, host mode
 * behind Cloudflare).
 */
const FORWARDING_HEADERS = [
  "forwarded",
  "x-forwarded-host",
  "x-forwarded-proto",
  "x-forwarded-port",
  "x-forwarded-ssl",
  "x-forwarded-scheme",
  "cf-visitor",
];

/**
 * What a dev server answers by acting on its own machine rather than serving
 * the app: each opens a file in an editor there, or a debugger. A preview
 * shows a running app and never lets its viewer make the previewed machine
 * run a program or open a file, and the dev servers' own same-origin checks
 * don't hold behind this listener, which tells every request it comes from
 * the app's own `localhost:<port>` (Host, Origin, Referer below). So this
 * listener, the one hop every port preview reaches its server through
 * (from the hub, or straight to its port), refuses them:
 * - `__open-in-editor`: Vite (`middlewares.use('/__open-in-editor',
 *   launchEditorMiddleware())`), launch-editor-middleware's own example, and
 *   what Astro's toolbar and Svelte's and Vue's inspectors fetch;
 * - `__open-stack-frame-in-editor`: react-dev-utils (Create React App);
 * - `webpack-dev-server/open-editor`: webpack-dev-server;
 * - `__nextjs_launch-editor`, and `__nextjs_attach-nodejs-inspector`, which
 *   opens the dev server's Node inspector: Next.js.
 *
 * Each is matched as path segments anywhere in the path, case-folded:
 * connect and Express match a mount case-insensitively, and a `base` or
 * `basePath` puts it under a prefix. A last segment matches as itself or
 * with a `.` after it, as connect lets `/__open-in-editor.x` reach the mount.
 */
const MACHINE_ROUTES = [
  ["__open-in-editor"],
  ["__open-stack-frame-in-editor"],
  ["webpack-dev-server", "open-editor"],
  ["__nextjs_launch-editor"],
  ["__nextjs_attach-nodejs-inspector"],
];

/** The machine route `pathname` names, or undefined when it names none. */
const machineRoute = (pathname: string): string | undefined => {
  let path = pathname;
  try {
    path = decodeURIComponent(pathname);
  } catch {
    // Not percent-encoded validly: judged as it came.
  }
  const segments = path.toLowerCase().split("/");
  const named = (segment: string, name: string, last: boolean) =>
    segment === name || (last && segment.startsWith(`${name}.`));
  return MACHINE_ROUTES.find((route) =>
    segments.some(
      (_, at) =>
        at + route.length <= segments.length &&
        route.every((name, i) => {
          const segment = segments[at + i];
          return (
            segment !== undefined &&
            named(segment, name, i === route.length - 1)
          );
        })
    )
  )?.join("/");
};

/**
 * The HMR custom event a dev tool answers by reading the machine's files for
 * whoever is on the socket: Vue DevTools' server RPC (vite-plugin-vue-devtools,
 * which Nuxt's DevTools carries too) answers `getTextAssetContent` and
 * `getImageMeta` for any path, with no token. Vite takes custom events only
 * on its `vite-hmr` sockets, from each frame's text or bytes alike
 * (`JSON.parse(String(raw))`), so those sockets' frames are read, and a frame
 * naming it is dropped; every other frame, HMR's own among them, goes on.
 */
const MACHINE_EVENT = "__devtools-kit-vite-messaging-event-key__";

/** Whether `message`, sent up a Vite HMR socket, is a custom event naming {@link MACHINE_EVENT}. */
const machineEvent = (message: string | Buffer): boolean => {
  try {
    const sent = z
      .object({ type: z.unknown().optional(), event: z.unknown().optional() })
      .parse(JSON.parse(String(message)));
    return sent.type === "custom" && sent.event === MACHINE_EVENT;
  } catch {
    // Not JSON, or `null` (whose `.type` throws): no custom event.
    return false;
  }
};

const isHmr = ({ data }: { data: PreviewSocket }): boolean =>
  data.protocol === HMR_PROTOCOL;

/** The relay's socket handler, with a Vite HMR socket's {@link MACHINE_EVENT} frames dropped and a loaded page told what it missed (late-updates.ts). */
const listenerSocket = (
  late: LateUpdates
): WebSocketHandler<PreviewSocket> => ({
  ...previewWebSocket,
  open(socket) {
    if (isHmr(socket)) {
      late.opened(socket);
    }
    previewWebSocket.open(socket);
  },
  message(socket, message) {
    if (isHmr(socket) && machineEvent(message)) {
      previewFailed(
        "agent listener",
        socket.data.instanceId,
        `refused a ${MACHINE_EVENT} event on its HMR socket: Vue DevTools reads this machine's files for it`
      );
      return;
    }
    if (!(isHmr(socket) && late.told(socket, String(message)))) {
      previewWebSocket.message(socket, message);
    }
  },
  close(socket, code, reason) {
    late.closed(socket);
    previewWebSocket.close(socket, code, reason);
  },
});

/** What a request its hub didn't relay gets: CawCo's refusal, named as such. */
const notRelayed = (): Response =>
  new Response(
    "CawCo refused this request: a preview opens only through its hub. Open it from the CawCo dashboard or app.\n",
    {
      status: 403,
      headers: {
        "content-type": "text/plain; charset=utf-8",
        "cache-control": "no-store",
      },
    }
  );

/** What a request for a machine route gets: CawCo's refusal, named as such. */
const refusal = (route: string): Response =>
  new Response(
    `CawCo refused /${route}: it would open a file or a program on the machine serving this preview, and a preview only shows its app. Open the file from that machine instead.\n`,
    {
      status: 403,
      headers: {
        "content-type": "text/plain; charset=utf-8",
        "cache-control": "no-store",
      },
    }
  );

/**
 * Each preview's starts and stops, one after another: a start stops the
 * listener before it and opens its own across awaits, so two of them side by
 * side would each find nothing to stop and leave one listener running that
 * nothing names.
 */
const turns = makeKeyedLock<string>();

const inTurn = <T>(instanceId: string, work: () => Promise<T>): Promise<T> =>
  turns.run(instanceId, work);

/**
 * Stops what preview `instanceId`'s start opened, its listener and then its
 * bridge, by closing its scope; a bridge with no start's scope standing (its
 * start failed before it held one) is closed all the same.
 */
const stopNow = async (instanceId: string): Promise<boolean> => {
  const preview = previews.get(instanceId);
  previews.delete(instanceId);
  if (!preview) {
    await runPromise(previewEnded(instanceId));
    return false;
  }
  // The promise edge of closing the preview's scope.
  await runPromise(Scope.close(preview.scope, Exit.void));
  return true;
};

/**
 * Stops a preview's listener and its bridge; settles once the bridge's every
 * connection is gone. With `token`, only the listener that start made: the
 * hub telling a start it gave up on to go must not take the one a later
 * start opened.
 */
export function stopPreview({
  instanceId,
  token,
}: {
  instanceId: string;
  token?: string;
}): Promise<boolean> {
  return inTurn(instanceId, () =>
    token === undefined || previews.get(instanceId)?.token === token
      ? stopNow(instanceId)
      : Promise.resolve(false)
  );
}

/**
 * Where a port preview's requests go: the host's loopback, or for a
 * workspace's port the socket of the bridge into the network it is in
 * (`preview-bridge.ts`, stage.ts `networkOf`); a workspace with no boundary
 * running throws {@link WorkspaceDown}.
 */
const upstreamOf = async (
  instanceId: string,
  source: { port: number; stage?: unknown; workspace?: string }
): Promise<ServerReach> => {
  const network = networkOf(source);
  return network === undefined
    ? "host"
    : await reachWorkspace(instanceId, network, source.port);
};

/** The workspace networks the ports of the previews this process serves are in: each holds its boundary open (boundary/looks.ts `watchQuietBoundaries`). */
export function previewNetworks(): string[] {
  return [...previews.values()].flatMap(({ network }) =>
    network === undefined ? [] : [network]
  );
}

/** The TCP port `server` listens on; every listener here binds one. */
const portOf = (server: Server<unknown>): number => {
  if (server.port === undefined) {
    throw new Error("a preview listener has no port");
  }
  return server.port;
};

/** What the register tells the hub this process is serving, each with the token of the start that made it and the source key it named. */
export function servingPreviews(): ServingPreview[] {
  return [...previews].map(([instanceId, { listener, token, for: key }]) => ({
    instanceId,
    port: portOf(listener),
    token,
    for: key,
  }));
}

/** Stops every preview and the browser listener: each bridge's whole group is killed before this returns, its end awaited by no one. */
const stopPreviews = (): void => {
  for (const instanceId of [...previews.keys()]) {
    letGo(
      "preview stop",
      fromPromise(() => stopPreview({ instanceId }))
    );
  }
  browserListener?.listener.stop(true);
  browserListener = undefined;
};

/** {@link stopPreviews} as the agent's layer closes (agent-layer.ts): first of what the supervisor's detach let go. */
export const PreviewsLayer = Layer.effectDiscard(
  Effect.addFinalizer(() => Effect.sync(stopPreviews))
);

/** A take-over view's socket on the browser listener: its frames out, its input in. */
interface CdpSocket {
  cdp: BrowserKey;
  closed: boolean;
  /** Input that came before the view was attached. */
  early: string[];
  view?: { input: (text: string) => void; leave: () => void };
}

type BrowserSocket = PreviewSocket | CdpSocket;

const isCdp = (data: BrowserSocket): data is CdpSocket => "cdp" in data;

/** What the hub tells a view of a browser that is neither held nor a live local one here, or that shows no page (shield.ts `cdpView`). */
const NO_VIEW =
  "This browser is neither taken over nor a live local browser on this machine, or shows no page.";

const cdpSocket: WebSocketHandler<CdpSocket> = {
  open(socket) {
    const { data } = socket;
    // Let go: the view attaches while the socket stands, or says why it did not.
    runFork(
      fromPromise(() =>
        cdpView(data.cdp, {
          send: (frame) => {
            if (!data.closed) {
              socket.send(frame);
            }
          },
          close: (code, why) => socket.close(code, why),
        })
      ).pipe(
        Effect.match({
          onSuccess: (view) => {
            if (!view) {
              socket.close(4404, NO_VIEW);
              return;
            }
            if (data.closed) {
              view.leave();
              return;
            }
            data.view = view;
            for (const text of data.early.splice(0)) {
              view.input(text);
            }
          },
          onFailure: (error) => {
            previewFailed(
              "agent browser listener",
              null,
              `${data.cdp}'s take-over view did not attach: ${causeOf(error.cause)}`
            );
            socket.close(1011, "The take-over view did not attach.");
          },
        })
      )
    );
  },
  message(socket, message) {
    const text = String(message);
    if (socket.data.view) {
      socket.data.view.input(text);
    } else {
      socket.data.early.push(text);
    }
  },
  close(socket) {
    socket.data.closed = true;
    socket.data.view?.leave();
    socket.data.view = undefined;
  },
};

const isCdpSocket = (
  socket: ServerWebSocket<BrowserSocket>
): socket is ServerWebSocket<CdpSocket> => isCdp(socket.data);

const isPreviewSocket = (
  socket: ServerWebSocket<BrowserSocket>
): socket is ServerWebSocket<PreviewSocket> => !isCdp(socket.data);

/** `socket` handled by the half its data names: a take-over view's, or a preview's. */
const bySocket = <R>(
  socket: ServerWebSocket<BrowserSocket>,
  view: (socket: ServerWebSocket<CdpSocket>) => R,
  preview: (socket: ServerWebSocket<PreviewSocket>) => R
): R | undefined => {
  if (isCdpSocket(socket)) {
    return view(socket);
  }
  if (isPreviewSocket(socket)) {
    return preview(socket);
  }
};

const browserSocket: WebSocketHandler<BrowserSocket> = {
  open: (socket) =>
    bySocket(
      socket,
      (view) => cdpSocket.open?.(view),
      (shown) => previewWebSocket.open?.(shown)
    ),
  message: (socket, message) =>
    bySocket(
      socket,
      (view) => cdpSocket.message(view, message),
      (shown) => previewWebSocket.message(shown, message)
    ),
  drain: (socket) =>
    bySocket(
      socket,
      () => undefined,
      (shown) => previewWebSocket.drain?.(shown)
    ),
  close: (socket, code, reason) =>
    bySocket(
      socket,
      (view) => cdpSocket.close?.(view, code, reason),
      (shown) => previewWebSocket.close?.(shown, code, reason)
    ),
};

/** `/__cawco/browser/<key>/api/…` or `/__cawco/browser/<key>/cdp` (core `browserMount`). */
const BROWSER_PATH = /^\/__cawco\/browser\/([^/]+)\/(api(?:\/.*)?|cdp)$/u;

const refused = (status: number, why: string): Response =>
  new Response(`${why}\n`, {
    status,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store",
    },
  });

/**
 * The machine's one browser listener (core `BROWSER_LISTEN`): the hub's
 * relay alone reaches it, by the token of its last `browser.listen`, as a
 * preview listener's start token. A browser that sleeps is woken first.
 */
let browserListener:
  { listener: Server<BrowserSocket>; token: Buffer } | undefined;

/** The live browser a listener path names, woken first when it sleeps; or the refusal. */
async function liveBrowser(
  ports: BrowserPorts,
  named: string | undefined
): Promise<{ key: BrowserKey; record: BrowserRecord } | Response> {
  let key = "";
  try {
    key = decodeURIComponent(named ?? "");
  } catch {
    // Not percent-encoded validly: no key.
  }
  if (!isBrowserKey(key)) {
    return refused(404, "There is no such browser path on this machine.");
  }
  const before = await readBrowser(key);
  if (before?.state === "live") {
    return { key, record: before };
  }
  if (!before) {
    return refused(404, `${key} has no browser on this machine.`);
  }
  try {
    const record = await wakeBrowser(ports, key);
    return record
      ? { key, record }
      : refused(404, `${key} has no browser on this machine.`);
  } catch (error) {
    previewFailed("agent browser listener", null, causeOf(error));
    return refused(503, `${key} did not wake: ${causeOf(error)}`);
  }
}

/**
 * The take-over view of `key` (shield.ts `cdpView`), as a socket: on either
 * host while the person holds it, and the local host's page in front while
 * nobody does (the container host's is neko's).
 */
function takeoverView(
  request: Request,
  server: Server<BrowserSocket>,
  key: BrowserKey
): Response | undefined {
  if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") {
    return refused(400, "The take-over view is a WebSocket.");
  }
  return server.upgrade(request, {
    data: { cdp: key, closed: false, early: [] },
  })
    ? undefined
    : refused(400, "WebSocket upgrade failed");
}

/** neko's REST or its `/api/ws` socket (container host), at `rest` under its HTTP port. */
async function toNeko(
  request: Request,
  server: Server<BrowserSocket>,
  key: BrowserKey,
  record: BrowserRecord,
  at: string
): Promise<Response | undefined> {
  const { http } = portsOf(record);
  if (record.host !== "container" || http === undefined) {
    return refused(
      404,
      `${key} runs as a local Chromium on this machine: it has no neko to reach.`
    );
  }
  const headers = proxyHeaders(request.headers);
  // The relay's credential is this listener's; neko reads the viewer's
  // Bearer the hub set, and nothing of the page that asked.
  for (const name of [RELAY_HEADER, "host", "origin", "referer", "cookie"]) {
    headers.delete(name);
  }
  if (request.headers.get("upgrade")?.toLowerCase() === "websocket") {
    const refusedSocket = await upgradePreview(
      request,
      server,
      `ws://127.0.0.1:${http}${at}`,
      headers,
      { hop: "agent browser listener", instanceId: null }
    );
    return refusedSocket && refused(refusedSocket.status, refusedSocket.why);
  }
  let response: Response;
  try {
    response = await fetch(`http://127.0.0.1:${http}${at}`, {
      method: request.method,
      headers,
      body: request.body,
      redirect: "manual",
    });
  } catch (error) {
    previewFailed(
      "agent browser listener",
      null,
      `${key}'s neko didn't answer: ${causeOf(error)}`
    );
    return refused(502, `${key}'s neko didn't answer: ${causeOf(error)}`);
  }
  return new Response(response.body, {
    status: response.status,
    headers: decodedHeaders(response.headers),
  });
}

/** One request on the browser listener, its token already checked. */
async function serveBrowser(
  request: Request,
  server: Server<BrowserSocket>,
  ports: BrowserPorts
): Promise<Response | undefined> {
  const url = new URL(request.url);
  if (url.pathname === PREVIEW_PING_PATH) {
    return new Response("ok", { headers: { "cache-control": "no-store" } });
  }
  const [, named, rest] = url.pathname.match(BROWSER_PATH) ?? [];
  if (!rest) {
    return refused(404, "There is no such browser path on this machine.");
  }
  const live = await liveBrowser(ports, named);
  if (live instanceof Response) {
    return live;
  }
  return rest === "cdp"
    ? takeoverView(request, server, live.key)
    : toNeko(request, server, live.key, live.record, `/${rest}${url.search}`);
}

/**
 * Opens the machine's browser listener when it has none; from now on it
 * answers `token` alone. Answers the port it listens on.
 */
export function listenBrowsers(
  { token }: BrowserListenArgs,
  ports: BrowserPorts
): { port: number } {
  if (browserListener) {
    browserListener.token = Buffer.from(token);
    return { port: portOf(browserListener.listener) };
  }
  const listener = Bun.serve<BrowserSocket>({
    hostname: "0.0.0.0",
    port: 0,
    websocket: browserSocket,
    fetch(request, server) {
      const given = Buffer.from(request.headers.get(RELAY_HEADER) ?? "");
      const expected = browserListener?.token ?? Buffer.alloc(0);
      if (
        expected.length === 0 ||
        given.length !== expected.length ||
        !timingSafeEqual(given, expected)
      ) {
        previewFailed(
          "agent browser listener",
          null,
          `refused a request to ${new URL(request.url).pathname} that its hub didn't relay`
        );
        return notRelayed();
      }
      return serveBrowser(request, server, ports);
    },
    error(error) {
      previewFailed("agent browser listener", null, causeOf(error));
      return refused(502, causeOf(error));
    },
  });
  browserListener = { listener, token: Buffer.from(token) };
  return { port: portOf(listener) };
}

/** Why a request to `source`'s port got no answer, in the down page's words. */
const unanswered = async (
  source: { port: number; stage?: unknown; workspace?: string },
  error: unknown
): Promise<string> => {
  const at = `port ${source.port}${source.workspace ? ` in workspace ${source.workspace}` : ""}`;
  return (await portServed(networkOf(source), source.port))
    ? `${at} didn't answer the agent's listener: ${causeOf(error)}`
    : `nothing listens on ${at}, on 127.0.0.1 or ::1`;
};

/** A port source with the parts a start names, and none it leaves out. */
const portSource = (
  port: number,
  parts: Pick<
    Extract<PreviewSource, { port: number }>,
    "serve" | "stage" | "workspace"
  >
): Extract<PreviewSource, { port: number }> => ({
  port,
  ...(parts.workspace === undefined ? {} : { workspace: parts.workspace }),
  ...(parts.stage === undefined ? {} : { stage: parts.stage }),
  ...(parts.serve === undefined ? {} : { serve: parts.serve }),
});

export function startPreview(
  options: PreviewStartArgs,
  ports: Pick<AgentPorts, "inOwnFolder" | "stage" | "stageClone">
): Promise<{ port: number }> {
  return inTurn(options.instanceId, () => start(options, ports));
}

/**
 * The requests a preview's listener holds, each from when it came until its
 * answer's head: how long the oldest has waited, which its ping says (core
 * `PREVIEW_HELD_HEADER`). A dev server still making the page (holding a cold
 * app's modules while it scans and bundles its dependencies, a route's data)
 * holds them; a page it answers at once holds none.
 */
function heldRequests() {
  const waiting = new Set<{ at: number }>();
  return {
    async during<T>(serve: () => Promise<T>): Promise<T> {
      const one = { at: Date.now() };
      waiting.add(one);
      try {
        return await serve();
      } finally {
        waiting.delete(one);
      }
    },
    /** How long the oldest held request has waited, ms; 0 when none is held. */
    oldest(): number {
      let first = Number.POSITIVE_INFINITY;
      for (const one of waiting) {
        first = Math.min(first, one.at);
      }
      return Number.isFinite(first) ? Date.now() - first : 0;
    },
  };
}

/** The ping's answer that the way to the server stands, with how long the server has held the page's oldest request (core `PREVIEW_HELD_HEADER`), `held` ms. */
const servesNow = (held: number): Response =>
  new Response("ok", {
    headers: {
      "cache-control": "no-store",
      ...(held > 0 ? { [PREVIEW_HELD_HEADER]: String(held) } : {}),
    },
  });

async function start(
  options: PreviewStartArgs,
  ports: Pick<AgentPorts, "inOwnFolder" | "stage" | "stageClone">
): Promise<{ port: number }> {
  const { instanceId, token } = options;
  const relayToken = Buffer.from(token);
  const { port, workspace, stage, serve } = options;
  const source = portSource(port, { workspace, stage, serve });
  /** The source at the port it is served on now (stage.ts `servedPort`). */
  const servedNow = () => ({ ...source, port: servedPort(source) });
  /** A server that stopped, as the proxy's own page says it. */
  const serverDown = (why: string): Response =>
    downResponse("server", 502, why, { server: serverBackOf(source) });
  await stopNow(instanceId);
  // What this start opens is held in one scope: the bridge a request opens
  // goes with it, and the listener, which stops first. Once it closes, no
  // request the listener still holds opens the bridge again before the
  // next start (preview-bridge.ts `previewEnded`).
  previewStarting(instanceId);
  const scope = runSync(Scope.make());
  runSync(
    Scope.addFinalizer(scope, previewEnded(instanceId).pipe(Effect.orDie))
  );
  const late = new LateUpdates();
  runSync(
    Scope.addFinalizer(
      scope,
      Effect.sync(() => late.close())
    )
  );
  // A workspace no boundary runs refuses the preview in so many words. A
  // sheet's stage or a served preview's server is woken by its first
  // request (`staged`), which starts the boundary it runs in: a boundary
  // closed while it slept is no refusal.
  if (!(source.workspace && (source.stage || source.serve))) {
    try {
      await upstreamOf(instanceId, source);
    } catch (error) {
      // The promise edge of closing the scope of a start that failed.
      await runPromise(Scope.close(scope, Exit.fail(error)));
      throw error;
    }
  }
  /**
   * A sheet's stage or a workspace preview's server, woken when it sleeps;
   * its refusal is the page the pane draws. One in `error` starts again only
   * for a page's own load (a navigation: the pane opened, or its Try again):
   * an open page's background requests (Vite's client pinging its server
   * while it is down) are answered with the refusal, so the stage that
   * didn't start stands until the person asks again.
   */
  const staged = async (request: Request): Promise<Response | null> => {
    if (!((source.stage || source.serve) && source.workspace)) {
      return null;
    }
    try {
      await wakeSource(
        ports,
        source,
        request.headers.get("sec-fetch-mode") === "navigate"
      );
      return null;
    } catch (error) {
      previewFailed("agent listener", instanceId, causeOf(error));
      if (error instanceof WorkspaceNotHere) {
        return downResponse("gone", 410);
      }
      // The server itself didn't start (its install, its port held, its
      // command ended or never listened): its hop is the server's, in the
      // stage's own words, never the way to it.
      return error instanceof StageRefusal
        ? serverDown(causeOf(error))
        : downResponse("reach", 502, causeOf(error), { request });
    }
  };
  /**
   * A request to a stage's server that nothing answered while the stage
   * stood live: its server ended under it before its supervisor heard (Vite
   * killed, and the page's own client reloading it at once). The stage is
   * looked at now (stage.ts `sourceEnded`); one found ended is starting
   * again, and the request is held through it as `staged` holds a load of a
   * stage that is starting, then asked once more: `answered`, or the
   * stage's refusal, `refused`. Null when it is not asked again: a stage
   * that still serves, a source no stage serves, or a request with a body,
   * which is sent once.
   */
  const afterRestart = async (
    request: Request,
    ask: () => Promise<Response>
  ): Promise<{ kind: "answered" | "refused"; answer: Response } | null> => {
    if (request.body !== null || !(await sourceEnded(source))) {
      return null;
    }
    const asleep = await staged(request);
    if (asleep) {
      return { kind: "refused", answer: asleep };
    }
    try {
      return { kind: "answered", answer: await ask() };
    } catch {
      return null;
    }
  };
  /**
   * The hub's ping (hub preview.ts `pingSession`), answered as a load of
   * the page would be met, short of waking a stage: "ok", or the down page
   * the load would get, which the hub reads (core `downOf`). A port a
   * stage serves answers once the stage could be woken
   * (its workspace is on this machine: one archived or discarded is `gone`,
   * as `staged` answers its load); any other
   * port needs its workspace running and its server answering on it.
   */
  const holding = heldRequests();
  const pinged = async (): Promise<Response> => {
    const ok = servesNow(holding.oldest());
    if (source.workspace && (source.stage || source.serve)) {
      try {
        await sourceWakes(source);
        return ok;
      } catch (error) {
        return error instanceof WorkspaceNotHere
          ? downResponse("gone", 410)
          : downResponse("reach", 502, causeOf(error));
      }
    }
    let upstream: ServerReach;
    try {
      upstream = await upstreamOf(instanceId, source);
    } catch (error) {
      return error instanceof WorkspaceDown
        ? downResponse("workspace", 503)
        : downResponse("reach", 502, causeOf(error));
    }
    // Answering at all is serving: a server still compiling is no refusal,
    // so no answer within the ask's time is "ok" too.
    const heard = await runPromise(
      boundedRead(
        PING_ASK_MS,
        fromPromise(async (signal) => {
          const { url, via } = serverRequest(upstream, source.port, "/");
          const answer = await fetch(url, {
            method: "HEAD",
            headers: { host: `localhost:${source.port}` },
            redirect: "manual",
            signal,
            ...via,
          });
          await answer.body?.cancel();
        })
      ).pipe(Effect.result)
    );
    return heard._tag === "Failure" && !(heard.failure instanceof Unanswered)
      ? serverDown(await unanswered(source, asThrown(heard.failure)))
      : ok;
  };
  // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: one path for a request's header rewriting, its stage's wake, its socket or fetch, and its answer's HTML injection.
  async function relayed(
    request: Request,
    server: Server<PreviewSocket>
  ): Promise<Response | undefined> {
    // `/__cawco/*` (the overlay among it) is the hub listener's own and
    // never reaches here, but the ping, which the hub relays to learn this
    // listener answers (hub preview.ts `pingSession`).
    const url = new URL(request.url);
    // The hub's relay alone, before anything here acts on the request or
    // tells the app it comes from its own localhost: a request straight to
    // this port (it binds 0.0.0.0 so the hub can reach it) would pass the
    // hub's lock and every dev server's same-origin check.
    const given = Buffer.from(request.headers.get(RELAY_HEADER) ?? "");
    if (
      given.length !== relayToken.length ||
      !timingSafeEqual(given, relayToken)
    ) {
      previewFailed(
        "agent listener",
        instanceId,
        `refused a request to ${url.pathname} that its hub didn't relay`
      );
      return notRelayed();
    }
    if (url.pathname === PREVIEW_PING_PATH) {
      return await pinged();
    }
    let response: Response;
    const route = machineRoute(url.pathname);
    if (route) {
      previewFailed(
        "agent listener",
        instanceId,
        `refused /${route}: it opens a file or a program on this machine`
      );
      return refusal(route);
    }
    const asked = proxyHeaders(request.headers);
    // The relay's credential is this listener's, never the app's.
    asked.delete(RELAY_HEADER);
    // A hub the app passes it on to records no origin of it (core
    // `dashboardOriginOf`): the page's is the address given just below.
    asked.set(PREVIEW_RELAYED_HEADER, "1");
    asked.set("accept-encoding", "identity");
    // A socket into a stage that isn't live is refused at once, its
    // wake started and not waited on: held, it held every socket of
    // the tab to the same address (core `notUpYet`).
    if (asksUpgrade(request) && !sourceUp(source)) {
      letGo(
        "preview wake",
        fromPromise(() => staged(request))
      );
      return notUpYet();
    }
    // A page's request waits on the stage's wake and the server's first answer.
    heldWhileServed(server, request);
    const asleep = await staged(request);
    if (asleep) {
      return asleep;
    }
    // Read once its stage stands: a start moves it off a port another program holds.
    const served = servedNow();
    asked.set("host", `localhost:${served.port}`);
    for (const name of FORWARDING_HEADERS) {
      asked.delete(name);
    }
    if (asked.has("origin")) {
      asked.set("origin", `http://localhost:${served.port}`);
    }
    // The page's own Referer names the preview origin: the dev server
    // hears it as its own address, as it does the Host and Origin.
    const referer = asked.get("referer");
    if (referer) {
      try {
        const ref = new URL(referer);
        asked.set(
          "referer",
          `http://localhost:${served.port}${ref.pathname}${ref.search}`
        );
      } catch {
        asked.delete("referer");
      }
    }
    let upstream: ServerReach;
    try {
      upstream = await upstreamOf(instanceId, served);
    } catch (error) {
      if (error instanceof WorkspaceDown) {
        previewFailed(
          "agent listener",
          instanceId,
          `workspace ${source.workspace} has no boundary running`
        );
        return downResponse("workspace", 503, undefined, { request });
      }
      // The bridge into the workspace's network did not open.
      previewFailed("bridge", instanceId, causeOf(error));
      return downResponse("reach", 502, causeOf(error), { request });
    }
    const at = `${url.pathname}${url.search}`;
    // A page's load begins with Vite's client: its server is heard from here on, for what the page misses until its own socket hears it.
    const base =
      request.method === "GET" ? LateUpdates.baseOf(url.pathname) : null;
    const askedAt = Date.now();
    if (base !== null) {
      asked.delete("if-none-match");
      late.asked(
        serverSocket(upstream, served.port, base),
        `localhost:${served.port}`
      );
    }
    if (request.headers.get("upgrade")?.toLowerCase() === "websocket") {
      const ws = serverSocket(upstream, served.port, at);
      const socketRefused = await upgradePreview(request, server, ws, asked, {
        hop: "agent listener",
        instanceId,
        // A page's open socket (its HMR) is a viewer: the stage stays awake for it.
        ...((source.stage || source.serve) && source.workspace
          ? { viewer: () => sourceViewer(source) }
          : {}),
      });
      return socketRefused && socketRefusal(socketRefused);
    }
    const askAt = (reach: ServerReach, on: number): Promise<Response> => {
      const { url: to, via } = serverRequest(reach, on, at);
      return fetch(to, {
        method: request.method,
        headers: asked,
        body: request.body,
        redirect: "manual",
        ...via,
      });
    };
    try {
      response = await (request.body === null
        ? askedAcrossRestarts(source, () => askAt(upstream, served.port))
        : askAt(upstream, served.port));
    } catch (error) {
      // Nothing answered: the workspace closed under it, or its server is down.
      const network = networkOf(source);
      if (network !== undefined && (await workspaceGone(network))) {
        previewFailed(
          "agent listener",
          instanceId,
          `workspace ${source.workspace} closed under it`
        );
        await closeBridge(instanceId);
        return downResponse("workspace", 503, undefined, { request });
      }
      const again = await afterRestart(request, async () => {
        const now = servedNow();
        return await askAt(await upstreamOf(instanceId, now), now.port);
      });
      if (again?.kind === "refused") {
        return again.answer;
      }
      if (again?.kind !== "answered") {
        const why = await unanswered(servedNow(), error);
        previewFailed("agent listener", instanceId, why);
        return serverDown(why);
      }
      response = again.answer;
    }
    const headers = decodedHeaders(response.headers);
    for (const name of [
      "x-frame-options",
      "content-security-policy",
      "content-security-policy-report-only",
    ]) {
      headers.delete(name);
    }
    // What the server said of its caching, as far as it is safe (core
    // `previewCache`): no CDN stands between this hop and the hub, so the
    // hub's listener for host-mode names is where `no-cache` becomes
    // `no-store`.
    cachePreview(headers, response.status, true);
    const location = headers.get("location");
    if (location) {
      // A redirect back to the app itself, under any loopback name, has
      // to stay inside the proxy: the browser's loopback is not this one.
      const target = new URL(location, `http://localhost:${served.port}/`);
      if (
        LOOPBACK.has(target.hostname) &&
        Number(target.port || 80) === served.port
      ) {
        headers.set(
          "location",
          `${target.pathname}${target.search}${target.hash}`
        );
      }
    }
    // A frame's load of a file that is no HTML page (a PDF, an image, text,
    // anything else): CawCo's viewer of it in its place, a page like any
    // other, so the overlay reaches it (core file-viewer.ts). A tab's load,
    // a download, an `<img>` or the viewer's own fetch gets the file.
    let page: SentPage | null = null;
    const viewed = opensAsFile(
      request,
      response.status,
      headers.get("content-type")
    );
    if (viewed) {
      const viewer = await fileViewerOf(url, headers, response.body, null);
      page = readPage(new TextEncoder().encode(viewer), null);
    } else if (
      headers.get("content-type")?.startsWith("text/html") &&
      request.method !== "HEAD" &&
      response.body
    ) {
      page = readPage(await response.bytes(), headers.get("content-type"));
    }
    // A document's load its server answered with an error status and
    // nothing the browser can draw (no body, or one that isn't HTML): the
    // browser would draw its own broken-frame face, with no words, so
    // CawCo's own page names it in its place (core `PreviewDown`
    // `error`). An HTML error page (SvelteKit's 404, a dev server's error
    // overlay) is the page being built, served as any page with its
    // overlay; a page's own fetches and modules keep their answers.
    if (
      response.status >= 400 &&
      loadsDocument(request) &&
      !page?.text.trim()
    ) {
      return errorPageResponse(
        response.status,
        page?.text ?? (await response.text())
      );
    }
    let body:
      ReadableStream<Uint8Array> | string | Uint8Array<ArrayBuffer> | null =
      response.body;
    if (base !== null && response.ok) {
      body = LateUpdates.client(await response.text(), askedAt);
      // Each load's own: when it was asked for is in it.
      headers.set("cache-control", "no-store");
      headers.delete("etag");
      headers.delete("content-length");
    }
    if (page !== null) {
      // A served preview's page: each element stamped with its place in the file it is, where it is one (served-stamp.ts).
      const files = viewed ? null : servedFiles(source);
      const overlaid = overlaidPage(
        page,
        files ? await servedMarks(page, url.pathname, files) : undefined
      );
      ({ body } = overlaid);
      headers.set("content-type", overlaid.contentType);
      headers.delete("content-length");
      headers.delete("content-encoding");
    }
    return new Response(request.method === "HEAD" ? null : body, {
      status: response.status,
      headers,
    });
  }
  const listen = (): Server<PreviewSocket> =>
    Bun.serve<PreviewSocket>({
      hostname: "0.0.0.0",
      port: 0,
      websocket: listenerSocket(late),
      // Each request but the ping is held from here until its answer's head:
      // the ping says how long the oldest has waited ({@link pinged}).
      fetch: (request, server) =>
        new URL(request.url).pathname === PREVIEW_PING_PATH
          ? relayed(request, server)
          : holding.during(() => relayed(request, server)),
      // Anything else that threw while serving the preview.
      error(error) {
        const why = `the agent's listener failed serving it: ${causeOf(error)}`;
        previewFailed("agent listener", instanceId, why);
        return serverDown(why);
      },
    });
  // The promise edge of the listener held in the start's scope: one that
  // did not open closes the scope, and the bridge goes with it.
  const listener = await runPromise(
    Effect.acquireRelease(
      Effect.try({ try: listen, catch: (error) => error }),
      (opened) => Effect.sync(() => opened.stop(true))
    ).pipe(
      Scope.provide(scope),
      Effect.onError((cause) => Scope.close(scope, Exit.failCause(cause)))
    )
  );
  previews.set(instanceId, {
    listener,
    scope,
    token,
    for: options.for,
    network: networkOf(source),
  });
  return { port: portOf(listener) };
}
