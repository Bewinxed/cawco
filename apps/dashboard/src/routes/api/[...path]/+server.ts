import { PAGE_ORIGIN_HEADER, PRESENCE_HEADER } from "@cawco/core/browser-gate";
import { CAWCO_ENV, readEnv } from "@cawco/core/cawco-env";
import { OWNER_COOKIE, OWNER_COOKIE_SECURE } from "@cawco/core/hub-auth";
import {
  PREVIEW_PASS_COOKIE,
  PREVIEW_PORT_PASS_COOKIE,
} from "@cawco/core/preview/routes";
import { devServerWords } from "@cawco/core/words/dev-server";
import { ownOrigin } from "#lib/cawco/own-origin.js";
import {
  HUB_UNREACHABLE,
  HUB_UNREACHABLE_HEADER,
} from "#lib/platform/hub-read.js";
import type { RequestEvent, RequestHandler } from "./$types";

/**
 * The browser's paired-device cookie and its preview passes (hub
 * preview-access.ts: a dashboard under host mode's domain is sent that
 * pass, one on a preview port's host the port's), as one `Cookie` value;
 * none without either.
 */
const hubCookiesOf = (cookie: string | null): string | undefined =>
  cookie
    ?.split(";")
    .map((part) => part.trim())
    .filter(
      (part) =>
        part.startsWith(`${OWNER_COOKIE}=`) ||
        part.startsWith(`${OWNER_COOKIE_SECURE}=`) ||
        part.startsWith(`${PREVIEW_PASS_COOKIE}=`) ||
        part.startsWith(`${PREVIEW_PORT_PASS_COOKIE}=`)
    )
    .join("; ") || undefined;

const WS_SCHEME = /^ws(s?):\/\//u;
const TRAILING_WS_PATH = /\/ws\/?$/u;
const TRAILING_SLASHES = /\/+$/u;
/** The hub's own response headers (`X-Cawco-Machine`, …), as fetch lowercases them. */
const CAWCO_HEADER = "x-cawco-";
/**
 * What a ranged answer from the hub's media route carries, kept across the
 * hop. The length only on a 206, whose bytes the hub never compresses: on
 * any other answer it may be the encoded size of a body fetch has decoded.
 */
const RANGE_HEADERS = ["accept-ranges", "content-range", "content-length"];
const PARTIAL_CONTENT = 206;
/** What a proxy in front adds to the browser's request, carried to the hub as it came. */
const PROXY_HEADERS = [
  "x-forwarded-proto",
  "x-forwarded-for",
  "cf-connecting-ip",
  "cf-ray",
];
/** What the page itself says of the request, carried as it came: its tab's presence, which the hub's journal names who asked by. */
const PAGE_HEADERS = [PRESENCE_HEADER];

/**
 * The hub's HTTP origin, derived from CAWCO_HUB_URL. That variable is a
 * WebSocket URL (e.g. `ws://localhost:3456/ws`) — the same one the agent and
 * the browser socket use — so the REST base is it with the scheme mapped to
 * http(s) and the trailing `/ws` path dropped. Without this the api route did
 * `fetch("ws://…/ws/api/agents")`, which fetch cannot dial (ws scheme), and
 * every load returned "Failed to connect to hub server".
 *
 * Under `vite dev` or `vite preview` this process's CAWCO_HUB_URL is
 * `CAWCO_DEV_HUB_URL`, set by vite.config.ts before this module loads, and
 * absent when that is unset; the production server (serve.ts) does not start
 * without it. So no CAWCO_HUB_URL means a vite server with no hub of its own,
 * and the request is refused (`undefined`). Read on the first request, not as
 * the module loads: a build imports this module and talks to no hub.
 */
let hubUrl: string | undefined;
const hubOrigin = (): string | undefined => {
  if (hubUrl === undefined) {
    const raw = readEnv(CAWCO_ENV.hubUrl);
    if (!raw) {
      return;
    }
    hubUrl = raw
      .replace(WS_SCHEME, "http$1://")
      .replace(TRAILING_WS_PATH, "")
      .replace(TRAILING_SLASHES, "");
  }
  return hubUrl;
};

