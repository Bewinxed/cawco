/**
 * The dashboard's PRODUCTION server.
 *
 * `adapter-node`'s own `build/index.js` serves the app and nothing else, and the
 * app is not the whole story: the browser opens `/ws/dashboard` against the
 * origin that served it, expecting that origin to carry the socket through to
 * the hub. In dev that was `hubWsProxy()` in vite.config.ts — a dev-server
 * plugin, which is exactly why it stopped existing the moment the units began
 * running the build. REST kept working (it is a real SvelteKit route,
 * `routes/api/[...path]`), so the board still loaded while never once
 * connecting: "no hub connected", against a hub that was up the whole time.
 *
 * The relay is done on the RAW SOCKET rather than through `http.request`: after
 * the handshake a websocket proxy is only bytes in both directions, so the
 * request line and headers are re-issued verbatim over a TCP connection (TLS
 * to an https hub) and the hub's own 101 passes straight back.
 *
 * It runs under Bun, the cawco binary's or a checkout's (cli service.ts), and
 * serves only on the listening sockets its service manager hands it — `cawco-dashboard.socket` under systemd, the `Sockets`
 * entry of the LaunchAgent under launchd (packages/cli/src/service.ts), all on
 * the dashboard's one port (3455): the network's address, and each loopback
 * address that one does not answer, so `http://localhost:3455` is this
 * dashboard by either family. The manager holds those sockets
 * across a restart of this process, so a page load
 * that lands while a deploy restarts the dashboard waits in the listen backlog
 * for the new process instead of being refused. It never binds the port
 * itself; started any other way, `collect` throws and it exits. Bun's HTTP
 * layer does not answer on a socket it is handed, and its net layer does, so
 * each handed socket is accepted by net and relayed into the one HTTP server
 * (inherited-relay.ts).
 *
 * Previews are never served here: each is an origin of its own, the hub's
 * preview listener's, so a previewed app shares nothing of the dashboard's.
 * The `/ws` relay passes only this dashboard's own pages through (the gate
 * core `browser-gate.ts` keeps, written out below).
 */
import {
  createReadStream,
  existsSync,
  readdirSync,
  readFileSync,
  type Stats,
  statSync,
} from "node:fs";
import http, { type IncomingMessage, type ServerResponse } from "node:http";
import net from "node:net";
import { extname, join, resolve, sep } from "node:path";
import type { Duplex } from "node:stream";
import tls from "node:tls";
import { fileURLToPath } from "node:url";
import {
  CLIENT_ADDRESS_HEADER,
  clientAddressHeaders,
  DASHBOARD_RELAY_HEADER,
  DASHBOARD_STARTED_HEADER,
} from "@cawco/core/dashboard-relay";
import { failureOf } from "@cawco/core/detach";
import { hubCookiesOf } from "@cawco/core/hub-auth";
import { DASHBOARD_STOP_SEC } from "@cawco/core/service-stops";
import { handedSockets, noSocketHanded } from "@cawco/core/socket-activation";
import { applyRelayPeer, listenInherited } from "./inherited-relay.ts";
import { publicOrigin } from "./public-origin.ts";

/** The binary build's `define` (scripts/build-binary.ts): a boolean in that build alone. */
declare const __CAWCO_RELEASE__: boolean | undefined;

/** adapter-node's request handler (`build/handler.js`): a `node:http` request listener. */
interface AppHandler {
  handler: (req: IncomingMessage, res: ServerResponse) => void;
}

/** When this process started, which every page of the app says ({@link DASHBOARD_STARTED_HEADER}). */
const STARTED_AT = Date.now();

/** Whether this is the cawco binary, whose dashboard tree is published under its runtime directory. */
const standalone = Bun.isStandaloneExecutable;
const resources = standalone ? await import("@cawco/core/runtime") : undefined;

/**
 * adapter-node needs the browser's scheme and host for SvelteKit's CSRF check,
 * including mutating requests with no body (preview Close and other deletes),
 * and for every `event.url` the app reads: the request's {@link publicOrigin},
 * stamped on these headers (the hooks gate reads `publicOrigin` itself). The
 * adapter reads their names once when its handler loads.
 */
