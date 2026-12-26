/**
 * The hub's side of its preview server (preview-server/wire.ts): the control
 * link it holds open, what it says on it, and the routes for what only the
 * hub answers on a preview origin, each refused but to a request from
 * loopback that carries the server's token. One server is linked at a time:
 * a new link replaces the one before.
 */

import type { ArtifactKind } from "@cawco/core/artifact-kinds";
import { detach } from "@cawco/core/detach";
import { boundedRead } from "@cawco/core/effect/bounded";
import type { PageFaultReport } from "@cawco/core/page-faults";
import { WRITE_KEY_HEADER, WRITE_KEY_PARAM } from "@cawco/core/page-writes";
import { previewServerSocket } from "@cawco/core/paths/hub";
import {
  PREVIEW_ENTER_PATH,
  PREVIEW_ERRORS_PATH,
} from "@cawco/core/preview/routes";
import type { Upstream } from "@cawco/core/preview/upstream";
import { TUNE_TRACE_ACTION } from "@cawco/core/stage-tune";
import { unhandled } from "@cawco/core/unhandled";
import { pageWritesWords } from "@cawco/core/words/page-writes";
import { causeOf, heldWhileServed, previewFailed } from "@cawco/preview/proxy";
import { Context, Deferred, Effect, Layer } from "effect";
import { Elysia, ElysiaStatus, problem, t } from "elysia";
import { problemResponse } from "elysia/error";
import type { ArtifactDocuments } from "./artifact-documents";
import { AGENT_REFUSES, UNKEYED_REFUSES } from "./artifacts/gate";
import type { artifactPictures, artifactSend } from "./artifacts/page-posts";
import {
  ARTIFACT_PATH,
  type ArtifactSocketEnd,
  type artifactPicture,
  type artifactSocket,
  placerOf,
  type StoreSocketEnd,
  type storeSocket,
} from "./artifacts/sync";
import {
  keyringFor,
  type WriteKeyring,
  writesWith,
} from "./artifacts/write-key";
import { takeErrorReport } from "./dashboard-errors";
import type { StoreKey } from "./db/page-stores";
import type { PreviewPassesDb } from "./db/preview-passes";
import type { PreviewsDb } from "./db/previews";
import { hidden } from "./hidden";
import { hubId } from "./hub-id";
import type { HubLifetimeShape } from "./lifetime";
import { HubLifetime } from "./lifetime";
import { PICK_WORDS } from "./person-acts";
import type { PreviewListeners, PreviewServerHand } from "./preview";
import { previewParents } from "./preview";
import { enter, lockedResponse, type PassLock } from "./preview-access";
import { labelOf, originFor, parsePattern } from "./preview-hosts";
import { HOP } from "./preview-origin";
import { PAGE_SHAPE_PATH } from "./preview-paths";
import {
  AGENT_VIEWER,
  BROWSER_HEADER,
  BUILT_CURRENT_PATH,
  CONTROL_PATH,
  DOCUMENT_PATH,
  type HubSays,
  isPreviewServer,
  KEYLESS_HEADER,
  KNOCK_PATH,
  LOCK_HEADER,
  OPEN_PATH,
  ORIGIN_PATH,
  PREVIEW_SERVER_PREFIX,
  REACHED_HEADER,
  REVIVE_PATH,
  type RevivedAnswer,
  STORE_SYNC_PATH,
  SYNC_PATH,
  serverSaid,
  TOKEN_HEADER,
  UPSTREAM_PATH,
  type UpstreamAnswer,
  VIEWER_HEADER,
  VIEWER_PARAM,
} from "./preview-server/wire";
import { staleEntry } from "./preview-stale";
import type { TailnetLive } from "./tailnet-doors";
import { TailnetHttps } from "./tailnet-https";

/** How long `stood` waits for the server's answer to a stand, its link's opening among it. Our call: a bind is milliseconds, and a hub just started has knocked. */
const STOOD_MS = 5000;

