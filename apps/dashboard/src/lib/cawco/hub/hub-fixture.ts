/**
 * The hub a states file stands the page on: the page's own socket and
 * requests, met at the network's edge by Mock Service Worker, so the page
 * runs the one path it runs on the real hub and holds no stand-in of its
 * own.
 *
 * The page's socket to the hub (`/ws/dashboard`, hub/socket.svelte.ts
 * `connect`) is taken by MSW's `ws.link` on @mswjs/interceptors'
 * WebSocketInterceptor, and its requests to the hub's routes by the
 * FetchInterceptor, through MSW's `defineNetwork` (msw/experimental): no
 * service worker, nothing served. What the hub would say comes back in its
 * own envelopes (core envelopes.ts, stream.ts):
 *
 * - on connecting, the board (`instances`), which is all that makes the
 *   page take the hub as reached; the stores the story seeded stay as it
 *   seeded them, as this hub's wiring takes no board into them. A story
 *   whose hub is not reached says how in `reach` (the socket opened and
 *   no board sent, or the socket closed);
 * - a heartbeat is answered with one;
 * - a command (`type: "command"`) goes to the story's `command`, then is
 *   acked `applied`, as the hub acks a command its machine carried out;
 * - a control, an `fs` op and a start (`verb: "control" | "fs" | "spawn"`)
 *   are answered by the story's `control`, `fs` and `spawn`, in a
 *   `control_result` on the socket that asked, as the hub answers it: a
 *   throw refuses it in its words. Never settled from here: the socket's
 *   handler is one copy of this module's for the whole page, and a request
 *   waits in the ledger of the copy that sent it;
 * - an artifact's doc socket (`/ws/artifact/<session>/<artifact>`,
 *   preview/artifact-doc.ts `joinArtifact`) syncs as the hub's does (hub
 *   artifacts/sync.ts): its step 1 on connecting, a step 2 to each of the
 *   page's, the page's updates kept; each artifact's doc starts with its
 *   page's hash, which a pick is kept under, and no pin and no stage on it;
 * - the story's `http` handlers answer the hub's routes they name, and
 *   every other request goes on as it was; an `<img>` asks no `fetch`, so
 *   one the page could not load from an `/api/` route is asked of them
 *   again (`answerPictures`);
 * - the story's `sockets` answer the hub's other sockets they link (an
 *   artifact's comments), and every other socket goes on as it was.
 *
 * Each story's hub replaces the one before (`standHub`), on one network and
 * one socket for the page.
 *
 * A story about the connection itself runs the page's own client over its hub
 * (`wired`), and moves the hub as it stands: {@link hubTurns} drops it, holds
 * it off or brings it back, {@link hubSays} says a word on the open socket,
 * and {@link hubLetsGo} is a phone letting a suspended page's connection go,
 * no close said.
 */

import { detach } from "@cawco/core/detach";
import { setMeta } from "@cawco/core/doc-meta";
import type { ClientEnvelope, FrameEnvelope } from "@cawco/core/envelopes";
import { isRecord } from "@cawco/core/is-record";
import type { BuildInfo } from "@cawco/core/protocol";
import {
  type CommandAck,
  type CommandEnvelope,
  HUB_WIRE_HEADER,
  type StreamHeartbeat,
  type StreamServerMessage,
  type StreamSubscribe,
  WIRE_PROTOCOL,
} from "@cawco/core/stream";
import { unhandled } from "@cawco/core/unhandled";
import { WIRE_PENDING, WireAssembler } from "@cawco/core/wire";
import { FetchInterceptor } from "@mswjs/interceptors/fetch";
import {
  type WebSocketData,
  WebSocketInterceptor,
} from "@mswjs/interceptors/WebSocket";
import { createDecoder, readVarUint } from "lib0/decoding";
import {
  createEncoder,
  length,
  toUint8Array,
  writeVarUint,
} from "lib0/encoding";
import { type RequestHandler, type WebSocketHandler, ws } from "msw";
import { defineNetwork, InterceptorSource } from "msw/experimental";
import { readSyncMessage, writeSyncStep1 } from "y-protocols/sync";
import { Doc } from "yjs";
import { HUB_UNREACHABLE_HEADER } from "#lib/platform/hub-read.js";
import { streamHost, streamState } from "../stores/ledger.svelte";
import { handleStreamMessage } from "../stream";
import { readHubMessage } from "./hub-message";
import {
  connectionState,
  openHub,
  settle,
  socketOpen,
  waitForHub,
  wireHub,
} from "./socket.svelte";