const PROTOCOL_HEADER = "x-cawco-protocol";
const HOST_HEADER = "x-cawco-host";
process.env.PROTOCOL_HEADER = PROTOCOL_HEADER;
process.env.HOST_HEADER = HOST_HEADER;
// The client's address, which the relay stamps on each request it carries
// (inherited-relay.ts `applyRelayPeer`): every request reaches the server
// from the relay's own socket.
if (!process.env.ADDRESS_HEADER) {
  process.env.ADDRESS_HEADER = "x-cawco-peer-address";
}
// A file the reader attaches goes to the hub through `/api/files`, up to the
// hub's own 100 MB (media.ts `FILE_LIMIT_BYTES`), which answers a larger one
// itself; the adapter's 512K default refused any file past it here first.
process.env.BODY_SIZE_LIMIT = "101M";
// The binary bundles none of the build: its server is published whole beside
// its client tree (scripts/build-binary.ts), where adapter-node's `dir`, the
// directory of its own module, finds it. `__CAWCO_RELEASE__` is defined only
// in that build, so the bundler drops the other import. A checkout's build is
// named by its URL: `build/` exists only once the dashboard is built, and the
// type check runs before that.
const { handler }: AppHandler =
  typeof __CAWCO_RELEASE__ === "boolean"
    ? await import(
        join(
          (await import("@cawco/core/runtime")).runtimeTree("dashboard"),
          "handler.js"
        )
      )
    : await import(new URL("./build/handler.js", import.meta.url).href);
// Captured once: version.json on disk changes during a build before this process restarts.
const runningVersion = readFileSync(
  resources
    ? `${resources.runtimeTree("dashboard/client")}/_app/version.json`
    : new URL("./build/client/_app/version.json", import.meta.url),
  "utf8"
);

/**
 * The hub this dashboard relays to, as its service names it (cli service.ts
 * sets `CAWCO_HUB_URL` on the unit). Never guessed: a dashboard started
 * without it would relay to whatever answers on a default port, so it does
 * not start, as a vite server does not without its own (vite.config.ts).
 */
if (!process.env.CAWCO_HUB_URL) {
  console.error(
    "[cawco] the dashboard needs CAWCO_HUB_URL, the hub it relays to (e.g. CAWCO_HUB_URL=ws://127.0.0.1:3456/ws); its service sets it, so it was started some other way"
  );
  process.exit(1);
}
const target = new URL(process.env.CAWCO_HUB_URL);
const URL_BRACKETS = /^\[|\]$/gu;
/** An `https:` or `wss:` hub is dialled with TLS, on its own port or 443. */
const SCHEMES: Record<string, { secure: boolean; port: number } | undefined> = {
  "http:": { secure: false, port: 80 },
  "ws:": { secure: false, port: 80 },
  "https:": { secure: true, port: 443 },
  "wss:": { secure: true, port: 443 },
};
const scheme = SCHEMES[target.protocol];
if (!scheme) {
  console.error(
    `[cawco] CAWCO_HUB_URL is ${target.href}: a hub is reached over http(s) or ws(s), not ${target.protocol}`
  );
  process.exit(1);
}
const targetPort = Number(target.port || scheme.port);
/** The hub's host as a socket dials it: an IPv6 address without the URL's brackets. */
const targetHost = target.hostname.replace(URL_BRACKETS, "");

/**
 * A connection to the hub, over TLS when its URL says so; `connected` once it
 * can carry bytes. SNI names a host by its name alone (RFC 6066 § 3: "Literal
 * IPv4 and IPv6 addresses are not permitted"), so a hub dialled by address
 * sends none.
 */
const dialHub = (connected: () => void): net.Socket =>
  scheme.secure
    ? tls.connect(
        {
          host: targetHost,
          port: targetPort,
          ...(net.isIP(targetHost) ? {} : { servername: targetHost }),
        },
        connected
      )
    : net.connect(targetPort, targetHost, connected);

/**
 * Why a socket to the hub is refused, or null: core `browser-gate.ts`
 * `crossSiteRefusal`, for a WebSocket handshake (never a navigation), against
 * `own`, the request's {@link publicOrigin}. A page of another origin, a
 * previewed app on its own port of this host above all, may not open the
 * dashboard's socket with the browser's cookies.
 */
function crossSiteRefusal(req: IncomingMessage, own: string): string | null {
  const site = req.headers["sec-fetch-site"];
  if (site && site !== "same-origin" && site !== "none") {
    return `a ${site} request`;
  }
  const { origin } = req.headers;
  if (origin && origin !== own) {
    return `a request from ${origin}`;
  }
  return null;
}

