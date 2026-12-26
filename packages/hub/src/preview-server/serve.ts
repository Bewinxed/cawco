/**
 * One request to a preview origin, answered by the preview server: the
 * dashboard's ping, the lock (preview-access.ts), a page's document and its
 * files, a folder preview's files, the decision and file viewer hosts'
 * files, a canvas's host page, and a machine's preview relayed to its
 * listener, each answer framed for
 * the dashboards, its overlay tag keyed, and gzipped. What only the hub
 * answers (an entry, which writes a pass; an artifact's doc socket and its
 * Send, picture, pictures and canvas; a page's store's socket; a page's
 * shape; a page's fault report)
 * is relayed to the hub as the browser sent it (wire.ts `ORIGIN_PATH`,
 * `SYNC_PATH`). Nothing a page's own open needs waits on the hub, but a
 * machine's preview's first request since this server started (the hub
 * starts its listener on the machine) and a page's document the hub hasn't
 * built yet.
 */

import { createHash } from "node:crypto";
import type { Stats } from "node:fs";
import { realpath, stat } from "node:fs/promises";
import { join, posix, relative, sep } from "node:path";
import { errnoCode } from "@cawco/core/absent";
import { readWithin } from "@cawco/core/bounded";
import { detach } from "@cawco/core/detach";
import { makeJoin } from "@cawco/core/effect/join";
import {
  FILE_VIEWER_ASSETS,
  fileViewerFile,
  opensAsFile,
} from "@cawco/core/file-viewer";
import { GRAPH_ASSETS } from "@cawco/core/graph-canvas";
import {
  anyonesPort,
  loadOf,
  OPENED_PARAM,
  ROUND_PARAM,
  ROUND_PATH,
  vouchesNone,
  WRITE_KEY_GLOBAL,
  WRITE_KEY_SCRIPT_PATH,
  WRITE_TICKET_PARAM,
} from "@cawco/core/page-writes";
import type { PreviewDown } from "@cawco/core/preview/protocol";
import {
  type HubReach,
  PREVIEW_HELD_HEADER,
  PREVIEW_PING_HEADER,
  PREVIEW_REACH_PATH,
  type PreviewPingDown,
} from "@cawco/core/preview/reach";
import {
  DASHBOARD_COOKIE,
  FRAMED_PARAM,
  FRAMED_PATH,
  KEPT_PATH,
  LOAD_MARK_PARAM,
  OVERLAY_PATH,
  PREVIEW_CLEAR_PATH,
  PREVIEW_ENTER_PATH,
  PREVIEW_ERRORS_PATH,
  PREVIEW_PING_PATH,
} from "@cawco/core/preview/routes";
import {
  sourceKeyOf,
  sourceMachine,
  type Upstream,
} from "@cawco/core/preview/upstream";
import {
  BUILT_PARAM,
  canvasOf,
  designOf,
  LIVE_PARAM,
  CANVAS_PATH as STAGE_CANVAS_PATH,
  WIDTH_DOCUMENT_PARAM,
} from "@cawco/core/stage";
import {
  BUILT_PATH,
  builtFilesBase,
  drawingAsked,
} from "@cawco/core/stage-build";
import { UNSENT_PATH, UNSENT_SCRIPT_PATH } from "@cawco/core/unsent-words";
import { previewWords } from "@cawco/core/words/preview";
import { DOWN_WORDS } from "@cawco/core/words/preview-down";
import { readPage } from "@cawco/preview/encoding";
import {
  asksUpgrade,
  cachePreview,
  causeOf,
  compressed,
  decodedHeaders,
  downOf,
  downResponse,
  errorPageResponse,
  fileViewerOf,
  folderKey,
  IMMUTABLE,
  injectOverlay,
  isPreviewScript,
  keyedScriptPath,
  keyOverlay,
  loadsDocument,
  notUpYet,
  type PreviewSocket,
  type PreviewSocketEnd,
  pageHash,
  previewFailed,
  proxyHeaders,
  RELAY_HEADER,
  SCRIPT_KEY,
  scriptIntegrity,
  scriptResponse,
  socketRefusal,
  upgradePreview,
  versionAssets,
  versionedFile,
} from "@cawco/preview/proxy";
import type { Server } from "bun";
import { Effect } from "effect";
import { ElysiaStatus } from "elysia";
import { serveCanvas } from "../artifacts/canvas";
import { designFolderOf } from "../artifacts/design-folder";
import { folderFileAt, previewFolderOf } from "../artifacts/preview-folder";
import { ARTIFACT_PATH, STORE_PATH } from "../artifacts/sync";
import {
  redeemTicket,
  roundOf,
  roundTo,
  type WriteGrant,
  writeTicketOf,
} from "../artifacts/write-key";
import { reached as answered, dataOf, refusalText, succeeded } from "../client";
import { ARTIFACTS_ROOT, PREVIEW_PORTS_TEXT } from "../config";
import type { ArtifactDocumentRow } from "../db/artifact-documents";
import type { ArtifactRow } from "../db/artifacts";
import type { LivePass } from "../db/preview-passes";
import { isLoadOrigin, loadOrigin } from "../db/previews";
import { decisionHostFile, decisionHostKey } from "../decision-host";
import { DECISION_ASSETS } from "../decision-program";
import { folderPage, graphHostFile, graphPage } from "../graph-host";
import {
  keptKeyFor,
  keptOpened,
  lockedResponse,
  mintLoadMark,
  type PassCheck,
  passOf,
  spendLoadMark,
  strangersRequest,
} from "../preview-access";
import { type HostPattern, labelOf, originFor } from "../preview-hosts";
import {
  type FolderRow,
  isFolderRow,
  type MachineRow,
  ownPlace,
  servedByMachine,
} from "../preview-machine";
import { HOP, isEmbed } from "../preview-origin";
import {
  CANVAS_PATH,
  hubsOwn,
  PAGE_PATH,
  PAGE_SHAPE_PATH,
} from "../preview-paths";
import { reachOrigin } from "../preview-reach-origin";
import type { PreviewStop } from "../preview-stops";
import { folderPath } from "../project-folder";
import { builtBlob, graphHeld, heldBuild } from "../stage-builds-kept";
import { composePage, type EmbedAt } from "./document";
import { loadKeyed, wasKeyed } from "./keyed-loads";
import { type HubLink, hubOrigin } from "./link";
import type { Standing } from "./standing";
import type { PreviewStore } from "./store";
import {
  AGENT_VIEWER,
  BROWSER_HEADER,
  KEYLESS_HEADER,
  LOCK_HEADER,
  ORIGIN_PATH,
  REACHED_HEADER,
  type RevivedAnswer,
  STORE_SYNC_PATH,
  SYNC_PATH,
  TOKEN_HEADER,
  type UpstreamAnswer,
  VIEWER_HEADER,
  VIEWER_PARAM,
} from "./wire";
import { hasWorker, workerRegistered } from "./workers";

/** A socket a listener carries: a previewed app's, relayed to its machine, or a doc socket relayed to the hub. */
export type ListenerSocket = PreviewSocket;

/** Where a machine's preview is served now, or the hop that failed, why, and what stopped it (hub preview-service.ts `reach`). */
type Reached = UpstreamAnswer;

/** The status a preview's own down page answers with for each stop. */
const STOP_STATUS: Record<PreviewStop["kind"], number> = {
  away: 503,
  silent: 504,
  paused: 409,
  closed: 404,
  failed: 502,
};

/** The status a machine's listener answers a preview whose workspace is gone with (agent preview.ts `staged`). */
const GONE_STATUS = 410;

/** Whether `request` is a page's own load (`Sec-Fetch-Mode: navigate`): the person opening it, never a request of a page already open. */
const opens = (request: Request): boolean =>
  request.method === "GET" &&
  request.headers.get("sec-fetch-mode") === "navigate";

/**
 * How long a Preview's page of a design graph the hub holds no build of yet
 * waits for its first. Our call: past a build of the dashboard's states
 * files (8 s, 2026-12-08) and its files' pull, short of a wait nobody reads
 * as loading.
 */
const BUILT_WAIT_MS = 30_000;

/** How long the machine's listener has to answer the ping's relay. Our call: under the pane's own 10 s for the whole probe. */
const PING_RELAY_MS = 5000;

/** What serving needs of the server around it. */
export interface ServeEnv {
  /** Origin `key` may be framed by `origin` too: a page that shows it was reached there. */
  allow: (key: string, origin: string) => void;
  /** The origins that may frame what origin `key` serves beside the dashboards. */
  ancestorsOf: (key: string | undefined) => string[];
  /** The dashboards a browser that reached a preview at `at` reaches (preview-dashboards.ts). */
  dashboards: (at: URL) => string[];
  /** Host mode's pattern while its listener stands. */
  hostPattern: () => HostPattern | undefined;
  /** Work let go, named `what`, for as long as the server runs (main.ts). */
  letGo: (what: string, work: Effect.Effect<unknown, unknown>) => void;
  link: HubLink;
  /** The origins that may frame a preview: the dashboards (hub preview.ts `previewParents`). */
  parents: () => string[];
  /** Each list of them before this one, the last first: a page served as one stood names its scripts by it. */
  parentsBefore: () => readonly (readonly string[])[];
  /** Origin `key`'s port while it stands. */
  portOf: (key: string) => number | undefined;
  /** What stays open on a pass, until it ends (standing.ts). */
  standing: Standing;
  store: PreviewStore;
  /** A socket opened on origin `key`: a frame of it stands on a screen; the release, as it closes. */
  watch: (key: string) => () => void;
}

/**
 * Whether `request` is a browser's navigation to a document or a frame
 * (Fetch Metadata, which no script sets: `Sec-Fetch-*` are forbidden
 * request headers): the one load a page's write key is served to (core
 * page-writes.ts). A script's `fetch` of the page is `cors` or
 * `same-origin` mode, and gets none; a browser that sends no Fetch
 * Metadata gets none, and its page writes no pick.
 */
const navigated = (request: Request): boolean => {
  const dest = request.headers.get("sec-fetch-dest");
  return (
    request.headers.get("sec-fetch-mode") === "navigate" &&
    (dest === "document" || dest === "iframe")
  );
};

/**
 * Whether `request` is a load a page's write key may be ticketed to (core
 * page-writes.ts): one no other script of the page's origin holds the
 * window of before its overlay runs. A browser's navigation alone
 * ({@link navigated}: a script's `fetch`, an embed, an object get none),
 * never one the page's own origin started (`Sec-Fetch-Site: same-origin`: a
 * frame of itself, a popup, its own reload). A frame then, which no frame
 * of the page's origin may hold (`frame-ancestors`, {@link framedBy}); a
 * top-level load the person made (`none`: typed, a bookmark, the browser's
 * reload) or a dashboard did (its `Referer`), for a page's script can open
 * one through another site's redirect, its own name dropped on the way, and
 * reach it as its opener.
 */
const ticketedLoad = (request: Request, dashboards: string[]): boolean => {
  if (!navigated(request)) {
    return false;
  }
  const site = request.headers.get("sec-fetch-site");
  if (site === "same-origin") {
    return false;
  }
  if (request.headers.get("sec-fetch-dest") === "iframe" || site === "none") {
    return true;
  }
  const referer = request.headers.get("referer");
  try {
    return referer !== null && dashboards.includes(new URL(referer).origin);
  } catch {
    return false;
  }
};

/**
 * Whether `request` is a load a person's entry mark may ticket (core
 * `LOAD_MARK_PARAM`, preview-access.ts `spendLoadMark`): a browser's
 * navigation, never one the page's own origin started. The mark rides on
 * the one address the entry sent the browser to, minted by the dashboard's
 * page a tab goes round by, which keeps no opener's window, so no script
 * of the page's origin holds the window it loads in.
 */
const markedLoad = (request: Request): boolean =>
  navigated(request) && request.headers.get("sec-fetch-site") !== "same-origin";