/** What a hub-owned path on a preview origin needs of the hub (server.ts). */
export interface PreviewOriginDeps {
  /** A Diagram of a decision page opened as a canvas in its session's panel (`/canvas`). */
  canvasFrom: (
    request: Request,
    instanceId: string,
    artifactId: string
  ) => Promise<Response>;
  /** The shape a decision page's Preview heard a design graph of page `pageId`'s media say (`POST /__cawco/page/<id>/shape`). */
  keepShape: (request: Request, pageId: string) => Promise<Response>;
  /** An artifact's kind; undefined when there is none. */
  kindOf: (artifactId: string) => ArtifactKind | undefined;
  /** The session that holds an artifact (its panel); undefined when there is none. */
  ownerOf: (artifactId: string) => string | undefined;
  /** A fault a page met as it drew, reported by its overlay on an origin that serves its artifact: kept for `artifact_read`. */
  pageFault: (report: PageFaultReport) => void;
  picture: ReturnType<typeof artifactPicture>;
  pictures: ReturnType<typeof artifactPictures>;
  send: ReturnType<typeof artifactSend>;
  /** Whether origin `key` serves an artifact by its id (server.ts `servedOn`). */
  servedOn: (artifactId: string, key: string) => boolean;
  /** Whether session `instanceId` still runs: a session's ticket enters only while it does. */
  sessionLive: (instanceId: string) => boolean;
  /** Whether session `instanceId` reads artifact `artifactId` now: its ticket for it enters only while it does. */
  sessionReads: (instanceId: string, artifactId: string) => boolean;
  socket: ReturnType<typeof artifactSocket>;
  /**
   * The store of `scope` a page on origin `key` joins (artifacts/page-stores.ts):
   * the artifact whose own origin `key` is, or its project; else why none.
   */
  storeOf: (key: string, scope: string) => StoreKey | string;
  stores: ReturnType<typeof storeSocket>;
  /** A page's Tune: its clicked element traced by the stage of the workspace its artifact is served from (`POST /__cawco/artifact/<id>/tune`, core stage-tune.ts). */
  tune: (artifactId: string, request: Request) => Promise<Response>;
}

/** Who has a page open, by the pass the preview server read: an agent's session, or the person's browser with what its write keys stand on. */
interface PageViewer {
  agent: boolean;
  keyring: WriteKeyring;
}

export interface PreviewControlDeps {
  /** Design graph `id`'s build made current as a frame drawing `stories` of it is opened (stage-builds.ts `current`). */
  built: (id: string, stories: readonly string[]) => Promise<void>;
  documents: ArtifactDocuments;
  listeners: PreviewListeners;
  origin: PreviewOriginDeps;
  /** The page keys of a paired browser, by its device (db hub-auth.ts). */
  pageKeys: (deviceId: string) => string[];
  passes: PreviewPassesDb;
  previews: Pick<PreviewsDb, "used">;
  /** Where machine origin `key`'s preview is served now, its listener started when none serves it (preview-service.ts `reach`); undefined for an origin no machine serves. */
  reach: (key: string) => Promise<UpstreamAnswer> | undefined;
  /**
   * The workspace machine origin `key`'s preview is served from, which its
   * machine said is gone, cut again (server.ts `reviveServed`, workspaces.ts
   * `revive`); undefined for an origin no machine serves.
   */
  revive: (key: string) => Promise<RevivedAnswer> | undefined;
  /** What each machine whose agent registered serves (preview-service.ts `serving`). */
  serving: () => HubSays[];
  /** The listener at `upstream` didn't answer (preview-service.ts `unreachable`). */
  unreachable: (key: string, upstream: Upstream) => void;
}

/** Whether a request came from the preview server: on loopback (`address`), with its token (`header`, read by name). */
const fromServer = (
  header: (name: string) => string | null | undefined,
  address: string | undefined
): boolean =>
  isPreviewServer(header(TOKEN_HEADER)) &&
  (address === "127.0.0.1" ||
    address === "::1" ||
    address === "::ffff:127.0.0.1");

/** {@link fromServer} for an HTTP request. */
const requestFromServer = (
  request: Request,
  server: { requestIP: (request: Request) => { address: string } | null } | null
): boolean =>
  fromServer(
    (name) => request.headers.get(name),
    server?.requestIP(request)?.address
  );

