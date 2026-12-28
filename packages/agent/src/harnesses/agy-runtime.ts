/**
 * An Antigravity session as its host runs it (agy-host.ts): Google's `agy
 * acp`, a child of the host in its own process group, spoken to over ACP
 * through `@agentclientprotocol/sdk`, and the judge its hook asks before
 * every call (agy-judge.ts), served on the session's socket.
 *
 * - **Start.** `initialize` names CawCo honestly (`clientInfo`) and
 *   advertises no file system, terminal or elicitation; `authenticate`
 *   always names the account's method, so agy never runs on another
 *   (issue #1701); then `session/new`, or `session/resume` of a stored one,
 *   with CawCo's MCP servers and CawCo's few words appended to agy's system
 *   prompt (`_meta.antigravity.systemPrompt.append`), never in place of it.
 *   The model and its thinking level are set after every start and resume,
 *   which drops them (issue #1460).
 * - **Turns.** Each send is a `session/prompt`; one sent while a turn runs
 *   steers it (agy ends the running prompt and goes on in the new one), so
 *   the turn ends with the last prompt's answer. Its text and thinking
 *   stream, its tool calls and their results are said as tool uses, and
 *   its end reads the error agy ended it on (agy-outcome.ts): a spent quota
 *   is the account's limit with its reset. A turn ends when the model's part
 *   of it does, however it ended ({@link AgySession.#modelEnded}): a command
 *   it moved to the background runs on past it, and its end begins a turn
 *   of agy's own.
 * - **Asks.** agy is in its own `default` mode under `strict`, so it raises
 *   `session/request_permission` for each call that touches anything. The
 *   judge decides each call by the session's CawCo mode, and the ask is
 *   answered from that decision (agy-decisions.ts): one it allowed is
 *   allowed at once, one the mode asks about is parked as CawCo's ask and
 *   answered with the person's choice, and one with no decision is refused.
 * - **Agent Platform's hour.** agy stops refreshing a Google Cloud token
 *   after about an hour and then answers every prompt with an empty
 *   `end_turn` (issue #1722): such a turn on an Agent Platform account
 *   starts agy again, which reads its credential afresh, resumes and sends
 *   the prompt once more; a second empty end is said in words. No turn ends
 *   silently.
 * - **Pictures.** agy keeps a prompt's pictures in its conversation and
 *   sends them again with every later request, so one Google can't read
 *   fails every turn after it. A send's pictures go to agy only once they
 *   decode whole within every model's limits (agy-pictures.ts); one refused
 *   fails that send alone, in words naming it. A request Google still
 *   refuses as invalid sets the conversation aside: agy offers no edit of
 *   its history, and a resume sends the same history again, so the session
 *   goes on in a new agy conversation whose first prompt carries what was
 *   said (agy-carry.ts). A turn that carried no picture of its own is sent
 *   again there at once; one that did ends naming it, and the next message
 *   goes to the new conversation. The commands the old one still runs in the
 *   background run on in it, and each one's output goes to the new one as it
 *   ends.
 */

import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import {
  type ClientConnection,
  type ContentBlock,
  client,
  methods,
  type NewSessionRequest,
  RequestError,
  type RequestPermissionRequest,
  type RequestPermissionResponse,
  type SessionNotification,
} from "@agentclientprotocol/sdk";
import { detach } from "@cawco/core/detach";
import { lookUntil } from "@cawco/core/effect/poll";
import { makeSocketFolder } from "@cawco/core/folders";
import type { SessionCredentialInstall } from "@cawco/core/harness";
import { AGY } from "@cawco/core/harness/agy";
import type {
  AgyHostAsk,
  AgyHostCommand,
  AgyHostState,
} from "@cawco/core/harness/agy-host-state";
import type { ModelInfo } from "@cawco/core/harness/kinds";
import { type SharedMode, sharedModeNamed } from "@cawco/core/harness/modes";
import { commandIn, reminderOf, withoutReminders } from "@cawco/core/injected";
import { AGY_APP_DATA, agyOwnCarryHome } from "@cawco/core/paths/harnesses";
import {
  CONTROL_CONTEXT_USAGE,
  CONTROL_INTERRUPT,
  type CONTROL_MCP_FLEET_CHANGED,
  type CONTROL_MCP_FLEET_HEAL,
  CONTROL_SET_EFFORT,
  CONTROL_SET_MODEL,
  CONTROL_SET_PERMISSION_MODE,
  CONTROL_SUPPORTED_COMMANDS,
  CONTROL_SUPPORTED_MODELS,
} from "@cawco/core/session/controls";
import {
  INTERRUPTED_TURN,
  MESSAGES_READ,
  MESSAGES_STORED,
  type NeutralMessage,
  OWN_SETTINGS,
  type PermissionResult,
  type SentMessage,
  type SlashCommand,
} from "@cawco/core/session-messages";
import {
  type KnownSkills,
  personWords,
  withoutSkillMarkers,
  withSkillMarkers,
} from "@cawco/core/skill-words";
import { withPastedText } from "@cawco/core/transcript-rules";
import { unhandled } from "@cawco/core/unhandled";
import { pricedRequest } from "@cawco/core/usage/pricing";
import { agyWords } from "@cawco/core/words/agy";
import { refusedCallWords } from "@cawco/core/words/refused-calls";
import { workWords } from "@cawco/core/words/work";
import { readPolicy } from "@cawco/core/workspace-judge";
import {
  Deferred,
  Effect,
  Exit,
  Fiber,
  Option,
  Queue,
  Scope,
  Semaphore,
} from "effect";
import { conversationMissing } from "../conversation-store";
import { runPromise, runSync } from "../daemon-runtime";
import { openItemsAfterCompaction } from "../delegation";
import { withFleetNamed } from "../fleet-named";
import type { SessionControls, TurnExtras } from "../harness";
import { GATE_TOKEN_HEADER } from "../mcp-gate";
import { readOwnFolder } from "../own-folder-records";
import { fromPromise } from "../rejected";
import { acknowledgeSessionCredential } from "../session-identity";
import { carriedOf, carriedWords, keepCarried } from "./agy-carry";
import { AgyDecisions, onceOptions, taking } from "./agy-decisions";
import { AgyFleetHooks } from "./agy-fleet-hooks";
import {
  argsOf,
  askedCall,
  callResult,
  carriesHookNotice,
  commandsOf,
  currentOption,
  levelFor,
  levelsOffered,
  modelsOf,
  type PromptTokens,
  promptAnswer,
  takesAppend,
} from "./agy-frames";
import {
  type AgyStep,
  cancelRow,
  compactionRows,
  compactions,
  refusedCalls,
  stepRow,
  thinkingRow,
} from "./agy-history";
import { serveAgyJudge } from "./agy-hook";
import type { AgyTurnEvent, AgySession as Judged } from "./agy-judge";
import {
  type AgyChild,
  agyAsChecked,
  endGroup,
  signedInAt,
  signInAcp,
  startAcp,
} from "./agy-launch";
import { type AgyHostNote, changeAgyHostNote, readAgyNote } from "./agy-notes";
import {
  type AgySteps,
  closingStep,
  errorAfter,
  lastStep,
  promptSteps,
  streamedError,
  type TurnFault,
  tailSteps,
  turnFault,
} from "./agy-outcome";
import { sendRefusal } from "./agy-pictures";
import {
  accountStore,
  agyAbsent,
  applyAgyDeletes,
  conversationDatabase,
  ownStore,
} from "./agy-store-files";
import {
  type Written,
  type WrittenAt,
  writtenAt,
  writtenResult,
} from "./agy-transcript";
import { credentialControls } from "./credential-controls";
import { refusedCallLine } from "./refused-call";
import { sessionOpened } from "./session-opened";

/** A start's command, as the host was handed it. */
type AgyStart = Extract<AgyHostCommand, { type: "start" }>;

/** What a host's session tells its host, which says each on its line (agy-host.ts). */
interface AgyHostContext {
  /** Whether a prompt runs. */
  busy: (active: boolean) => void;
  /** `signal`, sent from outside, ended agy: the host ends by it too. */
  died: (signal: NodeJS.Signals) => void;
  /** The session failed of something its reader should see. */
  failed: (error: unknown) => void;
  frame: (message: NeutralMessage) => void;
  /** An ask agy raised, parked with CawCo. */
  permission: (ask: AgyHostAsk) => void;
  /** An ask the session settled itself (an interrupt cancels it). */
  permissionResolved: (
    requestId: string,
    outcome: "answered" | "cancelled"
  ) => void;
  /** The host stopped agy as no longer to be trusted, in words that say why. */
  refused: (error: string) => void;
  /** A send agy refused. */
  rejected: (uuid: string, error: unknown) => void;
  session: (sessionId: string) => void;
  /** The running agy's version, as its `initialize` said it. */
  version: (version: string) => void;
}

/** ACP's error code for a session the agent has none of. */
const UNFOUND = -32_002;

/** How agy's own engine says that a rule of the person's refused a call (1.5.29 to 1.6.4), never which. */
const ENGINE_DENIED = /Matches user-configured deny rule/u;

/** How agy 1.5.29 refuses a conversation it could not read, under JSON-RPC's code for any fault of its own. */
const UNREAD = "Failed to read session";

/** One of agy's asks, parked with CawCo until the person answers it. */
interface ParkedAsk {
  readonly allow: string | undefined;
  readonly answer: Deferred.Deferred<RequestPermissionResponse>;
  /** The ask as CawCo was handed it. */
  readonly asked: AgyHostAsk;
  readonly reject: string | undefined;
}

/** A running agy and CawCo's connection to it. */
interface AgyProcess {
  readonly child: AgyChild;
  readonly connection: ClientConnection;
  /** Set once CawCo ended it itself, so its exit is no failure. */
  ended: boolean;
  /** Set once a signal from outside ended it ({@link AgySession.#agyEnded}). */
  killed?: true;
}

/** One of agy's updates, or a mark a turn's end waits on ({@link AgySession.#drained}). */
type Update =
  | { readonly update: SessionNotification }
  | { readonly drained: Deferred.Deferred<void> }
  /** A turn's start or end as agy's hook told it, read in its place among the updates ({@link AgySession.turnEvent}). */
  | { readonly turn: AgyTurnEvent };

/** A tool call's update. */
type CallUpdate = Extract<
  SessionNotification["update"],
  { sessionUpdate: "tool_call_update" }
