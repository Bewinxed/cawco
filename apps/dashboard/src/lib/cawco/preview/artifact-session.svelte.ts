/**
 * The store of a pane that shows one artifact outside a conversation
 * (pane-fleet.ts): a task's review (tasks/stage/ArtifactStage.svelte) and
 * an artifact's own tab (routes/preview/[id]). The one session that made
 * the artifact, followed on the hub's `ARTIFACT_SESSION_PATH` socket, which
 * the host opens by the artifact alone as it starts: the hub names the
 * session in each frame, so no read of the artifact waits before it, and
 * whatever the session's own panel shows, the host shows its own artifact.
 * It reads nothing of the fleet store, so the tab loads none of it.
 *
 * The hub sends the whole frame on open and on every change; a socket that
 * drops opens again, and the next frame is the whole of it again. A socket
 * the hub refuses (ARTIFACT_SESSION_REFUSED: the device is not paired, the
 * artifact is gone) is opened no more, and the host says the hub's reason.
 */

import {
  ARTIFACT_ANSWER,
  ARTIFACT_SESSION_PATH,
  ARTIFACT_SESSION_REFUSED,
  type ArtifactAnswer,
} from "@cawco/core/artifact-session";
import { type BackoffPolicy, backoffWait } from "@cawco/core/backoff";
import type { Bounded } from "@cawco/core/bounded";
import type { ListedBrowser } from "@cawco/core/browser";
import { detach } from "@cawco/core/detach";
import type { ArtifactSessionFrame } from "@cawco/core/frames";
import type { FsEntry, FsPayload } from "@cawco/core/protocol";
import { artifactSessionWords } from "@cawco/core/words/artifact-session";
import { z } from "zod";
import { ArtifactSessionHeardSchema } from "#lib/cawco/stored-shapes.js";
import type { FolderReader } from "#lib/components/features/DirectoryPicker.svelte";
import { newId } from "../../platform/id";
import { bringPageKey, socketProtocols } from "../../platform/page-key";
import { rowHref } from "../links";
import { TRY_AGAIN, unansweredWords } from "../unanswered";
import { LATE_MS } from "./late";
import type {
  PaneFleet,
  PaneLinks,
  PaneMachine,
  PanePreview,
  PaneQuestion,
  PaneSession,
} from "./pane-fleet";
import { socketAhead } from "./tab-ahead";

/** How often the tab asks the hub whether the socket still carries. Our call, as the fleet socket's beat. */
const BEAT_MS = 15_000;
/** Silence after which the socket is called dead and opened again. Our call: two beats and a margin. */
const DEAD_MS = 40_000;
/**
 * How long a socket has to open and say its first frame, which the hub
 * sends as it opens: 5 to 10 s, then another is opened. Each that said none
 * in a row has twice the last one's, for a link that is only slow.
 * A handshake nobody answered held the tab on its bones for 45 s, and a
 * socket that answered its beats and never said a frame, for good. Our call.
 */
const FIRST_FRAMES = { firstMs: 10_000, mostMs: DEAD_MS };
/** Opening again after a drop: from 0.5 s, doubling to 10 s. Our call. */
const REOPENS: BackoffPolicy = {
  firstMs: 500,
  mostMs: 10_000,
  giveUp: {
    never:
      "a pane outside a conversation reads its session on this socket alone; it ends when its host does",
  },
};
/** `event`, a socket's, as one that can be dispatched: an event is dispatched once. */
const again = (event: Event): Event => {
  if (event instanceof MessageEvent) {
    return new MessageEvent(event.type, { data: event.data });
  }
  return event instanceof CloseEvent
    ? new CloseEvent(event.type, { code: event.code, reason: event.reason })
    : new Event(event.type);
};
/** The close codes the hub refuses this socket with. */
const REFUSALS = new Set<number>(Object.values(ARTIFACT_SESSION_REFUSED));

const FsEntriesSchema = z.array(
  z.object({
    kind: z.enum(["dir", "file"]),
    name: z.string(),
    size: z.number(),
  })
) satisfies z.ZodType<FsEntry[]>;

interface Waiter {
  /** No answer came: the machine's beats stopped naming the ask (core frames.ts `lapsed`). */
  lapse: (missed: { after: number; reason: "timeout" | "dead" }) => void;
  reject: (error: Error) => void;
  resolve: (result: unknown) => void;
}