/**
 * How the hub meets the page's socket:
 * - `reached`: it opens, and the hub sends its board first: the hub is
 *   reached (`connectionStore.hub` connected);
 * - `unreached`: it opens and the hub never sends its board, answering
 *   only the page's heartbeats: the page stays connecting;
 * - `closed`: it is closed as it opens: the page retries on its backoff,
 *   and says the hub unreachable once its outage grace has passed.
 */
type HubReach = "reached" | "unreached" | "closed";

/** What a story's hub does with what the page asks of it. */
export interface StoryHub {
  /** The person answered on artifact `artifact`'s page: a pick or their words, kept under `key`. */
  answered?: (artifact: string, key: string) => void;
  /** What the board it sends each socket holds, over a board nothing moved on. */
  board?: () => Partial<FrameEnvelope<"instances">["payload"]>;
  /** A command the page sent: what the hub does with it; it is acked `applied` after. */
  command?: (command: CommandEnvelope) => void;
  /** A machine's answer to a control, at once or once it is ready. Absent: null. */
  control?: (machineId: string, method: string, args: unknown[]) => unknown;
  /** A machine's answer to an `fs` op, at once or once it is ready; a throw is the machine's refusal. */
  fs?: (machineId: string, op: string, path: string) => unknown;
  /** The hub's routes the story answers, as MSW's request handlers. */
  http?: RequestHandler[];
  /** How the hub meets the page's socket; reached when unsaid. */
  reach?: HubReach;
  /** The hub's other sockets the story answers (an artifact's comments), as MSW's links' handlers; the page's own socket is this fixture's. */
  sockets?: WebSocketHandler[];
  /** What the hub does with a start: it opens the row, as the hub does when it takes one. */
  spawn?: (machineId: string, start: ClientEnvelope<"spawn">) => unknown;
  /** A session's stream asked for from `afterSeq`: what the hub has of it since. */
  stream?: (ask: StreamSubscribe) => StreamServerMessage;
  /** The story started the page's own client (client.svelte.ts `startClient`): the hub's words go to it, as in the app, never to this fixture's wiring. */
  wired?: true;
}

/**
 * The page's stand: the hub it stands on now and the network taken for it,
 * kept on the page under a symbol of its own, as the interceptors keep the
 * globals they replace: a states file's stories can each load this module
 * afresh, and a second copy taking the network again finds the page's
 * WebSocket already replaced (@mswjs/interceptors PatchesRegistry). The
 * sockets' listeners go on with that one take, and the page may outlive an
 * edit to this module (a design's stage keeps its page), so they answer
 * nothing themselves: each connection goes to the `meet` and `meetDoc` of
 * the copy that stood the hub last.
 */
interface Stand {
  hub: StoryHub;
  meet: typeof meet;
  meetDoc: typeof meetDoc;
  taken: ReturnType<typeof takeNetwork> | null;
}
const STAND = Symbol.for("cawco.story-hub");
const page = globalThis as typeof globalThis & { [STAND]?: Stand };
/** The page's stand, made the first time a story asks for it. */
const standOf = (): Stand => {
  page[STAND] ??= { hub: {}, meet, meetDoc, taken: null };
  return page[STAND];
};

/** The page's socket to the hub, as `connect` dials it. */
const HUB_SOCKET = /\/ws\/dashboard(?:\?|$)/u;

