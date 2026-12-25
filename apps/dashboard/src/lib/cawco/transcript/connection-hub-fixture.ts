/**
 * The hub a conversation's connection is told on
 * (TranscriptConnection.stories.ts): one conversation on build-box, held as
 * the hub holds one (its rows, its live tail and the numbered events after
 * them), over the page's own client (client.svelte.ts) and socket. Each act
 * here is something that happens to a hub, a machine or a phone, and what
 * the page draws of it is the page's own doing:
 *
 * - `drops`, `blinks`, `returns`: the socket closed, closed for a moment,
 *   and answered again;
 * - `updates`: the restart it announces, then the close;
 * - `machineGoes`, `machineReturns`: the machine's link to the hub, as the
 *   board says it, and a read off it refused as the hub refuses one;
 * - `phoneSleeps`, `phoneWakes`: the connection let go with no close said,
 *   and the page looked at again;
 * - `says`: the agent's turn going on, whoever is there to hear it.
 */
import { detach } from "@cawco/core/detach";
import type { FramePayload } from "@cawco/core/frames";
import { presentPermission } from "@cawco/core/permission-presentation";
import type { InstanceRow, SendPayload } from "@cawco/core/protocol";
import type { UserQuestion } from "@cawco/core/session-messages";
import {
  type CommandEnvelope,
  type SessionStreamEvent,
  type StreamServerMessage,
  WIRE_PROTOCOL,
} from "@cawco/core/stream";
import { HOUR_MS, MINUTE_MS } from "@cawco/core/time";
import { transcriptUserText } from "@cawco/core/transcript-rules";
import type {
  TranscriptBlock,
  TranscriptEvent,
  TranscriptPage,
  TranscriptTail,
} from "@cawco/core/transcript-types";
import { unhandled } from "@cawco/core/unhandled";
import { HttpResponse, http } from "msw";
import {
  partsHub,
  SESSIONS,
  seedParts,
} from "#lib/design-board/parts/fleet.js";
import { newId } from "#lib/platform/id.js";
import { WORKSPACE_PREF } from "#lib/platform/prefs.js";
import { unstore } from "#lib/platform/storage.js";
import { page } from "$app/state";
import { startClient } from "../client.svelte";
import { startPageWorkspace } from "../fixtures/page-workspace";
import { hubLetsGo, hubSays, hubTurns, standHub } from "../hub/hub-fixture";
import { connectionState, startSocket } from "../hub/socket.svelte";
import { MACHINES } from "../sidebar-fixture";
import { boardState, patchBoardRows, rowById } from "../stores/board.svelte";
import { startMinute } from "../stores/clock.svelte";
import { submitCommand } from "../stores/commands.svelte";
import { sessionsState } from "../stores/sessions.svelte";
import { readTranscript } from "../stores/transcript-reads.svelte";
import { workspace } from "../workspace/workspace.svelte";
import {
  CWD,
  FOLD_RESULT,
  FOLDED,
  RUNNING,
  rowsOf,
  SCHEDULED,
  usageConversation,
} from "./connection-words";

const ASK_TOOL = "AskUserQuestion";
const QUESTION_ID = "connection-question";

/** The conversation in front, at work on build-box: one of this story's own, so nothing the page keeps of another's (a draft, a reader's place, a question folded) is part of it. */
const ID = newId();
const [, BUILD] = MACHINES;

/** How the hub answers a read of the conversation: its page, nothing yet, or a refusal. */
type Reads =
  "answered" | "held" | { status: number; code?: string; detail: string };

/** The machine as the hub reads it: linked, or gone, on its way back until `until`. */
type Link = "online" | { until: number | null };

const RESTING: TranscriptTail = {
  busy: false,
  currentTool: null,
  openBlock: null,
  streaming: "",
  streams: {},
  thinkingClosing: false,
  thinkingSince: null,
  thinkingStream: "",
};

/** A promise and what settles it. */
const wait = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

/** Resolves once `now()` holds, `what` said where it never does. */
async function until(now: () => boolean, what: string): Promise<void> {
  const by = Date.now() + 15_000;
  while (!now()) {
    if (Date.now() > by) {
      throw new Error(`The connection's hub: the page never ${what}.`);
    }
    await wait(20);
  }
}

export class ConversationHub {
  #blocks: TranscriptBlock[] = usageConversation(ID);
  #tail: TranscriptTail = { ...RESTING, busy: true, currentTool: RUNNING };
  /** What the hub said after the page a read answers with, numbered from 1 in each of its runs. */
  #events: SessionStreamEvent[] = [];
  #run = 1;
  #version = 1;
  #protocol = WIRE_PROTOCOL;
  #link: Link = "online";
  #reads: Reads = "answered";
  /** Answers each read held, once it may be. */
  readonly #free: (() => void)[] = [];
  #hub: "away" | "up" = "up";
  readonly #stops: (() => void)[] = [];