/**
 * What the relay tells the hub the page's origin was, once the gate passed it
 * (core `PAGE_ORIGIN_HEADER`): the request's {@link publicOrigin}, which the
 * gate just found the page's `Origin` to be. Only a socket that carries an
 * `Origin` came from a page: one with none passed the gate as a client that
 * is no browser, and what its forwarded headers say vouches for no page.
 */
const PAGE_ORIGIN_HEADER = "x-cawco-page-origin";

/** What a relay that passed the gate leaves out: the hub behind it is not the page's origin (core `BROWSER_HEADERS`). */
const BROWSER_HEADERS = new Set([
  "origin",
  "sec-fetch-site",
  "sec-fetch-mode",
  "sec-fetch-dest",
  "sec-fetch-user",
]);

/**
 * A deploy swaps a new `build/` in under this running process, and the old
 * hashed assets go with the old directory. adapter-node's static handler
 * answers from the asset table its build wrote, so it still claims them and
 * writes a 200 head before it opens the file. A hashed asset that is no
 * longer in this build is answered before that handler sees it: from an
 * earlier build's tree (`earlier`) when one holds it, else with a 404. A
 * file that disappears between that check and the handler's open is cut
 * off by the handler itself: it streams each file through
 * `pipeline(createReadStream(file), res, () => {})` (adapter-node 6
 * src/static.js), which takes every error of the file's stream, a client
 * gone mid-file (ERR_STREAM_PREMATURE_CLOSE) as much as a missing file, and
 * destroys the response. Nothing here listens to that stream: a listener
 * that threw on any error but ENOENT took the whole dashboard down with
 * the first page closed while its scripts streamed, and every other
 * client's stylesheets and scripts in flight with it.
 */
const CLIENT_DIR = resources
  ? resources.runtimeTree("dashboard/client")
  : fileURLToPath(new URL("./build/client", import.meta.url));
const IMMUTABLE_PREFIX = "/_app/immutable/";

/**
 * The Content-Type of what {@link serveFile} answers: build/client's files
 * outside `_app/immutable/`, which today is `_app/version.json` and whatever a
 * `static/` directory would add. Anything else goes out as bytes.
 */
const TYPES: Record<string, string | undefined> = {
  ".css": "text/css",
  ".html": "text/html",
  ".ico": "image/x-icon",
  ".js": "text/javascript",
  ".json": "application/json",
  ".mjs": "text/javascript",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".txt": "text/plain",
  ".wasm": "application/wasm",
  ".webmanifest": "application/manifest+json",
  ".woff2": "font/woff2",
};

const ACCEPTS_BROTLI = /(br|brotli)/iu;

/**
 * The client trees of earlier builds still on disk, newest first: those of
 * the releases under the runtime directory, where an update keeps the one it
 * replaced and removes the rest (core binary-installation.ts `prune`), or in
 * a checkout the one build the last publish replaced (`.build-old`,
 * scripts/publish-build.ts). A page from an earlier build asks for that
 * build's hashed assets: an open tab loading a chunk or stylesheet late, a
 * page restored from the browser's cache. Answered with a 404 they leave it
 * half loaded; a stylesheet that 404s left the update notice unstyled. A
 * hashed name is its content, so a file found under that name in any of
 * them is the file the page asked for. A page two updates behind finds only
 * the files both builds share, and is offered its update (the dashboard's
 * ui/try-again).
 *
 * Listed on each miss, never once at startup. In a checkout the publish
 * swaps `build/` under this running process, which still renders its own
 * build's pages until the restart: a page loaded in that window names the
 * hashes now in `.build-old`, which did not exist when this process started.
 * A miss is rare (a page from another build), so the listing costs nothing
 * on the ordinary path.
 */
const OLD_CHECKOUT = fileURLToPath(
  new URL("./.build-old/client", import.meta.url)
);
function earlier(): string[] {
  if (!standalone) {
    return existsSync(OLD_CHECKOUT) ? [OLD_CHECKOUT] : [];
  }
  // <runtime>/<release>/dashboard/client
  const releases = resolve(CLIENT_DIR, "..", "..", "..");
  return readdirSync(releases)
    .map((release) => join(releases, release, "dashboard", "client"))
    .filter((client) => client !== CLIENT_DIR && existsSync(client))
    .map((client) => ({ client, at: statSync(client).mtimeMs }))
    .sort((a, b) => b.at - a.at)
    .map(({ client }) => client);
}