/**
 * What the load `request` makes on origin `key` is granted of its page's
 * write key; null for one that is not the person's, and for a session's
 * pass. A paired browser's load is theirs by its mark alone, which a request
 * that showed the dashboard's page key had minted: its pass is sent to every
 * port of the host, and a program there writes whatever `Sec-Fetch-*` it
 * likes. On plain http, where a browser tells no load from another and keeps
 * no opener policy, only a mark that says the load stands alone, the
 * dashboard's frame or the app's web view, grants one (core page-writes.ts). Elsewhere the
 * app's load and a trusted hub's are theirs as the browser says it
 * ({@link ticketedLoad}), or as their entry marked it ({@link markedLoad}).
 */
const personsLoad = (
  request: Request,
  mark: string | null,
  pass: LivePass | null,
  key: string,
  dashboards: string[]
): WriteGrant | null => {
  if (!pass || pass.instanceId !== null) {
    return null;
  }
  const plain = vouchesNone(new URL(request.url).origin);
  // Spent whatever grants the load: the page's script reads the address it came by.
  const marked =
    mark !== null && (plain || markedLoad(request))
      ? spendLoadMark(mark, pass, key)
      : null;
  if (plain) {
    return marked?.alone ? marked : null;
  }
  if (pass.browser) {
    return marked;
  }
  return marked || ticketedLoad(request, dashboards) ? { page: null } : null;
};

/**
 * `received` with what CawCo put on its address taken off: the person's load
 * mark (core `LOAD_MARK_PARAM`, `underLoad`), null when it carries none;
 * whether a window that opened it holds it (core `OPENED_PARAM`); and whether
 * it is a frame's load of a page another page only shows (core
 * `FRAMED_PARAM`): in a tab of its own the same address is the page's.
 */
const withoutMarks = (
  received: Request
): {
  framed: boolean;
  mark: string | null;
  opened: boolean;
  request: Request;
} => {
  const url = new URL(received.url);
  const load = loadOf(url.pathname);
  const mark = load?.secret ?? url.searchParams.get(LOAD_MARK_PARAM);
  const opened = url.searchParams.has(OPENED_PARAM);
  const shown = url.searchParams.has(FRAMED_PARAM);
  if (mark === null && !(shown || opened)) {
    return { framed: false, mark, opened, request: received };
  }
  if (load) {
    url.pathname = load.place;
  }
  url.searchParams.delete(LOAD_MARK_PARAM);
  url.searchParams.delete(FRAMED_PARAM);
  url.searchParams.delete(OPENED_PARAM);
  return {
    opened,
    framed: shown && received.headers.get("sec-fetch-dest") !== "document",
    mark,
    request: new Request(url, received),
  };
};

/** `address` saying its page is only shown in the frame that loads it (core `FRAMED_PARAM`). */
const framedAddress = (address: string): string => {
  const url = new URL(address);
  url.searchParams.set(FRAMED_PARAM, "1");
  return url.href;
};

/** `answer` to a framed page's load at `url`, its redirect within the page's own origin saying so of the page it leads to. */
const redirectedFramed = (answer: Response, url: URL): Response => {
  const to = answer.headers.get("location");
  const next = to === null ? null : URL.parse(to, url);
  if (next?.origin !== url.origin) {
    return answer;
  }
  const { pathname, search, hash } = new URL(framedAddress(next.href));
  const headers = new Headers(answer.headers);
  headers.set("location", `${pathname}${search}${hash}`);
  return new Response(answer.body, { status: answer.status, headers });
};

/**
 * Whether `request` fetches a service worker's script (`Service-Worker:
 * script`, which the browser alone sends): a page's own script registering
 * one could read every document of its origin as it is served, write key
 * and all, so no file of a page or a folder is served as one.
 */
const askedAsServiceWorker = (request: Request): boolean =>
  request.headers.get("service-worker") === "script";
const noServiceWorker = (): Response =>
  new Response("A page's files register no service worker.", { status: 403 });

/**
 * Whether `request` may be ticketed on origin `key` for a page that runs
 * code that isn't CawCo's (store.ts `runsCode`, a folder preview): a
 * top-level load, or
 * a frame on an origin of that load's own (db/previews.ts `loadOrigin`,
 * which the dashboard frames each one on), never on an origin another
 * frame of the same page could stand on in the same window, nor once its
 * page was handed its key there (keyed-loads.ts). On plain http, where a
 * browser says neither, what it was granted by says it ({@link topLevel}).
 */
const ownLoad = (
  request: Request,
  key: string,
  granted: WriteGrant | null
): boolean =>
  topLevel(request, granted) || (isLoadOrigin(key) && !wasKeyed(key));

/** Whether a load `granted` its page's write key is a window's own page: as its browser says it, or, on plain http, as an entry's mark names no artifact, where the dashboard's for a frame does (preview-access.ts `mintLoadMark`). */
const topLevel = (request: Request, granted: WriteGrant | null): boolean =>
  request.headers.get("sec-fetch-dest") === "document" ||
  (vouchesNone(new URL(request.url).origin) &&
    granted !== null &&
    granted.artifact === undefined);

/** What a load of a folder preview, `granted` its page's write key, keeps of it: all where the load is its page's own ({@link ownLoad}). */
const ticketsFolder = (
  request: Request,
  key: string,
  granted: WriteGrant | null
): WriteGrant | null => (ownLoad(request, key, granted) ? granted : null);

/** How a document is loaded. */
interface LoadedAs {
  /** Only shown in another page's frame (core `FRAMED_PARAM`): it is served a framed preview's script, and never a ticket. */
  framed: boolean;
  /** The pass it was asked with. */
  pass: LivePass | null;
  /** What the person's load of it is granted of its write key ({@link personsLoad}); null for any other load. */
  ticketed: WriteGrant | null;
  /** On http, where the scripts of a ticketed load stand at paths no cache holds (core `underLoad`). */
  unseen: boolean;
}

/** How a request goes on to its machine: `direct`, it came to an origin's own port, which no CDN stands before; and the pass it was asked with. */
type RelayedAs = Pick<LoadedAs, "pass"> & { direct: boolean };

/** A file's headers, `type` its content type: kept for good at its folder's key (`versioned`), never kept at any other address. */
const fileHeaders = (
  versioned: string | null,
  type: string
): Record<string, string> => ({
  "cache-control": versioned === null ? "no-store" : IMMUTABLE,
  "content-type": type,
});

/** The script a page's tag loads: the overlay, or, where it is only shown, a framed preview's. */
const scriptOf = (framed: boolean): typeof FRAMED_PATH | typeof OVERLAY_PATH =>
  framed ? FRAMED_PATH : OVERLAY_PATH;

/**
 * Who a browser hands an answer from behind the lock to, on every address:
 * this origin's own pages (Fetch, "cross-origin resource policy check"). A
 * page a dashboard or another page frames is a navigation, which it leaves alone.
 */
const OWN_PAGES_READ = ["cross-origin-resource-policy", "same-origin"] as const;

/** A socket's close as its pass ends: a refusal closes with 4000 and its HTTP status (browser-routes.ts `refusalCode`), and the lock's is a 401. */
const PASS_ENDED = 4401;

/** The mark a ticketed document's answer carries to {@link framedBy}, which takes it off: framed by the dashboards alone. */
const TICKETED_HEADER = "x-cawco-ticketed";

/**
 * What a machine's app opened as a popup is: a window of no opener's on
 * another origin, as {@link OPENER_POLICY}'s, which keeps the popups it
 * opens itself (a sign-in's).
 */
const APP_OPENER_POLICY: [string, string] = [
  "cross-origin-opener-policy",
  "same-origin-allow-popups",
];

/** `answer`, a document that carries a ticket for its page's write key: never kept, marked for {@link framedBy}, its opener policy `policy`. */
const asTicketed = (answer: Response, policy: [string, string]): Response => {
  const headers = new Headers(answer.headers);
  headers.set("cache-control", "no-store");
  headers.set(TICKETED_HEADER, "1");
  headers.set(...policy);
  return new Response(answer.body, { status: answer.status, headers });
};

/**
 * What a page's document opened as a popup is: a window of no opener's on
 * another origin (`Cross-Origin-Opener-Policy: same-origin`, "isolates the
 * browsing context exclusively to same-origin documents", MDN), so a page
 * of the same site that opens it never reaches the frames it holds. A load
 * the page's own origin opens gets no ticket ({@link ticketedLoad}).
 */
const OPENER_POLICY: [string, string] = [
  "cross-origin-opener-policy",
  "same-origin",
];

/**
 * A page's document's headers: `no-cache` with its ETag, or kept for good
 * at a folder's key; and a document that carries a ticket for the page's
 * write key never kept, so no cache hands it to a script's own fetch of it
 * (core page-writes.ts), and marked for {@link framedBy}. Either way no
 * opener of another origin keeps it ({@link OPENER_POLICY}).
 */
const documentHeaders = (
  ticketed: boolean,
  versioned: boolean,
  type: string,
  etag: string
): Record<string, string> =>
  ticketed
    ? {
        "cache-control": "no-store",
        "content-type": type,
        [TICKETED_HEADER]: "1",
        [OPENER_POLICY[0]]: OPENER_POLICY[1],
      }
    : {
        "cache-control": versioned ? IMMUTABLE : "no-cache",
        "content-type": type,
        etag,
        [OPENER_POLICY[0]]: OPENER_POLICY[1],
      };

/**
 * What every answer on a preview origin carries: who may frame it, and its
 * ask for a process of its own (`Origin-Agent-Cluster: ?1`, sent on every
 * answer, as the header must be: web.dev/articles/origin-agent-cluster).
 */
const previewHeaders = (
  env: ServeEnv,
  ancestors: string[] = [],
  ticketed = false
): [string, string][] => [
  // `'self'` too: every ancestor is checked, and a page's own frames (an
  // app's inner frame) have the preview's origin among theirs. A document
  // ticketed for the page's write key never: no frame of its own origin may
  // hold it, so no script of that origin reaches its window before its
  // overlay runs (core page-writes.ts).
  [
    "content-security-policy",
    `frame-ancestors ${ticketed ? "" : "'self' "}${[...env.parents(), ...ancestors].join(" ")}`.trim(),
  ],
  ["origin-agent-cluster", "?1"],
];

/** `answer` with {@link previewHeaders}; a response whose headers a hop holds fixed goes on as a copy. */
const framedBy = (
  env: ServeEnv,
  answer: Response,
  ancestors: string[] = []
): Response => {
  const ticketed = answer.headers.get(TICKETED_HEADER) !== null;
  const headers = previewHeaders(env, ancestors, ticketed);
  try {
    answer.headers.delete(TICKETED_HEADER);
    for (const [name, value] of headers) {
      answer.headers.set(name, value);
    }
    return answer;
  } catch {
    const copy = new Response(answer.body, answer);
    copy.headers.delete(TICKETED_HEADER);
    for (const [name, value] of headers) {
      copy.headers.set(name, value);
    }
    return copy;
  }
};

/**
 * `answer`, when it is a page whose overlay tag isn't keyed yet (a machine's
 * page, a canvas's host page), with its tag at its script's key (`framed`:
 * a framed preview's), and naming the artifact a machine's page is
 * (`named`), which its machine cannot: a page opened alone joins its doc by it (preview overlay/page.ts).
 * A page's document this server composed carries both already, and its ETag.
 */
const withKeyedOverlay = (
  env: ServeEnv,
  answer: Response,
  as: Parameters<typeof keyOverlay>[2]
): Promise<Response> | Response =>
  answer.body &&
  (as.named !== undefined || !answer.headers.has("etag")) &&
  answer.headers.get("content-type")?.startsWith("text/html")
    ? keyOverlay(answer, env.parents(), as)
    : answer;

/** What every answer to the dashboard's probe carries: readable to any page, never kept, marked CawCo's own. */
const PING_HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-expose-headers": `${PREVIEW_PING_HEADER}, ${PREVIEW_HELD_HEADER}`,
  "cache-control": "no-store",
  [PREVIEW_PING_HEADER]: "1",
} as const;