/**
 * Why a request did not reach the hub, in one line: its error's name, code
 * and message. An Error object handed to the console is printed with its
 * stack and the source around it, dozens of lines for each request a hub's
 * restart refuses.
 */
const unreachedWords = (error: unknown): string => {
  if (!(error instanceof Error)) {
    return String(error);
  }
  const code = "code" in error ? ` ${String(error.code)}` : "";
  return `${error.name}${code}: ${error.message}`;
};

/**
 * How a request goes on to the hub by its method. A read (GET, HEAD) carries
 * its asker's signal, so it lets go of the hub once its asker is gone: the
 * browser's tab closed, or a server render's own request dropped (kit's node
 * `getRequest` aborts on a disconnect, never on a finished answer). A write
 * carries its body, streamed through as bytes (an attached file is up to
 * 100 MB and not text), and no signal: it runs to its end, so the hub is
 * never left half a body.
 */
const hopOf = (
  request: Request
): { signal: AbortSignal } | { body: Request["body"]; duplex: "half" } =>
  request.method === "GET" || request.method === "HEAD"
    ? { signal: request.signal }
    : { body: request.body, duplex: "half" };

/**
 * Proxy all API requests to the hub server
 */
async function proxyToHub(
  event: RequestEvent,
  clientAddress?: string
): Promise<Response> {
  const {
    request,
    params: { path },
  } = event;
  const hub = hubOrigin();
  if (hub === undefined) {
    return new Response(devServerWords.devHubUnset, {
      status: 503,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
  const url = new URL(request.url);
  const targetUrl = `${hub}/api/${path}${url.search}`;
  const authorization = request.headers.get("authorization");
  // The person's paired-device cookie (core hub-auth.ts), which the hub
  // reads who is calling from, and their preview pass, which a sign-out of
  // previews revokes; nothing else of the browser's.
  const cookie = hubCookiesOf(request.headers.get("cookie"));

  const fileName = request.headers.get("x-file-name");
  // A video element reads a machine's clip in ranges, and Safari plays none
  // whose server answers a range with the whole file (hub `rangedResponse`).
  const range = request.headers.get("range");
  // The body's own type as the browser said it (JSON for the API's calls,
  // the file's for a file the reader attached, `POST /api/files`), and none
  // when it said none. A type is never supplied here: the hub parses a
  // request's body by its type before any handler runs, so a bodiless POST
  // given `application/json` is refused as "Unexpected end of JSON input"
  // on every route that takes a body, its sign-in to an MCP server among
  // them (`POST /api/fleet/mcp/:name/sign-in`).
  const contentType = request.headers.get("content-type");
  const userAgent = request.headers.get("user-agent");

  try {
    const response = await fetch(targetUrl, {
      method: request.method,
      headers: {
        ...(contentType && { "Content-Type": contentType }),
        // The hub's bytes as they are: fetch would undo the hub's encoding
        // here, and this server compresses the answer for the browser once
        // (hooks.server.ts), so a compressed hop on loopback is work twice.
        "Accept-Encoding": "identity",
        // Forward relevant headers
        ...(authorization && { Authorization: authorization }),
        ...(cookie && { Cookie: cookie }),
        // What a pairing is named by ("Chrome on Linux", hub hub-auth.ts).
        ...(userAgent !== null && { "User-Agent": userAgent }),
        // The page's own origin, which the gate (hooks.server.ts) found
        // ours: an https one gets its cookie with `__Host-` and `Secure`.
        [PAGE_ORIGIN_HEADER]: ownOrigin(event),
        ...(clientAddress && { "X-Cawco-Client-Address": clientAddress }),
        // A proxy in front's own words (a TLS terminator's scheme, Cloudflare's
        // client address and ray): the hub reads from them that the page
        // came through a domain, and the address it asked from (hub
        // relay-journey.ts `domainOf`, `askedFrom`). And the page's own.
        ...Object.fromEntries(
          [...PROXY_HEADERS, ...PAGE_HEADERS].flatMap((name) => {
            const value = request.headers.get(name);
            return value === null ? [] : [[name, value]];
          })
        ),
        ...(fileName && { "X-File-Name": fileName }),
        ...(range && { Range: range }),
      },
      // A hub redirect is the browser's to follow, never this server's: a
      // GitHub App's sign-in sends the person on to GitHub's installation
      // page (hub connections.ts `appCreated`), where only their browser is
      // signed in.
      redirect: "manual",
      ...hopOf(request),
    });

    // Forward the response. Node's fetch (undici) cancels a body once the
    // Response that owns it is garbage-collected (nodejs/undici#3199), and
    // handing on `response.body` alone left nothing holding that Response: a
    // collection between this return and the reader's read cancelled the
    // stream, and the read threw "Body is unusable: Body has already been
    // read" — a direct load of /project/<id> failing its SSR load with a 500.
    // The stream handed on holds the hub's Response until it is read through.
    const body =
      response.body?.pipeThrough(
        new TransformStream({
          flush() {
            // biome-ignore lint/suspicious/noUnusedExpressions: the reference is the point — it keeps the hub's Response reachable from the stream until the stream is read through
            response.bodyUsed;
          },
        })
      ) ?? null;
    const cacheControl = response.headers.get("Cache-Control");
    const retryAfter = response.headers.get("Retry-After");
    const setCookie = response.headers.get("Set-Cookie");
    const location = response.headers.get("Location");
    const pairing = response.headers.get("X-Cawco-Pairing");
    return new Response(body, {
      status: response.status,
      statusText: response.statusText,
      headers: {
        "Content-Type":
          response.headers.get("Content-Type") || "application/json",
        // A machine image is read from disk on every look; the hub's no-store
        // has to survive the hop or the browser keeps a picture that moved.
        ...(cacheControl !== null && { "Cache-Control": cacheControl }),
        // A refused read's when-to-ask-again (a machine reconnecting: when
        // the hub stops reading it so) is the reader's to act on.
        ...(retryAfter !== null && { "Retry-After": retryAfter }),
        // A pairing approved, or pairing turned on from this browser: its
        // device cookie, set by the hub (HttpOnly, SameSite=Lax).
        ...(setCookie !== null && { "Set-Cookie": setCookie }),
        // Where a hub redirect sends the browser.
        ...(location !== null && { Location: location }),
        // The hub requires paired devices and this browser is none.
        ...(pairing !== null && { "X-Cawco-Pairing": pairing }),
        ...Object.fromEntries(
          (response.status === PARTIAL_CONTENT
            ? RANGE_HEADERS
            : ["accept-ranges"]
          ).flatMap((name) => {
            const value = response.headers.get(name);
            return value === null ? [] : [[name, value]];
          })
        ),
        // The hub's word on where a transcript lives — its machine, folder,
        // key and harness, and which machine a refused read was for — rides
        // its own headers, and a reader addressed by id alone has no other.
        ...Object.fromEntries(
          [...response.headers].filter(([name]) =>
            name.startsWith(CAWCO_HEADER)
          )
        ),
      },
    });
  } catch (error) {
    // Its asker left and the read was let go: no one reads this answer, and
    // the hub was never at fault.
    if (request.signal.aborted) {
      return new Response(null, { status: 499 });
    }
    console.warn(
      `[Proxy] ${request.method} ${targetUrl} did not reach the hub: ${unreachedWords(error)}`
    );
    // The dashboard's own word, marked as such: the hub never answered, and
    // the page says so in its one wording (hub-read.ts `HUB_UNREACHABLE`).
    // Plain text, which every reader of a refusal takes as its sentence.
    return new Response(HUB_UNREACHABLE, {
      status: 502,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        [HUB_UNREACHABLE_HEADER]: "1",
      },
    });
  }
}

export const GET: RequestHandler = async (event) =>
  proxyToHub(event, event.getClientAddress());

export const POST: RequestHandler = async (event) =>
  proxyToHub(event, event.getClientAddress());

export const PUT: RequestHandler = async (event) =>
  proxyToHub(event, event.getClientAddress());

export const PATCH: RequestHandler = async (event) => proxyToHub(event);

export const DELETE: RequestHandler = async (event) => proxyToHub(event);