/** What a hashed asset is answered with, as adapter-node answers the current ones. */
const IMMUTABLE = { "Cache-Control": "public,max-age=31536000,immutable" };

/**
 * That asset table also holds the SIZE of every non-hashed file (version.json,
 * favicon, manifest…), so between a deploy's swap and the restart the handler
 * answers with the old Content-Length over the new bytes. Those files are served here
 * from a stat taken on each request, with the headers it gives them; so are
 * an earlier build's hashed assets, from its own tree (`earlier`). Returns
 * false when the path is not a file under `root`, leaving it to the caller.
 */
function serveFile(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  root: string = CLIENT_DIR,
  extra: Record<string, string> = {}
): boolean {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return false;
  }
  const abs = resolve(root, `.${decoded}`);
  if (!abs.startsWith(root + sep)) {
    return false;
  }
  let stats: Stats;
  try {
    stats = statSync(abs);
  } catch {
    return false;
  }
  if (!stats.isFile()) {
    return false;
  }
  // As adapter-node does: the precompressed sibling wins when the client accepts it.
  const type = TYPES[extname(abs)] ?? "application/octet-stream";
  const accept = req.headers["accept-encoding"] ?? "";
  let file = abs;
  let encoding: string | undefined;
  for (const [ext, name, ok] of [
    [".br", "br", ACCEPTS_BROTLI.test(accept)],
    [".gz", "gzip", accept.includes("gzip")],
  ] as const) {
    if (!ok) {
      continue;
    }
    try {
      const variant = statSync(abs + ext);
      if (variant.isFile()) {
        file = abs + ext;
        stats = variant;
        encoding = name;
        break;
      }
    } catch {
      // no precompressed copy of this file
    }
  }
  const etag = `W/"${stats.size}-${stats.mtime.getTime()}"`;
  const headers: Record<string, string | number> = {
    ...extra,
    Vary: "Accept-Encoding",
    "Content-Type": type,
    "Last-Modified": stats.mtime.toUTCString(),
    ETag: etag,
  };
  if (encoding) {
    headers["Content-Encoding"] = encoding;
  }
  if (req.headers["if-none-match"] === etag) {
    res.writeHead(304, headers);
    res.end();
    return true;
  }
  headers["Content-Length"] = stats.size;
  res.writeHead(200, headers);
  if (req.method === "HEAD") {
    res.end();
    return true;
  }
  createReadStream(file, { end: stats.size - 1 })
    .on("error", () => res.destroy())
    .pipe(res);
  return true;
}

/**
 * The hub's own `/health`, status and body, at the dashboard's address.
 *
 * The update helper of 0.1.13, and of every build before c1e7ee0228, needs
 * it: the build being replaced decides the new one's trial, and its
 * `probeHealth` asks the dashboard signed as this machine, which reads the
 * hub's id at the dashboard's `/health` first. With none there the dashboard
 * read as down, and a hub that requires paired devices rolled back every
 * update. It can go once no supported install predates c1e7ee0228.
 *
 * Nothing of the caller's goes on, so what comes back is what the hub tells
 * anyone (hub hub-auth.ts lists the route as open).
 */
async function serveHubHealth(
  pathname: string,
  res: ServerResponse
): Promise<void> {
  try {
    const answer = await fetch(
      new URL(pathname, `${scheme?.secure ? "https" : "http"}://${target.host}`)
    );
    const body = await answer.text();
    res.writeHead(answer.status, {
      "Content-Type": answer.headers.get("content-type") ?? "application/json",
      "Cache-Control": "no-store",
    });
    res.end(body);
  } catch (error) {
    console.warn(
      `[cawco] ${pathname} did not reach the hub at ${target.host}: ${error instanceof Error ? error.message : String(error)}`
    );
    res.writeHead(502, { "Cache-Control": "no-store" });
    res.end();
  }
}