  /** The page stood on this hub, its conversation in front and nothing of it read. */
  async stand(up = true): Promise<void> {
    this.#hub = up ? "up" : "away";
    // A tab an earlier story left open is no part of this one.
    unstore("local", WORKSPACE_PREF);
    seedParts();
    boardState.asksRead = true;
    this.#seat();
    this.#stops.push(startMinute(), startSocket());
    // Wired for as long as its socket stands, which ends with this story's
    // own modules (socket.svelte.ts, its module's dispose).
    startClient();
    startPageWorkspace();
    for (const id of [SESSIONS.working, SESSIONS.long, ID]) {
      workspace.reveal(id);
    }
    await standHub({
      ...partsHub,
      wired: true,
      reach: up ? "reached" : "closed",
      board: () => this.#board(),
      command: (command) => this.#takes(command),
      stream: ({ afterSeq = this.#seq() }) => this.#since(afterSeq),
      http: [
        http.get(`*/api/instances/${ID}/transcript`, () => this.#read()),
        // No page of its waits on a pick: what waits on the person is known.
        http.get("*/api/instances/:id/parked", () =>
          HttpResponse.json({ items: [] })
        ),
        ...(partsHub.http ?? []),
      ],
    });
  }

  leave(): void {
    for (const stop of this.#stops.reverse()) {
      stop();
    }
  }

  /** The conversation read into the page, as a tab that was open before this moment holds it. */
  async read(): Promise<void> {
    await readTranscript(ID, "open");
  }

  /* --- The hub --------------------------------------------------------- */

  /** The hub stops answering: the socket closes, and each try after it fails. */
  async drops(): Promise<void> {
    this.#hub = "away";
    this.#letReads();
    await hubTurns("closed");
    await until(() => connectionState.failed, "heard the hub drop");
  }

  /** The socket closes once, on a hub that is still there. */
  async blinks(): Promise<void> {
    await hubTurns("closed");
    await hubTurns("reached");
  }

  /** The hub answers the page's next try. */
  async returns(): Promise<void> {
    this.#hub = "up";
    await hubTurns("reached");
    await until(
      () => connectionState.status === "connected",
      "reached the hub again"
    );
  }

  /** The hub says it restarts for an update, back within `withinMs`, and goes. */
  async updates(withinMs = 5 * MINUTE_MS): Promise<void> {
    await this.#frame({
      kind: "hub.restart",
      restart: { reason: "update", version: "2026.12.4", withinMs },
    });
    await until(() => connectionState.restart !== null, "heard of the update");
    await this.drops();
  }

  /** The hub is back as another process: its streams number from 1 again, and it holds no transcript its machine hasn't sent. */
  async restarted(link: Link = "online"): Promise<void> {
    this.#run += 1;
    this.#events = [];
    this.#link = link;
    await this.returns();
  }

  /** The hub is back on a build whose wire this page is too old to read. */
  async outgrowsPage(): Promise<void> {
    this.#protocol = WIRE_PROTOCOL + 1;
    await this.returns();
  }

  /* --- Its reads ------------------------------------------------------- */

  holdsReads(): void {
    this.#reads = "held";
  }

  refusesReads(status: number, detail: string, code?: string): void {
    this.#reads = { status, detail, ...(code ? { code } : {}) };
    this.#letReads();
  }

  answersReads(): void {
    this.#reads = "answered";
    this.#letReads();
  }

  /* --- The machine ------------------------------------------------------ */

  /** build-box's link to the hub goes: on its way back for `windowMs`, or offline with none. */
  async machineGoes(windowMs: number | null = null): Promise<void> {
    this.#link = { until: windowMs === null ? null : Date.now() + windowMs };
    this.#letReads();
    await this.#boardMoves();
  }

  async machineReturns(): Promise<void> {
    this.#link = "online";
    await this.#boardMoves();
  }

  /* --- The phone -------------------------------------------------------- */

  /** The phone is locked: its connection goes, and the page hears nothing of it. */
  async phoneSleeps(): Promise<void> {
    await hubLetsGo();
  }

  /** The page is looked at again. */
  phoneWakes(): void {
    window.dispatchEvent(new Event("focus"));
  }

  /** The person scrolls up to where the conversation starts, once it is drawn. */
  async scrollsToStart(): Promise<void> {
    const drawn = () =>
      document
        .querySelector("[data-transcript-shown]")
        ?.closest('[data-slot="tr"]');
    await until(() => !!drawn(), "drew the conversation");
    const pane = drawn();
    pane?.dispatchEvent(new WheelEvent("wheel", { deltaY: -9000 }));
    pane?.scrollTo({ top: 0 });
  }

  /* --- The conversation -------------------------------------------------- */

  /** The command under way ends and the agent reports it, its turn over. */
  async folds(): Promise<void> {
    const { said } = rowsOf(ID);
    const running = this.#blocks.find(
      ({ toolCallId }) => toolCallId === RUNNING.toolId
    );
    await this.says([
      ...(running
        ? [
            {
              type: "block.update" as const,
              block: {
                ...running,
                metadata: {
                  ...running.metadata,
                  toolStatus: "success" as const,
                  toolResult: FOLD_RESULT,
                },
              },
            },
          ]
        : []),
      { type: "block.append", block: said("folded", "assistant", FOLDED) },
      { type: "tail", tail: RESTING },
    ]);
  }