/** What the hub sends on this socket: the frame, a beat's answer, and an `fs` ask's reply or refusal. */
export type ArtifactSessionHeard =
  | ArtifactSessionFrame
  | { type: "heartbeat" }
  | {
      payload:
        | {
            error?: string;
            kind: "control_result";
            lapsed?: { after: number; reason: "timeout" | "dead" };
            ok: boolean;
            result?: unknown;
          }
        | { kind: "error"; message: string };
      requestId?: string;
      verb: "frames";
    };

export class ArtifactSession implements PaneFleet {
  /** How a framed page's links read and open, as the host that follows this session has them. */
  readonly links: PaneLinks;
  /** A browser's view, where the host loads the app's socket. */
  readonly browserView?: PaneFleet["browserView"];
  /** The host holds the app's conversations, which take a canvas back. */
  readonly composers: boolean;
  /**
   * A thread's open questions, where the host holds the fleet's asks (a
   * task's stage, in the app); none in an artifact's own tab, which follows
   * this socket alone.
   */
  readonly threadQuestions?: PaneFleet["threadQuestions"];
  /** What a host in the app holds beside its conversations: Caw's switch, a design's open question, a decision page's foot. */
  readonly wakeCaw?: PaneFleet["wakeCaw"];
  readonly changing?: PaneFleet["changing"];
  readonly decisionFoot?: PaneFleet["decisionFoot"];

  /** Follows one session for a host: the app's task stage or a phone's decision sheet, or an artifact's own tab, each with what it reads beyond this socket. */
  constructor(
    host: Pick<
      PaneFleet,
      | "browserView"
      | "changing"
      | "composers"
      | "decisionFoot"
      | "links"
      | "threadQuestions"
      | "wakeCaw"
    >
  ) {
    this.browserView = host.browserView;
    this.composers = host.composers;
    this.links = host.links;
    this.threadQuestions = host.threadQuestions;
    this.wakeCaw = host.wakeCaw;
    this.changing = host.changing;
    this.decisionFoot = host.decisionFoot;
  }

  #heard = $state<ArtifactSessionFrame | null>(null);
  /**
   * The panel as the pane holds it: the hub's frame, merged while its
   * revision stands (the page's title and capture the pane wrote stay), and
   * kept, closed, once the hub says it shows nothing.
   */
  #preview = $state<PanePreview | undefined>(undefined);
  /** Why the hub refused the socket, in its words; null while it has not. */
  #refused = $state<string | null>(null);
  /** A socket ended with no frame yet of the artifact followed, {@link LATE_MS} or longer after it was: the host says so, with its way on. */
  #late = $state(false);
  /** When it was followed, ms epoch. */
  #since = 0;
  /** The socket's wait for its first frame ({@link FIRST_FRAMES}). */
  #first: ReturnType<typeof setTimeout> | undefined;
  #socket: WebSocket | null = null;
  #ended = false;
  #tries = 0;
  /** This tab brought its page's key, once: a refusal after it stands. */
  #keyBrought = false;
  #beat: ReturnType<typeof setInterval> | undefined;
  #retry: ReturnType<typeof setTimeout> | undefined;
  #lastHeard = 0;
  readonly #asks = new Map<string, Waiter>();

  /** Follows the session that made artifact `artifactId`, from its first frame. */
  follow(artifactId: string): void {
    this.end();
    this.#ended = false;
    this.#tries = 0;
    this.#heard = null;
    this.#preview = undefined;
    this.#refused = null;
    this.#since = Date.now();
    this.#open(encodeURIComponent(artifactId));
  }

  /** The session followed, as the hub's last frame names it; null until its first frame. */
  get instanceId(): string | null {
    return this.#heard?.instanceId ?? null;
  }

  /** Why the hub refused the tab's socket (a pairing removed, the artifact deleted); null until it does. */
  get refused(): string | null {
    return this.#refused;
  }

  /** The hub hasn't said the artifact's first frame, long after it does: it is asked again by itself, and at once by {@link follow}. */
  get late(): boolean {
    return this.#late;
  }

  /** Whether the host stopped following, asked again after a wait. */
  readonly #over = (): boolean => this.#ended;