function serveApp(req: IncomingMessage, res: ServerResponse): void {
  const [pathname = ""] = (req.url ?? "").split("?");
  if (pathname === "/_app/running-version.json") {
    res.writeHead(200, {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    });
    res.end(runningVersion);
    return;
  }
  const reading = req.method === "GET" || req.method === "HEAD";
  if (pathname === "/health" && reading) {
    serveHubHealth(pathname, res);
    return;
  }
  if (
    pathname.startsWith(IMMUTABLE_PREFIX) &&
    !existsSync(`${CLIENT_DIR}${pathname}`)
  ) {
    const found = earlier().find((root) => existsSync(`${root}${pathname}`));
    if (!(
      reading &&
      found &&
      serveFile(req, res, pathname, found, IMMUTABLE)
    )) {
      // Never stored: a cache in front (the Cloudflare tunnel keeps a 404 on
      // a .css path for minutes) would go on answering it after the file is
      // there, and the page that asked stays unstyled.
      res.writeHead(404, { "Cache-Control": "no-store" });
      res.end();
    }
    return;
  }
  if (
    reading &&
    !pathname.startsWith(IMMUTABLE_PREFIX) &&
    serveFile(req, res, pathname)
  ) {
    return;
  }
  // adapter-node's type table has none for Caw's .riv files (`".riv":""`
  // in build/adapter-node.js), so it sends no Content-Type; it keeps one
  // already set on the response.
  if (pathname.endsWith(".riv")) {
    res.setHeader("Content-Type", "application/octet-stream");
  }
  res.setHeader(DASHBOARD_STARTED_HEADER, STARTED_AT);
  handler(req, res);
}

/**
 * One request, whose fault is its own: a throw before the app has it is
 * answered 500 and logged, as adapter-node's handler answers one inside it
 * (src/handler.js) and SvelteKit a render's. What a render leaves behind that
 * fails later is {@link outlived}'s.
 */
function onRequest(req: IncomingMessage, res: ServerResponse): void {
  try {
    applyRelayPeer(req);
    const own = publicOrigin(req.headers);
    req.headers[PROTOCOL_HEADER] = own.protocol;
    req.headers[HOST_HEADER] = own.host;
    serveApp(req, res);
  } catch (error) {
    console.error(`[cawco] ${req.method} ${req.url} failed:`, error);
    if (res.headersSent) {
      res.destroy();
      return;
    }
    res.writeHead(500, { "Cache-Control": "no-store" });
    res.end();
  }
}

/** Every upgraded socket this process is relaying, so a stop can hang them up. */
const relayed = new Set<Duplex>();

function onUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer) {
  const peer = applyRelayPeer(req);
  relayed.add(socket);
  socket.on("close", () => relayed.delete(socket));
  // `http.Server` drops a socket's error handling the moment it emits
  // `upgrade`, so an upgrade nobody claims is left with no `error` listener and
  // the eventual reset becomes a process-level throw — taking the server, and
  // every other dashboard socket, down with it.
  socket.on("error", (error: NodeJS.ErrnoException) => {
    console.warn(
      `[cawco] websocket socket error on ${req.url}: ${error.code ?? error.message}`
    );
  });
  if (!req.url?.startsWith("/ws")) {
    return socket.destroy();
  }
  const own = publicOrigin(req.headers).origin;
  const refused = crossSiteRefusal(req, own);
  if (refused) {
    console.warn(`[cawco] refused ${refused} to open ${req.url}`);
    socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
    return;
  }

  const upstream = dialHub(() => {
    const lines = [`${req.method} ${req.url} HTTP/1.1`];
    for (let i = 0; i < req.rawHeaders.length; i += 2) {
      // The hub is the one being addressed now, so it gets its own Host, and
      // none of the page's origin, which this gate has read, nor of what
      // this relay alone says (where it came from, below); every other
      // header (the websocket key above all) is the browser's and is
      // forwarded untouched, because the hub's 101 is computed from it.
      const name = req.rawHeaders[i].toLowerCase();
      if (
        name === "host" ||
        name === PAGE_ORIGIN_HEADER ||
        name === CLIENT_ADDRESS_HEADER ||
        name === DASHBOARD_RELAY_HEADER ||
        BROWSER_HEADERS.has(name)
      ) {
        continue;
      }
      // Of its cookies, the hub's alone, as the `/api` route forwards them: the
      // dashboard's own (its prefs, a kept place, the Home Screen app's
      // screen) stay here.
      if (name === "cookie") {
        const cookie = hubCookiesOf(req.rawHeaders[i + 1]);
        if (cookie) {
          lines.push(`${req.rawHeaders[i]}: ${cookie}`);
        }
        continue;
      }
      lines.push(`${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}`);
    }
    lines.push(`Host: ${target.host}`);
    // A page's socket: where the hub's dashboard is reached, and its
    // previews may be framed from.
    if (req.headers.origin) {
      lines.push(`${PAGE_ORIGIN_HEADER}: ${own}`);
    }
    for (const [name, value] of Object.entries(
      clientAddressHeaders(peer.address)
    )) {
      lines.push(`${name}: ${value}`);
    }
    upstream.write(`${lines.join("\r\n")}\r\n\r\n`);
    if (head?.length) {
      upstream.write(head);
    }
    upstream.pipe(socket);
    socket.pipe(upstream);
  });

  upstream.on("error", (error: NodeJS.ErrnoException) => {
    console.warn(
      `[cawco] hub ws proxy could not reach ${target.host}: ${error.code ?? error.message}`
    );
    socket.destroy();
  });
  socket.on("close", () => upstream.destroy());
  upstream.on("close", () => socket.destroy());
}