/**
 * Whether `request` is the preview server's, to one of its routes
 * (wire.ts): the one request the hub's cross-site gate (server.ts) lets by
 * whatever its `Origin` and `Sec-Fetch-*` say. A relayed one (an entry, a
 * doc socket's upgrade, a Send, a fault report) carries them as the browser
 * sent them, from a page on a preview origin, never the hub's own, and the
 * route reads them as sent (preview-stale.ts reads `Sec-Fetch-Dest`). The
 * server's token, which only a process that reads the hub's secret key
 * holds, on loopback, is what lets it by; a page can't send that header
 * cross-origin without a preflight nothing here answers.
 */
export const fromPreviewServer = (
  request: Request,
  server: { requestIP: (request: Request) => { address: string } | null } | null
): boolean =>
  new URL(request.url).pathname.startsWith(`${PREVIEW_SERVER_PREFIX}/`) &&
  requestFromServer(request, server);

/** A request not from the preview server, refused (the origin route's own answer is a Response, {@link notServerResponse}). */
const notServer = () =>
  problem(403, {
    code: "preview-server-only",
    detail: "Only this hub's preview server asks this.",
  });

const notServerResponse = () =>
  problemResponse({
    status: 403,
    code: "preview-server-only",
    detail: "Only this hub's preview server asks this.",
  });

/** What the server says of a stand: the binds it refused. */
type Stood = Parameters<PreviewListeners["stood"]>[0];

/** The hub's end of the link: what it says to the server, and what the server's stands answered. */
const make = (deps: {
  /** The hub's lifetime: a wait on a stand's answer runs on it. */
  lifetime: HubLifetimeShape;
  parents: () => string[];
  tailnet: () => TailnetLive | null;
}) => {
  /** The server's link now, by its socket's id; null while none is open. */
  let linked: { id: string; send: (said: string) => void } | null = null;
  /**
   * The stands asked on the link open now, the first as it opened, and how
   * many of them the server answered: it answers each in turn, once it has
   * heard all that was said before it (wire.ts `ports`, `bound`).
   */
  let asked = 0;
  let answered = 0;
  /** Its last answer; null before its first on this link. */
  let last: Stood | null = null;
  /** Each wait on the answer to the `nth` stand asked; one begun with no link open waits on the first of the next. */
  const waiting = new Set<{
    heard: Deferred.Deferred<Stood>;
    nth: number;
  }>();

  const say = (said: HubSays): void => {
    linked?.send(JSON.stringify(said));
  };
  const stand = (): void => {
    if (linked) {
      asked += 1;
      say({ type: "ports" });
    }
  };
  const settled = (): boolean =>
    linked !== null && last !== null && answered >= asked;
  /** Nothing is asked on the link any more: what waited, waits on the next one's first answer. */
  const startOver = (): void => {
    asked = 0;
    answered = 0;
    last = null;
    for (const one of waiting) {
      one.nth = 1;
    }
  };

  const hand: PreviewServerHand = {
    settled,
    stand,
    // The promise edge of a wait on a stand's answer, held from the call on.
    stood: () => {
      if (last !== null && settled()) {
        return Promise.resolve(last);
      }
      const one = {
        heard: Deferred.makeUnsafe<Stood>(),
        nth: Math.max(1, asked),
      };
      waiting.add(one);
      return deps.lifetime.run(
        boundedRead(STOOD_MS, Deferred.await(one.heard)).pipe(
          Effect.catchTag("Unanswered", () => Effect.succeed(null)),
          Effect.ensuring(Effect.sync(() => waiting.delete(one)))
        )
      );
    },
    // One that isn't up opens its link as it starts.
    knock: () => {
      detach(
        deps.lifetime.run(
          Effect.ignore(
            Effect.tryPromise((signal) =>
              fetch(`http://cawco${KNOCK_PATH}`, {
                method: "POST",
                signal,
                unix: previewServerSocket(),
              })
            )
          )
        ),
        "preview server knocked"
      );
    },
  };

  return {
    hand,
    say,
    /** The server's link opened: it is told everything it holds by. */
    opened(id: string, send: (said: string) => void): void {
      linked = { id, send };
      startOver();
      say({ type: "parents", parents: deps.parents() });
      say({ type: "tailnet", serving: deps.tailnet() });
      stand();
    },
    closed(id: string): void {
      if (linked?.id === id) {
        linked = null;
        startOver();
      }
    },
    /** The dashboards that may frame a preview are more by one: no address is named ({@link PreviewServerHand.stood}) until the server has heard it. */
    framedBy(parents: string[]): void {
      say({ type: "parents", parents });
      stand();
    },
    /** The server's answer to a stand, on link `id`. */
    stood(id: string, said: Stood): void {
      if (linked?.id !== id) {
        return;
      }
      last = said;
      answered = Math.min(asked, answered + 1);
      for (const one of waiting) {
        if (one.nth <= answered) {
          Deferred.doneUnsafe(one.heard, Effect.succeed(said));
        }
      }
    },
  };
};