>;

/** How long a stop waits for agy to end before it keeps its home's deleted conversations out (agy ends at once on SIGTERM; our own bound). */
const AGY_EXIT_WAIT = "5 seconds";

/** How often a cancel is sent again while its turn runs on, and for how long ({@link AgySession.interrupt}). Our own: a second one 50 ms on ended every turn a first had missed. */
const CANCEL_AGAIN_MS = 50;
const CANCEL_FOR_MS = 5000;

/** How often a turn in agy's own home is looked at for its end, which no hook tells there; it ends once two looks in a row read it over, as agy may write its closing step just before it streams the last of its words. Ours. */
const CLOSING_LOOK = "500 millis";

/** How agy names the reply a part it streams is of: by its step in the conversation (1.5.29). */
const STEP_MESSAGE = /^step-(\d+)$/u;

/** What the running turn has said so far. */
interface Turn {
  /** The conversation's last step before it began (agy-outcome.ts `lastStep`), or before it went on in a new one ({@link AgySession.#setAside}). */
  after: number;
  /** When CawCo first sent it a cancel. */
  cancelledAt?: number;
  /** The step of its last compaction said ({@link AgySession.#sayCompacted}); none said yet. */
  compacted?: number;
  /** Set while the `/compact` that began it compacts. */
  compacting?: true;
  /** The error agy ended it on, once it has. */
  error?: string;
  /** How many pictures its prompts carried. */
  pictures: number;
  /** Whether agy said anything in it: text, thinking, a tool call. */
  said: boolean;
  /** The step of agy's that what is kept of `text` and `thinking` is of, as agy names it; none where it named none. */
  step?: number;
  text: string;
  thinking: string;
  /** Its prompts' tokens, one entry per prompt answered. */
  readonly tokens: PromptTokens[];
}

/**
 * CawCo's words appended to agy's own system prompt, as few as there can be
 * (Google limits requests carrying another harness's tool names on consumer
 * sign-in, issue #1701), naming no tool. From 1.5.26 agy gives the model
 * the tools a server marks (`_meta` `"antigravity/alwaysLoad"`, which the
 * hub sets on the few a session loads upfront) and loads every other server
 * tool through its `call_mcp_tool` (its changelog under 1.5.26). Before, it
 * declared tools smallest first until a budget shared by every server ran
 * out and dropped the rest, a server with large tools whole, with no way to
 * call them (the project's `assets/410ca753/REPORT.md`, on 1.5.18), which
 * is why no older agy runs here (core tools.ts `minVersion`). The words
 * name the other way to a CawCo tool: the session's shell, whose `cawco
 * tool` acts as this session (command-env.ts `commandEnv`). A call of agy's own
 * question, subagent or browser tool is denied in words naming CawCo's
 * (agy-judge.ts `CLASS_DENIED`).
 */
const APPEND =
  "You run inside CawCo. A CawCo tool you aren't given as a function runs in the shell: `cawco tools` lists them, `cawco tool <name> '<json>'` calls one.";

/** The words a session's mode refuses with when it names one agy's judge does not take. */
const noMode = (mode: string): string => `Antigravity takes no ${mode} mode.`;

/** The mode a start names, as the judge reads it. */
const modeOf = (named: string | undefined): SharedMode => {
  const mode = sharedModeNamed(named ?? "default");
  if (!mode) {
    throw new Error(noMode(String(named)));
  }
  return mode;
};

/** A prompt's own words, as the carried record keeps them (agy-carry.ts). */
const wordsOf = (blocks: readonly ContentBlock[]): string =>
  blocks
    .flatMap((block) => (block.type === "text" ? [block.text] : []))
    .join("\n");

/** A send's words, its pasted texts after them. */
const textOf = (message: SentMessage, extras: TurnExtras): string => {
  const { content } = message.message;
  const typed =
    typeof content === "string"
      ? content
      : content
          .flatMap((block) => (block.type === "text" ? [block.text] : []))
          .join("\n");
  return withPastedText(typed, extras.attachments ?? []);
};

/** The model CawCo names, or none for agy's own default. */
const modelNamed = (model: string | undefined): string | undefined =>
  model && model !== "default" ? model : undefined;

/** What agy says of its skills' files: nothing, so each is CawCo's own word. */
const NO_SKILLS: KnownSkills = { keys: () => [], get: () => undefined };

class AgySession {
  sessionId: string | null = null;
  readonly #ctx: AgyHostContext;
  readonly #start: AgyStart;
  #mode: SharedMode;
  #model: string | undefined;
  #effort: string | undefined;
  #agy: AgyProcess | undefined;
  /** Whether the running agy takes CawCo's words appended to its system prompt. */
  #append = false;
  /**
   * One send at a time from its pictures' check and the fleet's
   * `UserPromptSubmit` hooks to agy taking it, so sends reach agy in the
   * order they came, and none while a conversation is set aside for a new
   * one.
   */
  readonly #sending = Semaphore.makeUnsafe(1);
  /** The carried record, said first in the next prompt of a new conversation (agy-carry.ts). */
  #carry: string | undefined;
  /** The judge's socket and the reader of agy's updates, served for as long as this scope is open. */
  readonly #judge = runSync(Scope.make());
  /**
   * agy's `session/update`s, and the marks a turn's end waits on, read one
   * at a time in the order they came ({@link #read}): a call's end waits
   * there for the result agy writes behind it, and what agy says after it
   * waits behind that.
   */
  readonly #updates = runSync(Queue.unbounded<Update>());
  /** The fiber that reads {@link #updates}, once the session opened. */
  #reader: Fiber.Fiber<never> | undefined;
  /** The fleet's hooks, run on its events (agy-fleet-hooks.ts). */
  readonly #fleet: AgyFleetHooks;
  readonly #asks = new Map<string, ParkedAsk>();
  /** The sends handed to agy it has not taken yet, by uuid. */
  readonly #unread = new Set<string>();
  /**
   * The prompts sent whose answers have not come. agy answers a prompt once
   * nothing of the conversation runs on, so one stays open while a command
   * it moved to the background or a wake-up it set is pending, and the turns
   * those start run inside it (the project's `assets/b5b3ca96/REPORT.md` §2,
   * §3); but it answers one whose turn failed at once, and the turns its
   * commands start after that run with no prompt open.
   */
  #prompts = 0;
  /** CawCo's running turn: the person's, or one agy started itself. */
  #turn: Turn | undefined;
  /**
   * The tool calls said as tool uses, by agy's id: each running one, by its
   * name and when it began, until its result is said; each ended one until
   * its turn ends. A running one that outlives its turn is a command agy
   * moved to the background or a wake-up it set ({@link pending}).
   */
  readonly #calls = new Map<
    string,
    {
      after: number;
      /** The command it runs, of a call that runs one. */
      command?: string;
      ended: boolean;
      name: string;
      since: number;
    }
  >();
  /** Its commands in the background as the hub last heard them ({@link #sayBackground}). */
  #saidBackground = "[]";
  /**
   * The conversation's prompts whose step agy had not written yet, in the
   * order it was handed them: the last step before each, and the send it is,
   * none for one of CawCo's own ({@link #namePrompts}).
   */
  #unnamed: { after: number; send?: string }[] = [];
  /**
   * The conversations set aside whose background commands run on, each by
   * its calls still running: open in agy until the last of them ends, as
   * closing one ends its commands ({@link #asideUpdated}).
   */
  readonly #aside = new Map<string, Set<string>>();
  /** What the judge decided of each call the running agy made, which answers agy's asks and proves each call that completed ({@link #proven}). */
  readonly #decisions = new AgyDecisions();
  /** The calls refused because the judge decided nothing of them, until their ends are said. */
  readonly #undecided = new Set<string>();
  /** The calls whose ask was denied or taken back, each with what its end says, until that is said: agy says a denied command's in words to its model, and a denied write's not at all. */
  readonly #denied = new Map<string, string>();
  /** The calls a rule of the person's refused, each as they are told of it, until its end is said ({@link #sayRuledOut}). */
  readonly #ruledOut = new Map<
    string,
    { input: Record<string, unknown>; toolName: string; why: string }
  >();
  /** The checkout the session's folder was cut from, when it is one of its own. */
  #source: string | undefined;
  /** Why the host stopped agy as no longer to be trusted, once it has. */
  #refused: string | undefined;
  /** Where agy writes each ended call's result, by agy's id, until its end is said (agy-transcript.ts). */
  readonly #writtenAt = new Map<string, WrittenAt>();
  /** The calls running when CawCo cancelled agy's turn, until their ends are said: a task cancelled writes no end to wait for. */
  readonly #cancelled = new Set<string>();
  #models: ModelInfo[] = [];
  #commands: SlashCommand[] = [];
  /** The last answer that named the session's config options: what thinking levels its model takes. */
  #options: unknown;
  /** The step of the conversation's last compaction its open items were given after ({@link #itemsOwed}). */
  #itemsAfter: number | undefined;
  /** The context as agy's last `usage_update` said it; what is used unknown once agy compacted it. */
  #context: { size: number; used?: number } | undefined;
  #stderr = "";
  #stopped: boolean;
  /** The running agy's version, as its last `initialize` said it. */
  #version: string | undefined;