/** The server answering as this dashboard: its pages, and its `/ws` relay. */
const server = http.createServer(onRequest);
server.on("upgrade", onUpgrade);

/**
 * The descriptors handed over under `name`, or none when its socket is not
 * there: a loopback socket that did not open (its port held by something
 * else) or an install that names none. Said, and the dashboard answers on
 * the rest; any other refusal is the service manager's and stops it.
 */
function collectWanted(name: string): number[] {
  try {
    return handedSockets(name);
  } catch (error) {
    if (!noSocketHanded(error)) {
      throw error;
    }
    console.warn(
      `[cawco] no ${name} socket was handed over: the dashboard answers without it (journalctl --user -u cawco-${name}.socket says why on systemd)`
    );
    return [];
  }
}

// One descriptor per address the units and the plist name (cli service.ts
// `dashboardSockets`): where the network reaches it, required, and the
// loopback addresses that one does not answer, wanted.
const fds = [
  ...handedSockets("dashboard"),
  ...collectWanted("dashboard-local"),
];
const ready = () => {
  console.log(
    `dashboard on inherited fds ${fds.join(", ")} — /ws -> ${target.origin}`
  );
};
const relay = await listenInherited(server, fds, ready);

/**
 * A fault no request answers: a promise or a timer a page's render started
 * and nobody holds, which fails once the render has gone on without it. Bun
 * ends the process on one, and with it every other page's answer and socket
 * (a diagram's loader did, on each full load of a conversation holding one).
 * It is logged and the server stands: the page it came from is answered as it
 * rendered, and no other is touched. It names no request, as Bun hands a
 * rejection on outside the async context it was made in: its line says which
 * kind of fault it was, then the error's name and message, so one that
 * repeats is seen.
 *
 * Heard only once the server listens: a fault before then is a server that
 * never started, which its service manager must see end. A socket this process
 * serves on that fails ends it by name (inherited-relay.ts).
 */
const outlived =
  (kind: string) =>
  (fault: unknown): void => {
    console.error(
      `[cawco] ${kind}, outside any request's answer: ${fault instanceof Error ? (fault.stack ?? String(fault)) : failureOf(fault)}`
    );
  };
process.on("unhandledRejection", outlived("a rejection nobody held"));
process.on("uncaughtException", outlived("a throw from a timer or a callback"));

/**
 * How long a request already being answered gets to finish once a restart has
 * asked this process to stop: half of what its unit gives the stop (core
 * service-stops.ts). The restart waits on it: the next process only
 * starts once this one has exited, and page loads queue on the socket until
 * then.
 */
const DRAIN_MS = (DASHBOARD_STOP_SEC * 1000) / 2;

/**
 * A restart stops this process with SIGTERM, and the runtime's default is to exit on
 * the spot — cutting off a request it had already accepted from the socket
 * ("Connection terminated unexpectedly" on a page load that landed just before
 * the restart). Instead it stops accepting, which leaves the listening socket
 * itself open in the service manager's hands for the next process, hangs up
 * idle keep-alive connections so their next request goes to that process,
 * drops the websockets it relays (the board reconnects on its own), and exits
 * once the requests in flight are answered.
 */
process.once("SIGTERM", () => {
  relay.stopAccepting();
  server.close(() => process.exit(0));
  server.closeIdleConnections();
  for (const socket of relayed) {
    socket.destroy();
  }
  setTimeout(() => process.exit(0), DRAIN_MS).unref();
});
