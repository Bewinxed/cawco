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
 *   seeded them, as this hub's wiring takes no board into them;
 * - a heartbeat is answered with one;
 * - a command (`type: "command"`) goes to the story's `command`, then is
 *   acked `applied`, as the hub acks a command its machine carried out;
 * - a control, an `fs` op and a start (`verb: "control" | "fs" | "spawn"`)
 *   are answered by the story's `control`, `fs` and `spawn`, at the request
 *   they answer (socket.svelte.ts `settle`, as the page's own reader
 *   settles a `control_result`): a throw refuses it in its words;
 * - the story's `http` handlers answer the hub's routes they name, and
 *   every other request goes on as it was.
 *
 * Each story's hub replaces the one before (`standHub`), on one network and
 * one socket for the page.
 */

import { detach } from "@cawco/core/detach";
import type { ClientEnvelope, FrameEnvelope } from "@cawco/core/envelopes";
import { isRecord } from "@cawco/core/is-record";
import type { BuildInfo } from "@cawco/core/protocol";
import {
  type CommandAck,
  type CommandEnvelope,
  type StreamHeartbeat,
  WIRE_PROTOCOL,
} from "@cawco/core/stream";
import { unhandled } from "@cawco/core/unhandled";
import { WIRE_PENDING, WireAssembler } from "@cawco/core/wire";
import { FetchInterceptor } from "@mswjs/interceptors/fetch";
import { WebSocketInterceptor } from "@mswjs/interceptors/WebSocket";
import { type RequestHandler, type WebSocketHandler, ws } from "msw";
import { defineNetwork, InterceptorSource } from "msw/experimental";
import { streamHost, streamState } from "../stores/ledger.svelte";
import { handleStreamMessage } from "../stream";
import { readHubMessage } from "./hub-message";
import { settle, waitForHub, wireHub } from "./socket.svelte";

/** What a story's hub does with what the page asks of it. */
export interface StoryHub {
  /** A command the page sent: what the hub does with it; it is acked `applied` after. */
  command?: (command: CommandEnvelope) => void;
  /** A machine's answer to a control, at once or once it is ready. Absent: null. */
  control?: (machineId: string, method: string, args: unknown[]) => unknown;
  /** A machine's answer to an `fs` op, at once or once it is ready; a throw is the machine's refusal. */
  fs?: (machineId: string, op: string, path: string) => unknown;
  /** The hub's routes the story answers, as MSW's request handlers. */
  http?: RequestHandler[];
  /** What the hub does with a start: it opens the row, as the hub does when it takes one. */
  spawn?: (machineId: string, start: ClientEnvelope<"spawn">) => unknown;
}

/** The hub the page stands on now. */
/**
 * The page's stand: the hub it stands on now and the network taken for it,
 * kept on the page under a symbol of its own, as the interceptors keep the
 * globals they replace: a states file's stories can each load this module
 * afresh, and a second copy taking the network again finds the page's
 * WebSocket already replaced (@mswjs/interceptors PatchesRegistry).
 */
interface Stand {
  hub: StoryHub;
  taken: ReturnType<typeof takeNetwork> | null;
}
const STAND = Symbol.for("cawco.story-hub");
const page = globalThis as typeof globalThis & { [STAND]?: Stand };
/** The page's stand, made the first time a story asks for it. */
const standOf = (): Stand => {
  page[STAND] ??= { hub: {}, taken: null };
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
  },
});

/** Answers the request `requestId` waits on with what `answer` makes of it, or its refusal. */
async function answerAt(
  requestId: string,
  answer: () => unknown
): Promise<void> {
  try {
    const result = await answer();
    settle(requestId, (waiter) => waiter.resolve(result));
  } catch (error) {
    settle(requestId, (waiter) =>
      waiter.reject(error instanceof Error ? error : new Error(String(error)))
    );
  }
}

const isEnvelope = (message: unknown): message is ClientEnvelope =>
  isRecord(message) && typeof message.verb === "string";
const isCommand = (message: unknown): message is CommandEnvelope =>
  isRecord(message) && message.type === "command";
const isHeartbeat = (message: unknown): message is StreamHeartbeat =>
  isRecord(message) && message.type === "heartbeat";

/** One message the page sent, taken as the hub takes it. */
function take(message: unknown, reply: (message: unknown) => void): void {
  const { hub } = standOf();
  if (isHeartbeat(message)) {
    reply({ type: "heartbeat" } satisfies StreamHeartbeat);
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
        answerAt(payload.requestId, () =>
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
        answerAt(payload.requestId, () => {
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
          answerAt(message.requestId, () =>
            hub.spawn?.(message.machineId, message)
          ),
          "story hub spawn"
        );
      }
      return;
    // A passkey advert and a stop: no story's page sends either.
    case "frames":
    case "stop":
      return;
    default:
      unhandled("verb", message);
  }
}

/**
 * This hub's wiring of the page's socket: a command's ack to the ledger,
 * as the client's own reader takes it; the board and the rest to nothing,
 * so the stores hold what the story seeded.
 */
const wiring = {
  take: (raw: unknown) => {
    const message = readHubMessage(raw);
    if (message && !("verb" in message)) {
      handleStreamMessage(streamState, streamHost, message);
    }
  },
  onConnect: [],
  onClose: [],
  onTeardown: [],
  reread: () => Promise.resolve(true),
};

/** The page's socket to the hub, answered as the hub answers it. */
const hubSocket = (): WebSocketHandler =>
  ws.link(HUB_SOCKET).addEventListener("connection", ({ client }) => {
    const parts = new WireAssembler();
    const reply = (message: unknown) => client.send(JSON.stringify(message));
    client.addEventListener("message", (event) => {
      const message = parts.take(JSON.parse(String(event.data)));
      if (message !== WIRE_PENDING) {
        take(message, reply);
      }
    });
    // Sent once the socket stands open: the board is the hub's first word.
    setTimeout(() => reply(board()));
  });

/** Takes the page's network: its socket and its requests, through the interceptors. */
async function takeNetwork() {
  const socket = hubSocket();
  const network = defineNetwork({
    sources: [
      new InterceptorSource({
        interceptors: [new WebSocketInterceptor(), new FetchInterceptor()],
      }),
    ],
    handlers: [socket],
    context: { quiet: true },
    onUnhandledFrame: "bypass",
  });
  await network.enable();
  return { network, socket };
}

/**
 * Stands the page on `story`'s hub from now on, in place of any before:
 * the network taken once for the page, the socket wired to this hub and
 * opened. Resolves once the page has the hub reached: its board arrived.
 */
export async function standHub(story: StoryHub): Promise<void> {
  const stand = standOf();
  stand.hub = story;
  stand.taken ??= takeNetwork();
  const { network, socket } = await stand.taken;
  network.resetHandlers(socket, ...(story.http ?? []));
  wireHub(wiring);
  await waitForHub();
}