/** The dashboard's probe, answered to any page with no credentials. */
const ping = (held?: string | null): Response =>
  new Response("ok", {
    headers: {
      ...PING_HEADERS,
      "content-type": "text/plain",
      ...(held ? { [PREVIEW_HELD_HEADER]: held } : {}),
    },
  });

/** The probe's answer when what serves the page doesn't answer: why, in CawCo's words (core `PreviewPingDown`), as a 200. */
const pingDown = (why: string, down?: PreviewDown): Response =>
  Response.json({ why, ...(down ? { down } : {}) } satisfies PreviewPingDown, {
    headers: PING_HEADERS,
  });

const TRAILING_STOP = /\.$/u;

/** A thrown fetch's short name: its code (`ECONNRESET`), else its kind. */
const codeOf = (error: unknown): string => {
  const code = errnoCode(error);
  if (code !== undefined) {
    return code;
  }
  return error instanceof Error ? error.name : String(error);
};

/** An upstream's host as a URL names it: an IPv6 address bracketed. */
const hostOf = (at: Upstream): string =>
  at.address.includes(":") ? `[${at.address}]` : at.address;

/**
 * Each machine origin's upstream as the hub last said it, kept while what
 * its row names is what it was started for (core `Upstream.for`): a
 * machine's preview asks the hub once, then goes straight to its listener.
 */
export const createUpstreams = (env: Pick<ServeEnv, "link">) => {
  const held = new Map<string, Upstream>();
  /** One ask of the hub per origin in flight, every request of it sharing it. */
  const asking = makeJoin<string, Reached>();
  return {
    /** Where machine origin `key`'s row `row` is served now, as kept; undefined while it isn't. */
    held: (key: string, row: MachineRow): Upstream | undefined => {
      const at = held.get(key);
      return at?.for === sourceFor(row) ? at : undefined;
    },
    /** Where it is served now: kept, else the hub's answer, its listener started when none serves it. */
    reach: (key: string, row: MachineRow): Promise<Reached> => {
      const at = held.get(key);
      if (at?.for === sourceFor(row)) {
        return Promise.resolve({ ok: true, upstream: at });
      }
      return asking.runPromise(key, () =>
        env.link.hub["__cawco-preview"]
          .upstream({ key })
          .get()
          .then((sent): Reached => {
            const answer = answered(sent);
            if (!succeeded(answer)) {
              return {
                ok: false,
                down: "machine",
                error: `the hub answered ${answer.status}`,
                stop: { kind: "failed" },
              };
            }
            const said = dataOf(answer);
            if (said.ok) {
              held.set(key, said.upstream);
            }
            return said;
          })
          .catch((error: unknown): Reached => ({
            ok: false,
            down: "hub",
            error: `the hub didn't answer: ${causeOf(error)}`,
            stop: { kind: "failed" },
          }))
      );
    },
    /** Machine `machineId` serves the listeners `upstreams` and no other: one kept for it that isn't among them is forgotten, so its next request asks where it is now. */
    serving: (machineId: string, upstreams: readonly Upstream[]): void => {
      for (const [key, at] of held) {
        if (
          sourceMachine(at.for) === machineId &&
          !upstreams.some(
            (one) =>
              one.token === at.token &&
              one.address === at.address &&
              one.port === at.port
          )
        ) {
          held.delete(key);
        }
      }
    },
    /** The listener at `at` didn't answer: forgotten here and at the hub, so the next request asks where it is now. */
    unreachable: (key: string, at: Upstream): void => {
      if (held.get(key)?.token === at.token) {
        held.delete(key);
      }
      env.link.say({ type: "unreachable", key, upstream: at });
    },
  };
};

export type Upstreams = ReturnType<typeof createUpstreams>;

/** The source key a machine row names now (core `sourceKeyOf`): what an upstream was started for. */
const sourceFor = (row: MachineRow) =>
  sourceKeyOf({ machineId: row.machineId, source: row.source });

/** `cookie` without the dashboard's own (core `DASHBOARD_COOKIE`). */
const appCookies = (header: string | null): string | null => {
  if (!header) {
    return null;
  }
  const kept = header
    .split(";")
    .map((pair) => pair.trim())
    .filter((pair) => pair && !DASHBOARD_COOKIE.test(pair.split("=")[0] ?? ""));
  return kept.length > 0 ? kept.join("; ") : null;
};

/** What goes on to the machine: hop-by-hop headers off, and none of the dashboard's cookies (hub preview.ts, as it was). */
const upstreamHeaders = (request: Request, direct: boolean): Headers => {
  const headers = proxyHeaders(request.headers);
  if (!direct) {
    headers.delete("if-none-match");
    headers.delete("if-modified-since");
  }
  const cookies = appCookies(headers.get("cookie"));
  if (cookies) {
    headers.set("cookie", cookies);
  } else {
    headers.delete("cookie");
  }
  return headers;
};

/** The policy `no-referrer` where a `Referrer-Policy` names it, alone or in a list, and not the start of `no-referrer-when-downgrade`. */
const NO_REFERRER = /\bno-referrer\b(?!-)/giu;

/**
 * What comes back to the browser: no cookie under one of the dashboard's
 * names, and only the caching safe where it was asked (core `previewCache`).
 * An app's `no-referrer` goes on as `same-origin`: no other origin hears more
 * of it, and its own forms name the page they are sent from, which the lock
 * reads (preview-access.ts `strangersRequest`; Fetch, "append a request
 * `Origin` header": under `no-referrer` a form names none, under
 * `same-origin` one to its own origin does).
 */
const downstreamHeaders = (response: Response, direct: boolean): Headers => {
  const headers = decodedHeaders(response.headers);
  cachePreview(headers, response.status, direct);
  const policy = headers.get("referrer-policy");
  if (policy !== null) {
    headers.set("referrer-policy", policy.replace(NO_REFERRER, "same-origin"));
  }
  const set = headers.getSetCookie();
  if (set.length > 0) {
    headers.delete("set-cookie");
    for (const cookie of set) {
      if (!DASHBOARD_COOKIE.test(cookie.split("=")[0]?.trim() ?? "")) {
        headers.append("set-cookie", cookie);
      }
    }
  }
  return headers;
};

/**
 * Whose pass opened a relayed request's page, said to the hub here alone,
 * whatever the page sent: a session's is an agent's, which picks nothing
 * (hub person-acts.ts); a paired browser's names its device, whose pages'
 * keys its write keys stand on.
 */
const sayViewer = (
  headers: Headers,
  url: URL,
  pass: LivePass | null,
  store: Pick<PreviewStore, "beforeKeys">
): void => {
  headers.delete(VIEWER_HEADER);
  headers.delete(BROWSER_HEADER);
  headers.delete(KEYLESS_HEADER);
  url.searchParams.delete(VIEWER_PARAM);
  if (pass?.browser && pass.deviceId) {
    headers.set(BROWSER_HEADER, pass.deviceId);
    if (store.beforeKeys(pass)) {
      headers.set(KEYLESS_HEADER, "1");
    }
  }
  if (pass?.instanceId) {
    headers.set(VIEWER_HEADER, AGENT_VIEWER);
    url.searchParams.set(VIEWER_PARAM, AGENT_VIEWER);
  }
};