/** This hub's build, as its board names it. */
const BUILD: BuildInfo = { startedAt: 0, version: "story" };

/** The board a socket is owed first: nothing on it the story did not seed. */
const board = (): FrameEnvelope<"instances"> => ({
  verb: "frames",
  machineId: "",
  payload: {
    kind: "instances",
    hubBuild: BUILD,
    hubRun: "story",
    moves: [],
    protocol: WIRE_PROTOCOL,
    pulses: {},
    version: 0,
    ...standOf().hub.board?.(),
  },
});

/** Answers request `requestId` of machine `machineId`, on the socket `reply` sends on, with what `answer` makes of it, or its refusal. */
async function answerAt(
  reply: (message: unknown) => void,
  machineId: string,
  requestId: string,
  answer: () => unknown
): Promise<void> {
  const say = (said: { ok: boolean; result?: unknown; error?: string }) =>
    reply({
      verb: "frames",
      machineId,
      payload: { kind: "control_result", requestId, ...said },
    } satisfies FrameEnvelope<"control_result">);
  try {
    say({ ok: true, result: await answer() });
  } catch (error) {
    say({
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

const isEnvelope = (message: unknown): message is ClientEnvelope =>
  isRecord(message) && typeof message.verb === "string";
const isCommand = (message: unknown): message is CommandEnvelope =>
  isRecord(message) && message.type === "command";
const isHeartbeat = (message: unknown): message is StreamHeartbeat =>
  isRecord(message) && message.type === "heartbeat";
const isSubscribe = (message: unknown): message is StreamSubscribe =>
  isRecord(message) && message.type === "stream.subscribe";

/** One message the page sent, taken as the hub takes it. */
function take(message: unknown, reply: (message: unknown) => void): void {
  const { hub } = standOf();
  if (isHeartbeat(message)) {
    reply({ type: "heartbeat" } satisfies StreamHeartbeat);
    return;
  }
  if (isSubscribe(message)) {
    if (hub.stream) {
      reply(hub.stream(message));
    }
    return;
  }
  if (isCommand(message)) {
    hub.command?.(message);
    reply({
      type: "command.ack",
      commandId: message.commandId,
      stage: "applied",
    } satisfies CommandAck);
    return;
  }
  if (!isEnvelope(message)) {
    return;
  }
  switch (message.verb) {
    case "control": {
      const { payload } = message;
      detach(
        answerAt(reply, message.machineId, payload.requestId, () =>
          hub.control
            ? hub.control(message.machineId, payload.method, payload.args ?? [])
            : null
        ),
        "story hub control"
      );
      return;
    }
    case "fs": {
      const { payload } = message;
      detach(
        answerAt(reply, message.machineId, payload.requestId, () => {
          if (!hub.fs) {
            throw new Error(`ENOENT: ${payload.path} does not exist`);
          }
          return hub.fs(message.machineId, payload.op, payload.path);
        }),
        "story hub fs"
      );
      return;
    }
    case "spawn":
      if (message.requestId) {
        detach(
          answerAt(reply, message.machineId, message.requestId, () =>
            hub.spawn?.(message.machineId, message)
          ),
          "story hub spawn"
        );
      }
      return;
    // No story's page sends a stop.
    case "stop":
      return;
    default:
      unhandled("verb", message);
  }
}

/**
 * This hub's wiring of the page's socket: a command's ack to the ledger and a
 * request's answer to whoever waits on it, as the client's own reader takes
 * them; the board and the rest to nothing, so the stores hold what the story
 * seeded.
 */
const wiring = {
  take: (raw: unknown) => {
    const message = readHubMessage(raw);
    if (!message) {
      return;
    }
    if (!("verb" in message)) {
      handleStreamMessage(streamState, streamHost, message);
    } else if (message.payload.kind === "control_result") {
      const { error, ok, requestId, result } = message.payload;
      settle(requestId, (waiter) =>
        ok ? waiter.resolve(result) : waiter.reject(new Error(error))
      );
    }
  },
  onConnect: [],
  onReturn: [],
  onClose: [],
  onTeardown: [],
  reread: () => Promise.resolve(true),
};

/** A page's end of a socket, as an MSW link hands it to its handler. */
type SocketClient = Parameters<
  Parameters<ReturnType<typeof ws.link>["addEventListener"]>[1]
>[0]["client"];

/**
 * `client`'s socket let go of once it closes, after the page has heard the
 * close. MSW keeps every client a link ever had (its
 * `WebSocketClientManager.runtimeClients`, in 3.0.11 too), a closed one
 * with the socket and its listeners: each story's drawing stayed whole on
 * the sockets it had opened.
 *
 * Its listeners go with a fresh, empty emitter in their place, never a
 * null one: MSW finishes adding a connection after an IndexedDB write
 * (`addConnection` awaits `addClient`, then calls `client.addEventListener`),
 * so a socket that closes first (a story whose hub is `closed`, a story
 * left at once) was emptied before MSW's own listener went on, and that
 * call threw "Cannot read properties of null (reading 'addEventListener')".
 */
export function letGoOnClose(client: SocketClient): void {
  client.addEventListener("close", () => {
    setTimeout(() => {
      for (const held of Reflect.ownKeys(client)) {
        if (held !== "id" && held !== "url") {
          const value: unknown = Reflect.get(client, held);
          Reflect.set(
            client,
            held,
            value instanceof EventTarget ? new EventTarget() : null
          );
        }
      }
    });
  });
}

/** One connection of the page's socket to the hub, answered as the hub answers it; `open` holds it while it stands. */
function meet(client: SocketClient, open: Set<SocketClient>): void {
  open.add(client);
  client.addEventListener("close", () => open.delete(client));
  letGoOnClose(client);
  const reach = standOf().hub.reach ?? "reached";
  if (reach === "closed") {
    client.close();
    return;
  }
  const parts = new WireAssembler();
  const reply = (message: unknown) => client.send(JSON.stringify(message));
  client.addEventListener("message", (event) => {
    // Let go of ({@link hubLetsGo}): nothing it sends arrives.
    if (!open.has(client)) {
      return;
    }
    const message = parts.take(JSON.parse(String(event.data)));
    if (message !== WIRE_PENDING) {
      take(message, reply);
    }
  });
  if (reach === "reached") {
    // Sent once the socket stands open: the board is the hub's first word.
    setTimeout(() => reply(board()));
  }
}

/** The page's socket to the hub: its clients that stand open, and its handler. */
function hubSocket(): { open: Set<SocketClient>; socket: WebSocketHandler } {
  const open = new Set<SocketClient>();
  const socket = ws
    .link(HUB_SOCKET)
    .addEventListener("connection", ({ client }) => {
      standOf().meet(client, open);
    });
  return { open, socket };
}

/** An artifact's doc socket, as `joinArtifact` opens it. */
const DOC_SOCKET = /\/ws\/artifact\/[^/]+\/(?<artifact>[^/?]+)/u;

/** y-websocket's sync message type (its server's `messageSync`, hub artifacts/sync.ts). */
const MESSAGE_SYNC = 0;

/** The page every artifact of a story's hub stands on, by its hash. */
const STORY_PAGE = "0".repeat(64);

/** The doc of artifact `artifact` among `docs`, made the first time it is asked for. */
const docOf = (docs: Map<string, Doc>, artifact: string): Doc => {
  const held = docs.get(artifact);
  if (held) {
    return held;
  }
  const doc = new Doc();
  setMeta(doc, "pageHash", STORY_PAGE);
  doc.getMap("state").observe(({ keysChanged }) => {
    for (const key of keysChanged) {
      standOf().hub.answered?.(artifact, key);
    }
  });
  docs.set(artifact, doc);
  return doc;
};

/** A sync message `write` fills, as the hub frames one. */
const syncMessage = (
  write: (encoder: ReturnType<typeof createEncoder>) => void
) => {
  const encoder = createEncoder();
  writeVarUint(encoder, MESSAGE_SYNC);
  write(encoder);
  return encoder;
};

/** One connection of an artifact's doc socket, synced as the hub syncs it, with the doc `docs` holds for it. */
function meetDoc(client: SocketClient, docs: Map<string, Doc>): void {
  letGoOnClose(client);
  const artifact = DOC_SOCKET.exec(client.url.pathname)?.groups?.artifact;
  if (!artifact) {
    return;
  }
  const doc = docOf(docs, decodeURIComponent(artifact));
  const syncFrom = (bytes: Uint8Array) => {
    const decoder = createDecoder(bytes);
    // Awareness and the hub's own kinds go unanswered, as the hub answers none of them.
    if (readVarUint(decoder) !== MESSAGE_SYNC) {
      return;
    }
    const reply = syncMessage((encoder) =>
      readSyncMessage(decoder, encoder, doc, null)
    );
    // A step 2 or an update the doc took asks nothing back.
    if (length(reply) > 1) {
      client.send(toUint8Array(reply));
    }
  };
  client.addEventListener("message", (event) => {
    const data = event.data as WebSocketData;
    if (data instanceof Blob) {
      detach(
        data.arrayBuffer().then((bytes) => syncFrom(new Uint8Array(bytes))),
        "story hub doc"
      );
    } else if (typeof data !== "string") {
      syncFrom(
        ArrayBuffer.isView(data)
          ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
          : new Uint8Array(data)
      );
    }
  });
  // Sent once the socket stands open, as the hub opens with its step 1.
  setTimeout(() =>
    client.send(
      toUint8Array(syncMessage((encoder) => writeSyncStep1(encoder, doc)))
    )
  );
}

/** The hub's doc sockets, with each artifact's doc by its id: one a page, as the hub keeps one. */
function docSocket(): WebSocketHandler {
  const docs = new Map<string, Doc>();
  return ws.link(DOC_SOCKET).addEventListener("connection", ({ client }) => {
    standOf().meetDoc(client, docs);
  });
}

/**
 * Pictures the story's `http` answers: an `<img>` loads past the
 * interceptors, so its hub route fails on a page with no hub; the failure is
 * taken before the element hears it, the route asked again as a `fetch`, and
 * the picture given to the element. One the story does not answer fails as it
 * did.
 */
function answerPictures(): void {
  const asked = new WeakSet<HTMLImageElement>();
  const answer = async (image: HTMLImageElement) => {
    const response = await fetch(image.src).catch(() => null);
    if (response?.headers.get("content-type")?.startsWith("image/")) {
      image.src = URL.createObjectURL(await response.blob());
    } else {
      image.dispatchEvent(new Event("error"));
    }
  };
  document.addEventListener(
    "error",
    (event) => {
      const image = event.target;
      if (
        image instanceof HTMLImageElement &&
        new URL(image.src, location.href).pathname.startsWith("/api/") &&
        !asked.has(image)
      ) {
        asked.add(image);
        event.stopImmediatePropagation();
        detach(answer(image), "story hub picture");
      }
    },
    true
  );
}

/** Takes the page's network: its socket and its requests, through the interceptors. */
async function takeNetwork() {
  const { open, socket } = hubSocket();
  const doc = docSocket();
  const network = defineNetwork({
    sources: [
      new InterceptorSource({
        interceptors: [new WebSocketInterceptor(), new FetchInterceptor()],
      }),
    ],
    handlers: [socket, doc],
    context: { quiet: true },
    onUnhandledFrame: "bypass",
  });
  await network.enable();
  answerPictures();
  return { doc, network, open, socket };
}

/** How long the page has to come to where a stand leaves it, ms. */
const SETTLE_MS = 5000;

/** Resolves once `now()` holds, or throws `what` once {@link SETTLE_MS} has passed. */
function until(now: () => boolean, what: string): Promise<void> {
  const by = Date.now() + SETTLE_MS;
  return new Promise((resolve, reject) => {
    const look = () => {
      if (now()) {
        resolve();
      } else if (Date.now() > by) {
        reject(new Error(`The story's hub: the page never ${what}.`));
      } else {
        setTimeout(look, 50);
      }
    };
    look();
  });
}

/** Resolves once the page stands where `reach` leaves it. */
function settled(reach: HubReach): Promise<void> {
  switch (reach) {
    case "reached":
      return waitForHub();
    case "unreached":
      openHub();
      return until(
        () => socketOpen() && connectionState.status === "connecting",
        "opened its socket"
      );
    case "closed":
      openHub();
      return until(
        () => connectionState.failed && connectionState.status !== "connected",
        "had its socket closed"
      );
    default:
      return unhandled("reach", reach);
  }
}

/**
 * `handler` answering as the hub does, with its wire on each answer
 * (`HUB_WIRE_HEADER`): without it the page takes the answer for another
 * server's, and says the hub didn't answer (hub-read.ts `fromHub`). An
 * answer that says who gave it keeps its word.
 */
function signed(handler: RequestHandler): RequestHandler {
  const run = handler.run.bind(handler);
  handler.run = async (asked) => {
    const ran = await run(asked);
    const headers = ran?.response?.headers;
    if (
      headers &&
      !(headers.has(HUB_WIRE_HEADER) || headers.has(HUB_UNREACHABLE_HEADER))
    ) {
      headers.set(HUB_WIRE_HEADER, String(WIRE_PROTOCOL));
    }
    return ran;
  };
  return handler;
}

/**
 * Stands the page on `story`'s hub from now on, in place of any before:
 * the network taken once for the page, the socket wired to this hub and
 * opened. A socket the hub before met another way (`reach`) is closed, so
 * the page dials again and meets this one. Resolves once the page stands
 * where `reach` leaves it: the hub reached (its board arrived), the socket
 * open with no board, or the socket closed.
 */
export async function standHub(story: StoryHub): Promise<void> {
  const stand = standOf();
  const reach = story.reach ?? "reached";
  const before = stand.hub.reach ?? "reached";
  stand.hub = story;
  stand.meet = meet;
  stand.meetDoc = meetDoc;
  stand.taken ??= takeNetwork();
  const { doc, network, open, socket } = await stand.taken;
  network.resetHandlers(
    socket,
    doc,
    ...(story.sockets ?? []),
    ...(story.http ?? []).map(signed)
  );
  if (!story.wired) {
    wireHub(wiring);
  }
  if (reach !== before) {
    for (const client of open) {
      client.close();
    }
  }
  await settled(reach);
}

/**
 * The hub the page stands on, meeting the page's sockets another way from now
 * on, as its story goes: turned away from `reached`, the socket open now is
 * closed, as a hub that stops closes it, and each dial after it is met by
 * `reach`; turned back, the page's own next dial finds it.
 */
export async function hubTurns(reach: HubReach): Promise<void> {
  const stand = standOf();
  stand.hub = { ...stand.hub, reach };
  if (reach === "reached") {
    return;
  }
  for (const client of [...((await stand.taken)?.open ?? [])]) {
    client.close();
  }
}

/** A word of the hub's on every socket open now. */
export async function hubSays(message: unknown): Promise<void> {
  for (const client of (await standOf().taken)?.open ?? []) {
    client.send(JSON.stringify(message));
  }
}

/**
 * Each socket open now let go without a close, as a phone lets a suspended
 * page's go: it still reads open on the page, and nothing passes on it
 * either way. The hub answers the page's next dial.
 */
export async function hubLetsGo(): Promise<void> {
  (await standOf().taken)?.open.clear();
}