  /** Stops following: the socket closes, and nothing opens it again. */
  end(): void {
    this.#ended = true;
    this.#late = false;
    clearTimeout(this.#first);
    clearInterval(this.#beat);
    clearTimeout(this.#retry);
    this.#socket?.close();
    this.#socket = null;
    for (const [id, waiter] of this.#asks) {
      waiter.reject(
        new Error("The artifact's pane closed before its machine answered.")
      );
      this.#asks.delete(id);
    }
  }

  preview = (instanceId: string): PanePreview | undefined =>
    instanceId === this.instanceId ? this.#preview : undefined;

  session = (instanceId: string): PaneSession | undefined =>
    instanceId === this.instanceId
      ? (this.#heard?.session ?? undefined)
      : undefined;

  browser = (instanceId: string): ListedBrowser | null =>
    instanceId === this.instanceId ? (this.#heard?.browser ?? null) : null;

  /** The tab's questions are those on its own artifact, which the hub sends whole. */
  questions = (_artifactId: string): readonly PaneQuestion[] =>
    this.#heard?.questions ?? [];

  /** His picks, on this socket: the hub takes them from his own tab alone (core `ARTIFACT_ANSWER`). */
  answerQuestion = (
    question: PaneQuestion,
    answers: Record<string, string>
  ): void => {
    this.#socket?.send(
      JSON.stringify({
        type: ARTIFACT_ANSWER,
        requestId: question.requestId,
        answers,
      } satisfies ArtifactAnswer)
    );
  };

  get machines(): readonly PaneMachine[] {
    return this.#heard?.machines ?? [];
  }

  working = (instanceId: string): boolean =>
    instanceId === this.instanceId && (this.#heard?.working ?? false);

  sessionHref = (instanceId: string): string => rowHref(instanceId);

  /**
   * Closes nothing: the stage shows its own artifact (hub server.ts
   * `tabTarget`), never its session's panel, and draws it inset, with no
   * Close.
   */
  closePreview = (): void => undefined;

  readonly folders: FolderReader = {
    list: (machineId, path) =>
      this.#fs(machineId, "list", path, FsEntriesSchema),
    unanswered: (machineId, missed) => this.#didntAnswer(machineId, missed),
    // The tab knows one session: on its machine, the picker opens on its folder.
    recent: (machineId) =>
      this.#heard?.session?.machineId === machineId
        ? this.#heard.session.cwd
        : null,
  };

  #open(path: string): void {
    const at = `${ARTIFACT_SESSION_PATH}${path}`;
    // The one the tab's own HTML opened, with what it has heard; else one of its own.
    const early = socketAhead(decodeURIComponent(path));
    const scheme = location.protocol === "https:" ? "wss:" : "ws:";
    const socket =
      early?.ws ??
      new WebSocket(`${scheme}//${location.host}${at}`, socketProtocols());
    this.#socket = socket;
    // Watched from its first moment: a handshake nobody answers is held for
    // minutes by a browser, and nothing else is tried meanwhile.
    this.#lastHeard = Date.now();
    clearTimeout(this.#first);
    this.#first = setTimeout(
      () => socket.close(),
      backoffWait(FIRST_FRAMES, this.#tries + 1)
    );
    clearInterval(this.#beat);
    this.#beat = setInterval(() => {
      if (Date.now() - this.#lastHeard > DEAD_MS) {
        socket.close();
        return;
      }
      if (socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ type: "heartbeat" }));
      }
    }, BEAT_MS);
    socket.addEventListener("open", () => {
      this.#lastHeard = Date.now();
    });
    socket.addEventListener("message", (event) => {
      this.#lastHeard = Date.now();
      const heard = ArtifactSessionHeardSchema.safeParse(
        JSON.parse(String(event.data))
      );
      if (heard.success) {
        this.#take(heard.data);
      }
    });
    socket.addEventListener("close", (event) => {
      if (this.#socket !== socket || this.#ended) {
        return;
      }
      clearInterval(this.#beat);
      clearTimeout(this.#first);
      this.#socket = null;
      // What it asked is answered on the socket it asked on, or never.
      for (const [id, waiter] of this.#asks) {
        waiter.reject(new Error(artifactSessionWords.hubNotLinked));
        this.#asks.delete(id);
      }
      // A refusal stays true until the person acts: opening again would be
      // refused again, and the tab would never say why.
      // But for a browser whose page may still bring its key (page-key.ts).
      if (REFUSALS.has(event.code)) {
        if (
          event.code === ARTIFACT_SESSION_REFUSED.unpaired &&
          !this.#keyBrought
        ) {
          this.#keyBrought = true;
          detach(
            bringPageKey().then((brought) => {
              if (this.#over() || this.#socket) {
                return;
              }
              if (brought) {
                this.#open(path);
                return;
              }
              this.#refused = event.reason;
              this.end();
            }),
            "bringPageKey"
          );
          return;
        }
        this.#refused = event.reason;
        this.end();
        return;
      }
      this.#tries += 1;
      this.#late = !this.#heard && Date.now() - this.#since > LATE_MS;
      this.#retry = setTimeout(
        () => this.#open(path),
        backoffWait(REOPENS, this.#tries)
      );
    });
    // Heard before this listened: said to it now, in order.
    for (const event of early?.heard ?? []) {
      socket.dispatchEvent(again(event));
    }
  }

  #take(heard: ArtifactSessionHeard): void {
    if ("type" in heard) {
      if (heard.type === "artifact.session") {
        // Only a frame says the socket serves: one that opens and says none is tried ever less often.
        this.#tries = 0;
        this.#late = false;
        clearTimeout(this.#first);
        this.#heard = heard;
        this.#keepPreview(heard.preview);
      }
      return;
    }
    const waiter = heard.requestId
      ? this.#asks.get(heard.requestId)
      : undefined;
    if (!(waiter && heard.requestId)) {
      return;
    }
    this.#asks.delete(heard.requestId);
    const { payload } = heard;
    if (payload.kind === "error") {
      waiter.reject(new Error(payload.message));
    } else if (payload.lapsed) {
      waiter.lapse(payload.lapsed);
    } else if (payload.ok) {
      waiter.resolve(payload.result);
    } else {
      waiter.reject(
        new Error(payload.error ?? artifactSessionWords.folderRefused)
      );
    }
  }

  /** The fleet store's rule for a preview frame (stores/previews.svelte.ts `takePreview`), for one session. */
  #keepPreview(frame: ArtifactSessionFrame["preview"]): void {
    const previous = this.#preview;
    if (!frame) {
      if (previous && previous.state !== "closed") {
        this.#preview = { ...previous, state: "closed" };
      }
      return;
    }
    const next = {
      ...(previous?.revision === frame.revision ? previous : {}),
      ...frame,
      // The hub's word on whether it can be shown is each frame's whole.
      unavailable: frame.unavailable,
    };
    if (JSON.stringify(previous) !== JSON.stringify(next)) {
      this.#preview = next;
    }
  }

  /**
   * One `fs` ask of a machine, over this socket, answered by its `requestId`;
   * `unanswered` when the hub says none came.
   */
  #fs<T>(
    machineId: string,
    op: FsPayload["op"],
    path: string,
    answer: z.ZodType<T>
  ): Promise<Bounded<T>> {
    const socket = this.#socket;
    if (socket?.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error(artifactSessionWords.hubNotLinked));
    }
    const requestId = newId();
    const payload: FsPayload = { requestId, op, path };
    // The hub answers every ask it forwards: the machine's answer, or that
    // none came once its beats stopped naming it (`lapsed`).
    return new Promise<Bounded<T>>((resolve, reject) => {
      this.#asks.set(requestId, {
        resolve: (result) => {
          const read = answer.safeParse(result);
          if (read.success) {
            resolve({ kind: "answered", value: read.data });
          } else {
            reject(read.error);
          }
        },
        lapse: (missed) => resolve({ kind: "unanswered", ...missed }),
        reject,
      });
      socket.send(
        JSON.stringify({ verb: "fs", machineId, requestId, payload })
      );
    });
  }

  /** What the tab says when `machineId` didn't answer in time, in the fleet store's words (unanswered.ts). */
  #didntAnswer(machineId: string, missed: { after: number }): string {
    const machine = this.#heard?.machines.find(
      (one) => one.machineId === machineId
    );
    return unansweredWords({
      machine: machine?.hostname || machineId,
      online: machine?.online ?? false,
      after: missed.after,
      missed: "the folder's listing didn't come back",
      again: TRY_AGAIN,
    });
  }
}