export function createServe(env: ServeEnv, upstreams: Upstreams) {
  /** A socket on origin `key`, opened on `pass`: a viewer of it, closed as that pass ends. */
  const viewerOn =
    (key: string, pass: LivePass | null) =>
    (socket: PreviewSocketEnd): (() => void) => {
      const left = env.watch(key);
      const close = () => socket.close(PASS_ENDED, previewWords.passEnded);
      if (!pass) {
        close();
        return left;
      }
      const release = env.standing.on(pass, close);
      return () => {
        release();
        left();
      };
    };

  /** `answer` as it came, but a stream of events, which ends as `pass` does. */
  const whilePassed = (answer: Response, pass: LivePass | null): Response => {
    if (!(
      pass &&
      answer.body &&
      answer.headers.get("content-type")?.startsWith("text/event-stream")
    )) {
      return answer;
    }
    const events = answer.body.getReader();
    const release = env.standing.on(pass, () => {
      detach(events.cancel(), "a preview's events ended with their pass");
    });
    return new Response(
      new ReadableStream<Uint8Array>({
        pull: async (to) => {
          const { done, value } = await events.read();
          if (done) {
            release();
            to.close();
          } else {
            to.enqueue(value);
          }
        },
        cancel: (why) => {
          release();
          return events.cancel(why);
        },
      }),
      answer
    );
  };

  /** The hub's origin on loopback, for a relayed request. */
  const hubAt = (path: string): string => `${hubOrigin()}${path}`;

  /**
   * Each machine origin whose workspace the hub is cutting again for an
   * open ({@link revive}), since when, and the hub's answer on its way: one
   * ask per origin at a time, every open of it waiting on that one, and the
   * origin's ping saying its page is held meanwhile (core
   * `PREVIEW_HELD_HEADER`), so a decision page's Preview waits on it as on
   * a server still compiling.
   */
  const reviving = makeJoin<string, RevivedAnswer>();
  /** Since when a page of each origin is held for the hub to make ready what it is served from: its workspace cut again, its design's first build. */
  const heldSince = new Map<string, number>();
  /** `work`, which a page of origin `key` is held for ({@link heldSince}). */
  const holding = async <T>(
    key: string,
    work: () => Promise<T>
  ): Promise<T> => {
    const since = heldSince.get(key) ?? Date.now();
    heldSince.set(key, since);
    try {
      return await work();
    } finally {
      heldSince.delete(key);
    }
  };
  /** The workspace machine origin `key` is served from, which its machine said is gone, cut again by the hub (wire.ts `REVIVE_PATH`), or why it can't be. */
  const revive = (key: string): Promise<RevivedAnswer> =>
    reviving.runPromise(key, () =>
      holding(key, () =>
        env.link.hub["__cawco-preview"]
          .revive({ key })
          .post()
          .then((sent): RevivedAnswer => {
            const said = answered(sent);
            return succeeded(said)
              ? dataOf(said)
              : { ok: false, down: "gone", why: null };
          })
          .catch((error: unknown): RevivedAnswer => ({
            ok: false,
            down: "machine",
            why: `the hub didn't answer: ${causeOf(error)}`,
          }))
      )
    );

  /**
   * A hub-owned path on origin `key` relayed to the hub as the browser sent
   * it, its address as the browser reached it and the lock it met named in
   * headers (wire.ts `ORIGIN_PATH`); an upgrade to the doc socket on the
   * hub's own route (`SYNC_PATH`).
   */
  const toHub = async (
    request: Request,
    server: Server<ListenerSocket>,
    key: string | undefined,
    lock: PassCheck
  ): Promise<Response | undefined> => {
    const url = new URL(request.url);
    const headers = proxyHeaders(request.headers);
    headers.set(TOKEN_HEADER, env.link.token);
    // An upgrade says the hop it came by: a name of host mode's is https (tailnet-https.ts `asNamed`).
    headers.set(
      REACHED_HEADER,
      lock.domain === null ? url.href : url.href.replace(PLAIN_SCHEME, "https:")
    );
    headers.set(LOCK_HEADER, lock.domain ?? "port");
    const pass = passOf(request, lock, key);
    sayViewer(headers, url, pass, env.store);
    if (asksUpgrade(request)) {
      const synced = url.pathname.match(ARTIFACT_PATH);
      const stored = url.pathname.match(STORE_PATH)?.[1];
      if (!key || (stored === undefined && (!synced?.[1] || synced[2]))) {
        return new Response("Not found", { status: 404 });
      }
      const route =
        stored === undefined
          ? `${SYNC_PATH}${encodeURIComponent(key)}/${synced?.[1]}`
          : `${STORE_SYNC_PATH}${encodeURIComponent(key)}/${stored}`;
      const target = `ws${hubAt(`${route}${url.search}`).slice(4)}`;
      const refused = await upgradePreview(request, server, target, headers, {
        hop: "hub link",
        instanceId: key,
        viewer: viewerOn(key, pass),
      });
      return refused && socketRefusal(refused);
    }
    try {
      const answer = await fetch(
        hubAt(
          `${ORIGIN_PATH}${encodeURIComponent(key ?? "-")}${url.pathname}${url.search}`
        ),
        {
          method: request.method,
          headers,
          body: request.body,
          redirect: "manual",
        }
      );
      return new Response(answer.body, {
        status: answer.status,
        headers: decodedHeaders(answer.headers),
      });
    } catch (error) {
      previewFailed(
        HOP,
        key ?? null,
        `the hub didn't answer the preview server: ${causeOf(error)}`
      );
      // The cover's parentheses take a clause: the error's code, not its sentences.
      return downResponse("hub", 502, codeOf(error));
    }
  };

  /** Origin `key`'s port, opened by the hub when it has none; or the hub's words for why none opens. */
  const portFor = async (key: string): Promise<number | string> => {
    const held = env.portOf(key);
    if (held !== undefined) {
      return held;
    }
    try {
      const answer = answered(
        await env.link.hub["__cawco-preview"].open({ key }).post()
      );
      return succeeded(answer)
        ? dataOf(answer).port
        : refusalText({ status: answer.status, value: answer.error?.value });
    } catch (error) {
      return `the hub didn't answer: ${causeOf(error)}`;
    }
  };

  /** Origin `key`'s origin where a browser that reached `at` reaches it: host mode's name, else its port on that host. */
  const originAt = (key: string, port: number, at: URL): string | null => {
    const pattern = env.hostPattern();
    if (at.port !== String(port) && pattern) {
      return originFor(pattern, pattern.key === "port" ? port : labelOf(key));
    }
    return null;
  };

  /**
   * Artifact `id`'s document row: as last built while it stands (each doc it
   * was read from at the seq it read), else built by the hub now, so an
   * open after the person's edits serves the doc as it stands. Undefined
   * for one the hub builds none of; `away` for one never built, with no hub
   * answering to build it.
   */
  const documentRow = async (
    id: string
  ): Promise<ArtifactDocumentRow | "away" | undefined> => {
    const kept = env.store.document(id);
    if (kept && env.store.stands(kept)) {
      return kept;
    }
    try {
      const answer = answered(
        await env.link.hub["__cawco-preview"].document({ id }).post()
      );
      return answer.error === null ? env.store.document(id) : undefined;
    } catch (error) {
      previewFailed(
        HOP,
        null,
        `the hub didn't build ${id}'s document: ${causeOf(error)}`
      );
      // The last one built, which its overlay's socket brings up to date once the hub answers.
      return kept ?? "away";
    }
  };

  /** Each embed of a decision page's media with its port now, opened by the hub for one that has none. */
  const embedPorts = async (
    row: ArtifactDocumentRow
  ): Promise<Map<string, number | string>> => {
    const ports = new Map<string, number | string>();
    if (row.media === null) {
      return ports;
    }
    const keys = new Set<string>();
    for (const match of row.media.matchAll(EMBED_KEY)) {
      if (match[1]) {
        keys.add(match[1]);
      }
    }
    await Promise.all(
      [...keys].map(async (key) => {
        ports.set(key, await portFor(key));
      })
    );
    return ports;
  };

  /**
   * The file `asked` names in page artifact `artifactId`'s folder,
   * `artifacts/<id>/…` under the hub's data dir, its real path inside it; a
   * path that leaves the folder, by `..` or by a link, is refused.
   */
  const pageFileAt = async (
    artifactId: string,
    asked: string
  ): Promise<
    | Response
    | {
        file: string;
        inside: string;
        root: string;
        stats: Stats;
      }
  > => {
    let file: string;
    let root: string;
    try {
      root = await realpath(join(ARTIFACTS_ROOT, artifactId));
      const rel = folderPath(
        decodeURIComponent(asked === "/" ? "/index.html" : asked).slice(1)
      );
      if (rel instanceof ElysiaStatus) {
        return new Response(rel.response.detail, { status: rel.status });
      }
      file = await realpath(join(root, rel));
    } catch {
      return new Response("Not found", { status: 404 });
    }
    const inside = relative(root, file);
    if (inside === ".." || inside.startsWith(`..${sep}`)) {
      return new Response("Forbidden", { status: 403 });
    }
    const stats = await stat(file);
    return stats.isFile()
      ? { file, root, inside, stats }
      : new Response("Not found", { status: 404 });
  };

  /**
   * Origin `key`, at `port`, where a page of origin `owner` was reached
   * (`reachedAt`): on the page's own port, the same host at the other's port;
   * on a host-mode name, the other's name.
   */
  const originBeside = (
    owner: string,
    reachedAt: URL,
    key: string,
    port: number
  ): string => {
    const named =
      reachedAt.port === String(env.portOf(owner))
        ? null
        : originAt(key, port, reachedAt);
    return named ?? `${reachedAt.protocol}//${reachedAt.hostname}:${port}`;
  };

  /**
   * Each embed's address where a page of origin `owner` was reached
   * (`reachedAt`), its port among `ports` ({@link originBeside}). The
   * origin the page was reached at may frame each of them.
   */
  const embedsAt = (
    owner: string,
    reachedAt: URL,
    ports: Map<string, number | string>,
    pass: LivePass | null
  ): EmbedAt => {
    const ownPort = env.portOf(owner);
    const onOwnPort = reachedAt.port === String(ownPort);
    let framer: string | null = null;
    if (onOwnPort) {
      framer = reachedAt.origin;
    } else if (ownPort !== undefined) {
      framer = originAt(owner, ownPort, reachedAt);
    }
    return (key, path, id) => {
      const port = ports.get(key);
      if (typeof port !== "number") {
        return { unopened: port ?? "No preview port opened for it." };
      }
      if (framer) {
        env.allow(key, framer);
      }
      const at = originBeside(owner, reachedAt, key, port);
      const files = keptKeyFor(pass, id);
      return {
        embed: framedAddress(`${at}${path}`),
        files: files === null ? undefined : `${at}${KEPT_PATH}${files}/`,
      };
    };
  };

  /**
   * Where page `artifactId`, reached on origin `owner` at `reachedAt`, loads
   * CawCo's own files from: at their key now, so each is kept for good, and,
   * for a page on an origin of its load's own (db/previews.ts `loadOrigin`),
   * where the browser has kept nothing yet, on the origin its project's or
   * its session's pages share. A script of CawCo's names the hub's own
   * addresses, so it is behind the pass (core `KEPT_PATH`), and a session's
   * browser loads it from the page's own origin. `ticketed`: the page's
   * document carries a ticket (preview-access.ts `keptKeyFor`).
   */
  const keptAt = async (
    artifactId: string,
    owner: string,
    reachedAt: URL,
    pass: LivePass | null,
    ticketed: boolean
  ): Promise<{ host: string; script: (path: string) => string }> => {
    const hostKey = await decisionHostKey();
    const host = `${DECISION_ASSETS}${hostKey}/`;
    const row = isLoadOrigin(owner) && env.store.artifact(artifactId);
    const shared = row && env.store.sharedOrigin(row);
    const port = shared ? await portFor(shared) : undefined;
    if (!(shared && typeof port === "number")) {
      return { host, script: (path) => path };
    }
    const at = originBeside(owner, reachedAt, shared, port);
    const key = keptKeyFor(pass, null, ticketed);
    if (key === null) {
      return { host: `${at}${host}`, script: (path) => path };
    }
    const kept = `${at}${KEPT_PATH}${key}/`;
    return {
      host: `${kept}${HOST_FILES}${hostKey}/`,
      script: (path) => `${kept}${path.slice(path.lastIndexOf("/") + 1)}`,
    };
  };

  /**
   * What `request` asks of origin `key` that any page may load, with no
   * cookie: CawCo's own files (decision-host.ts), and a file at a kept
   * file's key (core `KEPT_PATH`): one of those, a script of CawCo's, or a
   * file of the build the key names, which this origin serves. No other route may be
   * read by a page on another origin. Null for any other path.
   */
  const forAnyPage = async (
    request: Request,
    url: URL,
    key: string,
    lock: PassCheck
  ): Promise<Response | null> => {
    const { pathname } = url;
    const own = pathname.startsWith(DECISION_ASSETS);
    if (!(own || pathname.startsWith(KEPT_PATH))) {
      return null;
    }
    if (askedAsServiceWorker(request)) {
      return noServiceWorker();
    }
    if (own) {
      return (
        (await decisionHostFile(pathname.slice(DECISION_ASSETS.length))) ??
        new Response("Not found", { status: 404 })
      );
    }
    const rest = pathname.slice(KEPT_PATH.length);
    const cut = rest.indexOf("/");
    const file = rest.slice(cut + 1);
    const names = keptOpened(rest.slice(0, cut), lock);
    if (!names) {
      return lockedResponse();
    }
    let found: Response | null = null;
    if (names.artifact !== null) {
      found = env.store.servedOn(names.artifact, key)
        ? await builtFile(names.artifact, file)
        : null;
    } else if (file.startsWith(HOST_FILES)) {
      found = await decisionHostFile(file.slice(HOST_FILES.length));
    } else if (`/__cawco/${file}` === OVERLAY_PATH) {
      found = await scriptAt(request, url, OVERLAY_PATH);
    }
    found?.headers.set("access-control-allow-origin", "*");
    return found ?? new Response("Not found", { status: 404 });
  };

  /** A load's own origin let go of what the browser kept for it (core `PREVIEW_CLEAR_PATH`), a browser with no pass yet having as much to let go of; null at any other path or origin. */
  const letGoOf = (pathname: string, key: string): Response | null =>
    isLoadOrigin(key) && pathname === PREVIEW_CLEAR_PATH
      ? lettingGo(
          new Response(null, {
            status: 204,
            headers: { "cache-control": "no-store" },
          })
        )
      : null;

  /** What origin `key` answers before its lock: {@link letGoOf}, {@link forAnyPage}. */
  const beforeLock = async (
    request: Request,
    key: string,
    lock: PassCheck
  ): Promise<Response | null> => {
    const url = new URL(request.url);
    return (
      letGoOf(url.pathname, key) ?? (await forAnyPage(request, url, key, lock))
    );
  };

  /** Where the document of page `artifactId` loads CawCo's own files from, and its overlay's hash where the tag must hold it (document.ts `composePage`). `keyed`: the document carries a ticket. */
  const ownFiles = async (
    artifactId: string,
    owner: string,
    reachedAt: URL,
    { framed, pass }: Pick<LoadedAs, "framed" | "pass">,
    keyed: boolean
  ) => {
    // One list for the script's address and its hash, whatever is heard between.
    const parents = env.parents();
    const [kept, script, integrity] = await Promise.all([
      keptAt(artifactId, owner, reachedAt, pass, keyed),
      keyedScriptPath(scriptOf(framed), parents),
      keyed ? scriptIntegrity(OVERLAY_PATH, parents) : null,
    ]);
    return {
      hostAt: kept.host,
      integrity,
      overlayAt: framed ? script : kept.script(script),
    };
  };

  /**
   * A file of page artifact `artifactId`, `artifacts/<id>/…` under the
   * hub's data dir: its document composed from its row (document.ts), any
   * other file as it is. A path that leaves the page's folder, by `..` or by
   * a link, is refused. The document is `no-cache` with an ETag naming all
   * it is made of, so a repeat open is a 304 from its row alone.
   */
  async function servePage(
    request: Request,
    artifactId: string,
    pathname: string,
    owner: string,
    reachedAt: URL,
    { framed, pass, ticketed, unseen }: LoadedAs,
    mount = "/"
  ): Promise<Response> {
    const versioned = versionedFile(pathname);
    const found = await pageFileAt(artifactId, versioned ?? pathname);
    if (found instanceof Response) {
      return found;
    }
    const { file, inside, stats } = found;
    const body = Bun.file(file);
    if (!body.type.startsWith("text/html")) {
      return new Response(body, { headers: fileHeaders(versioned, body.type) });
    }
    const row = await documentRow(artifactId);
    if (row === "away") {
      return hubAway(request);
    }
    if (!row) {
      return new Response("This page's document isn't built yet.", {
        status: 503,
        headers: { "retry-after": "1" },
      });
    }
    const writeTicket =
      !env.store.runsCode(artifactId) || ownLoad(request, owner, ticketed)
        ? writeTicketOf(artifactId, ticketed)
        : undefined;
    const keyed = writeTicket !== undefined;
    const shown = shownAt(artifactId, framed);
    const [ports, { hostAt, integrity, overlayAt }] = await Promise.all([
      embedPorts(row),
      ownFiles(artifactId, owner, reachedAt, { framed, pass }, keyed),
    ]);
    const etag = documentEtag([
      row.etag,
      shown,
      inside,
      stats.mtimeMs,
      stats.size,
      mount,
      pathname,
      reachedAt.origin,
      overlayAt,
      hostAt,
      [...ports],
      env.portOf(owner) ?? null,
      env.hostPattern()?.domain ?? null,
    ]);
    const headers = documentHeaders(keyed, versioned !== null, body.type, etag);
    if (!keyed && sameEtag(request.headers.get("if-none-match"), etag)) {
      return new Response(null, { status: 304, headers });
    }
    const embedAt = embedsAt(owner, reachedAt, ports, pass);
    const composed = composePage(artifactId, await body.text(), row, {
      embedAt,
      framed: shown,
      hostAt,
      integrity,
      mount,
      overlayAt,
      pathname,
      unseen,
      versioned: versioned !== null,
      writeTicket: writeTicket ?? null,
    });
    return new Response(composed.body, {
      headers: composed.links ? { ...headers, link: composed.links } : headers,
    });
  }

  /** Artifact `id`'s revision now, which a page only shown says its faults are of (core page-faults.ts). */
  const revisionOf = (id: string): number =>
    env.store.artifact(id)?.revision ?? 0;

  /** What a page only shown says the revision of, its overlay's tag: none for any other, whose overlay reads it off the page's doc. */
  const shownAt = (id: string, framed: boolean): { revision: number } | null =>
    framed ? { revision: revisionOf(id) } : null;

  /** The overlay tag's words on folder preview `row`: which artifact it is, and the revision its page's faults are of. */
  const folderData = (row: FolderRow): Record<string, string> => ({
    artifact: row.id,
    kind: "preview",
    revision: String(row.revision),
  });
  /** Those on CawCo's viewer of one of its files: none in a panel, whose hello names the artifact. */
  const viewerData = (row: FolderRow, framed: boolean) =>
    framed ? folderData(row) : {};

  /**
   * Folder preview `row`'s file at `url`, from the files the hub keeps for
   * it (`artifacts/<id>/folder/`, artifacts/preview-folder.ts), as they are:
   * a path that ends at a folder answered with its index.html, a file at
   * the folder's key (core `versionAssets`) kept for good and any other
   * address never kept, a page with its overlay, its tag naming the
   * artifact, and its own files written to the folder's key, a frame's load
   * of a file that is no page answered with CawCo's viewer of it (core
   * file-viewer.ts), and a document's load
   * of a file the folder lacks with CawCo's own error page. A path that
   * leaves the folder, by `..` or by a link, is refused. A row with no
   * files here is one a hub from before it kept them made: its machine is
   * still to hand them over (artifacts/folder-move.ts), or its copy there
   * was gone, and it can't be shown again.
   */
  async function serveFolder(
    request: Request,
    row: FolderRow,
    url: URL,
    { framed, ticketed, unseen }: LoadedAs
  ): Promise<Response> {
    const root = await folderRootOf(row);
    if (root instanceof Response) {
      return root;
    }
    const versioned = versionedFile(url.pathname);
    const found = await folderFileOf(request, root, versioned ?? url.pathname);
    if (found instanceof Response) {
      return found;
    }
    const file = Bun.file(found.path);
    const script = scriptOf(framed);
    const headers = new Headers(fileHeaders(versioned, file.type));
    if (request.method === "HEAD") {
      return new Response(null, { headers });
    }
    if (opensAsFile(request, 200, file.type)) {
      const page = await fileViewerOf(url, headers, file.stream(), found.size);
      return new Response(
        injectOverlay(page, viewerData(row, framed), pageHash(page), {
          script,
        }),
        { headers }
      );
    }
    if (!file.type.startsWith("text/html")) {
      return new Response(file, { headers });
    }
    // Its overlay's tag names the artifact, so a page opened alone joins its
    // doc (preview overlay/page.ts) and loads again when its files move; a
    // load a browser navigated to carries a ticket for the page's write
    // key, never kept.
    // A folder says no encoding of its files but what the page itself does; it goes on in UTF-8, which every file of a folder is served as.
    const { text: html } = readPage(await file.bytes(), null);
    const ticket = writeTicketOf(row.id, ticketed);
    const page = injectOverlay(html, folderData(row), pageHash(html), {
      script,
      ticket,
      unseen,
    });
    headers.set(...OPENER_POLICY);
    if (ticket !== undefined) {
      headers.set("cache-control", "no-store");
      headers.set(TICKETED_HEADER, "1");
    }
    const written =
      versioned === null
        ? versionAssets(page, await folderKey(root), "/", url.pathname)
        : page;
    return new Response(written, { headers });
  }

  /** Where folder preview `row`'s files stand, its real path; or the page that says why it has none. */
  async function folderRootOf(row: FolderRow): Promise<string | Response> {
    try {
      return await realpath(previewFolderOf(ARTIFACTS_ROOT, row.id));
    } catch {
      if (env.store.toMove(row.id)) {
        previewFailed(HOP, row.id, "its files are still on its machine");
        return downResponse("machine", STOP_STATUS.away);
      }
      previewFailed(HOP, row.id, "the hub keeps no files of it");
      return downResponse(
        "gone",
        GONE_STATUS,
        previewWords.goneWhy.filesLost(env.store.machineName(row.machineId))
      );
    }
  }

  /**
   * The file `pathname` names in a folder preview's folder `root`, its real
   * path inside it and its size; a path that leaves it, by `..` or by a
   * link, refused, and one it lacks answered as missing: a document's load
   * with CawCo's own error page.
   */
  async function folderFileOf(
    request: Request,
    root: string,
    pathname: string
  ): Promise<{ path: string; size: number } | Response> {
    const missing = (status: 403 | 404, text: string): Response =>
      loadsDocument(request)
        ? errorPageResponse(status, text)
        : new Response(text, { status });
    let actual: string;
    try {
      actual = await realpath(
        join(root, folderFileAt(decodeURIComponent(pathname)))
      );
    } catch {
      return missing(404, "Not found");
    }
    const inside = relative(root, actual);
    if (inside === ".." || inside.startsWith(`..${sep}`)) {
      return missing(403, "Forbidden");
    }
    const stats = await stat(actual);
    return stats.isFile()
      ? { path: actual, size: stats.size }
      : missing(404, "Not found");
  }

  /** The ping on origin `key`: ok once whatever serves its page answers; a machine's preview's listener asked for its own (hub preview.ts `pingSession`, as it was). */
  async function pingOrigin(key: string): Promise<Response> {
    const row = isEmbed(key) ? env.store.rowAt(key) : undefined;
    if (!(row && servedByMachine(row))) {
      return ping();
    }
    const reached = await upstreams.reach(key, row);
    if (!reached.ok) {
      return reached.down === "closed" ? ping() : pingDown(reached.error);
    }
    const at = reached.upstream;
    const failed = (cause: string, code: string): Response => {
      previewFailed(
        HOP,
        key,
        `its machine's listener at ${hostOf(at)}:${at.port} didn't answer the ping: ${cause}`
      );
      upstreams.unreachable(key, at);
      return pingDown(`its machine's listener didn't answer the hub (${code})`);
    };
    try {
      const read = await readWithin(PING_RELAY_MS, (signal) =>
        fetch(`http://${hostOf(at)}:${at.port}${PREVIEW_PING_PATH}`, {
          headers: { [RELAY_HEADER]: at.token },
          signal,
        })
      );
      if (read.kind !== "answered") {
        return failed(`no answer within ${read.after} ms`, "timeout");
      }
      if (read.value.ok) {
        await read.value.body?.cancel();
        return ping(read.value.headers.get(PREVIEW_HELD_HEADER));
      }
      const said = downOf(await read.value.text());
      const words = said
        ? (said.why ?? DOWN_WORDS[said.down])
        : `its machine's listener answered ${read.value.status}`;
      return pingDown(words.replace(TRAILING_STOP, ""), said?.down);
    } catch (error) {
      return failed(causeOf(error), codeOf(error));
    }
  }

  /** A machine preview's request on to its listener, and its answer back; a listener that doesn't answer is said and forgotten. */
  async function relay(
    request: Request,
    server: Server<ListenerSocket>,
    key: string,
    at: Upstream,
    { direct, pass }: RelayedAs
  ): Promise<Response | undefined> {
    const url = new URL(request.url);
    const upstream = `${hostOf(at)}:${at.port}${url.pathname}${url.search}`;
    const headers = upstreamHeaders(request, direct);
    headers.set(RELAY_HEADER, at.token);
    if (asksUpgrade(request)) {
      const refused = await upgradePreview(
        request,
        server,
        `ws://${upstream}`,
        headers,
        {
          hop: HOP,
          instanceId: key,
          nothingListens: () => upstreams.unreachable(key, at),
          viewer: viewerOn(key, pass),
        }
      );
      return refused && socketRefusal(refused);
    }
    let response: Response;
    try {
      response = await fetch(`http://${upstream}`, {
        method: request.method,
        headers,
        body: request.body,
        redirect: "manual",
      });
    } catch (error) {
      const why = `its machine's listener at ${hostOf(at)}:${at.port} didn't answer the hub: ${causeOf(error)}`;
      previewFailed(HOP, key, why);
      upstreams.unreachable(key, at);
      return downResponse("machine", 502, why, { request });
    }
    return new Response(response.body, {
      status: response.status,
      headers: downstreamHeaders(response, direct),
    });
  }

  /** A machine's preview on its artifact's own origin: relayed to its listener, which the hub starts when none serves it. */
  async function serveMachine(
    request: Request,
    server: Server<ListenerSocket>,
    key: string,
    row: MachineRow,
    { framed, pass, ticketed }: LoadedAs,
    direct: boolean
  ): Promise<Response | undefined> {
    if (asksUpgrade(request) && !upstreams.held(key, row)) {
      env.letGo(
        "machine preview reached",
        Effect.promise(() => upstreams.reach(key, row))
      );
      return notUpYet();
    }
    const reached = await upstreams.reach(key, row);
    if (!reached.ok) {
      previewFailed(HOP, key, `${reached.down}: ${reached.error}`);
      return downResponse(
        reached.down,
        STOP_STATUS[reached.stop.kind],
        reached.down === "reach" ? reached.error : undefined,
        { request }
      );
    }
    const as = { direct, pass };
    const answer = await relay(request, server, key, reached.upstream, as);
    const served =
      answer && opens(request)
        ? await afterGone(request, server, key, answer, as)
        : answer;
    if (!served) {
      return;
    }
    const ticket = writeTicketOf(row.id, ticketed);
    const keyed = await withKeyedOverlay(
      env,
      framed ? redirectedFramed(served, new URL(request.url)) : served,
      {
        framed,
        named: {
          id: row.id,
          kind: row.kind,
          revision: row.revision,
        },
        ticket,
      }
    );
    return ticket === undefined ? keyed : asTicketed(keyed, APP_OPENER_POLICY);
  }

  /**
   * The person's open of a machine preview (its page's own load, never a
   * request of a page already open, which never brings a workspace back by
   * itself) answered `gone` by its machine (agent preview.ts `staged`: the
   * workspace that serves it is not there): the workspace cut again by the
   * hub ({@link revive}), the open held meanwhile as a sleeping server's is
   * while it wakes, and relayed again once it is back, to wherever the row
   * serves it now (a design moved to the later workspace its work went on
   * in). When it can't come back, the proxy's page names why (core
   * preview.ts `goneWhy`). Any other answer as it came.
   */
  async function afterGone(
    request: Request,
    server: Server<ListenerSocket>,
    key: string,
    answer: Response,
    as: RelayedAs
  ): Promise<Response | undefined> {
    if (answer.status !== GONE_STATUS) {
      return answer;
    }
    const text = await answer.text();
    const kept = new Response(text, {
      status: answer.status,
      headers: answer.headers,
    });
    if (downOf(text)?.down !== "gone") {
      return kept;
    }
    const back = await revive(key);
    if (!back.ok) {
      previewFailed(
        HOP,
        key,
        `its workspace can't come back: ${back.why ?? back.down}`
      );
      return downResponse(
        back.down,
        back.down === "gone" ? GONE_STATUS : STOP_STATUS.away,
        back.why ?? undefined,
        { request }
      );
    }
    const row = env.store.rowAt(key);
    if (!(row && servedByMachine(row))) {
      return kept;
    }
    const reached = await upstreams.reach(key, row);
    if (!reached.ok) {
      return downResponse(
        reached.down,
        STOP_STATUS[reached.stop.kind],
        reached.down === "reach" ? reached.error : undefined,
        { request }
      );
    }
    return relay(request, server, key, reached.upstream, as);
  }

  /**
   * A page or canvas this origin no longer serves (deleted, or shown on
   * another origin now): a document's load gets the proxy's own page for a
   * closed preview, which every frame draws as its down state and a tab of
   * its own reads as one; any other request, `text` with its 404.
   */
  const notServed = (request: Request, text: string): Response =>
    loadsDocument(request)
      ? downResponse("closed", 404)
      : new Response(text, { status: 404 });

  /** What only the hub makes, and no hub answering to make it: a document's load gets the proxy's own page for the hub away, which every frame waits out by itself; any other request, a 503. */
  const hubAway = (request: Request): Response =>
    loadsDocument(request)
      ? downResponse("hub", 502)
      : new Response("The hub isn't answering its preview server.", {
          status: 503,
          headers: { "retry-after": "1" },
        });

  /** A canvas by its id on origin `key` (`/__cawco/canvas/<id>/`, `?embed=1` in a decision page); null for any other path. */
  function canvasById(
    request: Request,
    url: URL,
    key: string,
    as: LoadedAs
  ): Promise<Response> | Response | null {
    const canvas = url.pathname.match(CANVAS_PATH);
    if (!(canvas?.[1] && canvas[2])) {
      return null;
    }
    const [, artifactId, rest] = canvas;
    if (
      env.store.artifact(artifactId)?.kind !== "canvas" ||
      !env.store.servedOn(artifactId, key)
    ) {
      previewFailed(HOP, key, `its origin serves no canvas ${artifactId}`);
      return notServed(request, "This session has no such canvas.");
    }
    return canvasPage(
      request,
      artifactId,
      rest,
      as,
      url.searchParams.get("embed") === "1"
    );
  }

  /** Canvas `artifactId`'s host page or a file of it; `embed`: a decision page shows it, and writes nothing on it. Its script is CawCo's alone, so any load of the person's is ticketed. */
  async function canvasPage(
    request: Request,
    artifactId: string,
    pathname: string,
    { ticketed, unseen }: LoadedAs,
    embed = false
  ): Promise<Response> {
    const document = pathname === "/";
    const built = document ? await documentRow(artifactId) : undefined;
    if (built === "away") {
      return hubAway(request);
    }
    const row = built;
    const ticket =
      document && !embed ? writeTicketOf(artifactId, ticketed) : undefined;
    const answer = await serveCanvas(
      artifactId,
      pathname,
      () => ({
        maps: row?.seedMaps ?? "{}",
        state: row?.seedState ?? "",
      }),
      { embed, ticket, unseen }
    );
    return ticket === undefined ? answer : asTicketed(answer, OPENER_POLICY);
  }

  /** File `path` (as an address writes it) of design `id`'s build, from what the hub keeps, its name changing with its content; null for one it doesn't hold. */
  async function builtFile(id: string, path: string): Promise<Response | null> {
    const name = decodeURIComponent(path);
    const hash = heldBuild(id)?.names[name];
    const blob = hash ? Bun.file(builtBlob(hash)) : null;
    if (!(blob && (await blob.exists()))) {
      return null;
    }
    return new Response(blob, {
      headers: {
        "content-type": Bun.file(name).type,
        // The project's code: kept by the person's browser, never at a CDN's edge.
        "cache-control": "private, max-age=31536000, immutable",
      },
    });
  }

  /**
   * A design graph's build on origin `key` (core stage-build.ts
   * `BUILT_PATH`), from what the hub keeps (stage-builds.ts), never its
   * machine: each file by its name, `immutable`, its name changing with its
   * content; its page the build held, at once, which the hub makes current
   * behind the answer (it asks its machine whether any file the build read
   * moved, builds anew when one did, and tells the pages showing it). A
   * design with no build yet waits for its first, {@link BUILT_WAIT_MS} at
   * most. Null for any other path.
   */
  async function builtById(
    request: Request,
    url: URL,
    key: string,
    { pass }: LoadedAs
  ): Promise<Response | null> {
    if (!url.pathname.startsWith(BUILT_PATH)) {
      return null;
    }
    const [id = "", at = "", ...rest] = url.pathname
      .slice(BUILT_PATH.length)
      .split("/");
    if (!env.store.servedOn(id, key)) {
      previewFailed(HOP, key, `its origin serves no design graph ${id}`);
      return notServed(request, "This origin serves no such design graph.");
    }
    if (at === "f") {
      return (
        (await builtFile(id, rest.join("/"))) ??
        new Response("Not found", { status: 404 })
      );
    }
    let away = false;
    const current = async () => {
      try {
        await env.link.hub["__cawco-preview"].built({ id }).post({
          stories: [...(drawingAsked(url.search)?.stories ?? [])],
        });
      } catch (error) {
        away = true;
        previewFailed(
          HOP,
          key,
          `the hub didn't look at ${id}'s build: ${causeOf(error)}`
        );
      }
    };
    let held = heldBuild(id);
    if (held) {
      env.letGo("a design's build made current", Effect.promise(current));
    } else {
      await readWithin(BUILT_WAIT_MS, current);
      held = heldBuild(id);
    }
    if (!held) {
      return away
        ? hubAway(request)
        : notServed(request, "This design graph has no build yet.");
    }
    // Every view of it only shows it, so its script is a framed preview's: it greets the page holding it and says what the frame does; an error a story throws goes to the design, as of this build.
    const { document, key: build, page: forPage } = held.built;
    // Its files at the address a page that draws from this build itself loads them at, so the browser keeps each once.
    const files = forPage?.anyOrigin ? keptKeyFor(pass, id) : null;
    const page = injectOverlay(
      files === null
        ? document
        : document.replaceAll(builtFilesBase(id), `${KEPT_PATH}${files}/`),
      { artifact: id, build, revision: String(revisionOf(id)) },
      pageHash(document),
      { script: FRAMED_PATH }
    );
    return new Response(page, {
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-cache",
      },
    });
  }

  /** Design `id`'s build looked at by the hub for a view on origin `key`, its first made where it has none (wire.ts `BUILT_CURRENT_PATH`): settled once that is done or can't be. */
  const lookedAt = async (id: string, key: string): Promise<void> => {
    try {
      await env.link.hub["__cawco-preview"].built({ id }).post({ stories: [] });
    } catch (error) {
      previewFailed(
        HOP,
        key,
        `the hub didn't look at ${id}'s build: ${causeOf(error)}`
      );
    }
  };

  /**
   * Design `row`'s graph at its canvas's own address, drawn from the build
   * the hub holds (graph-host.ts): no machine is asked for any of it, so it
   * opens whatever became of its stage, its workspace or its machine. A
   * look at whether an edit has moved it since goes on behind the answer.
   * A design with no such build is held for its first, which the hub makes
   * now (server.ts `builtForOpen`): one wait, then the drawing.
   * Null where the page asks for the live stage (core `LIVE_PARAM`), and for
   * a design no build comes of, whose stage draws it, or says why it can't.
   */
  async function graphFrom(
    row: MachineRow,
    url: URL,
    key: string,
    { framed, ticketed }: LoadedAs
  ): Promise<Response | null> {
    if (
      row.kind !== "component" ||
      url.pathname !== STAGE_CANVAS_PATH ||
      url.searchParams.has(LIVE_PARAM)
    ) {
      return null;
    }
    const { files } = canvasOf(`${url.pathname}${url.search}`);
    let graph = graphHeld(row.id, files);
    if (!graph) {
      await holding(key, () => lookedAt(row.id, key));
      graph = graphHeld(row.id, files);
    }
    if (!graph) {
      return null;
    }
    const page =
      "pages" in graph
        ? await folderPage()
        : await graphPage(row.id, graph.canvas, {
            files,
            key: graph.key,
            query: url.searchParams,
            steady: graph.steady,
          });
    const headers = {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
    };
    if (url.searchParams.has(WIDTH_DOCUMENT_PARAM)) {
      return new Response(page, { headers });
    }
    env.letGo(
      "a design's build looked at",
      Effect.promise(() => lookedAt(row.id, key))
    );
    const ticket = writeTicketOf(row.id, ticketed);
    const keyed = await withKeyedOverlay(
      env,
      new Response(injectOverlay(page), { headers }),
      {
        framed,
        named: { id: row.id, kind: row.kind, revision: row.revision },
        ticket,
      }
    );
    return ticket === undefined ? keyed : asTicketed(keyed, APP_OPENER_POLICY);
  }

  /**
   * What design folder `row`'s page framed from its build (core
   * `BUILT_PARAM`) is, and what it asks for by a path of its own: the built
   * page; else the folder's file at that path, as its Vite served it (its
   * `public/` first), from the copy the hub keeps. Null for anything else,
   * a page of its live stage among them.
   */
  async function pageFrom(
    request: Request,
    row: MachineRow,
    url: URL
  ): Promise<Response | null> {
    const design = designOf(row);
    const from = URL.parse(request.headers.get("referer") ?? "");
    if (!(
      design &&
      (url.searchParams.has(BUILT_PARAM) ||
        (from?.origin === url.origin && from.searchParams.has(BUILT_PARAM)))
    )) {
      return null;
    }
    const graph = graphHeld(row.id, design.files);
    const page =
      graph && "pages" in graph
        ? graph.pages[decodeURIComponent(folderFileAt(url.pathname))]
        : undefined;
    if (page !== undefined) {
      return new Response(page, {
        headers: {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "no-store",
        },
      });
    }
    const root = await realpath(designFolderOf(ARTIFACTS_ROOT, design.tree));
    const shared = await folderFileOf(
      request,
      root,
      posix.join("/public", url.pathname)
    );
    const found =
      shared instanceof Response
        ? await folderFileOf(request, root, url.pathname)
        : shared;
    return found instanceof Response
      ? found
      : new Response(Bun.file(found.path), {
          headers: { "cache-control": "no-store" },
        });
  }

  /** A page by its id on origin `key` (`/__cawco/page/<id>/`); null for any other path. */
  function pageById(
    request: Request,
    url: URL,
    key: string,
    as: LoadedAs
  ): Promise<Response> | Response | null {
    const paged = url.pathname.match(PAGE_PATH);
    if (!(paged?.[1] && paged[2])) {
      return null;
    }
    const [, artifactId, rest] = paged;
    if (
      env.store.artifact(artifactId)?.kind !== "page" ||
      !env.store.servedOn(artifactId, key)
    ) {
      previewFailed(HOP, key, `its origin serves no page ${artifactId}`);
      return notServed(request, "This origin serves no such page.");
    }
    return servePage(
      request,
      artifactId,
      rest,
      key,
      url,
      as,
      `/__cawco/page/${artifactId}/`
    );
  }

  /** What the server serves on an origin by an artifact's id: the file viewer host's files, a design's build, a canvas, a page; null for any other path. */
  async function byId(
    request: Request,
    url: URL,
    key: string,
    as: LoadedAs
  ): Promise<Response | null> {
    const { pathname } = url;
    if (pathname.startsWith(FILE_VIEWER_ASSETS)) {
      return (
        (await fileViewerFile(pathname.slice(FILE_VIEWER_ASSETS.length))) ??
        new Response("Not found", { status: 404 })
      );
    }
    if (pathname.startsWith(GRAPH_ASSETS)) {
      return (
        (await graphHostFile(pathname.slice(GRAPH_ASSETS.length))) ??
        new Response("Not found", { status: 404 })
      );
    }
    return (
      (await builtById(request, url, key, as)) ??
      (await canvasById(request, url, key, as)) ??
      (await pageById(request, url, key, as))
    );
  }

  /**
   * A load's key script (core page-writes.ts `WRITE_KEY_SCRIPT_PATH`): the
   * page's write key handed to its overlay's witness, once, against the
   * load's ticket, for an artifact this origin serves, and only to the
   * browser's own load of a script (`Sec-Fetch-Dest: script`, which no
   * `fetch` sends), whose text no script of the page's can read; never kept.
   * On http the ticket stands in the script's path (`secret`, core
   * `underLoad`). A browser on plain http doesn't say what loads: there the
   * page the ticket is in was served to a window no script reaches. Anything else is a
   * script that hands nothing. The key goes to the setter the witness stood
   * alone: where the overlay never ran, no global is left holding it.
   */
  const keyScript = (
    request: Request,
    url: URL,
    key: string,
    secret: string | null
  ): Response => {
    const headers = {
      "cache-control": "no-store",
      "content-type": "text/javascript",
    };
    const plain = vouchesNone(url.origin);
    const ticket = anyonesPort(url.origin)
      ? secret
      : url.searchParams.get(WRITE_TICKET_PARAM);
    const redeemed =
      ticket && (plain || request.headers.get("sec-fetch-dest") === "script")
        ? redeemTicket(ticket)
        : null;
    if (!(redeemed && env.store.servedOn(redeemed.artifact, key))) {
      return new Response("", { headers });
    }
    if (isLoadOrigin(key)) {
      loadKeyed(
        key,
        env.store.ports().map((row) => row.key)
      );
    }
    return new Response(
      `Object.getOwnPropertyDescriptor(window,${JSON.stringify(WRITE_KEY_GLOBAL)})?.set?.call(window,${JSON.stringify(redeemed.key)});`,
      { headers }
    );
  };

  /** Whether origin `key` shows a machine's preview, whose app is its own: a service worker of its is its own too. */
  const machineServes = (key: string): boolean => {
    const row = env.store.rowAt(key);
    return !!row && isEmbed(key) && servedByMachine(row);
  };

  /** What origin `key` shows at `url`: a page or a canvas the hub holds, or a machine's preview relayed. */
  async function serveShown(
    request: Request,
    server: Server<ListenerSocket>,
    key: string,
    url: URL,
    direct: boolean,
    lock: PassCheck,
    as: LoadedAs
  ): Promise<Response | undefined> {
    const { pathname } = url;
    const row = env.store.rowAt(key);
    if (!row) {
      previewFailed(HOP, key, `its origin shows no preview at ${pathname}`);
      return downResponse("closed", 404);
    }
    if (row.kind === "browser") {
      return new Response(
        "A browser is drawn by its panel from its stream; no page serves it.",
        { status: 404 }
      );
    }
    if ("page" in row.source) {
      if (!env.store.servedOn(row.id, key)) {
        previewFailed(HOP, key, "its page is its project's origin's");
        return downResponse("closed", 404);
      }
      if (row.kind === "canvas") {
        return canvasPage(request, row.id, pathname, as);
      }
      return servePage(request, row.id, pathname, key, url, as);
    }
    if (isEmbed(key) && isFolderRow(row)) {
      return serveFolder(request, row, url, {
        ...as,
        ticketed: ticketsFolder(request, key, as.ticketed),
      });
    }
    if (!(isEmbed(key) && servedByMachine(row))) {
      previewFailed(HOP, key, "its machine's preview is on its own origin");
      return downResponse("closed", 404);
    }
    const loaded = {
      ...as,
      ticketed: ticketsMachine(request, key, lock, as.ticketed),
    };
    return (
      (await graphFrom(row, url, key, loaded)) ??
      (await pageFrom(request, row, url)) ??
      serveMachine(request, server, key, row, loaded, direct)
    );
  }

  /**
   * What a load of the person's, `granted` its page's write key, keeps of it
   * where the page is a machine's app on origin `key`: all in a tab of its own alone, as every frame of it stands on
   * the one origin and any of them reaches another's window; and only where
   * its app registered no service worker (workers.ts).
   */
  const ticketsMachine = (
    request: Request,
    key: string,
    lock: PassCheck,
    granted: WriteGrant | null
  ): WriteGrant | null =>
    granted &&
    topLevel(request, granted) &&
    !hasWorker(key, passOf(request, lock, key)?.deviceId ?? null)
      ? granted
      : null;

  /** The artifact whose document a tab loads on origin `key` at `pathname`: a page or a canvas by its id, else what the origin shows. */
  const loadedAt = (key: string, pathname: string) => {
    const [, id] =
      pathname.match(PAGE_PATH) ?? pathname.match(CANVAS_PATH) ?? [];
    if (id !== undefined) {
      return env.store.servedOn(id, key) ? env.store.artifact(id) : undefined;
    }
    return hubsOwn(pathname) ? undefined : env.store.rowAt(key);
  };

  /**
   * The dashboard paired browser `deviceId` holds its page's key at, where a
   * tab at `at` is sent round by it: one that browser reaches
   * (preview-dashboards.ts), on the tab's own host before any other. A
   * trusted hub's browser (null) holds none, and any it reaches lets it in.
   */
  const dashboardOf = (
    deviceId: string | null,
    at: URL
  ): string | undefined => {
    const reached = env.dashboards(at);
    const held = deviceId
      ? env.store
          .pageKeyOrigins(deviceId)
          .filter((origin) => reached.includes(origin))
      : reached;
    return (
      held.find((origin) => new URL(origin).hostname === at.hostname) ?? held[0]
    );
  };

  /**
   * Paired browser `deviceId`'s tab at artifact `loaded`'s own address, sent
   * to the artifact's own tab on the dashboard it is paired at (core
   * `artifactTabPath`), by way of the page that brings along what this
   * origin kept unsent of it (core unsent-words.ts `UNSENT_PATH`). Null at
   * any other address, a page the previewed one opened itself.
   */
  const toOwnTab = (
    url: URL,
    deviceId: string | null,
    loaded: ArtifactRow
  ): Response | null => {
    const dashboard =
      `${url.pathname}${url.search}` === ownPlace(loaded)
        ? dashboardOf(deviceId, url)
        : undefined;
    if (!dashboard) {
      return null;
    }
    const by = new URL(UNSENT_PATH, url);
    by.hash = new URLSearchParams({ of: loaded.id, to: dashboard }).toString();
    return roundPage(by.href, false);
  };

  /**
   * The person's tab, whose page loaded itself again (its own reload, a
   * link it followed), sent round by another origin of this server's before
   * it is served ({@link ROUND_PATH}). A load the page's own origin started
   * is never ticketed: a window the page opened may hold this one and reach
   * the page before its overlay. The other origin's answer carries an opener
   * policy of its own, so the browser puts the tab in a browsing context
   * group of its own as it passes ("a browsing context group switch", HTML
   * §7.1.3), the page's address in it, marked as the entry marks one
   * (`mintLoadMark`): what it loads there no other window holds. A window the
   * app opened and still speaks with would lose the one that opened it, so
   * the page that sends the tab round first asks whether it has an opener
   * ({@link roundPage}). A browser prefetching is no tab; a tab a service
   * worker answers stays unticketed either way. Null for any other load.
   *
   * A paired browser's goes round by its dashboard instead, whose page shows
   * the key that a mark is minted for (dashboard routes/artifact/[id]): its
   * pass alone brings no load a mark. So does its tab the person loaded again
   * or typed, which no mark came with. One at the artifact's own address
   * goes to the artifact's own tab there, and stays ({@link toOwnTab}).
   */
  const sentRound = async (
    request: Request,
    url: URL,
    key: string,
    lock: PassCheck
  ): Promise<Response | null> => {
    const said = (name: string) => request.headers.get(name);
    const pass = passOf(request, lock, key);
    const loaded = loadedAt(key, url.pathname);
    const site = said("sec-fetch-site");
    if (
      !(opens(request) && pass && loaded) ||
      said("sec-fetch-dest") !== "document" ||
      said("sec-purpose") !== null ||
      pass.instanceId !== null
    ) {
      return null;
    }
    const own = pass.browser ? toOwnTab(url, pass.deviceId, loaded) : null;
    if (own) {
      return own;
    }
    if (
      !(site === "same-origin" || (pass.browser && site !== "cross-site")) ||
      hasWorker(key, pass.deviceId)
    ) {
      return null;
    }
    if (pass.browser) {
      const dashboard = dashboardOf(pass.deviceId, url);
      if (!dashboard) {
        return null;
      }
      const to = new URL(`/artifact/${loaded.id}`, dashboard);
      to.searchParams.set(ROUND_PARAM, roundTo(url.href, key));
      return roundPage(to.href);
    }
    const round = loadOrigin(loaded.origin, "round");
    const port = await portFor(round);
    if (typeof port !== "number") {
      previewFailed(HOP, key, `its tab wasn't sent round: ${port}`);
      return null;
    }
    const to = new URL(ROUND_PATH, originBeside(key, url, round, port));
    to.searchParams.set(ROUND_PARAM, roundTo(url.href, key));
    return roundPage(to.href);
  };

  /**
   * The person's tab on plain http at an artifact's own address, sent to the
   * artifact's own tab on the dashboard as {@link sentRound} sends one: a
   * page takes answers there in the dashboard's frame alone (core
   * page-writes.ts). Its browser doesn't say what loads, so the page that
   * sends it on looks: a frame, the Apple app's web view, and a window the
   * app opened go on to the page as it is. Null for any other load.
   */
  const toFramedTab = (
    request: Request,
    url: URL,
    key: string,
    lock: PassCheck
  ): Response | null => {
    if (
      !vouchesNone(url.origin) ||
      request.method !== "GET" ||
      !request.headers.get("accept")?.includes("text/html")
    ) {
      return null;
    }
    const pass = passOf(request, lock, key);
    const loaded = loadedAt(key, url.pathname);
    return pass &&
      loaded?.kind === "page" &&
      pass.instanceId === null &&
      (pass.browser || pass.deviceId === null)
      ? toOwnTab(url, pass.deviceId, loaded)
      : null;
  };

  /** The person's tab sent on before its page is served: to the dashboard ({@link toFramedTab}), or round ({@link sentRound}); null for any other load. */
  const sentElsewhere = async (
    request: Request,
    url: URL,
    key: string,
    lock: PassCheck
  ): Promise<Response | null> =>
    toFramedTab(request, url, key, lock) ??
    (await sentRound(request, url, key, lock));

  /** A tab sent round ({@link sentRound}), sent back to its page, marked as the person's load. */
  const sentBack = (
    request: Request,
    url: URL,
    key: string,
    lock: PassCheck
  ): Response => {
    const back = roundOf(url.searchParams.get(ROUND_PARAM) ?? "");
    const pass = passOf(request, lock, key);
    // Never a paired browser's: a mark is minted for its page's key alone.
    if (!(back && pass) || pass.browser) {
      return new Response("This address leads nowhere now.", { status: 404 });
    }
    const to = new URL(back.address);
    to.searchParams.set(
      LOAD_MARK_PARAM,
      mintLoadMark(
        { deviceId: pass.deviceId, page: null },
        { origin: back.key }
      )
    );
    return awayTo(to.href);
  };

  /** A service worker's script asked for on origin `key`: none of a page's or a folder's files is one, and a machine's app's is noted (workers.ts) and served; null for that, and for any other request. */
  const workerAsked = (
    request: Request,
    key: string,
    lock: PassCheck
  ): Response | null => {
    if (!askedAsServiceWorker(request)) {
      return null;
    }
    if (!machineServes(key)) {
      return noServiceWorker();
    }
    workerRegistered(key, passOf(request, lock, key)?.deviceId ?? null);
    return null;
  };

  /** What of CawCo's own is asked at `url`: a write key's script, or a tab sent round on its way back (core page-writes.ts), and the reader of what an origin kept unsent (core unsent-words.ts); null for any other path. */
  const keysPath = (
    request: Request,
    url: URL,
    key: string,
    lock: PassCheck,
    mark: string | null
  ): Response | null => {
    switch (url.pathname) {
      case WRITE_KEY_SCRIPT_PATH:
        return keyScript(request, url, key, mark);
      case ROUND_PATH:
        return sentBack(request, url, key, lock);
      case UNSENT_PATH:
        return unsentPage(isLoadOrigin(key));
      default:
        return null;
    }
  };

  /** The dashboards the script at `url` may speak with. The reader of unsent words hands a tab on to one ({@link toOwnTab}), so it takes each a browser there reaches, a hub just started having heard from none yet. */
  const parentsOf = (url: URL): readonly string[] =>
    url.pathname === UNSENT_SCRIPT_PATH ? env.dashboards(url) : env.parents();

  /**
   * CawCo's script at `url`, as the page that names it was served: its text
   * holds the dashboards that may greet the page, and a page that takes
   * answers runs no other text than the one it named (preview proxy.ts
   * `keptOverlay`). One served as another dashboard was heard of got the
   * script of the moment after, and ran none: it drew, and kept nothing of
   * what was typed in it.
   */
  const scriptAt = async (
    request: Request,
    url: URL,
    script: Parameters<typeof scriptResponse>[0]
  ): Promise<Response> => {
    const asked = url.searchParams.get(SCRIPT_KEY);
    const now = parentsOf(url);
    let parents = now;
    for (const one of asked === null ? [] : [now, ...env.parentsBefore()]) {
      if (
        (await keyedScriptPath(script, one)).endsWith(`${SCRIPT_KEY}=${asked}`)
      ) {
        parents = one;
        break;
      }
    }
    return scriptResponse(
      script,
      parents,
      request.headers.get("accept-encoding"),
      asked
    );
  };

  /** One request to origin `key`, past the lock; `direct`: it came to an origin's own port, which no CDN stands before. */
  async function serveOrigin(
    received: Request,
    server: Server<ListenerSocket>,
    key: string,
    lock: PassCheck,
    direct: boolean
  ): Promise<Response | undefined> {
    // What CawCo put on the address is the hub's: what serves the page never sees it.
    const { framed, mark, opened, request } = withoutMarks(received);
    const url = new URL(request.url);
    const { pathname } = url;
    if (pathname === PREVIEW_PING_PATH) {
      const since = heldSince.get(key);
      return since === undefined
        ? pingOrigin(key)
        : ping(String(Date.now() - since));
    }
    if (isPreviewScript(pathname)) {
      return scriptAt(request, url, pathname);
    }
    if (
      pathname === PREVIEW_ERRORS_PATH ||
      ARTIFACT_PATH.test(pathname) ||
      STORE_PATH.test(pathname) ||
      PAGE_SHAPE_PATH.test(pathname)
    ) {
      return toHub(request, server, key, lock);
    }
    const pass = passOf(request, lock, key);
    const as = {
      framed,
      pass,
      ticketed: framed
        ? null
        : personsLoad(request, mark, pass, key, env.parents()),
      unseen: anyonesPort(url.origin),
    };
    const found =
      workerAsked(request, key, lock) ??
      keysPath(request, url, key, lock, mark) ??
      (mark === null && !opened
        ? await sentElsewhere(request, url, key, lock)
        : null) ??
      (await byId(request, url, key, as));
    if (found) {
      return found;
    }
    if (hubsOwn(pathname)) {
      return new Response("Not found", { status: 404 });
    }
    return serveShown(request, server, key, url, direct, lock, as);
  }

  /** Whether the hub itself reaches the origin `request` names (core `PREVIEW_REACH_PATH`), for a page of this one. */
  const reachSaid = async (request: Request): Promise<Response> => {
    const asked = new URL(request.url).searchParams.get("origin") ?? "";
    return Response.json({
      ...(await reachOrigin(asked, env.hostPattern())),
      ports: PREVIEW_PORTS_TEXT,
      hostMode: env.hostPattern() !== undefined,
    } satisfies HubReach & { hostMode: boolean; ports: string });
  };

  /** What the lock answers `request` with in place of origin `key`: no live pass on it, or a page of another origin's (preview-access.ts `strangersRequest`). Null for one let by, and for the dashboard's probe, any page's to ask. */
  const stoppedAtLock = (
    request: Request,
    key: string | undefined,
    lock: PassCheck
  ): Response | null => {
    const { pathname } = new URL(request.url);
    if (pathname === PREVIEW_PING_PATH) {
      return null;
    }
    if (!passOf(request, lock, key)) {
      return lockedResponse();
    }
    const stranger = strangersRequest(request);
    if (!stranger) {
      return null;
    }
    previewFailed(
      HOP,
      key ?? null,
      `refused ${stranger.refused} to ${request.method} ${pathname}`
    );
    // The page that asked reads these words, and nothing else of this origin.
    const origin = request.headers.get("origin");
    return new Response(stranger.words, {
      status: 403,
      headers: {
        "cache-control": "no-store",
        "content-type": "text/plain; charset=utf-8",
        ...(origin === null
          ? {}
          : {
              "access-control-allow-credentials": "true",
              "access-control-allow-origin": origin,
            }),
      },
    });
  };

  /** An entry, which spends a ticket and writes a pass: the hub's. Into one load's own origin it is taken in place of the clear, before its page is framed (core preview/routes.ts `readyUrl`). */
  const enters = async (
    request: Request,
    server: Server<ListenerSocket>,
    key: string | undefined,
    lock: PassCheck
  ): Promise<Response | undefined> => {
    const entered = await toHub(request, server, key, lock);
    return (
      entered &&
      framedBy(
        env,
        key && isLoadOrigin(key) && entered.status === 204
          ? lettingGo(entered)
          : entered,
        env.ancestorsOf(key)
      )
    );
  };

  return {
    /**
     * One request on a listener whose origin is `key` (undefined: a name or
     * port no origin holds), behind `lock`: what stops it at the lock, then
     * what the origin answers, framed, keyed and gzipped.
     */
    async answer(
      request: Request,
      server: Server<ListenerSocket>,
      key: string | undefined,
      lock: PassCheck
    ): Promise<Response | undefined> {
      const { pathname } = new URL(request.url);
      if (pathname === PREVIEW_PING_PATH && !key) {
        return framedBy(env, ping(), env.ancestorsOf(key));
      }
      if (pathname === PREVIEW_ENTER_PATH) {
        return await enters(request, server, key, lock);
      }
      const free = key ? await beforeLock(request, key, lock) : null;
      const stopped = free ? null : stoppedAtLock(request, key, lock);
      if (stopped) {
        return framedBy(env, stopped, env.ancestorsOf(key));
      }
      if (!key) {
        previewFailed(
          HOP,
          null,
          `no origin's preview at ${request.headers.get("host")}`
        );
        return framedBy(env, downResponse("closed", 404));
      }
      if (pathname === PREVIEW_REACH_PATH) {
        return await reachSaid(request);
      }
      const answer =
        free ??
        (await serveOrigin(request, server, key, lock, lock.domain === null));
      if (!answer) {
        return;
      }
      const framed = framedBy(
        env,
        await withKeyedOverlay(env, answer, { framed: false }),
        env.ancestorsOf(key)
      );
      if (!free) {
        framed.headers.set(...OWN_PAGES_READ);
      }
      return compressed(
        whilePassed(framed, passOf(request, lock, key)),
        request.headers.get("accept-encoding"),
        `${key} ${request.url}`
      );
    },
  };
}