  /** The agent asks the person, its turn parked on the answer. */
  async asks(question: UserQuestion): Promise<void> {
    const input = { questions: [question] };
    await this.#frame({
      kind: "permission_request",
      instanceId: ID,
      requestId: QUESTION_ID,
      harness: "claude",
      input,
      toolName: ASK_TOOL,
      raisedAt: Date.now(),
      presentation: presentPermission(ASK_TOOL, input, {
        asker: "Claude Code",
        project: "cockpit",
        current: () => undefined,
        memory: () => undefined,
        projectName: () => undefined,
      }),
    });
    await until(
      () => (sessionsState.sessions[ID]?.pending.length ?? 0) > 0,
      "heard the question"
    );
  }

  /** Its question is answered, from another screen. */
  async answered(): Promise<void> {
    await this.#frame({
      kind: "permission_settled",
      instanceId: ID,
      requestId: QUESTION_ID,
      outcome: "answered",
    });
    await until(
      () => sessionsState.sessions[ID]?.pending.length === 0,
      "heard the answer"
    );
  }

  /** The person's message, sent from the page as its composer sends one. */
  sends(text: string): void {
    submitCommand(ID, BUILD, {
      kind: "send",
      intent: { text, extras: {} },
    });
  }

  /** `events` said on the conversation's stream, kept for a page that isn't there. */
  async says(events: TranscriptEvent[]): Promise<void> {
    for (const event of events) {
      this.#keep(event);
    }
    const event: SessionStreamEvent = {
      seq: this.#seq() + 1,
      sessionId: ID,
      frame: { kind: "transcript", instanceId: ID, events },
    };
    this.#events.push(event);
    if (this.#hub === "up") {
      await hubSays({ type: "stream.event", event });
    }
  }

  /* --- What it holds ----------------------------------------------------- */

  #seq(): number {
    return this.#events.at(-1)?.seq ?? 0;
  }

  #since(afterSeq: number): StreamServerMessage {
    return {
      type: "stream.backlog",
      sessionId: ID,
      events: this.#events.filter(({ seq }) => seq > afterSeq),
    };
  }

  #keep(event: TranscriptEvent): void {
    switch (event.type) {
      case "block.append":
        this.#blocks = [...this.#blocks, event.block];
        return;
      case "block.update":
        this.#blocks = this.#blocks.map((block) =>
          block.id === event.block.id ? event.block : block
        );
        return;
      case "tail":
        this.#tail = { ...this.#tail, ...event.tail };
        return;
      // Nothing here says these.
      case "block.insert":
      case "block.remove":
      case "branch":
      case "facts":
      case "queue":
      case "send":
      case "tail.append":
        return;
      default:
        unhandled("transcript event", event);
    }
  }

  /** A command off the page's socket: a send is read by the agent, which answers it. */
  #takes(command: CommandEnvelope): void {
    if (command.kind === "send") {
      detach(this.#answers(command), "the connection's hub answers a send");
    }
  }

  async #answers(command: CommandEnvelope): Promise<void> {
    const { message } = command.payload as SendPayload;
    const { said } = rowsOf(ID);
    const uuid = message.uuid ?? command.commandId;
    await this.says([
      {
        type: "block.append",
        block: {
          ...said("sent", "user", transcriptUserText(message.message) ?? ""),
          id: uuid,
        },
      },
      { type: "tail", tail: { ...RESTING, busy: true } },
    ]);
    await wait(600);
    await this.says([
      {
        type: "block.append",
        block: said("scheduled", "assistant", SCHEDULED),
      },
      { type: "tail", tail: RESTING },
    ]);
  }

  #letReads(): void {
    for (const free of this.#free.splice(0)) {
      free();
    }
  }

  async #read(): Promise<Response> {
    if (this.#reads === "held") {
      await new Promise<void>((resolve) => this.#free.push(resolve));
    }
    if (this.#hub === "away") {
      return HttpResponse.error();
    }
    const reads = this.#reads;
    if (typeof reads === "object") {
      return HttpResponse.json(
        {
          title: "Refused",
          status: reads.status,
          detail: reads.detail,
          machineId: BUILD,
          harness: "claude",
          ...(reads.code ? { code: reads.code } : {}),
        },
        { status: reads.status }
      );
    }
    if (this.#link !== "online") {
      const { until: back } = this.#link;
      const left = back === null ? 0 : back - Date.now();
      return HttpResponse.json(
        {
          title: "Service Unavailable",
          status: 503,
          code: "machine-away",
          detail: "build-box isn't connected.",
          machineId: BUILD,
        },
        {
          status: 503,
          headers: {
            "X-Cawco-Machine": BUILD,
            ...(left > 0
              ? {
                  "X-Cawco-Machine-State": "reconnecting",
                  "Retry-After": String(Math.ceil(left / 1000)),
                }
              : {}),
          },
        }
      );
    }
    return HttpResponse.json({
      blocks: this.#blocks,
      branches: [],
      cursor: null,
      hubRun: this.#runName(),
      seq: this.#seq(),
      tail: this.#tail,
      where: {
        cwd: CWD,
        harness: "claude",
        machineId: BUILD,
        sessionKey: ID,
      },
    } satisfies TranscriptPage);
  }

  #runName(): string {
    return `run-${this.#run}`;
  }

  #frame(payload: FramePayload): Promise<void> {
    return hubSays({ verb: "frames", machineId: BUILD, payload });
  }

  /** The conversation's session as the board lists it: at work, or unknown while its machine is away (hub board.ts `withSessionPresence`). */
  #row(): InstanceRow {
    const like = rowById(SESSIONS.working);
    if (!like) {
      throw new Error("The connection's hub: the fleet was never seeded.");
    }
    return {
      ...like,
      id: ID,
      sessionId: ID,
      title: "Write one usage row per turn",
      runningDelegates: 0,
      cwd: CWD,
      status: this.#link === "online" ? "running" : "unknown",
      turnEndedAt: null,
      wroteAt: Date.now() - 3 * MINUTE_MS,
      updatedAt: Date.now() - 2 * MINUTE_MS,
      createdAt: Date.now() - HOUR_MS,
    };
  }

  /** What moved on the board: the conversation's session, and build-box's status. */
  #moved() {
    const link = this.#link;
    return {
      sessions: { upserts: [this.#row()], removed: [] },
      machineStatus: {
        upserts: [
          {
            machineId: BUILD,
            lastSeenAt: Date.now(),
            status: link === "online" ? "online" : "offline",
            reconnectingUntil: link === "online" ? null : link.until,
          },
        ],
        removed: [],
      },
    };
  }

  /**
   * The board as a socket is owed it: what moved since the one the page
   * holds (the parts' fleet), its machines' facts beside it, which the page
   * puts each machine's row together from.
   */
  #board() {
    const { machineStatus, sessions } = this.#moved();
    const others = this.#machines.filter(
      ({ machineId }) => machineId !== BUILD
    );
    return {
      hubRun: this.#runName(),
      protocol: this.#protocol,
      since: 0,
      version: this.#version,
      // Its facts alone: the page lays them over its status.
      machines: {
        upserts: this.#machines.map(({ status: _live, ...facts }) => facts),
        removed: [],
      },
      machineStatus: {
        upserts: [
          ...others.map(({ machineId, status }) => ({
            machineId,
            status,
            lastSeenAt: Date.now(),
          })),
          ...machineStatus.upserts,
        ],
        removed: [],
      },
      sessions,
    };
  }

  /** The fleet's machines, as seeded. */
  #machines: (typeof boardState)["machines"] = [];

  /** The conversation's own address in front, and the fleet's machines kept as the hub's own. */
  #seat(): void {
    this.#machines = boardState.machines.map((machine) => ({ ...machine }));
    patchBoardRows([this.#row()], []);
    Object.assign(page, {
      url: new URL(
        `/session/${ID}`,
        globalThis.location?.origin ?? "http://localhost/"
      ),
    });
  }

  async #boardMoves(): Promise<void> {
    this.#version += 1;
    await this.#frame({
      kind: "board",
      version: this.#version,
      ...this.#moved(),
    });
  }
}