export type PreviewLinkShape = ReturnType<typeof make>;

/**
 * Why a page's Send, as the browser sent it, is not the person's: an agent's
 * page sends none, and a page's Send is posted by its worker alone, which
 * holds its write key and posts only on the person's press on a Send (core
 * page-writes.ts). Null when it is.
 */
const sendRefused = (
  sent: Request,
  artifactId: string,
  agent: boolean,
  keyring: WriteKeyring
): Response | null => {
  if (agent) {
    return problemResponse({
      status: 403,
      code: "person-act",
      detail: PICK_WORDS,
    });
  }
  return writesWith(artifactId, sent.headers.get(WRITE_KEY_HEADER), keyring)
    ? null
    : problemResponse({
        status: 403,
        code: "person-act",
        detail: pageWritesWords.unkeyedSend,
      });
};

/** A relayed request as the browser sent it: its address restored, and the lock it met. */
const asSent = (
  request: Request
): {
  agent: boolean;
  keyless: boolean;
  browser: string | null;
  sent: Request;
  lockDomain: string | null;
} | null => {
  const reached = request.headers.get(REACHED_HEADER);
  if (!reached) {
    return null;
  }
  const headers = new Headers(request.headers);
  headers.delete(REACHED_HEADER);
  headers.delete(TOKEN_HEADER);
  const lock = headers.get(LOCK_HEADER);
  headers.delete(LOCK_HEADER);
  const agent = headers.get(VIEWER_HEADER) === AGENT_VIEWER;
  headers.delete(VIEWER_HEADER);
  const browser = headers.get(BROWSER_HEADER);
  headers.delete(BROWSER_HEADER);
  const keyless = headers.has(KEYLESS_HEADER);
  headers.delete(KEYLESS_HEADER);
  const hasBody = !(request.method === "GET" || request.method === "HEAD");
  return {
    sent: new Request(reached, {
      method: request.method,
      headers,
      ...(hasBody ? { body: request.body } : {}),
    }),
    lockDomain: lock === null || lock === "port" ? null : lock,
    agent,
    browser,
    keyless,
  };
};