/**
 * The page that sends its tab round by `address` before any script of the
 * app's runs; a window another of the app's opened and holds, a frame, and
 * the Apple app's web view on its way to a dashboard's tab (not `hashed`) go
 * on to the page as it is instead (core `OPENED_PARAM`). A script of the app's that
 * reads `address` here can only send a tab round by it. The page's own hash
 * goes along (`hashed`), but to an address that has one.
 */
const roundPage = (address: string, hashed = true): Response =>
  new Response(
    `<!doctype html><meta name="color-scheme" content="light dark"><script>if(opener||top!==self${hashed ? "" : "||window.webkit?.messageHandlers?.cawco"}){const u=new URL(location.href);u.searchParams.set(${JSON.stringify(OPENED_PARAM)},"1");location.replace(u.href)}else{location.replace(${JSON.stringify(address)}${hashed ? "+location.hash" : ""})}</script>`,
    {
      headers: {
        "cache-control": "no-store",
        "content-type": "text/html; charset=utf-8",
      },
    }
  );

/** The page a dashboard opens unseen to read what this origin kept unsent (core unsent-words.ts); `last`, no page comes back to the origin. */
const unsentPage = (last: boolean): Response =>
  new Response(
    `<!doctype html><script src="${UNSENT_SCRIPT_PATH}"${last ? " data-last" : ""}></script>`,
    {
      headers: {
        "cache-control": "no-store",
        "content-type": "text/html; charset=utf-8",
      },
    }
  );