  constructor(start: AgyStart, ctx: AgyHostContext) {
    this.#start = start;
    this.#ctx = ctx;
    this.#stopped = false;
    this.#mode = modeOf(start.spec.permissionMode);
    this.#model = modelNamed(start.spec.model);
    this.#effort = start.spec.effort;
    this.#fleet = new AgyFleetHooks(
      start.spec.cwd,
      start.mcpServers.map((server) => server.name),
      () => this.sessionId,
      start.workspace ? { prefix: start.workspace.prefix } : undefined
    );
  }

  /** The session the judge answers for, read afresh at each call. */
  #judged(): Judged {
    const session = this;
    const denied = new Set(this.#start.denied);
    const useInstead = new Map(Object.entries(this.#start.useInstead));
    const { home } = this.#start.launch;
    const { workspace } = this.#start;
    const servers = this.#start.mcpServers.map(({ name }) =>
      join(home, AGY_APP_DATA, "mcp", name)
    );
    return {
      denied,
      folders: {
        cwd: this.#start.spec.cwd,
        ...(this.#source ? { source: this.#source } : {}),
      },
      ruledOut: (call, why) => {
        this.#ruledOut.set(call.toolCall.id, {
          ...askedCall(call.toolCall.name, call.toolCall.args ?? {}),
          why,
        });
      },
      useInstead,
      get mode() {
        return session.#mode;
      },
      // Where agy saves this conversation's outputs and background
      // commands' logs (`<app-data>/brain/<id>/`, the project's
      // `assets/3c6f6f4e/ppersist.summary.txt`), named from the
      // conversation agy opened, the schemas of its MCP servers' tools
      // (`<app-data>/mcp/<server>/`), named from the servers it was handed,
      // and agy's own skills, whose files its prompt tells the model to read
      // (`<app-data>/builtin/skills/<skill>/SKILL.md`): never from a call.
      get ownReads() {
        return [
          ...servers,
          join(home, AGY_APP_DATA, "builtin", "skills"),
          ...(session.sessionId
            ? [join(home, AGY_APP_DATA, "brain", session.sessionId)]
            : []),
        ];
      },
      workspace: workspace
        ? { exec: workspace.exec, policy: () => readPolicy(workspace.policy) }
        : undefined,
    };
  }

  /**
   * A call that completed is proven to have been let run: the judge allowed
   * it, or the person did where the judge asked them, and a command the
   * judge rewrote opens its output with agy's word on the rewrite (the
   * project's `assets/50e9e4c3/agy-harness-decisions.md` §1 decision 11).
   * One that is not stops the session as no longer to be trusted. In agy's
   * own default home no judge is served, and nothing is proven.
   */
  #proven(
    id: string,
    update: { content?: readonly unknown[] | null; rawOutput?: unknown }
  ): void {
    if (this.#own) {
      return;
    }
    const ran = this.#decisions.ran(id);
    if (!ran.allowed) {
      this.#refuse(agyWords.callNotJudged);
    } else if (ran.rewrote && !carriesHookNotice(update)) {
      this.#refuse(agyWords.commandNotRewritten);
    }
  }

  /** agy and all it started ended for good, as no longer to be trusted, and said so once in `words`. */
  #refuse(words: string): void {
    if (this.#refused !== undefined) {
      return;
    }
    this.#refused = words;
    console.warn(`[agy] ${this.#start.spec.instanceId}: ${words}`);
    this.#endAgy();
    this.#cancelAsks();
    this.#closeEvery();
    this.#ctx.refused(words);
    this.#prompts = 0;
    this.#turn = undefined;
    this.#calls.clear();
    this.#ctx.busy(false);
  }

  /** Whether it runs in agy's own default home, under agy's own settings (agy-launch.ts `agyOwnLaunch`). */
  get #own(): boolean {
    return this.#start.launch.accountId === undefined;
  }

  /**
   * The judge served, agy started and signed in, and the session opened. In
   * agy's own default home no hook of CawCo's runs, so no judge is served,
   * no fleet hook runs, and the session says once that agy's own settings
   * hold. A turn's start or end the hook tells is read in its place among
   * agy's updates.
   */
  async open(): Promise<void> {
    const { launch } = this.#start;
    if (!this.#own) {
      await makeSocketFolder(dirname(launch.judgeSocket));
      this.#source = (await readOwnFolder(this.#start.spec.instanceId))?.root;
      const judged = this.#judged();
      await runPromise(
        serveAgyJudge(launch.judgeSocket, this.#decisions, {
          before: ({ call }, line) => {
            this.#noteWritten(line);
            return this.#fleet.before(call, judged);
          },
          injected: (conversationId) =>
            conversationId === this.sessionId
              ? this.#itemsOwed()
              : Promise.resolve(undefined),
          told: async (event, line) => {
            if (event.kind === "after") {
              this.#noteWritten(line);
              await this.#fleet.after(event.call, line);
            } else if (event.conversationId === this.sessionId) {
              Queue.offerUnsafe(this.#updates, { turn: event });
            }
          },
        }).pipe(Scope.provide(this.#judge))
      );
    }
    this.#reader = runSync(
      Effect.forkIn(
        Effect.forever(
          Queue.take(this.#updates).pipe(
            Effect.flatMap((one) => this.#read(one))
          )
        ),
        this.#judge
      )
    );
    await this.#startAgy();
    const resumed = this.#start.spec.resume?.sessionKey;
    await this.#openSession(resumed, this.#append);
    if (this.#own) {
      this.#emit({
        type: "system",
        subtype: OWN_SETTINGS,
        content: agyWords.ownSettings,
        ...(this.sessionId ? { session_id: this.sessionId } : {}),
      });
    } else {
      await this.#fleet.started(resumed ? "resume" : "startup");
    }
  }

  /** Where agy writes the result of the call hook event `line` names, kept until its end is said. */
  #noteWritten(line: string): void {
    const ended = writtenAt(line);
    if (Option.isSome(ended)) {
      this.#writtenAt.set(ended.value.id, ended.value.at);
    }
  }

  /** agy started, `initialize`d and signed in by the account's method, and whether it takes appended words noted. */
  async #startAgy(): Promise<void> {
    const { launch } = this.#start;
    // Its end, said once the process this start made is known.
    const holder: { agy?: AgyProcess; why?: string } = {};
    const signedIn = await signedInAt(launch.home);
    await runPromise(agyAsChecked(launch));
    const since = Date.now();
    const { child, connection } = startAcp(
      {
        bin: launch.bin,
        args: launch.args,
        env: launch.env,
        cwd: this.#start.spec.cwd,
      },
      client({ name: "cawco" })
        .onRequest(methods.client.session.requestPermission, ({ params }) =>
          this.#asked(params)
        )
        .onNotification(methods.client.session.update, ({ params }) => {
          if (
            params.sessionId === this.sessionId ||
            this.#aside.has(params.sessionId)
          ) {
            Queue.offerUnsafe(this.#updates, { update: params });
          }
        }),
      {
        said: (text) => {
          process.stderr.write(text);
          // A failure quotes agy's last line: its last words before it ended.
          const lines = text.split("\n").filter((line) => line.trim());
          this.#stderr = lines.at(-1) ?? this.#stderr;
        },
        ended: (why) => {
          holder.why = why;
          this.#applyDeletes();
          if (holder.agy) {
            this.#agyEnded(holder.agy, why);
          }
        },
      }
    );
    const agy: AgyProcess = { child, connection, ended: false };
    holder.agy = agy;
    this.#agy = agy;
    if (holder.why !== undefined) {
      this.#agyEnded(agy, holder.why);
    }
    const initialized = await signInAcp(
      connection,
      launch.methodId,
      this.#start.clientVersion,
      { end: () => endGroup(child), home: launch.home, signedIn, since }
    );
    if (initialized.agentInfo?.version) {
      this.#version = initialized.agentInfo.version;
      this.#ctx.version(initialized.agentInfo.version);
    }
    this.#append = takesAppend(initialized);
  }

  /** The session opened in the running agy: new, or the stored one resumed, its model and level set. */
  async #openSession(
    resumed: string | undefined,
    append: boolean
  ): Promise<void> {
    const connection = this.#connection();
    const params: NewSessionRequest = {
      cwd: this.#start.spec.cwd,
      mcpServers: [...this.#start.mcpServers],
      ...(append
        ? {
            _meta: {
              antigravity: {
                systemPrompt: { append: APPEND },
              },
            },
          }
        : {}),
    };
    let answer: unknown;
    if (resumed) {
      answer = await connection.agent
        .request(methods.agent.session.resume, {
          sessionId: resumed,
          ...params,
        })
        .catch(async (error: unknown) => {
          throw (await this.#missing(resumed, error)) ?? error;
        });
      this.#adopted(resumed);
    } else {
      const created = await connection.agent.request(
        methods.agent.session.new,
        params
      );
      answer = created;
      this.#adopted(created.sessionId);
    }
    const listed = modelsOf(answer);
    if (listed.length > 0) {
      this.#models = listed;
    }
    this.#options = answer;
    await this.#setModel(this.#model);
    await this.#setEffort(this.#effort);
  }

  /**
   * What became of conversation `sessionId` when agy refused to resume it as
   * its store holds none of it (conversation-store.ts `conversationMissing`);
   * undefined for any other refusal. agy says one it can't find ({@link
   * UNFOUND}) and one it can't read ({@link UNREAD}) apart from its other
   * refusals, and says the last of a database that is there and didn't open
   * too.
   */
  async #missing(
    sessionId: string,
    error: unknown
  ): Promise<Error | undefined> {
    const { accountId } = this.#start.launch;
    const store =
      accountId === undefined ? ownStore() : accountStore(accountId);
    return error instanceof RequestError &&
      (error.code === UNFOUND || error.message.includes(UNREAD)) &&
      !existsSync(conversationDatabase(store, sessionId))
      ? conversationMissing("agy", await agyAbsent(store, sessionId))
      : undefined;
  }

  /**
   * The conversation the session runs in, said, and CawCo's note of where it
   * runs kept (agy-notes.ts). Its `init` is the hub's word that the session
   * is up, as every adapter's is (session-opened.ts): the row reads running,
   * its work item too, and the row names the conversation, a new one set
   * aside included (hub session-signals.ts). The commands the one before it
   * still runs are kept as its own from here ({@link #aside}).
   */
  #adopted(sessionId: string): void {
    const running = this.#pendingHere();
    if (this.sessionId && this.sessionId !== sessionId && running.length > 0) {
      this.#aside.set(this.sessionId, new Set(running));
    }
    if (this.sessionId !== sessionId) {
      this.#itemsAfter = undefined;
    }
    if (this.sessionId && this.sessionId !== sessionId) {
      // What the one before it said is its own: named by its steps.
      this.#flush();
      if (this.#turn) {
        this.#turn.step = undefined;
      }
      this.#unnamed = [];
    }
    this.sessionId = sessionId;
    sessionOpened(this.#ctx, (message) => this.#emit(message), sessionId, {
      cwd: this.#start.spec.cwd,
      model: this.#model,
      permissionMode: this.#mode,
    });
    const { accountId, dir } = this.#start.launch;
    const { cwd } = this.#start.spec;
    this.#note(sessionId, (note) => ({
      ...note,
      ...(accountId ? { accountId } : {}),
      ...(dir ? { dir: basename(dir) } : {}),
      cwd: note.cwd ?? cwd,
      createdAt: note.createdAt ?? Date.now(),
    }));
  }

  /** CawCo's note of conversation `sessionId` changed; a write that fails is said, as the note is the listing's aid, not the session's. */
  #note(sessionId: string, change: (note: AgyHostNote) => AgyHostNote): void {
    changeAgyHostNote(sessionId, change).catch((error: unknown) =>
      console.warn(
        `[agy] ${this.#start.spec.instanceId}: noting conversation ${sessionId} failed: ${saidBy(error)}`
      )
    );
  }

  /**
   * A turn's start or end as agy's hook told it, read in its place among
   * agy's updates:
   * - a model call with none of CawCo's turns running is a turn agy began
   *   itself (a wake-up came): it runs as a turn of its own, and says what
   *   it does as it does it; one a background call's end began opened
   *   already at that end ({@link #callUpdated});
   * - a turn's first model call while one runs (a wake-up that came while
   *   the person's turn ran) closes what was said so far, so its words are
   *   their own;
   * - agy's turn ending ends CawCo's ({@link #modelEnded}).
   */
  #turnEvent(event: AgyTurnEvent): void {
    if (event.conversationId !== this.sessionId) {
      return;
    }
    if (event.kind === "invocation") {
      if (!this.#turn) {
        this.#beginTurn();
      } else if (event.invocationNum === 0 && this.#turn.said) {
        this.#flush();
      }
      return;
    }
    this.#modelEnded(event.fullyIdle, event.error);
  }

  /**
   * The model's part of the running turn over, `error` what it failed of:
   * - with a prompt open, agy answers it at once when nothing runs on
   *   (`idle`) or the turn failed, and that answer, which carries its
   *   tokens, ends the turn ({@link #promptAnswered});
   * - with a command in the background or a wake-up still set after a turn
   *   that went well, agy holds the prompt open, so the turn ends here, and
   *   its result counts what is pending;
   * - with no prompt open (a command's end began the turn after a failed
   *   one, whose prompt agy had answered), no answer comes: it ends here.
   */
  #modelEnded(idle: boolean, error: string | undefined): void {
    const turn = this.#turn;
    if (!(turn && this.sessionId)) {
      return;
    }
    if (error !== undefined) {
      turn.error = error;
    }
    if (this.#prompts > 0 && (idle || error !== undefined)) {
      return;
    }
    // Its last step may not be written yet, and one of a call to Google agy
    // tried again reads as an error: what agy said of the end decides.
    this.#endTurn(
      "end_turn",
      error === undefined
        ? undefined
        : this.#faultOf(turn, this.sessionId, "end_turn")
    );
  }

  /**
   * `turn` watched to its end in agy's own home, where no hook tells it and
   * the prompt's answer waits for every background command: its closing
   * step in the transcript, read in its place among agy's updates.
   */
  #watchClosing(turn: Turn): void {
    let read: number | undefined;
    const look = Effect.sync(() => {
      const conversationId = this.sessionId;
      const held = this.#prompts === 0 || this.#pendingHere().length > 0;
      const closed =
        held && conversationId
          ? closingStep(this.#start.launch.home, conversationId, turn.after)
          : undefined;
      if (conversationId && closed !== undefined && closed === read) {
        Queue.offerUnsafe(this.#updates, {
          turn: {
            kind: "stop",
            conversationId,
            fullyIdle: this.#pendingHere().length === 0,
          },
        });
      }
      read = closed;
    });
    runSync(
      Effect.forkIn(
        Effect.sleep(CLOSING_LOOK).pipe(
          Effect.andThen(look),
          Effect.repeat({ while: () => this.#turn === turn })
        ),
        this.#judge
      )
    );
  }

  /** A turn of CawCo's begun: the session busy. */
  #beginTurn(): Turn {
    const { sessionId } = this;
    const turn: Turn = {
      after: sessionId ? lastStep(this.#steps(), sessionId) : -1,
      said: false,
      text: "",
      thinking: "",
      pictures: 0,
      tokens: [],
    };
    this.#turn = turn;
    this.#ctx.busy(true);
    if (this.#own) {
      this.#watchClosing(turn);
    }
    return turn;
  }

  /** The calls still running: once no turn runs, what agy holds for later. */
  #pending(): { id: string; name: string; since: number }[] {
    return [...this.#calls]
      .filter(([, call]) => !call.ended)
      .map(([id, call]) => ({ id, name: call.name, since: call.since }));
  }

  /** The calls of {@link #pending} the conversation the session runs in made, by id: those of one set aside end apart from its turns. */
  #pendingHere(): string[] {
    const aside = new Set([...this.#aside.values()].flatMap((ids) => [...ids]));
    return this.#pending()
      .map(({ id }) => id)
      .filter((id) => !aside.has(id));
  }

  #connection(): ClientConnection {
    if (this.#refused !== undefined) {
      throw new Error(this.#refused);
    }
    const agy = this.#agy;
    if (!agy || agy.ended) {
      throw new Error(agyWords.ended);
    }
    return agy.connection;
  }

  /**
   * agy ended: by CawCo's own stop or restart, nothing; by a signal from
   * outside, its host ends by it too, so the hub starts the session again
   * with the turn that cut (agy takes a prompt after `session/resume` and goes
   * on), its running calls left as they were for the agent to name
   * (session.ts `#cutShells`); else the session fails, saying agy's last words.
   */
  #agyEnded(agy: AgyProcess, why: string): void {
    if (agy.ended) {
      return;
    }
    agy.ended = true;
    const { signalCode } = agy.child;
    if (typeof signalCode === "string" && !this.#stopped && this.#agy === agy) {
      agy.killed = true;
      this.#ctx.died(signalCode);
      return;
    }
    agy.connection.close();
    this.#decisions.clear();
    this.#cancelAsks();
    if (this.#stopped || this.#agy !== agy) {
      return;
    }
    // Its background commands and wake-ups ended with it.
    this.#closeEvery();
    const tail = this.#stderr.trim();
    this.#ctx.failed(new Error(tail ? `${why}: ${tail}` : why));
    this.#prompts = 0;
    this.#turn = undefined;
    this.#calls.clear();
    this.#ctx.busy(false);
  }

  /** agy and every process it started ended, CawCo's own doing. */
  #endAgy(): void {
    const agy = this.#agy;
    if (!agy || agy.ended) {
      return;
    }
    agy.ended = true;
    agy.connection.close();
    endGroup(agy.child);
    this.#decisions.clear();
  }

  // ---------------------------------------------------------- updates

  #emit(message: NeutralMessage): void {
    this.#ctx.frame(message);
  }

  /**
   * One update read off {@link #updates}: a mark, met; a call's end that
   * carries no result, said once the result agy writes of it is read; any
   * other, said at once.
   */
  #read(one: Update): Effect.Effect<void> {
    if ("drained" in one) {
      return Deferred.succeed(one.drained, undefined);
    }
    if ("turn" in one) {
      return Effect.sync(() => this.#turnEvent(one.turn));
    }
    const { update } = one.update;
    const id =
      update.sessionUpdate === "tool_call_update" &&
      (update.status === "completed" || update.status === "failed")
        ? update.toolCallId
        : undefined;
    const at = id === undefined ? undefined : this.#writtenAt.get(id);
    if (id === undefined || !at) {
      return Effect.sync(() => this.#updated(one.update, undefined));
    }
    return writtenResult(at, this.#cancelled.has(id)).pipe(
      Effect.map((written) =>
        this.#updated(one.update, Option.getOrUndefined(written))
      )
    );
  }

  /** Every update agy sent so far said: what a turn's end waits on before it is said. */
  async #drained(): Promise<void> {
    const reader = this.#reader;
    if (!reader) {
      return;
    }
    const drained = Deferred.makeUnsafe<void>();
    Queue.offerUnsafe(this.#updates, { drained });
    await runPromise(
      Effect.raceFirst(
        Deferred.await(drained),
        Effect.asVoid(Fiber.await(reader))
      )
    );
  }

  /** One of agy's `session/update`s, as the session's frames; `written`, the result agy wrote of a call it ends. */
  #updated(
    notification: SessionNotification,
    written: Written | undefined
  ): void {
    const { update } = notification;
    if (notification.sessionId !== this.sessionId) {
      this.#asideUpdated(notification.sessionId, update, written);
      return;
    }
    switch (update.sessionUpdate) {
      case "agent_message_chunk":
        if (update.content.type === "text") {
          const { text } = update.content;
          if (!this.#failedAloud(streamedError(text))) {
            this.#streamed("text", text, update.messageId);
          }
        }
        return;
      case "agent_thought_chunk":
        if (update.content.type === "text") {
          this.#streamed("thinking", update.content.text, update.messageId);
        }
        return;
      case "tool_call":
        this.#called(update.toolCallId, update.name ?? update.title, update);
        return;
      case "tool_call_update":
        this.#callUpdated(update, written);
        return;
      case "available_commands_update":
        this.#commands = commandsOf(update.availableCommands);
        this.#emit({
          type: "system",
          subtype: "commands_changed",
          commands: this.#commands,
        });
        return;
      case "usage_update":
        this.#context = { used: update.used, size: update.size };
        return;
      case "config_option_update":
        this.#options = { configOptions: update.configOptions };
        return;
      case "session_info_update":
        if (update.title && this.sessionId) {
          const { title } = update;
          this.#note(this.sessionId, (note) => ({ ...note, title }));
        }
        this.#emit({ type: "raw", harness: "agy", message: update });
        return;
      case "plan":
      case "plan_update":
      case "plan_removed":
      case "notice":
        // No frame of CawCo's draws them yet: forwarded whole.
        this.#emit({ type: "raw", harness: "agy", message: update });
        return;
      // CawCo's own sends, which it says itself; agy's mode, which CawCo
      // never sets; and what agy 1.6.4 does not send: a compaction, which
      // its step alone says ({@link #sayCompacted}), its subagents (denied)
      // and whole messages.
      case "user_message_chunk":
      case "current_mode_update":
      case "compaction_update":
      case "compaction_summary_chunk":
      case "subagent_update":
      case "session_message":
      case "session_message_chunk":
        return;
      default:
        unhandled("session update", update);
    }
  }

  /**
   * Whether a part of agy's reply is the `error` that ended the turn, which
   * the turn's end says in CawCo's words, so it is none of the model's.
   * agy's `Stop` hook told that end just before, or, for an error of agy's
   * own before any model call (its toolbox did not build), the error step it
   * wrote; in agy's own home, where no hook runs, this part is what tells it.
   */
  #failedAloud(error: string | undefined): boolean {
    const turn = this.#turn;
    if (error === undefined) {
      return false;
    }
    const ended =
      this.#own ||
      turn === undefined ||
      turn.error !== undefined ||
      (this.sessionId !== null &&
        errorAfter(this.#steps(), this.sessionId, turn.after) !== undefined);
    if (!ended) {
      return false;
    }
    if (turn) {
      turn.said = true;
      turn.error = error;
    }
    if (this.#own) {
      this.#modelEnded(this.#pendingHere().length === 0, error);
    }
    return true;
  }

  /** A call's update: one never said begun, said so; one ending, said ended. */
  #callUpdated(update: CallUpdate, written: Written | undefined): void {
    const call = this.#calls.get(update.toolCallId);
    // An unknown call with no turn running is one a cancel ended, said so
    // as the turn ended ({@link interrupt}).
    if (call ? call.ended : !this.#turn) {
      return;
    }
    if (!call) {
      this.#called(
        update.toolCallId,
        update.name ?? update.title ?? "tool",
        update
      );
    }
    if (update.status === "completed" || update.status === "failed") {
      // A call that ends while no turn of CawCo's runs is one agy moved
      // to the background, and its end begins agy's own turn: its hook
      // ends the call before the model call that opens the turn
      // (PostToolUse, then PreInvocation), so the turn opens here and
      // the result is said in it.
      if (!this.#turn) {
        this.#beginTurn();
      }
      this.#callEnded(update, written);
    }
  }

  /** A call that ended: its result said, which this answers, and its run proven. */
  #callEnded(update: CallUpdate, written: Written | undefined): string {
    const said = this.#answered(
      update.toolCallId,
      update.status === "failed",
      update,
      written
    );
    if (update.status === "completed") {
      this.#proven(update.toolCallId, update);
    } else {
      this.#decisions.ended(update.toolCallId);
    }
    return said;
  }

  /**
   * An update of the conversation set aside `aside`: only the end of a
   * command it ran in the background counts. Its output goes to the
   * conversation the session runs in now, as a prompt, as agy would have
   * begun a turn on it; and the old one closes with the last of them.
   */
  #asideUpdated(
    aside: string,
    update: SessionNotification["update"],
    written: Written | undefined
  ): void {
    const running = this.#aside.get(aside);
    if (
      update.sessionUpdate !== "tool_call_update" ||
      !(update.status === "completed" || update.status === "failed") ||
      !running?.delete(update.toolCallId)
    ) {
      return;
    }
    if (running.size === 0) {
      this.#aside.delete(aside);
      this.#closeConversation(aside);
    }
    if (!this.#turn) {
      this.#beginTurn();
    }
    const said = this.#callEnded(update, written);
    this.#prompt(
      crypto.randomUUID(),
      [
        {
          type: "text",
          text: workWords.commandEnded(update.title, said),
        },
      ],
      true,
      0
    ).catch((error: unknown) => this.#ctx.failed(error));
  }

  /** Conversation `sessionId` let go by agy, which ends what it still runs; agy's store keeps it. */
  #closeConversation(sessionId: string): void {
    this.#connection()
      .agent.request(methods.agent.session.close, { sessionId })
      .catch(() => undefined);
  }

  /** A part of agy's reply or thinking as it streams, kept for the whole frame it closes into. */
  #streamed(
    kind: "text" | "thinking",
    text: string,
    messageId: string | null | undefined
  ): void {
    const turn = this.#turn;
    if (turn) {
      const named = Number(
        STEP_MESSAGE.exec(messageId ?? "")?.[1] ?? Number.NaN
      );
      const step = Number.isNaN(named) ? undefined : named;
      if (step !== turn.step) {
        // Another reply of the model's: a row of its own, after what agy
        // refused of the calls before it.
        this.#flush();
        this.#sayRefused();
        turn.step = step;
      }
      turn.said = true;
      if (kind === "text") {
        turn.text += text;
      } else {
        turn.thinking += text;
      }
    }
    this.#emit({
      type: "stream_event",
      event: {
        type: "content_block_delta",
        delta:
          kind === "text"
            ? { type: "text_delta", text }
            : { type: "thinking_delta", thinking: text },
      },
    });
  }

  /** The thinking and text said since the last flush, each as a whole frame. */
  #flush(): void {
    const turn = this.#turn;
    if (!turn) {
      return;
    }
    this.#namePrompts();
    const steps = this.sessionId
      ? tailSteps(this.#steps(), this.sessionId)
      : [];
    this.#sayCompacted(steps, turn.step);
    const row =
      turn.step === undefined || !this.sessionId
        ? crypto.randomUUID()
        : stepRow(this.sessionId, turn.step);
    if (turn.thinking) {
      this.#emit({
        type: "assistant",
        uuid: thinkingRow(row),
        parent_tool_use_id: null,
        message: { content: [{ type: "thinking", thinking: turn.thinking }] },
      });
    }
    if (turn.text) {
      if (this.sessionId) {
        keepCarried(this.#carryHome(), this.sessionId, [
          { who: "agent", text: turn.text },
        ]);
      }
      this.#emit({
        type: "assistant",
        uuid: row,
        parent_tool_use_id: null,
        message: {
          ...(this.#model ? { model: this.#model } : {}),
          content: [{ type: "text", text: turn.text }],
        },
      });
    }
    turn.thinking = "";
    turn.text = "";
    this.#sayCompacted(steps);
  }

  /**
   * The compactions agy made in the running turn, by its `steps`, that are
   * not said yet, as the rows a transcript read back gives them
   * (agy-history.ts): those before step `before`, else every one. What
   * agy last said of the context is from before one with no reply after it,
   * so it is unknown until agy says it again.
   */
  #sayCompacted(
    steps: readonly AgyStep[],
    before = Number.POSITIVE_INFINITY
  ): void {
    const { sessionId } = this;
    const turn = this.#turn;
    if (!(turn && sessionId)) {
      return;
    }
    const after = turn.compacted ?? turn.after;
    for (const made of compactions(steps)) {
      const index = made.step.step_index;
      if (index <= after || index >= before) {
        continue;
      }
      const { boundary, summary } = compactionRows(sessionId, made);
      this.#emit(boundary);
      this.#emit(summary);
      turn.compacted = index;
      turn.said = true;
      this.#compactingEnded(turn);
      if (
        !steps.some(
          ({ step_index, type }) =>
            type === "PLANNER_RESPONSE" && step_index > index
        )
      ) {
        this.#context = this.#context && { size: this.#context.size };
      }
    }
  }

  /**
   * The session's open items, once after each compaction of its
   * conversation: for the model call that starts, by agy's hook, or in
   * agy's own home, where none runs, for the next prompt. agy runs its hook
   * before it compacts ahead of a model call, so a turn it compacts in
   * makes one call without them (1.6.4). A `/compact` that starts is given
   * none for a compaction before it: its own comes next.
   */
  async #itemsOwed(): Promise<string | undefined> {
    const { sessionId } = this;
    if (!sessionId) {
      return;
    }
    const last = compactions(tailSteps(this.#steps(), sessionId)).at(-1)?.step
      .step_index;
    if (
      last === undefined ||
      last === this.#itemsAfter ||
      (this.#turn?.compacting && last <= this.#turn.after)
    ) {
      return;
    }
    const given = await readAgyNote(sessionId);
    this.#itemsAfter = last;
    if (given.itemsAfter === last) {
      return;
    }
    const items = await openItemsAfterCompaction(
      "agy",
      this.#start.spec.instanceId,
      this.#start.sessionCredential
    );
    this.#note(sessionId, (note) => ({ ...note, itemsAfter: last }));
    return items;
  }

  /** The session no longer said to be compacting, where `turn` said it was. */
  #compactingEnded(turn: Turn): void {
    if (turn.compacting) {
      turn.compacting = undefined;
      this.#emit({ type: "system", subtype: "status", status: null });
    }
  }

  /**
   * Each prompt handed to agy named by the step agy made of it, once agy has
   * written that: a send's row is that step's in a transcript read back
   * ({@link MESSAGES_STORED}).
   */
  #namePrompts(): void {
    const { sessionId } = this;
    const [first] = this.#unnamed;
    if (!(sessionId && first)) {
      return;
    }
    for (const step of promptSteps(this.#steps(), sessionId, first.after)) {
      const prompt = this.#unnamed.shift();
      const [next] = this.#unnamed;
      if (next) {
        next.after = Math.max(next.after, step);
      }
      if (prompt?.send) {
        this.#emit({
          type: "system",
          subtype: MESSAGES_STORED,
          storedAs: { [prompt.send]: stepRow(sessionId, step) },
          session_id: sessionId,
        });
      }
      if (!next) {
        return;
      }
    }
  }

  /** A tool call agy began, as a tool use. */
  #called(id: string, name: string, update: { rawInput?: unknown }): void {
    if (this.#calls.has(id)) {
      return;
    }
    const after = this.#turn?.after ?? -1;
    const command = argsOf(update.rawInput).CommandLine;
    this.#calls.set(id, {
      after,
      ended: false,
      name,
      since: Date.now(),
      ...(typeof command === "string" ? { command } : {}),
    });
    if (this.sessionId) {
      const call = { id, name, after };
      this.#note(this.sessionId, (note) => ({
        ...note,
        calls: [...(note.calls ?? []), call],
      }));
    }
    if (this.#turn) {
      this.#turn.said = true;
    }
    this.#flush();
    this.#emit({
      type: "assistant",
      uuid: `${id}:call`,
      parent_tool_use_id: null,
      message: {
        content: [
          { type: "tool_use", id, name, input: { ...argsOf(update.rawInput) } },
        ],
      },
    });
  }

  /** A tool call ended, as its result, which this answers: the one its transcript holds where a hook named its step, else its update's. */
  #answered(
    id: string,
    failed: boolean,
    update: { content?: readonly unknown[] | null; rawOutput?: unknown },
    written: Written | undefined
  ): string {
    const call = this.#calls.get(id);
    this.#calls.set(id, {
      after: call?.after ?? -1,
      ended: true,
      name: call?.name ?? "tool",
      since: call?.since ?? Date.now(),
    });
    this.#writtenAt.delete(id);
    const refused = this.#refusalOf(id, failed);
    const said = refused ?? written?.content ?? callResult(update);
    // A call CawCo's cancel ended that agy wrote no result of reads as it
    // does read back (agy-history.ts).
    const cancelled =
      this.#cancelled.delete(id) && written === undefined && said === "";
    const result = cancelled ? agyWords.callCancelled : said;
    this.#result(id, result, cancelled || (written?.isError ?? failed));
    this.#sayRuledOut(id, call?.name, failed ? said : "");
    return result;
  }

  /** The person told of call `id`, which a rule of theirs refused with nobody asked: the judge's word on it, else agy's own engine's (`said`). */
  #sayRuledOut(id: string, name: string | undefined, said: string): void {
    const ruled = this.#ruledOut.get(id);
    this.#ruledOut.delete(id);
    if (!(ruled || ENGINE_DENIED.test(said))) {
      return;
    }
    const call = ruled
      ? { input: ruled.input, name: ruled.toolName }
      : name && { input: this.#decisions.made(id), name };
    this.#emit(
      refusedCallLine(
        AGY.words.name,
        id,
        call || undefined,
        ruled?.why ?? refusedCallWords.byRule([])
      )
    );
  }

  /** What CawCo's own refusal of a call that `failed` says, which agy's end of it does not; none for a call it let run. */
  #refusalOf(id: string, failed: boolean): string | undefined {
    const denied = this.#denied.get(id);
    this.#denied.delete(id);
    const undecided = this.#undecided.delete(id);
    if (!failed) {
      return undefined;
    }
    if (denied !== undefined) {
      return denied;
    }
    return undecided ? agyWords.callNotDecided : undefined;
  }

  /** A call's result, said. */
  #result(id: string, content: string, isError: boolean): void {
    this.#emit({
      type: "user",
      parent_tool_use_id: null,
      message: {
        role: "user",
        content: [
          { type: "tool_result", tool_use_id: id, content, is_error: isError },
        ],
      },
    });
  }

  /**
   * Each call still running that agy refused before it ran, said so in agy's
   * words, off the transcript: agy tells its model alone, and goes on
   * ({@link refusedCalls}). A call its hook was run on is none.
   */
  #sayRefused(): void {
    const { sessionId } = this;
    const running = this.#pendingHere().filter(
      (id) => !this.#writtenAt.has(id)
    );
    if (!sessionId || running.length === 0) {
      return;
    }
    const refused = refusedCalls(
      tailSteps(this.#steps(), sessionId),
      [...this.#calls].map(([id, { after, name }]) => ({ after, id, name }))
    );
    for (const id of running) {
      const said = refused.get(id);
      const call = this.#calls.get(id);
      if (said !== undefined && call) {
        this.#calls.set(id, { ...call, ended: true });
        this.#result(id, said, true);
        this.#sayRuledOut(id, call.name, said);
        this.#decisions.ended(id);
      }
    }
  }

  /** Every call the running conversation still ran ended with its prompt's answer or a cancel, said as cancelled, as a transcript read back closes it (agy-history.ts), and forgotten. */
  #closePending(): void {
    this.#sayRefused();
    for (const id of this.#pendingHere()) {
      this.#result(id, agyWords.callCancelled, true);
      this.#calls.delete(id);
    }
  }

  /** Every call still running ended with agy, those of a conversation set aside too. */
  #closeEvery(): void {
    this.#aside.clear();
    this.#closePending();
  }

  // ---------------------------------------------------------- asks

  /**
   * An ask agy raised, answered by what the judge decided of its call: the
   * call allowed or refused at once, or the ask parked with CawCo until the
   * person answers. In agy's own home its own settings decide what it asks,
   * and every ask reaches the person.
   */
  async #asked(
    params: RequestPermissionRequest
  ): Promise<RequestPermissionResponse> {
    const { allow, reject } = onceOptions(params);
    const { toolCall } = params;
    const answered = this.#own
      ? "person"
      : this.#decisions.asked(toolCall.toolCallId);
    if (answered === "allow") {
      return taking(allow);
    }
    if (answered === "refuse") {
      console.warn(
        `[agy] ${this.#start.spec.instanceId}: ${toolCall.name ?? toolCall.title ?? "a call"} (${toolCall.toolCallId}) was refused: its hook gave agy no decision.`
      );
      this.#undecided.add(toolCall.toolCallId);
      return taking(reject);
    }
    let requestId = `agy-${toolCall.toolCallId}`;
    while (this.#asks.has(requestId)) {
      requestId = `${requestId}+`;
    }
    const answer = Deferred.makeUnsafe<RequestPermissionResponse>();
    const call = askedCall(
      toolCall.name ?? toolCall.title ?? "tool",
      this.#decisions.made(toolCall.toolCallId) ?? argsOf(toolCall.rawInput)
    );
    const asked: AgyHostAsk = {
      requestId,
      toolName: call.toolName,
      input: call.input,
      toolUseId: toolCall.toolCallId,
    };
    this.#asks.set(requestId, { allow, reject, answer, asked });
    this.#ctx.permission(asked);
    // The promise edge of the person's answer.
    return await runPromise(Deferred.await(answer));
  }

  #settle(requestId: string, response: RequestPermissionResponse): boolean {
    const ask = this.#asks.get(requestId);
    if (!ask) {
      return false;
    }
    this.#asks.delete(requestId);
    Deferred.doneUnsafe(ask.answer, Exit.succeed(response));
    return true;
  }

  resolvePermission(requestId: string, result: PermissionResult): void {
    const ask = this.#asks.get(requestId);
    if (!ask) {
      return;
    }
    const { toolUseId } = ask.asked;
    if (toolUseId) {
      if (result.behavior === "allow") {
        this.#decisions.approve(toolUseId);
      } else {
        this.#denied.set(toolUseId, agyWords.callDenied);
        if (this.sessionId) {
          this.#note(this.sessionId, (note) => ({
            ...note,
            calls: note.calls?.map((call) =>
              call.id === toolUseId ? { ...call, denied: true as const } : call
            ),
          }));
        }
      }
    }
    this.#settle(
      requestId,
      taking(result.behavior === "allow" ? ask.allow : ask.reject)
    );
  }

  /**
   * An ask CawCo takes back: its call refused, and `message` steered into the
   * turn as a prompt of CawCo's own, as ACP's answer to an ask carries no
   * words. The turn goes on in that prompt.
   */
  withdrawPermission(requestId: string, message: string): void {
    const ask = this.#asks.get(requestId);
    if (!ask) {
      return;
    }
    const { toolUseId } = ask.asked;
    if (toolUseId) {
      this.#denied.set(toolUseId, message);
    }
    this.#settle(requestId, taking(ask.reject));
    detach(
      this.#prompt(
        crypto.randomUUID(),
        [{ type: "text", text: reminderOf(message) }],
        true,
        0
      ),
      `words of ask ${requestId}`
    );
  }

  /** Every parked ask answered cancelled, as ACP asks of a cancelled turn, and said so to CawCo. */
  #cancelAsks(): void {
    for (const requestId of [...this.#asks.keys()]) {
      if (this.#settle(requestId, { outcome: { outcome: "cancelled" } })) {
        this.#ctx.permissionResolved(requestId, "cancelled");
      }
    }
  }

  // ---------------------------------------------------------- turns

  /**
   * A send, its pictures read first and the fleet's `UserPromptSubmit`
   * hooks run on it: a picture agy or Google can't take, or a hook's block,
   * fails the send in words and nothing reaches agy; what the hooks say
   * goes after its words.
   */
  send(message: SentMessage, extras: TurnExtras): void {
    const images = extras.images ?? [];
    const said = textOf(message, extras);
    this.#unread.add(message.uuid);
    // The prompt is handed to agy under the permit and answered after it.
    const handed = this.#sending.withPermit(
      sendRefusal(images, said).pipe(
        Effect.flatMap((refused) =>
          refused
            ? Effect.fail(new Error(refused))
            : fromPromise(async () => ({
                hooked: await this.#promptHooks(said),
                text: await this.#marked(said, personWords(message)),
              }))
        ),
        Effect.flatMap(({ hooked, text }) =>
          "refused" in hooked
            ? Effect.fail(new Error(agyWords.promptRefused(hooked.refused)))
            : Effect.sync(() => ({
                answered: this.#prompt(
                  message.uuid,
                  [
                    ...images.map((image): ContentBlock => ({
                      type: "image",
                      mimeType: image.mediaType,
                      data: image.data,
                    })),
                    { type: "text", text },
                    ...hooked.context.map((added): ContentBlock => ({
                      type: "text",
                      text: added,
                    })),
                  ],
                  false,
                  images.length
                ),
              }))
        )
      )
    );
    runPromise(handed)
      .then(({ answered }) => answered)
      .catch((error: unknown) => {
        this.#unread.delete(message.uuid);
        this.#ctx.rejected(message.uuid, error);
      });
  }

  /**
   * `text` with each of CawCo's skills the person's words in it (`said`)
   * name marked for the agent to read (core skill-words.ts
   * `withSkillMarkers`), but an opening `/name` agy lists, which agy runs
   * itself: one that is no skill's is the sender's words alone, as what
   * follows its name is its arguments.
   */
  async #marked(text: string, said: readonly string[]): Promise<string> {
    const opening = commandIn(text.trimStart());
    const runs = this.#commands.find(({ name }) => opening?.name === name);
    if (runs?.kind === "builtin") {
      return withoutReminders(text);
    }
    return withSkillMarkers(
      text,
      said,
      await withFleetNamed(said.join("\n"), NO_SKILLS, this.#start.spec.cwd),
      runs !== undefined
    );
  }

  /** Whether agy runs a prompt that says `text` as its own `/compact`. */
  #runsCompact(text: string): boolean {
    return (
      commandIn(text.trimStart())?.name === "compact" &&
      this.#commands.some(({ name }) => name === "compact")
    );
  }

  /** The fleet's `UserPromptSubmit` hooks on a send; none in agy's own home, which runs under its own settings and hooks, so the open items owed go with the send ({@link #itemsOwed}). */
  async #promptHooks(
    text: string
  ): Promise<{ readonly refused: string } | { readonly context: string[] }> {
    if (!this.#own) {
      return await this.#fleet.prompted(text);
    }
    const items = this.#runsCompact(text) ? undefined : await this.#itemsOwed();
    return { context: items === undefined ? [] : [reminderOf(items)] };
  }

  /** The fleet's `Stop` hooks on a turn that ended: a block's reason is sent as a prompt that starts another turn. */
  async #stopHooks(): Promise<void> {
    const reason = await this.#fleet.stopped();
    if (reason !== undefined && !this.#stopped) {
      await this.#prompt(
        crypto.randomUUID(),
        [{ type: "text", text: reason }],
        true,
        0
      );
    }
  }

  /** One prompt to agy; the turn ends with the last prompt's answer. */
  async #prompt(
    uuid: string,
    blocks: ContentBlock[],
    again: boolean,
    pictures: number
  ): Promise<void> {
    const connection = this.#connection();
    const { sessionId } = this;
    if (!sessionId) {
      throw new Error(agyWords.ended);
    }
    // A prompt sent while agy holds an earlier one open (its turn over, a
    // command in the background or a wake-up pending) goes to agy as a
    // prompt of its own: agy answers the earlier one at once and runs this
    // one, its pending work running on (`assets/b5b3ca96/REPORT.md` §2).
    // Nothing is cancelled.
    if (!this.#turn) {
      const turn = this.#beginTurn();
      if (this.#runsCompact(wordsOf(blocks))) {
        turn.compacting = true;
        this.#emit({ type: "system", subtype: "status", status: "compacting" });
      }
    }
    this.#prompts += 1;
    this.#unnamed.push({
      after: lastStep(this.#steps(), sessionId),
      ...(again ? {} : { send: uuid }),
    });
    if (this.#turn) {
      this.#turn.pictures += pictures;
      // What an earlier prompt of it failed of is not this one's.
      this.#turn.error = undefined;
    }
    if (!again) {
      this.#unread.delete(uuid);
      this.#emit({
        type: "system",
        subtype: MESSAGES_READ,
        read: [uuid],
        session_id: sessionId,
      });
      keepCarried(this.#carryHome(), sessionId, [
        {
          who: "person",
          text: withoutSkillMarkers(wordsOf(blocks)),
          ...(pictures > 0 ? { pictures } : {}),
        },
      ]);
    }
    // A new conversation's first prompt says what the one set aside held.
    const carry = this.#carry;
    this.#carry = undefined;
    const agy = this.#agy;
    let answer: unknown;
    try {
      answer = await connection.agent.request(methods.agent.session.prompt, {
        sessionId,
        prompt: carry ? [{ type: "text", text: carry }, ...blocks] : blocks,
      });
      await this.#drained();
    } catch (error) {
      await this.#drained();
      if (agy && !(error instanceof RequestError) && (await killed(agy))) {
        return;
      }
      this.#prompts = Math.max(0, this.#prompts - 1);
      // A turn agy's Stop ended already has said its end.
      if (this.#prompts === 0 && this.#turn) {
        // A session the host refused ends its turn in the refusal's words,
        // not in the connection's close they caused.
        this.#endTurn("end_turn", { words: this.#refused ?? saidBy(error) });
      }
      return;
    }
    this.#prompts = Math.max(0, this.#prompts - 1);
    await this.#promptAnswered(
      sessionId,
      { uuid, blocks, again, pictures },
      answer
    );
  }

  /** A prompt's answer: the turn's end once it is the last prompt's, or the prompt sent again where agy answered it empty or refused it as invalid. */
  async #promptAnswered(
    sessionId: string,
    sent: {
      again: boolean;
      blocks: ContentBlock[];
      pictures: number;
      uuid: string;
    },
    answer: unknown
  ): Promise<void> {
    const { uuid, blocks, again, pictures } = sent;
    const { stopReason, tokens } = promptAnswer(answer);
    if (tokens) {
      this.#turn?.tokens.push(tokens);
    }
    // A later prompt steered into this turn carries it on.
    const turn = this.#turn;
    if (this.#prompts > 0) {
      if (turn) {
        turn.error = undefined;
      }
      return;
    }
    const fault = this.#faultOf(turn, sessionId, stopReason);
    // agy answers its last prompt once nothing of the conversation runs
    // on, or as a cancel ended it all: no call of it is pending now. A turn
    // that failed is answered at once, its background commands running on.
    if (!fault) {
      this.#closePending();
    }
    // Its turn already ended at agy's Stop ({@link #turnEvent}).
    if (!turn) {
      return;
    }
    if (!turn.said) {
      // A `/compact` alone is answered with no word but its compaction's step.
      this.#sayCompacted(tailSteps(this.#steps(), sessionId));
    }
    const empty = stopReason === "end_turn" && !turn.said;
    if (empty && this.#start.launch.methodId === "agent-platform") {
      if (again) {
        this.#endTurn(stopReason, { words: agyWords.emptyTurn });
        return;
      }
      try {
        await this.#restart();
      } catch (error) {
        // No agy runs now: the turn ends, and the next send starts one afresh.
        this.#endTurn(stopReason, { words: saidBy(error) });
        this.#ctx.failed(error);
        return;
      }
      await this.#prompt(uuid, blocks, true, pictures);
      return;
    }
    if (fault?.atLimit === undefined && fault?.invalid) {
      await this.#invalidEnd(uuid, blocks, again, stopReason, fault);
      return;
    }
    this.#endTurn(stopReason, fault);
  }

  /**
   * A turn Google refused as invalid: its conversation set aside for a new
   * one. A turn that carried no picture of its own failed of what the
   * conversation already held, and goes again in the new one at once; a
   * turn with pictures ends naming them.
   */
  async #invalidEnd(
    uuid: string,
    blocks: ContentBlock[],
    again: boolean,
    stopReason: string,
    fault: Exclude<TurnFault, { atLimit: true }>
  ): Promise<void> {
    const pictures = this.#turn?.pictures ?? 0;
    const retry = !again && pictures === 0;
    try {
      await runPromise(
        this.#sending.withPermit(fromPromise(() => this.#setAside(retry)))
      );
    } catch (error) {
      this.#endTurn(stopReason, { words: saidBy(error) });
      return;
    }
    if (retry) {
      await this.#prompt(uuid, blocks, true, 0);
      return;
    }
    this.#endTurn(
      stopReason,
      pictures > 0 ? { words: agyWords.pictureRefused(fault.said) } : fault
    );
  }

  /**
   * The running conversation set aside: a new one opened on the same agy,
   * which keeps what the old one kept and says it first in its next prompt
   * (but the prompt about to go again, which goes as itself). The old one
   * closes once no command of its runs in the background.
   */
  async #setAside(retrying: boolean): Promise<void> {
    const home = this.#carryHome();
    const old = this.sessionId;
    const kept = old ? carriedOf(home, old) : [];
    const carried =
      retrying && kept.at(-1)?.who === "person" ? kept.slice(0, -1) : kept;
    const window = this.#context?.size;
    await this.#openSession(undefined, this.#append);
    if (this.#turn && this.sessionId) {
      this.#turn.after = lastStep(this.#steps(), this.sessionId);
      this.#turn.compacted = undefined;
    }
    this.#context = undefined;
    this.#carry =
      carried.length > 0 ? carriedWords(carried, window) : undefined;
    if (this.sessionId) {
      keepCarried(home, this.sessionId, kept);
    }
    if (old && !this.#aside.has(old)) {
      this.#closeConversation(old);
    }
  }

  /** agy started again in place of the running one, its credential read afresh, the session resumed. */
  async #restart(): Promise<void> {
    const sessionId = this.sessionId ?? undefined;
    this.#endAgy();
    this.#closeEvery();
    await this.#startAgy();
    await this.#openSession(sessionId, this.#append);
  }

  /** What the turn's prompts spent, as one request of its model. */
  #turnUsage() {
    const tokens = this.#turn?.tokens ?? [];
    if (tokens.length === 0) {
      return [];
    }
    const spent = tokens.reduce((sum, one) => ({
      input: sum.input + one.input,
      output: sum.output + one.output,
      cacheRead: sum.cacheRead + one.cacheRead,
      cacheWrite: sum.cacheWrite + one.cacheWrite,
    }));
    return [pricedRequest(this.#model ?? "agy", spent, Date.now())];
  }

  /**
   * Where CawCo keeps what the conversation said (agy-carry.ts): its
   * account's home, or for agy's own home, which CawCo never writes, a dir
   * of CawCo's.
   */
  #carryHome(): string {
    return this.#own ? agyOwnCarryHome() : this.#start.launch.home;
  }

  /** Where the conversation's steps are read (agy-outcome.ts). */
  #steps(): AgySteps {
    return { home: this.#start.launch.home, own: this.#own };
  }

  /** How the turn ended badly, as agy's store or its own word says, if it did. */
  #faultOf(turn: Turn | undefined, sessionId: string, stopReason: string) {
    return turn
      ? turnFault(
          this.#steps(),
          sessionId,
          turn.after,
          stopReason,
          Date.now(),
          turn.error
        )
      : undefined;
  }

  /** The turn's end: its last words whole, how it ended, and the session at rest. */
  #endTurn(stopReason: string, fault?: TurnFault): void {
    const turn = this.#turn;
    const lastText = turn?.text ?? "";
    this.#flush();
    if (turn) {
      this.#compactingEnded(turn);
    }
    const sessionId = this.sessionId ?? "";
    const turnUsage = this.#turnUsage();
    this.#emit({
      type: "result",
      // The name a transcript read back gives it (agy-history.ts).
      uuid:
        stopReason === "cancelled" && turn?.cancelledAt !== undefined
          ? cancelRow(sessionId, turn.cancelledAt)
          : crypto.randomUUID(),
      subtype: fault ? "error_during_execution" : "success",
      is_error: fault !== undefined,
      result: lastText,
      turnUsage,
      total_cost_usd: turnUsage.reduce(
        (sum, one) => sum + (one.costUsd ?? 0),
        0
      ),
      ...(fault ? { errors: [fault.words] } : {}),
      ...(fault?.atLimit ? { atLimit: true } : {}),
      ...(fault?.atLimit && fault.resetsAt !== undefined
        ? { limitResetsAt: fault.resetsAt }
        : {}),
      ...(fault && !fault.atLimit && fault.providerFault
        ? { providerFault: true }
        : {}),
      ...(this.#context?.used === undefined
        ? {}
        : { contextTokens: this.#context.used }),
      ...(stopReason === "cancelled" ? { stop_reason: INTERRUPTED_TURN } : {}),
      wakes: this.#wakes(),
      session_id: sessionId,
    });
    this.#sayBackground();
    this.#turn = undefined;
    for (const [id, call] of this.#calls) {
      if (call.ended) {
        this.#calls.delete(id);
      }
    }
    this.#writtenAt.clear();
    this.#cancelled.clear();
    this.#denied.clear();
    this.#ctx.busy(false);
    if (stopReason === "end_turn" && !fault && !this.#own) {
      this.#stopHooks().catch((error: unknown) => this.#ctx.failed(error));
    }
  }

  /**
   * The commands it holds in the background, said whole at each turn's end
   * they changed by, as Claude Code lists its own: what the hub tells the
   * session was cut when its process goes (hub cut-turns.ts `keepTasks`). One
   * that ends begins a turn, whose end lists it no more.
   */
  #sayBackground(): void {
    const tasks = this.#pending().map(({ id, name }) => ({
      task_id: id,
      task_type: "command",
      description: this.#calls.get(id)?.command ?? name,
    }));
    const said = JSON.stringify(tasks);
    if (said === this.#saidBackground) {
      return;
    }
    this.#saidBackground = said;
    this.#emit({ type: "system", subtype: "background_tasks_changed", tasks });
  }

  /** What will wake the session as its turn ends: its commands in the background, each a call still running. agy's own wake-ups are refused (agy-judge.ts `CLASS_DENIED`). */
  #wakes(): { background: number } {
    return { background: this.#pending().length };
  }

  /**
   * The running turn cancelled. agy's cancel ends every command it moved to
   * the background and every wake-up it set (`assets/b5b3ca96/REPORT.md`
   * §3), so none is sent while no turn of CawCo's runs: an interrupt then
   * has nothing to stop, and agy's pending work runs on. A turn with no
   * prompt open has no answer to end it, so it ends here.
   *
   * agy lets go of a cancel that comes as it takes the prompt up, and runs
   * the turn to its end (1.6.4 against a mock API: 12 of 120, and none of 120
   * with the cancel sent again). So it is sent until the turn has ended, and
   * the interrupt is over then: what is sent next opens a turn of its own.
   */
  async interrupt(): Promise<void> {
    const { sessionId } = this;
    const turn = this.#turn;
    this.#cancelAsks();
    if (sessionId && turn) {
      for (const id of this.#pendingHere()) {
        this.#cancelled.add(id);
      }
      if (turn.cancelledAt === undefined) {
        // agy writes nothing of a cancel, nor a result of a call it ends:
        // it is noted, for a transcript read back to close the calls after
        // the last step agy has made, and to say the turn was interrupted at
        // its end (agy-history.ts).
        turn.cancelledAt = Date.now();
        const cancel = {
          at: turn.cancelledAt,
          after: lastStep(this.#steps(), sessionId),
          from: turn.after,
        };
        this.#note(sessionId, (note) => ({
          ...note,
          cancels: [...(note.cancels ?? []), cancel],
        }));
      }
      const ended = await runPromise(
        lookUntil(
          {
            every: CANCEL_AGAIN_MS,
            until: (over: boolean) => over,
            deadlineMs: CANCEL_FOR_MS,
          },
          fromPromise(async () => {
            if (this.#turn !== turn) {
              return true;
            }
            await this.#connection().agent.notify(
              methods.agent.session.cancel,
              { sessionId }
            );
            if (this.#turn === turn && this.#prompts === 0) {
              this.#closePending();
              this.#endTurn("cancelled");
            }
            return this.#turn !== turn;
          })
        )
      );
      if (ended.kind === "deadline") {
        console.warn(
          `[agy] ${this.#start.spec.instanceId}: its turn runs on ${ended.after} ms after the first cancel`
        );
      }
    }
  }

  async stop(): Promise<void> {
    if (this.#stopped) {
      return;
    }
    await this.interrupt().catch(() => undefined);
    this.#stopped = true;
    this.#fleet.end();
    const agy = this.#agy;
    this.#endAgy();
    await runPromise(Scope.close(this.#judge, Exit.void));
    if (agy) {
      await runPromise(
        Effect.promise(() => agy.child.exited).pipe(
          Effect.timeout(AGY_EXIT_WAIT),
          Effect.ignore
        )
      );
    }
    await this.#applyDeletes();
    const { tmp, dir } = this.#start.launch;
    if (tmp) {
      await rm(tmp, { recursive: true, force: true });
    }
    // A session dir that never held a conversation names none to delete it
    // with: it goes with its host.
    if (dir && !this.sessionId) {
      await rm(dir, { recursive: true, force: true });
    }
  }

  /**
   * The conversations deleted from the account's home kept out of agy's
   * shared files once this agy has ended, as one running may have written
   * them back (agy-store-files.ts). None in agy's own home, which CawCo
   * never writes.
   */
  async #applyDeletes(): Promise<void> {
    const { accountId } = this.#start.launch;
    if (accountId) {
      await applyAgyDeletes(accountStore(accountId)).catch((error: unknown) =>
        console.warn(
          `[agy] ${this.#start.spec.instanceId}: keeping deleted conversations out failed: ${saidBy(error)}`
        )
      );
    }
  }

  /** The host's state, as its snapshot says it. */
  state(): AgyHostState {
    return {
      sessionId: this.sessionId,
      busy: this.#turn !== undefined,
      held: [...this.#unread],
      pending: this.#pending(),
      asks: [...this.#asks.values()].map((ask) => ask.asked),
      ...(this.#version ? { version: this.#version } : {}),
      ...(this.#start.gateForm ? { gateForm: this.#start.gateForm } : {}),
      ...(this.#start.mcpServers.every((server) =>
        server.headers.every((header) => header.name === GATE_TOKEN_HEADER)
      )
        ? { gated: true as const }
        : {}),
      ...(this.#refused === undefined ? {} : { refused: this.#refused }),
    };
  }

  /** The model set on agy, then the session's thinking level on it, as its levels differ by model. */
  async #setModel(model: string | undefined): Promise<void> {
    const { sessionId } = this;
    if (!(model && sessionId)) {
      return;
    }
    this.#options = await this.#connection().agent.request(
      methods.agent.session.setConfigOption,
      { sessionId, configId: "model", value: model }
    );
    this.#model = model;
  }

  async #setEffort(effort: string | undefined): Promise<void> {
    const { sessionId } = this;
    if (!(effort && sessionId)) {
      return;
    }
    this.#effort = effort;
    const level = levelFor(effort, levelsOffered(this.#options));
    if (!level || currentOption(this.#options, "thought_level") === level) {
      return;
    }
    this.#options = await this.#connection().agent.request(
      methods.agent.session.setConfigOption,
      { sessionId, configId: "thought_level", value: level }
    );
  }

  #contextUsage() {
    const used = this.#context?.used ?? 0;
    const size = this.#context?.size ?? 0;
    return Promise.resolve({
      categories: [{ name: "Conversation", tokens: used, color: "blue" }],
      maxTokens: size,
      percentage: size > 0 ? Math.round((used / size) * 100) : 0,
      totalTokens: used,
    });
  }

  /** The launch's own credential, which the session's gate adds to its calls to CawCo's server already: acknowledged to the hub. */
  async #installCredential(
    credential: string,
    initial: boolean
  ): Promise<SessionCredentialInstall> {
    if (!initial || credential !== this.#start.sessionCredential) {
      throw new Error(agyWords.liveCredential);
    }
    await acknowledgeSessionCredential(credential);
    return {
      installed: true,
      harness: "agy",
      instanceId: this.#start.spec.instanceId,
    };
  }

  /** The credential the host was started with, proved to the hub again. */
  async #verifyCredential(): Promise<{ credential?: string }> {
    const credential = this.#start.sessionCredential;
    if (!credential) {
      throw new Error("This Antigravity session holds no CawCo credential.");
    }
    await acknowledgeSessionCredential(credential);
    return { credential };
  }

  /**
   * Its controls but the fleet's MCP changes, which the agent answers off
   * what it started the session with (agy-sessiond.ts, started-mcp.ts).
   */
  readonly controls: Omit<
    SessionControls<"agy">,
    typeof CONTROL_MCP_FLEET_CHANGED | typeof CONTROL_MCP_FLEET_HEAL
  > = {
    ...credentialControls(
      (credential, initial) => this.#installCredential(credential, initial),
      () => this.#verifyCredential()
    ),
    [CONTROL_INTERRUPT]: () => this.interrupt(),
    [CONTROL_SET_MODEL]: async (model) => {
      await this.#setModel(model);
      await this.#setEffort(this.#effort);
    },
    [CONTROL_SET_EFFORT]: (effort) => this.#setEffort(effort),
    [CONTROL_SET_PERMISSION_MODE]: (mode) => {
      const named = sharedModeNamed(mode);
      if (!named) {
        return Promise.reject(new Error(noMode(mode)));
      }
      this.#mode = named;
      return Promise.resolve({ permissionMode: named });
    },
    [CONTROL_SUPPORTED_MODELS]: () => Promise.resolve(this.#models),
    [CONTROL_SUPPORTED_COMMANDS]: () => Promise.resolve(this.#commands),
    [CONTROL_CONTEXT_USAGE]: () => this.#contextUsage(),
  };
}

/**
 * Whether a signal from outside ended `agy`, whose connection closed under a
 * prompt: read off its exit, which may come after the close. The turn so cut
 * has no end of its own: the hub hands it back to the session's next process.
 */
const killed = async (agy: AgyProcess): Promise<boolean> => {
  if (!agy.ended) {
    await runPromise(
      Effect.promise(() => agy.child.exited).pipe(
        Effect.timeout(AGY_EXIT_WAIT),
        Effect.ignore
      )
    );
  }
  // Its exit can be read here before {@link AgySession.#agyEnded} is told it.
  return agy.killed ?? (!agy.ended && typeof agy.child.signalCode === "string");
};

/** An error's words as agy said them. */
const saidBy = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** A session started in this host on `start`: its judge served, agy signed in, its session open. */
export const startAgyHost = async (
  start: AgyStart,
  ctx: AgyHostContext
): Promise<AgySession> => {
  const session = new AgySession(start, ctx);
  try {
    await session.open();
  } catch (error) {
    await session.stop().catch(() => undefined);
    throw error;
  }
  return session;
};

export type { AgySession };