export const previewControlRoutes = (
  link: PreviewLinkShape,
  deps: PreviewControlDeps
) => {
  /** The page keys that paired browser `device`'s write keys stand on, and none where its pass is from before it had any (`keyless`); null for a pass that is no paired browser's. */
  const keyringOf = (
    device: string | null | undefined,
    keyless: boolean
  ): WriteKeyring =>
    device ? keyringFor(deps.pageKeys(device), keyless) : null;
  /** Each origin's doc sockets the server relays, by the hub's socket id. */
  const synced = new Map<string, ArtifactSocketEnd>();
  /** Each page's store socket the preview server relays, by Elysia's socket id. */
  const stored = new Map<string, StoreSocketEnd>();

  /** Where origin `key` stands now as a browser that reached `at` reaches it: a stale entry's next. */
  const standsAt = (
    key: string,
    at: URL
  ): Promise<{ origin: string } | { refused: string }> =>
    Promise.resolve(standsNow(key, at));

  const standsNow = (
    key: string,
    at: URL
  ): { origin: string } | { refused: string } => {
    const address = deps.listeners.address(key);
    if (address instanceof ElysiaStatus) {
      return { refused: address.response.detail };
    }
    const settings = deps.listeners.settings();
    const pattern =
      settings.mode === "host" ? parsePattern(settings.pattern) : undefined;
    if (
      pattern &&
      !(pattern instanceof ElysiaStatus) &&
      (at.hostname === pattern.domain ||
        at.hostname.endsWith(`.${pattern.domain}`))
    ) {
      return {
        origin: originFor(
          pattern,
          pattern.key === "port" ? address.port : labelOf(key)
        ),
      };
    }
    return { origin: `${at.protocol}//${at.hostname}:${address.port}` };
  };

  /** An artifact's Send, picture, pictures or canvas on origin `key` (core `ARTIFACT_PATH`), as the browser sent it. */
  const onArtifact = async (
    sent: Request,
    pathname: string,
    key: string,
    { agent, keyring }: PageViewer
  ): Promise<Response> => {
    const { origin } = deps;
    const [, artifactId, action] = pathname.match(ARTIFACT_PATH) ?? [];
    if (!(artifactId && action)) {
      return new Response("Not found", { status: 404 });
    }
    if (!origin.servedOn(artifactId, key)) {
      return new Response("This origin serves no such artifact.", {
        status: 404,
      });
    }
    // What the page asks of its session: the one that holds it now.
    const instanceId = origin.ownerOf(artifactId);
    if (!instanceId) {
      return new Response(
        "No session holds this page now: send it from its project's Decisions tab.",
        { status: 409 }
      );
    }
    switch (action) {
      case "/send": {
        const refused = sendRefused(sent, artifactId, agent, keyring);
        if (refused) {
          return refused;
        }
        if (sent.method !== "POST") {
          return problemResponse(
            { status: 405, code: "send-post", detail: "Send is a POST." },
            { allow: "POST" }
          );
        }
        const answered = await origin.send(
          instanceId,
          artifactId,
          await sent.text(),
          `POST ${pathname}`,
          keyring
        );
        return answered instanceof ElysiaStatus
          ? problemResponse({
              status: answered.status,
              code: answered.response.code,
              detail: answered.response.detail,
            })
          : Response.json(answered);
      }
      case "/picture":
        return origin.picture(sent, artifactId);
      case "/pictures":
        return origin.pictures(sent, instanceId, artifactId);
      case "/canvas":
        return origin.canvasFrom(sent, instanceId, artifactId);
      case TUNE_TRACE_ACTION:
        return origin.tune(artifactId, sent);
      default:
        return new Response("Not found", { status: 404 });
    }
  };

  /** An entry on origin `key` (none: a port no origin holds): a stale one sent on, else the ticket spent and the pass set. */
  const onEnter = async (
    sent: Request,
    url: URL,
    key: string | undefined,
    lockDomain: string | null
  ): Promise<Response> => {
    if (sent.method !== "GET") {
      // A ticket is spent by the load that takes the pass home, and by no look at its address.
      return new Response(null, { status: 405, headers: { allow: "GET" } });
    }
    const { origin } = deps;
    const stale = await staleEntry(url, key, standsAt);
    if (stale) {
      return stale;
    }
    if (!key) {
      return lockedResponse();
    }
    const lock: PassLock = {
      domain: lockDomain,
      hubId: hubId(),
      passes: deps.passes,
      sessionLive: origin.sessionLive,
      sessionReads: origin.sessionReads,
    };
    const entered = enter(sent, lock, key);
    if (entered.refused) {
      previewFailed(HOP, key, `a ticket was refused: ${entered.refused}`);
    }
    return entered.response;
  };

  /** A hub-owned path on origin `key` (none: a port no origin holds), as the browser sent it. */
  const onOrigin = (
    sent: Request,
    key: string | undefined,
    lockDomain: string | null,
    viewer: PageViewer
  ): Promise<Response> | Response => {
    const url = new URL(sent.url);
    const { pathname } = url;
    const { origin } = deps;
    if (pathname === PREVIEW_ENTER_PATH) {
      return onEnter(sent, url, key, lockDomain);
    }
    if (!key) {
      return new Response("Not found", { status: 404 });
    }
    if (pathname === PREVIEW_ERRORS_PATH) {
      // A fault is kept only for an artifact this origin serves.
      return takeErrorReport(sent, (report) => {
        if (origin.servedOn(report.artifact, key)) {
          origin.pageFault(report);
        }
      });
    }
    const shaped = pathname.match(PAGE_SHAPE_PATH)?.[1];
    if (shaped) {
      return origin.servedOn(shaped, key) && origin.kindOf(shaped) === "page"
        ? origin.keepShape(sent, shaped)
        : new Response("This origin serves no such page.", { status: 404 });
    }
    return onArtifact(sent, pathname, key, viewer);
  };

  return new Elysia()
    .ws(CONTROL_PATH, {
      open(ws) {
        if (!fromServer((name) => ws.headers[name], ws.remoteAddress)) {
          ws.close(4403, "Only this hub's preview server opens this link.");
          return;
        }
        link.opened(ws.id, (said) => ws.send(said));
        // What the machines' registers said while no link was open.
        for (const said of deps.serving()) {
          link.say(said);
        }
        console.log("[preview] the preview server's link is open");
      },
      message(ws, message) {
        const said = serverSaid(
          typeof message === "string" ? message : JSON.stringify(message)
        );
        if (!said) {
          return;
        }
        switch (said.type) {
          case "used":
            deps.previews.used(said.key, new Date(said.at));
            return;
          case "touched":
            deps.passes.touch(said.id, new Date(said.at));
            return;
          case "watched":
            deps.listeners.watched(said.key, said.on);
            return;
          case "bound":
            deps.listeners.stood(said);
            link.stood(ws.id, said);
            return;
          case "unreachable":
            deps.unreachable(said.key, said.upstream);
            return;
          default:
            unhandled("what the preview server said", said);
        }
      },
      close(ws) {
        link.closed(ws.id);
      },
    })
    .all(
      `${ORIGIN_PATH}:key/*`,
      { ...hidden, parse: "none" },
      async ({ params, request, server }) => {
        if (!requestFromServer(request, server)) {
          return notServerResponse();
        }
        const relayed = asSent(request);
        if (!relayed) {
          return new Response("A relayed request names where it was reached.", {
            status: 400,
          });
        }
        const key = params.key === "-" ? undefined : params.key;
        try {
          return await onOrigin(relayed.sent, key, relayed.lockDomain, {
            agent: relayed.agent,
            keyring: keyringOf(relayed.browser, relayed.keyless),
          });
        } catch (error) {
          previewFailed(
            HOP,
            key ?? null,
            `the hub failed its own path: ${causeOf(error)}`
          );
          return new Response("The hub failed this request.", { status: 500 });
        }
      }
    )
    .ws(`${SYNC_PATH}:key/:artifact`, {
      open(ws) {
        const { key, artifact } = ws.params;
        if (!fromServer((name) => ws.headers[name], ws.remoteAddress)) {
          ws.close(4403, "Only this hub's preview server opens this link.");
          return;
        }
        if (!deps.origin.servedOn(artifact, key)) {
          ws.close(4404, "This origin serves no such artifact.");
          return;
        }
        const keyring = keyringOf(
          ws.headers[BROWSER_HEADER],
          ws.headers[KEYLESS_HEADER] !== undefined
        );
        const end: ArtifactSocketEnd = {
          data: {
            artifactId: artifact,
            at: key,
            screen: ws.query.screen === "1",
            placer: placerOf(ws.query.placer),
            // The preview server's word on whose pass opened the page
            // (preview-server/serve.ts `toHub`): a session's is an agent's.
            ...(ws.query[VIEWER_PARAM] === AGENT_VIEWER
              ? { agent: true as const, refuses: AGENT_REFUSES }
              : {}),
            // A page's socket writes the person's picks and words only with
            // its write key, which its overlay's worker alone holds (core
            // page-writes.ts).
            ...(ws.query[VIEWER_PARAM] === AGENT_VIEWER ||
            writesWith(artifact, ws.query[WRITE_KEY_PARAM], keyring)
              ? {}
              : { refuses: UNKEYED_REFUSES }),
          },
          send: (message) => ws.send(message),
          close: (code, reason) => ws.close(code, reason),
        };
        synced.set(ws.id, end);
        deps.origin.socket.open(end);
      },
      message(ws, message) {
        const end = synced.get(ws.id);
        if (end && typeof message === "string") {
          deps.origin.socket.message(end, message);
        } else if (end && message instanceof Uint8Array) {
          deps.origin.socket.message(end, Buffer.from(message));
        }
      },
      close(ws) {
        const end = synced.get(ws.id);
        synced.delete(ws.id);
        if (end) {
          deps.origin.socket.close(end);
        }
      },
    })
    .ws(`${STORE_SYNC_PATH}:key/:scope`, {
      open(ws) {
        const { key, scope } = ws.params;
        if (!fromServer((name) => ws.headers[name], ws.remoteAddress)) {
          ws.close(4403, "Only this hub's preview server opens this link.");
          return;
        }
        const store = deps.origin.storeOf(key, scope);
        if (typeof store === "string") {
          ws.close(4404, store);
          return;
        }
        const end: StoreSocketEnd = {
          data: { store },
          send: (message) => ws.send(message),
          close: (code, reason) => ws.close(code, reason),
        };
        stored.set(ws.id, end);
        deps.origin.stores.open(end);
      },
      message(ws, message) {
        const end = stored.get(ws.id);
        if (end && typeof message === "string") {
          deps.origin.stores.message(end, message);
        } else if (end && message instanceof Uint8Array) {
          deps.origin.stores.message(end, Buffer.from(message));
        }
      },
      close(ws) {
        const end = stored.get(ws.id);
        stored.delete(ws.id);
        if (end) {
          deps.origin.stores.close(end);
        }
      },
    })
    .get(
      `${UPSTREAM_PATH}:key`,
      hidden,
      async ({
        params,
        request,
        server,
      }): Promise<UpstreamAnswer | ReturnType<typeof notServer>> => {
        if (!requestFromServer(request, server)) {
          return notServer();
        }
        const reached = deps.reach(params.key);
        return reached === undefined
          ? {
              ok: false,
              down: "closed",
              error: "no machine serves this origin",
              stop: { kind: "closed" },
            }
          : await reached;
      }
    )
    .post(
      `${REVIVE_PATH}:key`,
      hidden,
      async ({
        params,
        request,
        server,
      }): Promise<RevivedAnswer | ReturnType<typeof notServer>> => {
        if (!requestFromServer(request, server)) {
          return notServer();
        }
        // A workspace cut again on a busy machine takes minutes.
        if (server) {
          heldWhileServed(server, request);
        }
        return (
          (await deps.revive(params.key)) ?? {
            ok: false,
            down: "gone",
            why: null,
          }
        );
      }
    )
    .post(
      `${BUILT_CURRENT_PATH}:id`,
      {
        ...hidden,
        // A preview server started before it sent them says none.
        body: t.Optional(t.Object({ stories: t.Array(t.String()) })),
      },
      async ({
        body,
        params,
        request,
        server,
      }): Promise<{ current: true } | ReturnType<typeof notServer>> => {
        if (!requestFromServer(request, server)) {
          return notServer();
        }
        // So does a design's first build.
        if (server) {
          heldWhileServed(server, request);
        }
        await deps.built(params.id, body?.stories ?? []);
        return { current: true };
      }
    )
    .post(`${OPEN_PATH}:key`, hidden, async ({ params, request, server }) => {
      if (!requestFromServer(request, server)) {
        return notServer();
      }
      // Once its listener stands: a page sent to a port another program holds draws nothing.
      const address = await deps.listeners.ready(params.key);
      return address instanceof ElysiaStatus ? address : { port: address.port };
    })
    .post(
      `${DOCUMENT_PATH}:id`,
      hidden,
      async ({ params, request, server }) => {
        if (!requestFromServer(request, server)) {
          return notServer();
        }
        const built = await deps.documents.build(params.id);
        return built
          ? { built: true }
          : problem(404, {
              code: "no-page-or-canvas",
              detail: "No page or canvas of that id.",
            });
      }
    );
};

/**
 * What `make` makes, as one of the hub's services: built once, from its
 * layer, by `createServer` (hub-layer.ts).
 */
export class PreviewLink extends Context.Service<
  PreviewLink,
  PreviewLinkShape
>()("PreviewLink") {}

export const PreviewLinkLayer = Layer.effect(PreviewLink)(
  Effect.gen(function* () {
    const tailnet = yield* TailnetHttps;
    return make({
      lifetime: yield* HubLifetime,
      parents: previewParents,
      tailnet: () => tailnet.live(),
    });
  })
);