/** `answer`, with which the browser lets go of all it keeps for the origin that gave it. */
const lettingGo = (answer: Response): Response => {
  answer.headers.set("clear-site-data", '"cache", "storage"');
  return answer;
};

/** A tab sent on to `address`, no window that held it kept ({@link OPENER_POLICY}), nor the answer. */
const awayTo = (address: string): Response =>
  new Response(null, {
    status: 303,
    headers: {
      "cache-control": "no-store",
      location: address,
      [OPENER_POLICY[0]]: OPENER_POLICY[1],
    },
  });

/** Where CawCo's own files stand among those a kept file's key opens (core `KEPT_PATH`). */
const HOST_FILES = "decision/";

/** Plain http's scheme, at an address's head. */
const PLAIN_SCHEME = /^http:/u;

/** An embed's origin key in a document's media JSON. */
const EMBED_KEY = /"embedKey":"([^"]+)"/gu;

/** A document's ETag, weak, naming everything it is made of (`parts`). */
const documentEtag = (parts: unknown[]): string =>
  // @limit measured: 27 base64url characters are 162 bits of a hash; one document's etags share the namespace, so two collide after about 2^81 names
  `W/"${createHash("sha256").update(JSON.stringify(parts)).digest("base64url").slice(0, 27)}"`;

/** A weak validator's mark. */
const WEAK = /^W\//u;

/** Whether `asked` (a request's If-None-Match) names `etag`, weak or strong. */
const sameEtag = (asked: string | null, etag: string): boolean => {
  if (!asked) {
    return false;
  }
  const bare = (tag: string) => tag.trim().replace(WEAK, "");
  const want = bare(etag);
  return asked
    .split(",")
    .some((tag) => bare(tag) === want || tag.trim() === "*");
};
