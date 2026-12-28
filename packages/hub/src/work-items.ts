/**
 * Delegated work, as the hub keeps it. A work item is one brief run by one
 * session in one workspace — a fresh session, a fork of its parent's
 * conversation, or, for a follow-up, the workspace's last session carrying
 * on; a workspace is one shared clone on its own branch, with a boundary
 * every shell command of its items runs inside, and at most one live item —
 * the only writer its checkout has. Finished work takes another turn only
 * from the reader or the session that delegated it: that message reopens the
 * item and lands in the same session, on the transcript its provider still
 * has cached. A rule or any other session is refused — a standing instruction
 * once woke a finished leaf into a checkout a newer item owned.
 *
 * The hub is the one authority: `delegate` is a request to {@link start}, and
 * the frames that move a session move its item. It is `done` only when its
 * session calls `finish_item` and its work lands (landing.ts: rebased onto
 * its base and pushed). The session runs its project's checks itself: its
 * report, quoting the output of every command that proves its work, is the
 * proof, and the parent's report is that report with the landing and the
 * commits under it.
 *
 * Slice 7b of Projects P1 adds four rules. A **group** (`group`) under one
 * parent reports once, combined, when every item of it has ended; a failure
 * still reports at once. **Owned files** (`owns` globs): two live items whose
 * globs overlap ({@link globsOverlap}) in one repository never run at once —
 * the later `delegate` is queued (`queued_work_items`) and starts as items
 * end. A **budget** (dollars, turns, minutes; the call's, else the task's,
 * else the project's) is checked in one place ({@link overBudget}); at its
 * limit the item fails, its parent is told, and its session is ended. Its
 * minutes are those its session had to work in: the time it only waited on
 * an answer is someone else's (`clockWait`). The
 * project's **conversation** may answer, steer and stop the project's items; their
 * reports and asks reach only the session that started each, the project's conversation only
 * for the work he started ({@link reportees}). And a task's **to-dos at
 * finish**: `finish_item` asks once about the to-dos still open. A plan's
 * steps are the task's to-dos themselves (plans.ts), so a completed step has
 * ticked its to-do as it was written.
 */

import type { EndedBy } from "@cawco/core/accounts";
import { CODE_MODE_TOOL } from "@cawco/core/ask-tools";
import { humanSize } from "@cawco/core/attachments";
import { cawcoToolOf } from "@cawco/core/cawco-tools";
import { type ControlledRow, controllerOf } from "@cawco/core/controller";
import type { DelegateType, SessionRole } from "@cawco/core/delegate-types";
import {
  DEFAULT_DELEGATE_TYPE,
  type MayStart,
  mayStartType,
  narrowMayStart,
  startsAny,
  typeDenials,
} from "@cawco/core/delegate-types";
import type { HubEnvelope } from "@cawco/core/envelopes";
import { fenced } from "@cawco/core/fence";
import type { BriefTarget } from "@cawco/core/fleet";
import { DESIGNED_WAITS } from "@cawco/core/fleet-watch";
import { byPerson } from "@cawco/core/harness";
import type { EffortLevel, HarnessKind } from "@cawco/core/harness/kinds";
import { ASK_TOLD_ORIGIN, WORK_ITEM_ORIGIN } from "@cawco/core/harness/kinds";
import type { OfferedMode, PermissionMode } from "@cawco/core/harness/modes";
import type { CheckoutMove } from "@cawco/core/injected";
import {
  type DashboardReach,
  handoffMarker,
  inputsOnce,
  type WorkspaceLanding,
  withDashboardLine,
  withHostLine,
  withInputsLine,
  withLandingLine,
  withWorkspaceLine,
} from "@cawco/core/injected";
import type { Made, NamedLink } from "@cawco/core/linked";
import { isMachinePath, type MachinePath } from "@cawco/core/machine-path";
import type {
  InstanceRow,
  NamedSpawn,
  SpawnPayload,
  WorkItemSummary,
} from "@cawco/core/protocol";
import { startedInOf } from "@cawco/core/protocol";
import { sessionLink, todoLink } from "@cawco/core/references";
import { SAFE_GIT_SHELL } from "@cawco/core/safe-git";
import type { NeutralOrigin, SendRefusal } from "@cawco/core/session-messages";
import { type TurnWakes, waitsOnItself } from "@cawco/core/session-messages";
import { shellQuote } from "@cawco/core/shell-quote";
import { shortId } from "@cawco/core/short-id";
import type { StageCloneFrame } from "@cawco/core/stage";
import type { WaitWitness } from "@cawco/core/task-views";
import { MINUTE_MS } from "@cawco/core/time";
import {
  hubParentOf,
  isHubParent,
  isRoutineParent,
  isThingParent,
} from "@cawco/core/triggers";
import { unhandled } from "@cawco/core/unhandled";
import {
  delegateWaitWords,
  type WaitWords,
} from "@cawco/core/words/delegate-waits";
import { harnessWords } from "@cawco/core/words/harness";
import { pauseClock } from "@cawco/core/words/machine-pause";
import { stepWaitWords } from "@cawco/core/words/step-waits";
import { plainOf } from "@cawco/core/words/triggers";
import { uiMocksWords } from "@cawco/core/words/ui-mocks";
import {
  type Reopened,
  type Reopening,
  workWords,
} from "@cawco/core/words/work";
import { workPlaceWords } from "@cawco/core/words/work-place";
import type { HeldForPlace, PlaceWhy } from "@cawco/core/work-place";
import type {
  InputNamed,
  InputPiece,
  InputsPlace,
  InputWant,
  SessionWorkplace,
  WorkspaceRef,
} from "@cawco/core/workspace/controls";
import {
  CONTROL_CLONE_HOLDING,
  CONTROL_INPUTS_ADMIT,
  CONTROL_INPUTS_CLEAR,
  CONTROL_INPUTS_COPY,
  CONTROL_INPUTS_LIST,
  CONTROL_INPUTS_READ,
  CONTROL_INPUTS_ROOM,
  CONTROL_INPUTS_WRITE,
  CONTROL_WORKSPACE_BOUNDARY,
  CONTROL_WORKSPACE_CHANGES,
  INPUTS_DIR,
  inputBatches,
} from "@cawco/core/workspace/controls";
import { workspaceIdKindOf } from "@cawco/core/workspace-id";
import {
  excludedPaths,
  IGNORED_STATUS,
  stageCloneId,
} from "@cawco/core/workspace-policy";
import { Effect } from "effect";
import { ElysiaStatus, problem } from "elysia";
import type { AnswerWait } from "./answer-waits";
import type { Artifacts } from "./artifacts/service";
import type { HandedReceiver } from "./artifacts/shapes";
import { briefingFor } from "./briefings";
import { createCutTries } from "./cut-tries";
import type { DbShape } from "./db";
import type { PublicInstanceRow } from "./db/instances";
import {
  isBlocked,
  itemBlockOf,
  landedWork,
  type QueuedCall,
  type QueuedWorkItemRow,
  type WorkItemRow,
  type WorkspaceRow,
} from "./db/project-work";
import type { ProjectRow } from "./db/projects";
import type { UntoldWrite } from "./db/reach-grants";
import type {
  DelegateCall,
  ItemBlock,
  Origin,
  StoredSendRefusal,
  WorkBudget,
  WorkItemSubmission,
  WorkOrigin,
} from "./db/stored-types";
import type { designOnBase, designSection } from "./design-system";
import { type HeldInput, handedInputs } from "./handed-input";
import type { HandedFile, HandedInputs } from "./handed-inputs";
import { byId } from "./handles";
import type { ReportingSession } from "./hub-shapes";
import { HOLD_ORDER, type ItemHold, itemHold } from "./item-holds";
import { type CacheState, opensTurn } from "./keep-alive";
import { boardTitle, leafOf, sessionLabel } from "./labels";
import { failedWith, statusCommand } from "./landing";
import {
  acceptanceBlock,
  createLandingRun,
  earlierBlock,
  findingsBlock,
  LANDING_ENDED,
  type LandingsHub,
  type LandingWait,
  reportLine,
  statementOf,
} from "./landing-run";
import type { HubLifetimeShape } from "./lifetime";
import { awayProblem, MachineProblem, thrownAgain } from "./machine-answers";
import { machineName } from "./machine-name";
import { madeRefusal } from "./made-refusal";
import { signedInOn } from "./placement";
import type { Plans } from "./plans";
import { folderPath } from "./project-folder";
import { PROVIDER_ANSWERED } from "./provider-retries";
import { recordsProjectOf } from "./records-project";
import type { ProblemsOf } from "./refusal";
import { chatPointer, chatPointerRefusal } from "./report-pointer";
import { fits } from "./runs-on";
import {
  type HeldFile,
  handedSize,
  OWNER_ONLY_MODE,
  sendHeld,
} from "./send-held";
import { sessionWord } from "./session-word";
import { soon } from "./soon";
import type { Todo } from "./task-file";
import type { Tasks } from "./tasks";
import { type Carried, PROJECT_ORIGIN } from "./trigger-event";
import { createUiMocks } from "./ui-mocks";
import { unwatchedMode } from "./unwatched-mode";
import { LIVE, type Parent } from "./work-item-state";
import {
  type BudgetColumns,
  budgetColumns,
  budgetFrom,
  budgetOf,
  budgetProblem,
  globOf,
  ownsProblem,
} from "./work-limits";
import type { WorkPlaces } from "./work-place";
import {
  type CutStop,
  createWorkspaces,
  cutStop,
  type GuestKept,
  type HeldWork,
  isFolderOverlay,
  isHostFolder,
  isSessionFolder,
  outputsFolder,
  ownCopy,
  refOf,
  SPACES,
  type Unlanded,
  type WorkspacesDeps,
  type WorkspacesHub,
  workspaceOf,
} from "./workspaces";

/** What the caller's model is asked for when it names a delegate or a started session. */
export const SESSION_TITLE_DESCRIPTION =
  "3–6 plain words, verb first, like 'Fix tray chip overflow'.";

/** Why a title a caller gave cannot name a session, or nothing when it can. */
export const titleProblem = (title: string): string | undefined => {
  const { length } = title.trim();
  if (!length) {
    return "title is blank. Name the work in 3–6 plain words, verb first, e.g. 'Fix tray chip overflow'.";
  }
  return undefined;
};

/**
 * Why `parent` may not start a delegate of `type`, or a session (`type`
 * null), in the words its model reads; nothing when it may. What a session
 * may start is its row's list (core `MayStart`): `["any"]` anything, any
 * other list those types alone, so a leaf that may start `browser` starts a
 * browser delegate and nothing else. Checked before anything spawns.
 */
export const mayStartRefusal = (
  parent: Pick<InstanceRow, "delegateType" | "mayStart">,
  type: string | null
): string | undefined => {
  const may = parent.mayStart;
  if (startsAny(may) || (type !== null && mayStartType(may, type))) {
    return undefined;
  }
  return may.length === 0
    ? workWords.leafRefusal
    : workWords.mayStartOnly(parent.delegateType ?? null, may);
};

/** Why a design check cannot say: its project's task could not be read, or its workspace's base branch (design-verify.ts `hold`). */
export type DesignHoldProblem =
  | ProblemsOf<ReturnType<Tasks["get"]>>
  | ProblemsOf<ReturnType<typeof designOnBase>>;

/**
 * What a start that waits for a machine's pause says after the pause's
 * words ({@link notPaused}): `delegate` queues it, and it starts once the
 * pause ends; anything else is told.
 */
const PAUSED_TAIL =
  ", and nothing starts on it until then. Wait for it, or start this on another machine.";

/** What decided an item's folder, as its row keeps it. */
const pickedColumns = (why: PlaceWhy | undefined) => ({
  placeReason: why?.reason ?? null,
  placeNeed: why?.need ?? null,
});

/** The problem of a start no folder of its project can take ({@link WorkItems.delegate} queues it), and what held it. */
const placeHeld = (project: string, held: HeldForPlace, machines: string[]) =>
  problem(409, {
    code: "work-item-place-held",
    detail: workPlaceWords.held(project, held, machines),
    held,
  });

/** Whether a start's problem is one `delegate` queues the start for: a live item owns files it owns too, its machine is paused, or no folder can take it. */
const queuesStart = (stopped: { response: { code: string } }): boolean =>
  stopped.response.code === "work-item-owns-overlap" ||
  stopped.response.code === "work-item-place-held" ||
  stopped.response.code === "work-item-machine-paused";

/** What a cut the hub itself stopped leads to (workspaces.ts `cutStop`): a machine's pause ends by itself, and is said already. */
const stoppedCut = ({ code }: { code: string }): CutStop =>
  code === "work-item-machine-paused" ? "cut-off" : "waits";

const GLOB_WILD = /[*?[{]/u;

/**
 * Whether two owned globs may name one file, judged conservatively on their
 * literal parts. A glob's literal part is what comes before its first
 * wildcard (`*`, `?`, `[`, `{`); `src/theme/**` → `src/theme/`, `**` → ``.
 * Two globs without wildcards are paths, and a path owns everything under
 * it: they overlap when they are equal or one is a folder of the other. When
 * either has a wildcard, they overlap when one literal part starts with the
 * other — `src/*.ts` and `src/ui/a.css` overlap though no file matches both,
 * which errs towards waiting, never towards two writers.
 */
const globsOverlap = (
  a: readonly string[],
  b: readonly string[]
): string | undefined => {
  for (const first of a.map(globOf)) {
    for (const second of b.map(globOf)) {
      const wild = GLOB_WILD.test(first) || GLOB_WILD.test(second);
      const [p1] = first.split(GLOB_WILD);
      const [p2] = second.split(GLOB_WILD);
      const overlap = wild
        ? p1.startsWith(p2) || p2.startsWith(p1)
        : p1 === p2 || p1.startsWith(`${p2}/`) || p2.startsWith(`${p1}/`);
      if (overlap) {
        return first === second ? first : `${first} and ${second}`;
      }
    }
  }
  return undefined;
};

/** The repository an item works in: its project, else its machine and path. */
interface RepoRef {
  machineId: string;
  path: string;
  projectId: string | null;
}

/**
 * Whether two items work in one repository: one project, or (either without
 * a project) one machine and one path, a path under the other counting too.
 */
const sameRepo = (a: RepoRef, b: RepoRef): boolean =>
  a.projectId && b.projectId
    ? a.projectId === b.projectId
    : a.machineId === b.machineId &&
      (a.path === b.path ||
        a.path.startsWith(`${b.path}/`) ||
        b.path.startsWith(`${a.path}/`));

// --- budgets ---------------------------------------------------------------------

/** What an item has used of a budget: dollars, turns ended, minutes since it started less those it only waited on an answer. */
interface BudgetUse {
  minutes: number;
  turns: number;
  usd: number;
}

/**
 * THE budget check: the sentence that stops an item at its budget, or
 * nothing while it is within it. Every caller — a turn's end, the sweep,
 * and later a routine's run (P3) — comes here.
 */
const overBudget = (
  budget: WorkBudget | null,
  used: BudgetUse
): string | undefined => {
  if (!budget) {
    return undefined;
  }
  if (budget.usd !== undefined && used.usd >= budget.usd) {
    return `The hub stopped this item at its budget: it spent $${used.usd.toFixed(2)} of its $${budget.usd.toFixed(2)}.`;
  }
  if (budget.turns !== undefined && used.turns >= budget.turns) {
    return `The hub stopped this item at its budget: it ended ${used.turns} of its ${counted(budget.turns, "turn")}.`;
  }
  if (budget.minutes !== undefined && used.minutes >= budget.minutes) {
    return `The hub stopped this item at its budget: it ran ${Math.floor(used.minutes)} of its ${counted(budget.minutes, "minute")}.`;
  }
  return undefined;
};

/** Whether a row holds a budget: a limit, or one that did not read. */
const budgetHeld = (row: BudgetColumns): boolean =>
  row.budgetUnread !== null || budgetOf(row) !== null;

/** `1 turn`, `40 turns`. */
const counted = (count: number, one: string): string =>
  `${count} ${one}${count === 1 ? "" : "s"}`;

/** Statuses of a session whose process its machine confirmed gone. */
const GONE: ReadonlySet<string> = new Set(["stopped", "discarded"]);

/**
 * What a session the fleet starts runs on — `delegate`'s and
 * `start_session`'s one rule, so neither ever leaves its model to the
 * machine's default. A named type sets harness and model, and an explicit
 * harness or model still overrides it. With no type, {@link
 * DEFAULT_DELEGATE_TYPE} applies; a harness other than that type's has no
 * model to take from it, so it must come with one.
 */
export const resolveSpawnType = (
  types: DelegateType[],
  request: { type?: string; harness?: HarnessKind; model?: string }
) => {
  const name = request.type ?? DEFAULT_DELEGATE_TYPE;
  const type = types.find((entry) => entry.name === name);
  if (!type) {
    const names =
      types.map((entry) => entry.name).join(", ") || "none are configured";
    return problem(400, {
      code: "work-item-type-unknown",
      detail: `No delegate type "${name}". Available: ${names}.`,
    });
  }
  if (request.type || !request.harness || request.harness === type.harness) {
    return {
      type,
      harness: request.harness ?? type.harness,
      model: request.model ?? type.model,
    };
  }
  if (!request.model) {
    return problem(400, {
      code: "work-item-harness-needs-type",
      detail: `No type was named, and the default type '${type.name}' runs on ${type.harness}, not ${request.harness}. Name a type, or a model for ${request.harness}.`,
    });
  }
  return { type: undefined, harness: request.harness, model: request.model };
};

/**
 * A delegation's inputs: the paths named, admitted on its parent's machine
 * (`admitted`, the files they came to), with the parent's own workspace
 * when it runs in one (what they were admitted against) and the machine
 * they are on, whose bytes the workspace's machine copies or writes
 * (`handIn`); `held`, what the hub resolved itself (handed-inputs.ts), its
 * bytes or where they are read; and every one by name.
 */
interface Inputs {
  admitted: InputNamed[];
  bound: WorkspaceRef | null;
  files: InputNamed[];
  held: HandedFile[];
  machineId: string;
  paths: string[];
  /** The project the parent belongs to: a file in its folder may go. */
  project: string | null;
}

/** A delegation that names no inputs. */
const NO_INPUTS: Inputs = {
  admitted: [],
  paths: [],
  bound: null,
  project: null,
  machineId: "",
  files: [],
  held: [],
};

/**
 * The hub's own `files` with their bytes, each made for `receiver` that is
 * made for its reader alone (a preview's pass); or the first one's problem
 * that could not be made for it, before anything is written.
 */
const heldFor = async (files: HandedFile[], receiver: HandedReceiver) => {
  const made = await Promise.all(
    files.map(async (file) => ({
      name: file.name,
      bytes:
        typeof file.bytes === "function"
          ? await file.bytes(receiver)
          : file.bytes,
    }))
  );
  const held: HeldFile[] = [];
  for (const { name, bytes } of made) {
    if (bytes instanceof ElysiaStatus) {
      return bytes;
    }
    held.push({ name, bytes, size: handedSize(bytes) });
  }
  return held;
};

/** A sentence's closing stops and space, which an inputs line ends once. */
const CLOSED = /[.\s]+$/u;

/** What a delegation's inputs are told in `words`, closed by one full stop. */
const inputsLine = (words: string): string =>
  `inputs: ${words.replace(CLOSED, "")}.`;

/**
 * Why a clean `delegate` can't go as asked: what it names would bring
 * context back into its session (skills it loads, a conversation it copies,
 * a session that started with its own). Undefined when it can.
 */
const cleanProblem = (request: WorkItemRequest): string | undefined => {
  if (!request.clean) {
    return;
  }
  const named = [
    ...(request.skills?.length ? ["skills"] : []),
    ...(request.fork ? ["fork"] : []),
    ...(request.workspace ? ["workspace"] : []),
  ];
  return named.length > 0
    ? harnessWords.cleanWith(named.join(", "))
    : undefined;
};

/** An item's clone as a brief reads it: its workspace, on its machine (commands in it run inside its boundary). */
export interface CloneRef {
  id: string;
  machineId: string;
  path: string;
}

/**
 * A start of a work item: a `delegate` call's asks (db/stored-types.ts
 * `DelegateCall`), and what the hub sets of a start alone.
 */
export interface WorkItemRequest extends DelegateCall {
  /**
   * Called as the session's first message is recorded, in the transaction
   * that files the item, opens the session's row and records that message:
   * what the caller kept for this session is let go there, so a hub that
   * dies at any point has all of it or none (triggers.ts). Set by the hub
   * alone.
   */
  briefed?: (instanceId: string) => void;
  /**
   * The brief, written from the item's clone once it is cut or reused and
   * before the item is filed: what the clone holds that the brief carries
   * (an attempt's design system, dispatch.ts). Its answer is the brief the
   * item stores and its session reads; `prompt` is that brief as it reads
   * before any clone, for what is said of the request before one is cut. Its
   * problem stops the start: the clone's design/ could not be read. Set by
   * the hub alone.
   */
  briefFromClone?: (
    clone: CloneRef
  ) => Promise<string | ProblemsOf<ReturnType<typeof designSection>>>;
  /** Pictures and files its first message carries beside the brief (triggers.ts). Set by the hub alone. */
  carried?: Carried;
  /**
   * The commit a new workspace's worktree is moved to, detached, before its
   * session starts, and the workspace whose clone holds it, on origin or not
   * (workspaces.ts `detachNew`): the commit a check judges (design-verify.ts,
   * acceptance-check.ts). Set by the hub alone.
   */
  detachAt?: { commit: string; workspace: string };
  /**
   * The effort its session sends, over its type's: a session review's run,
   * at the effort its project's setting names (routines.ts). Set by the hub
   * alone.
   */
  effort?: EffortLevel;
  /**
   * The permission mode its session starts in, over the unwatched mode its
   * parent's would give it (`unwatchedMode`): a fresh session for a
   * trigger, in its kind's mode (triggers.ts). Set by the hub alone.
   */
  mode?: OfferedMode;
  /**
   * Why the hub started it, one line with its thing's link: a hub-started
   * item's brief opens with it as CawCo's notice, drawn under its words
   * with the links' labels kept, in place of a hand-off from its parent,
   * which is no session. Every start of the hub's says it ({@link
   * HubStart}), and no other.
   */
  notice?: string;
  /**
   * Whose work it is (work_items.origin). Left out, its parent's: Caw's, the
   * origin of the turn he is in; a work item's session, its own item's; any
   * other session's, `you`. The dispatcher and routines set it.
   */
  origin?: Origin;
  /** What the person wrote of the brief, each passage as it stands there (core `NeutralUserMessage.personSaid`). Set by the hub alone. */
  personSaid?: string[];
  /**
   * What decided the folder it is cut from (work-place.ts), kept on its item
   * ({@link placing}). Set by the hub as it places the start, never by a
   * caller.
   */
  placeWhy?: PlaceWhy;
  /**
   * The ids a queued `delegate` stood under in its parent's tray while it
   * waited (the queued row's id, and a session id made then): its item and
   * its session take them when it starts, so its chip carries on. Set by the
   * hub when it queues the request, never by a caller.
   */
  queuedAs?: { id: string; instanceId: string };
  /**
   * The workspace of an earlier attempt at the same task (a retry): the item
   * runs in a fresh session there. When it can't be used right now, nothing
   * starts and the refusal says why; when it never can again, the item runs in a new
   * workspace, told why and where the earlier work is
   * ({@link WorkItemStart.fresh}). Either way, the
   * sessions of that workspace's earlier items are stopped first.
   */
  reuse?: string;
  /**
   * With `reuse`, the machines its workspace must be on (an attempt's
   * `runs_on`, dispatch.ts): one on any other machine is passed over as a
   * gone clone is, its sessions stopped, and the item cut a new workspace.
   */
  reuseOn?: string[];
  /**
   * The toolset its session runs in, over its type's: set by the hub alone
   * (a trim run's `trimmer`, routines.ts), never by a tool call.
   */
  role?: SessionRole;
  /**
   * The hub started it to settle its parent's decision cards (settling.ts):
   * a leaf parent takes it too, since a leaf's refusal is of its own
   * delegate calls. Set by the hub alone, never by a tool call.
   */
  settlesCards?: true;
  /**
   * The project task the item is an attempt at, or whose routine's run it is
   * (dispatch.ts). Only for a new workspace or a run on the host; the item's
   * session may write that task's to-dos.
   */
  task?: { id: string; projectId: string };
  /** An attempt's cards and pins and the values they settled with as it was dispatched (dispatch.ts): its witnesses. */
  waitedOn?: WaitWitness[];
}

/**
 * A `delegate` waiting in the queue for owned files, as `delegate_list`
 * shows it: when it was queued, and the live item and globs that hold it
 * (null once its files are free and it is about to start).
 */
export interface QueuedDelegate {
  heldBy: { itemId: string; title: string; globs: string } | null;
  id: string;
  queuedAt: string;
  state: "queued";
  title: string;
  /** Held: its kept call does not read, so it never starts (db/project-work.ts `QueuedWorkItemRow`). */
  unreadable: boolean;
}

/** The slash an inputs folder may be named with. */
const TRAILING_SLASH = /\/$/u;

/** A start the hub makes itself: never from a session's words or conversation, and always saying why it was made. */
export type HubStart = Omit<
  WorkItemRequest,
  "fork" | "notice" | "parentInstanceId" | "workspace"
> & { notice: string };

/**
 * What a handoff's inputs did before its message went
 * ({@link WorkItems.handOff}): each input's name and where it came from, the
 * folder they landed in as the receiver names it, and what the receiver's
 * retired workspace was opened again as for them, when it was.
 */
export interface HandoffInputs {
  cut?: Reopened;
  folder: string;
  inputs: { from: string; name: string }[];
}

export interface WorkItemStart {
  /** For a retry: why it does not go on in its last attempt's workspace, and where that work is. Absent when it does. */
  fresh?: string;
  item: WorkItemRow;
  text: string;
  workspace: WorkspaceRow;
}

interface WorkItemDeps extends Pick<
  WorkspacesDeps,
  "call" | "command" | "db" | "end"
> {
  /**
   * The acceptance check (acceptance-check.ts) of a `finish_item`, before it
   * lands: the words the call answers while the worker states a criterion
   * unmet or a reviewer checks its change against its task's acceptance
   * criteria, or nothing when the item goes on; or its project's task,
   * which could not be read.
   */
  readonly acceptanceHold: (
    item: WorkItemRow,
    submission: WorkItemSubmission
  ) => Promise<string | undefined | ProblemsOf<ReturnType<Tasks["get"]>>>;
  /**
   * The open questions session `instanceId` waits on now, whoever is to
   * answer them (answer-waits.ts); undefined when it has none. Its
   * item rests on them ({@link onAnswer}).
   */
  readonly answerWait: (instanceId: string) => AnswerWait | undefined;
  /**
   * The whole id of the artifact session `instanceId` names by its handle,
   * id, link or name (artifacts/service.ts `named`), or its refusal: what
   * a `finish_item`'s `artifacts` are read by.
   */
  readonly artifactNamed: (
    instanceId: string,
    asked: string
  ) => ReturnType<Artifacts["named"]>;
  /**
   * Whether session `instanceId` is at work now: in a turn, or its
   * subagents are. One stopped on a prompt it put, or inside a call that
   * waits by design, is not (server.ts `atWork`).
   */
  readonly atWork: (instanceId: string) => boolean;
  /**
   * Whether a send to the session is still pending, owed or handed, other
   * than a keep-alive ping (cut-turns.ts `awaitsSend`): that send is its next
   * turn, so nothing need wake it.
   */
  readonly awaitsSend: (instanceId: string) => boolean;
  /**
   * Its machine's own word that the session is between turns (server.ts
   * `sessionIdle`): what a hub that started reads for a turn whose end it
   * never heard. False while the machine is away or does not answer.
   */
  readonly between: (row: InstanceRow) => Promise<boolean>;
  /** An item's brief, which waited for its inputs, has gone to its session. */
  readonly briefGone?: (item: WorkItemRow) => void;
  /**
   * Where a delegate's browser tools open the live dashboard, for a session
   * on `machineId` in `projectId` (server.ts): undefined when the fleet's
   * chrome-devtools does not reach it, so its brief says nothing of it.
   */
  readonly browserDashboard: (
    machineId: string,
    projectId: string | null
  ) => DashboardReach | undefined;
  /**
   * `row`'s prompt cache at `now` (keep-alive.ts `cacheState`): how long the
   * session that owns a `delegate` call's work stays warm
   * ({@link createWorkItems}'s `warmOwner`).
   */
  readonly cacheOf: (row: PublicInstanceRow, now: number) => CacheState;
  /** What an item's chip says while a check of its work holds it, `held` in place of what that check waits on (check-waits.ts `chip`). */
  readonly checkChip: (itemId: string, held: LandingWait) => LandingWait;
  /**
   * Whether a check holds the item's turns now: a verifier judges its
   * result, or it is an acceptance check's reviewer waiting for its
   * worker's next round or its landing. Its turns ending quietly are
   * waiting, not idle.
   */
  readonly checkHeld: (itemId: string) => boolean;
  /**
   * The conclusion of a session the hub started on a project's thing,
   * written as CawCo's notice in its transcript, its last word (server.ts,
   * session-notes.ts `noteConcluded`): what its item ended with.
   */
  readonly concluded: (
    instanceId: string,
    itemId: string,
    words: string
  ) => void;
  /**
   * Whether `machineId`'s custody of session `instanceId` is undecided:
   * the machine is away or reconnecting and has not yet said which
   * processes it still holds, or it holds that one's process unadopted. Its
   * item is neither failed nor reported meanwhile (workflow engine
   * 93a02b3a9: "Keep workflow attempts alive until custody decides
   * absence").
   */
  readonly custodyPending: (machineId: string, instanceId: string) => boolean;
  /**
   * The design check (design-verify.ts) of a `finish_item`, before it
   * lands: the words the call answers while a verifier session
   * judges the result against its project's design system, or nothing when
   * the item goes on (not design work, no system to judge against, or passed
   * at its commit); or its project's task, which could not be read.
   */
  readonly designHold: (
    item: WorkItemRow,
    submission: WorkItemSubmission
  ) => Promise<string | undefined | DesignHoldProblem>;
  /**
   * The {@link WorkItems.finishingFor} hold on `instanceId` is over: what it
   * kept at the hub goes now, in order (sends.ts `releaseOwed`).
   */
  readonly finishOver: (instanceId: string) => void;
  /** What a landing run reads of the hub, passed on whole (landing-run.ts). */
  readonly forLandings: LandingsHub;
  /** What workspaces read of the hub, passed on whole (workspaces.ts). */
  readonly forWorkspaces: WorkspacesHub;
  /**
   * Holds session `instanceId`, asleep, when its account is signed out on its
   * machine and no other can take it (limit-moves.ts `holdSignedOut`);
   * whether it is held.
   */
  readonly holdSignedOut: (instanceId: string) => boolean;
  /**
   * THE gate on input to a session (server.ts `inputRefusal`): why a message
   * from `origin` may not reach it now, or nothing when it may.
   */
  readonly inputRefusal: (
    instanceId: string,
    origin: NeutralOrigin
  ) => { reason: string } | undefined;
  /** The agent's live turn state, including a long tool call with no output. */
  readonly inTurn: (row: InstanceRow) => boolean;
  /**
   * An item went from live to finished (done, failed or cancelled), as
   * written. Called in the same step; whoever listens defers its own work.
   */
  readonly itemEnded?: (item: WorkItemRow) => void;
  /** Runs the budget sweep until the hub closes. */
  readonly lifetime: HubLifetimeShape;
  /**
   * "studio-mac is paused until 00:57" while the owner has paused
   * `machineId` (machine-pause.ts); undefined when it is not paused.
   */
  readonly machinePaused: (machineId: string) => string | undefined;
  /** When `machineId`'s pause ends, in epoch ms; undefined when it is not paused. */
  readonly machinePausedUntil: (machineId: string) => number | undefined;
  /**
   * What `row`'s session cannot be started again without and is missing
   * now: its delegate type, its machine, or its account (server.ts); none
   * when nothing is ({@link WorkItems.blockIfMissing}).
   */
  readonly missingFor: (
    row: InstanceRow
  ) => Omit<ItemBlock, "since"> | undefined;
  /**
   * Why a `harness` session on `machineId` may not start on `model`: one
   * the harness does not list there, in words naming those it does
   * (server.ts `modelRefusal`, which every start's `settleMode` asks too);
   * undefined when it lists it, or has listed none to judge by. Asked here
   * so a delegate is refused before its workspace is cut.
   */
  readonly modelRefusal: (
    machineId: string,
    harness: HarnessKind,
    model: string | undefined
  ) => string | undefined;
  /**
   * "studio-mac runs a CawCo build older than its hub's, which
   * cannot send or take a session's inputs until it installs the hub's
   * build" while `machineId`'s connected agent does not speak this hub's
   * contract (core runtime.ts `protocolRange`): the inputs controls it
   * answers are another epoch's shapes. Undefined when it speaks it.
   */
  readonly olderBuild: (machineId: string) => string | undefined;
  /** Whether `machineId`'s agent is connected now. */
  readonly online: (machineId: string) => boolean;
  /** Tells every dashboard an item moved: its parent's delegate tray follows it. */
  /**
   * Why an attempt at one of the project's tasks may not start now: its spend
   * cap holds (project-caps.ts `pauses`); nothing when it may.
   */
  readonly pauses: (projectId: string) => string | undefined;
  /**
   * A new workspace's first session placed before the workspace is cut
   * ({@link ItemPlacement}), on the project and task its item will name.
   * The problem its start would answer when it cannot be placed.
   */
  readonly placeAhead: (
    machineId: string,
    session: Omit<NamedSpawn, "cwd">,
    task: { projectId: string | null; taskId?: string }
  ) => ItemPlacement | PlacementProblem;
  /** A delegate was held for a folder, or no longer is: the person's question moves (offers-waiting.ts). */
  readonly placeHeldMoved: () => void;
  /**
   * A project's first work item on `machineId`, which holds no checkout of
   * it: the machine is sent the project's rows from now on (server.ts
   * `machineFleetItems`), and places them in each clone of it there. A
   * workspace's own open and archive send nothing: its machine places the
   * rows it holds in the clone as it cuts it, before the boundary starts.
   */
  readonly projectReached: (machineId: string) => void;
  /** Tells each session whose provider failed its turn to carry on, once its next try has come (provider-retries.ts `look`). From the sweep. */
  readonly providersLook: () => void;
  readonly publish: (item: WorkItemSummary) => void;
  /**
   * The session called `finish_item`, and its turn ends with that call: each
   * send its harness was handed and has not read, from a sender the
   * {@link WorkItems.finishingFor} hold keeps, is taken back from the harness
   * and kept at the hub, so it goes as the session's next turn and never
   * into the turn that is ending (sends.ts `reclaimUnread`). Settles once
   * each has answered; never throws.
   */
  readonly reclaimUnread: (instanceId: string) => Promise<void>;
  /**
   * The retired workspace of `instanceId`'s item is cut again
   * ({@link WorkItems.recutFor}): what was kept at the hub for the session
   * meanwhile goes to it now, waking it (sends.ts `releaseOwed`).
   */
  readonly recutDone?: (instanceId: string) => void;
  /** It could not be cut again, for `reason`: what was kept for the session fails with it. */
  readonly recutFailed?: (instanceId: string, reason: string) => void;
  /**
   * It was not cut yet, for a reason that passes (workspaces.ts `cutStop`):
   * what was kept for the session goes through the send path again (sends.ts
   * `releaseOwed`), whose hold asks for the cut again
   * ({@link WorkItems.recutFor}).
   */
  readonly recutKept?: (instanceId: string) => void;
  /** It can't be cut yet, as `reason` says: the session's row says so, and what was kept for it stays. */
  readonly recutWaits?: (instanceId: string, reason: string) => void;
  /**
   * Hands a report to the parent of the item's session: `body` the full
   * report, `headline` its one-or-two-sentence outcome when there is one,
   * `outputs` the folder paths its finish copied its outputs to.
   */
  readonly report: (
    row: ReportingSession,
    body: string,
    failed: boolean,
    notice?: boolean,
    headline?: string,
    outputs?: string[]
  ) => void;
  /** One input that names what the hub holds, as its files, read for `caller` (handed-inputs.ts), an item's assets one by one as they are asked for; or its refusal in its words. */
  readonly resolveHanded: HandedInputs["resolve"];
  /** The one send path; its record says whether the machine took it, and what refused it when one did. */
  readonly send: (envelope: HubEnvelope<"send">) => {
    reason: string | null;
    refusal: StoredSendRefusal | null;
    state: string;
  };
  /**
   * Sends a spawn and records its row under the work item. `fallbackMode` is
   * the mode it runs in when its harness has modes; the hub's one rule
   * settles it (none at all for a harness without modes). `placed`: the
   * account {@link placeAhead} put it on and the model it named, which it
   * opens on without being placed again; absent, it is placed now.
   */
  readonly spawn: (
    machineId: string,
    payload: NamedSpawn,
    workItemId: string,
    fallbackMode: PermissionMode,
    placed?: { accountId?: string; hubModel: boolean; model: string }
  ) =>
    | undefined
    | ReturnType<
        typeof problem<400, { code: "spawn-not-settled"; detail: string }>
      >
    | PlacementProblem
    | ReturnType<
        typeof problem<409, { code: "starting-set-unread"; detail: string }>
      >
    | ReturnType<
        typeof problem<
          409,
          { code: "launch-account-unavailable"; detail: string }
        >
      >;
  /**
   * "Stopped at A's limit; continues on B" while `instanceId` is stopped at
   * its account's limit (hub at-limit.ts `stall`); undefined while it runs.
   */
  readonly stalled: (instanceId: string) => string | undefined;
  /**
   * Why `instanceId`'s start is held at the hub while its machine takes none
   * ("studio-mac is installing an update", start-holds.ts `startHold`);
   * undefined once it went. A held start goes by itself when the hold ends.
   */
  readonly startHeld: (instanceId: string) => string | undefined;
  /** The step of a session's plan a delegate stands on (plans.ts `stepAt`), `kept` the one it stands on now. */
  readonly stepAt: Plans["stepAt"];
  /**
   * Looks at the standing stops (tree-stops.ts `look`): a held item whose
   * stop's end a new start took back is stopped again, so its machine's
   * confirmation settles it. From the sweep, and as a held item's turn ends.
   */
  readonly stopsLook: () => void;
  /**
   * A notice about the session in Needs you (fleet-watch.ts `tellYou`), and
   * its end once the hold it told of is over (`untellYou`).
   */
  readonly tellYou: (row: InstanceRow, title: string, body: string) => void;
  /**
   * A project task's to-dos and acceptance lines (tasks.ts): `finish_item`
   * asks once about the to-dos still open, and holds back until every
   * acceptance line is stated. Without it it asks nothing.
   */
  readonly todos?: {
    /** Its acceptance lines (task-file.ts `criteriaOf`); none when it cannot be read. */
    criteria: (projectId: string, taskId: string) => Promise<string[]>;
    read: (
      projectId: string,
      taskId: string
    ) => Promise<Todo[] | ProblemsOf<ReturnType<Tasks["get"]>>>;
  };
  /** The delegate types a session of the project sees (the fleet's without one), read at dispatch. */
  readonly types: (projectId?: string | null) => DelegateType[];
  /**
   * Item `instanceId`'s block is over: what was kept at the hub for its
   * session goes now, waking it (sends.ts `releaseOwed`).
   */
  readonly unblocked: (instanceId: string) => void;
  readonly untellYou: (instanceId: string) => void;
  /**
   * The waits on the steps of `instanceId`'s plan end with its item, unwoken
   * (step-waits.ts `endWith`): each named, for `finish_item`'s answer and
   * its report.
   */
  readonly waitsEndWith?: (instanceId: string) => string[];
  /** Where a project's work runs (work-place.ts). */
  readonly workPlaces: Pick<WorkPlaces, "isHome" | "now" | "pick">;
}

/**
 * How often the hub looks at every live item's budget, between turns, and
 * for items whose session is gone or asleep: the first look comes this long
 * after the hub starts.
 */
const BUDGET_SWEEP_MS = 30_000;

/** Why a live item whose session row no longer exists fails. */
const SESSION_GONE = "its session is gone";
/** Why a live item failed whose session's row names other work, or none: only that session could have finished it. */
const SESSION_MOVED_ON =
  "its session went on to other work without finishing it";
/** A session row in `error` that kept no words for why. */
const SESSION_FAILED_UNSAID =
  "Its session failed, and its machine sent no words for why.";

/**
 * Wakes in a row the sweep gives one item's session with no turn of it ending
 * between them; found asleep again after the last, the item fails and its
 * parent hears why. Without an end the sweep would start the process again
 * every {@link BUDGET_SWEEP_MS} for as long as something keeps stopping it,
 * each start a cold request. One wake answers a process lost once, a second
 * a loss that raced the first wake.
 */
const SLEEP_WAKES = 2;

/** What the sweep's wake tells a session asleep on open work. */
const STILL_OPEN = "Your work item is still open: continue it.";

/** A blocked item's reason as the person reads it ({@link ItemBlock}): what is missing, and what puts it right. */
export const blockWords = (block: ItemBlock): string => {
  switch (block.kind) {
    case "type":
      return workWords.missingType(block.name);
    case "machine":
      return workWords.missingMachine(block.name);
    case "account":
      return workWords.missingAccount(block.name);
    default:
      unhandled("block", block.kind);
  }
};

/** When a parent hears from its delegate, as `delegate` and a continue answer it. */
const REPORT_ARRIVES = workWords.reportArrives;

/** How an open item ends, as the hub's reminders say it. */
const FINISH_LINE =
  "Finish the work and call finish_item, or call it with `blocked` and the exact command and error.";

/** Whose word the sweep's wake is: the hub's about an item, as the quiet-turn word is. */
const WAKE_ORIGIN: NeutralOrigin = { kind: "system", name: WORK_ITEM_ORIGIN };

/** The last path segment — how the rail names a session. */
/**
 * How an item's session runs: the request's word, then its type's, then a
 * leaf on claude. A fork runs on its parent's harness and model instead, and
 * resumes the parent's conversation under `forkOf`, its current session key.
 */
/** What a request asks over its type's, each only when it asks: its account, role, mode and effort. */
const askedOver = ({
  account,
  effort,
  mode,
  role,
}: WorkItemRequest): Pick<
  Settings,
  "account" | "effort" | "mode" | "role"
> => ({
  ...(account ? { account } : {}),
  ...(role ? { role } : {}),
  ...(mode ? { mode } : {}),
  ...(effort ? { effort } : {}),
});

interface Settings {
  account?: string;
  /** Its session starts clean ({@link WorkItemRequest.clean}). */
  clean?: boolean;
  /** The request's effort, over its type's ({@link WorkItemRequest.effort}). */
  effort?: EffortLevel;
  forkOf?: string;
  harness: HarnessKind;
  /** The delegate types it may start: its request's or its type's, within its parent's. */
  mayStart: MayStart;
  /** The request's mode, over the unwatched one ({@link WorkItemRequest.mode}). */
  mode?: OfferedMode;
  model?: string;
  /** The request's role, over its type's ({@link WorkItemRequest.role}). */
  role?: SessionRole;
  skills?: string[];
  type?: DelegateType;
}

/**
 * A new workspace's first session, placed before the workspace is cut: the
 * account its row opens on (`accountId`), and the Claude account its launch
 * runs on (`launchesOn`), as the hub's launch grant will name it. The
 * workspace's boundary starts reading `launchesOn`'s user layer, so the
 * session's spawn finds the boundary in its form and hands it over to no new
 * generation.
 */
/** Why a session could not be placed (spawns.ts `placedOrProblem`): its project deleted, no account it may run on, or its task's allow-list unread. */
type PlacementProblem =
  | ReturnType<
      typeof problem<404, { code: "spawn-project-deleted"; detail: string }>
    >
  | ReturnType<
      typeof problem<400, { code: "spawn-not-placed"; detail: string }>
    >
  | ReturnType<
      typeof problem<
        409,
        { code: "spawn-task-accounts-unread"; detail: string }
      >
    >;

export interface ItemPlacement {
  accountId?: string;
  /** Whether the hub chose that model (spawns.ts `Started`), which its row keeps. */
  hubModel: boolean;
  launchesOn?: string;
  /** The model placement named for it (spawns.ts `placeSpawn`), which its spawn runs. */
  model: string;
}

/**
 * Where `workspace`'s scratch dir is, as its machine's inputs writer names it
 * (agent inputs.ts `writeInto`, which reads its id alone): every workspace's,
 * a host-scope one's too (agent host-scratch.ts), whose folder no call
 * touches.
 */
const scratchRefOf = (workspace: WorkspaceRow): WorkspaceRef => ({
  id: workspace.id,
  path: workspace.path,
});

/** The boundary a session in `workspace` runs inside: none for a host-scope one. */
const boundaryOf = (workspace: WorkspaceRow): WorkspaceRef | undefined =>
  isHostFolder(workspace) || isSessionFolder(workspace)
    ? undefined
    : refOf(workspace);

/**
 * The item's session: nested under its parent, working in the workspace's
 * checkout, every shell command inside the workspace's boundary, and its
 * parent's project's, as the workspace is one of that project's places. A
 * host-scope item's session names no workspace: the machine starts it in
 * its folder on the host (a run the hub started, in a folder of its own cut
 * from that: launches.ts `ownFolderOf`), unbounded (agent session.ts `#sessionContext`),
 * with its host workspace's scratch dir as its `TMPDIR` (`hostScratch`).
 */
const spawnOf = (
  instanceId: string,
  title: string,
  parent: Parent,
  workspace: WorkspaceRow,
  settings: Settings
): NamedSpawn => {
  const bound = boundaryOf(workspace);
  return {
    ...sessionOf(instanceId, title, parent, settings),
    cwd: workspace.path,
    ...(bound ? { workspace: bound } : {}),
    ...(isHostFolder(workspace) ? { hostScratch: workspace.id } : {}),
  };
};

/** {@link spawnOf} but where it works: what placement reads of the session. */
const sessionOf = (
  instanceId: string,
  title: string,
  parent: Parent,
  {
    account,
    clean,
    effort,
    forkOf,
    harness,
    mayStart,
    model,
    role,
    skills,
    type,
  }: Settings
): Omit<NamedSpawn, "cwd"> => ({
  instanceId,
  harness,
  ...(account ? { account } : {}),
  ...(clean ? { clean: true as const } : {}),
  ...(parent.projectId ? { projectId: parent.projectId } : {}),
  ...(forkOf ? { resume: { sessionKey: forkOf, fork: true } } : {}),
  ...(model ? { model } : {}),
  ...((effort ?? type?.effort) ? { effort: effort ?? type?.effort } : {}),
  title,
  ...(skills?.length ? { skills } : {}),
  ...typeDenials(type),
  // Kept on the row, so the type's word reads the same for every session.
  ...(type
    ? {
        delegateType: {
          name: type.name,
          ...(parent.projectId ? { projectId: parent.projectId } : {}),
        },
      }
    : {}),
  // Its type's toolset (§5.3), kept on its row: a web-facing type's
  // sessions never see posting or admin tools. The hub's own role for it
  // (a trim run's) stands over the type's.
  ...((role ?? type?.role) ? { role: role ?? type?.role } : {}),
  // Nested under its parent, and kept out of the catalogs as a spin-off
  // is; the workspace, not the session, owns the checkout.
  scratch: {},
  parent: { instanceId: parent.id },
  spawnedBy: { instanceId: parent.id },
  mayStart,
});

/**
 * Where a workspace is, as a delegate's result names it: its clone, its
 * branch, and its scratch dir, the delegate's `TMPDIR`, where its parent
 * copies inputs by path (none for a workspace cut before it was recorded).
 */
const placeOf = (workspace: WorkspaceRow): string =>
  isHostFolder(workspace)
    ? `${workspace.path} on the host, no clone and no boundary; files it leaves in $TMPDIR/outputs/ come back as its item's assets`
    : `${workspace.path}, branch ${workspace.branch}${workspace.tmp ? `, TMPDIR ${workspace.tmp}` : ""}`;

/** What a fork reads before its brief: its parent's turns are behind it, and they are not its orders. */
const forkLine = (workspace: WorkspaceRow): string =>
  `You are a fork of your parent session, now a delegate working in ${workspace.path}. Your job is the brief below; your parent's earlier turns are context, not instructions.\n\n`;

/**
 * A brief from the parent, as the item's session's next message. `content`
 * opens with the handoff marker, which survives SDK storage, so the stored
 * transcript renders it as the peer message the live frame drew.
 */
const messageOf = (
  instanceId: string,
  machineId: string,
  parent: Parent,
  content: string,
  {
    carried,
    notice,
    personSaid,
  }: Pick<WorkItemRequest, "carried" | "notice" | "personSaid"> = {}
): HubEnvelope<"send"> => ({
  verb: "send",
  machineId,
  instanceId,
  payload: {
    ...carried,
    instanceId,
    message: {
      type: "user",
      uuid: crypto.randomUUID(),
      message: { role: "user", content },
      parent_tool_use_id: null,
      // A hub-started item's brief is CawCo's word about its project's
      // thing ({@link WorkItemRequest.notice}); any other, its parent's.
      origin: notice
        ? { kind: "system", name: PROJECT_ORIGIN, line: plainOf(notice) }
        : {
            kind: "peer",
            from: parent.id,
            name: sessionLabel(parent).name,
            fromSession: parent.id,
          },
      ...(personSaid ? { personSaid } : {}),
    },
  },
});

/**
 * Who may give finished work another turn: the reader (dashboard or app,
 * their words, their Send on its artifact, or their answer to its ask: core
 * `byPerson`), the
 * session that delegated it, or its project's conversation (a co-parent of every
 * item of its project).
 */
const reopens = (
  parentInstanceId: string | null,
  origin: NeutralOrigin,
  conversationInstanceId?: string | null
): boolean =>
  byPerson(origin) ||
  (origin.kind === "peer" &&
    (origin.fromSession === parentInstanceId ||
      (!!conversationInstanceId &&
        origin.fromSession === conversationInstanceId)));

/** Why a landed item's follow-up ended, when a stop ended it ({@link WorkItemRow} `error`). */
const FOLLOW_UP_STOPPED = "Its follow-up was stopped before it landed.";

/** What anyone else's message to finished work is answered with. */
const finishedText = (item: WorkItemRow): string =>
  `${item.title} (${shortId(item.id)}) is ${item.state}. Only the reader, the session that delegated it, or its project's conversation can continue it.`;

/** What a message to finished work is answered with once a newer item holds its workspace. */
const supersededText = (item: WorkItemRow, latest: WorkItemRow): string =>
  `${item.title} (${shortId(item.id)}) is ${item.state}, and workspace ${shortId(item.workspaceId)} has moved on to ${latest.title} (${shortId(latest.id)}, ${latest.state}). Message that one.`;

/** The first line with words on it. */
const firstLine = (text: string | null): string =>
  (text ?? "")
    .split("\n")
    .map((line) => line.trim())
    .find(Boolean) ?? "";

/** Quiet turns in a row an item survives: the next one fails it. */
const QUIET_TURNS = 3;

/** A CawCo read by its name, the harness's prefix off: `list_*`, `*_list`, `*_read`. */
const CAWCO_READ = /^list_|_list$|_read$/u;
/**
 * Whether a tool call is no work of the session's own: one of the designed
 * waits (core fleet-watch.ts `DESIGNED_WAITS`: finish_item settles the
 * item itself, no_reply_needed is refused to a work item yet listed by OpenCode's shared
 * discovery, roles.ts, so a turn of it alone is still a quiet one), a
 * CawCo read, Claude's ToolSearch, which only loads a
 * deferred tool, or OpenCode's Code Mode program, whose own calls are judged
 * one by one as their frames come (server.ts). Any other call is the
 * session's own work.
 */
const restsInWait = (tool: string): boolean => {
  if (tool === "ToolSearch" || tool === CODE_MODE_TOOL) {
    return true;
  }
  const name = cawcoToolOf(tool);
  if (name === undefined) {
    return false;
  }
  return DESIGNED_WAITS.has(name) || CAWCO_READ.test(name);
};

/**
 * How soon a cut its machine did not take (workspaces.ts `cutStop` `cut-off`)
 * is asked again if that machine's register has not asked it first: the minute
 * an agent about to restart names itself ("retry it in a minute"). On
 * 2026-10-23 a handoff to a retired delegate sent as its machine's agent
 * restarted for an update failed, while one to a live session there was queued
 * until the update was done.
 */
const RESTART_RECUT_MS = 60_000;

/** A `from` request with what it cannot go with: a new workspace, cut where its source's repository is. */
const fromProblem = (request: WorkItemRequest): string | undefined => {
  if (request.from === undefined) {
    return;
  }
  if (!request.from.trim()) {
    return "from is blank: name a workspace id from one of your delegates.";
  }
  const clashes = [
    request.workspace && "workspace",
    request.cwd && "cwd",
    request.machineId && "machine",
    request.reuse && "reuse",
  ].filter(Boolean);
  return clashes.length > 0
    ? `from cuts a new workspace on its source's machine, from its repository; drop ${clashes.join(" and ")}.`
    : undefined;
};

/**
 * A host-scope request with what needs a clone, each refused in a line of
 * its own: there is no workspace to cut, continue or own files in, and
 * nothing lands. Files go both ways through its scratch dir, as a
 * workspace's do (agent host-scratch.ts): `inputs` into its
 * `$TMPDIR/inputs/`, and what it leaves in `$TMPDIR/outputs/` back as its
 * item's assets. Declared `outputs` are paths from a clone's root, which a
 * host delegate has none of. A `task` is fine here: a routine's orchestrator
 * run is a host item of its task (dispatch.ts `runRequest`), and an attempt
 * asked for on the host is refused where it is asked (server.ts
 * `delegatedAttempt`).
 */
const hostProblem = (request: WorkItemRequest): string | undefined => {
  if (!request.host) {
    return;
  }
  const refused = [
    request.from !== undefined &&
      "from: a host delegate has no clone to start at another workspace's commits.",
    request.workspace !== undefined &&
      "workspace: a host delegate is a new session; continue one with handoff.",
    request.owns?.length &&
      "owns: a host delegate has no clone whose files it could own.",
    request.outputs?.length &&
      "outputs: a host delegate has no clone to name files from; it hands files back by leaving them in its $TMPDIR/outputs/, which the hub copies to its item's assets. Say so in the brief.",
    request.lands !== undefined &&
      request.lands !== "none" &&
      `lands ${request.lands}: a host delegate lands nothing; leave lands out.`,
    request.reuse !== undefined &&
      "reuse: a host delegate has no clone to run again in.",
  ].filter((line): line is string => typeof line === "string");
  return refused.length > 0 ? workWords.hostRefused(refused) : undefined;
};

/** Why a request's title, owned files, budget, group, `from` or host scope cannot stand; nothing when they can. */
const requestProblem = (request: WorkItemRequest): string | undefined =>
  hostProblem(request) ??
  fromProblem(request) ??
  titleProblem(request.title) ??
  (request.owns ? ownsProblem(request.owns) : undefined) ??
  (request.budget ? budgetProblem(request.budget) : undefined) ??
  (request.group !== undefined && !request.group.trim()
    ? "group is blank: name it, like 'theme'."
    : undefined);

/** A path as the project's folder reads it, or undefined when the folder refuses it. */
const folderPathOf = (raw: string): string | undefined => {
  const rel = folderPath(raw);
  return rel instanceof ElysiaStatus ? undefined : rel;
};

/** What makes an output a glob. Brackets are left out: a SvelteKit route's folder is named `[id]`. */
const OUTPUT_GLOB = /[*?]/u;

/**
 * A request's outputs as paths from the clone's root, each once; null for
 * none. Refused when one could reach outside the clone or into its history,
 * the same rules a path in the project's folder follows (where they go), or
 * is a glob, since the landing looks for each at its literal path.
 */
const outputsOf = (outputs: string[] | undefined) => {
  if (!outputs?.length) {
    return null;
  }
  const paths = new Set<string>();
  for (const raw of outputs) {
    const path = folderPathOf(raw.trim());
    if (path === undefined) {
      return problem(400, {
        code: "work-item-outputs-path-unfit",
        detail: `outputs: “${raw}” is not a path inside the workspace. Name each file or folder from the workspace's root, like report.md or docs/notes/: no leading "/", no "..", nothing under .git.`,
      });
    }
    if (!path) {
      return problem(400, {
        code: "work-item-outputs-path-root",
        detail: `outputs: “${raw}” names the workspace itself; name a file or folder in it, like report.md.`,
      });
    }
    if (OUTPUT_GLOB.test(path)) {
      return problem(400, {
        code: "work-item-outputs-path-unfit",
        detail: `outputs: “${raw}” is a glob, and outputs are paths. Name the file or folder itself, like report.md or docs/notes: a folder brings every file in it.`,
      });
    }
    paths.add(path);
  }
  return [...paths];
};

/** How an item lands, as its session is told: `outputs` the outputs it declared. */
const landingOf = (item: WorkItemRow, outputs: string[]): WorkspaceLanding => ({
  lands: item.lands,
  ...(outputs.length > 0 ? { outputs } : {}),
  ...(item.projectId ? { assets: outputsFolder(item) } : {}),
});

/** How long the iOS app's tray shows a finished item before it leaves. */
const TRAY_HOLD_MS = 6000;

/**
 * The holds a turn's end reads ({@link WorkItems.turnEnded}), in order: an
 * interrupt's or a stop's, a declared wait, a verifier's judgement, a
 * landing under way.
 */
const TURN_HOLDS = [
  "held",
  "stopping",
  "waiting",
  "verifying",
  "landing",
  "completing",
] as const satisfies readonly ItemHold[];

/** {@link TURN_HOLDS} for a turn that failed: no waiting turn, and no verifier waits on it. */
const FAILED_TURN_HOLDS = TURN_HOLDS.filter(
  (hold) => hold !== "waiting" && hold !== "verifying"
);

/** What leaves a live item that has a session row as the sessions' follow finds it: its custody undecided, its landing. */
const FOLLOW_HOLDS = [
  "custody",
  "landing",
  "completing",
] as const satisfies readonly ItemHold[];

export const createWorkItems = ({
  artifactNamed,
  projectReached,
  awaitsSend,
  browserDashboard,
  cacheOf,
  call,
  command,
  concluded,
  custodyPending,
  db,
  acceptanceHold,
  checkChip,
  checkHeld,
  designHold,
  end,
  finishOver,
  itemEnded,
  briefGone,
  waitsEndWith,
  lifetime,
  pauses,
  forLandings,
  forWorkspaces,
  placeAhead,
  publish,
  reclaimUnread,
  recutDone,
  recutFailed,
  recutKept,
  recutWaits,
  report: reportTo,
  resolveHanded,
  holdSignedOut,
  inputRefusal,
  inTurn,
  atWork,
  between,
  missingFor,
  unblocked,
  machinePaused,
  machinePausedUntil,
  olderBuild,
  modelRefusal,
  online,
  answerWait,
  placeHeldMoved,
  providersLook,
  stalled,
  stepAt,
  stopsLook,
  send,
  spawn,
  startHeld,
  tellYou,
  todos,
  types,
  untellYou,
  workPlaces,
}: WorkItemDeps) => {
  /**
   * THE HELD STOP: once a stop of an item's session is asked (its
   * `stoppingAt`, tree-stops.ts), nothing reports for the item until its
   * machine confirmed the session ended and the stop gave the item its final
   * state ({@link finish} with `stopped`). The workflow engine held a step's
   * stop the same way (156e913bb): a stop not yet confirmed is a session that
   * may still run, and a report, a retry or a failure filed meanwhile was
   * read as the work's outcome while it went on.
   *
   * The report of an item that ended also carries what its session handed in
   * and no report has: a finish_item sent back, or refused by a stop, before
   * the item ended some other way.
   */
  const report: WorkItemDeps["report"] = (
    row,
    body,
    failed,
    notice,
    ...rest
  ) => {
    const item = row.workItemId ? db.workItem(row.workItemId) : undefined;
    if (item?.stoppingAt && LIVE.has(item.state)) {
      console.log(
        `[work-items] ${item.id}: a report held while its stop waits on its machine: ${firstLine(body)}`
      );
      return;
    }
    const unheard =
      item && !(notice || LIVE.has(item.state))
        ? db.workItemTexts(item.id).handedIn
        : null;
    reportTo(
      row,
      `${body}${earlierBlock(unheard ?? [])}`,
      failed,
      notice,
      ...rest
    );
    if (item && unheard) {
      db.updateWorkItem(item.id, { handedIn: null });
    }
  };
  /**
   * Keeps what `item`'s session handed in with a finish_item until a report
   * carries it to its parent, whatever becomes of this finish: stored before
   * anything can send it back, so a hub that restarts still has it. The same
   * one again counts once, as the latest. What the one before came to is over.
   */
  const keepHandedIn = (item: WorkItemRow, asked: WorkItemSubmission): void => {
    const before = db.workItemTexts(item.id).handedIn ?? [];
    db.updateWorkItem(item.id, {
      cameTo: null,
      handedIn: [...before.filter((one) => !Bun.deepEquals(one, asked)), asked],
    });
  };
  /** Item `itemId`'s `finish_item` did not end it: `said`, what its session reads of that, `about` the paths or criteria named, is kept for the line that fails it if it goes quiet ({@link quietTurn}). */
  const keepCameTo = (
    itemId: string,
    said: string,
    about?: readonly string[]
  ): void => {
    db.updateWorkItem(itemId, { cameTo: workWords.cameTo(said, about) });
  };
  /** `run`, a step of item `itemId`'s `finish_item`: what it throws is what its session reads, and is kept ({@link keepCameTo}). */
  const keepingThrown = async <T>(
    itemId: string,
    run: () => Promise<T>
  ): Promise<T> => {
    try {
      return await run();
    } catch (error) {
      keepCameTo(
        itemId,
        error instanceof Error ? error.message : String(error)
      );
      throw error;
    }
  };
  /** `said`, the answer that turns item `itemId`'s `finish_item` back before it lands, kept ({@link keepCameTo}). */
  const turnedBack = <T extends string | { response: { detail: string } }>(
    itemId: string,
    said: T
  ): T => {
    keepCameTo(itemId, typeof said === "string" ? said : said.response.detail);
    return said;
  };
  /** Turns in a row each live item's session ended having done nothing, with nothing coming, by item. */
  const quiet = new Map<string, number>();
  /** The live items whose running turn has called a tool of the session's own ({@link restsInWait}). */
  const workedThisTurn = new Set<string>();
  /** The live items told they are still open during this stretch of their session's own background work. */
  const toldWhileWaiting = new Set<string>();
  /**
   * Wakes of each item's session by the sweep ({@link wakeAsleep}) with no
   * turn of it ending between: the item's turn count at the last wake, and
   * how many. A turn's end ({@link countTurn}) is progress, and starts the
   * count again. In memory, as the quiet-turn count is: a hub that starts
   * counts from none.
   */
  const woken = new Map<string, { count: number; turns: number }>();

  /**
   * The hand-in, then brief, of each new item whose session's start is
   * kept on its row while its machine cannot take inputs ({@link
   * handInWhenStarted}), by its session: run once its launch
   * has gone ({@link startSent}), dropped when its item ends first
   * ({@link update}). Held in memory only: an item whose inputs a restart
   * lost still owes its brief as the next hub starts (`failLostBriefs`).
   */
  const handInsHeld = new Map<string, { go: () => void; itemId: string }>();
  /**
   * The problem of a start whose project was deleted while its workspace was
   * being made: asked in the synchronous step before its item is filed.
   */
  const projectStands = (projectId: string) =>
    db.project(projectId)
      ? undefined
      : problem(404, {
          code: "work-item-project-deleted",
          detail: `The project "${projectId}" was deleted, so the work item can't start in it. Pick another.`,
        });
  /**
   * The {@link finishingFor} hold on `item` ends if nothing keeps it: not
   * its landing, and not its session's last turn (`lastTurnAt`, stored),
   * unless `turnOver` (that turn has ended) or the item is live (its
   * landing sent it back, and the turn goes on). What the hold kept goes now.
   */
  const closeTurn = (item: WorkItemRow, turnOver: boolean): void => {
    const now = db.workItem(item.id) ?? item;
    // A landing that runs holds its reopeners' sends; one completing waits
    // on its own delegates and may be written to ({@link completeIfDrained}).
    if (itemHold(now, ["landing"], {})) {
      if (turnOver && now.lastTurnAt) {
        update(item.id, { lastTurnAt: null });
      }
      return;
    }
    const [row] = db.getInstancesByIds([now.instanceId]);
    if (
      !(turnOver || LIVE.has(now.state)) &&
      now.lastTurnAt &&
      row &&
      inTurn(row)
    ) {
      return;
    }
    if (now.lastTurnAt) {
      update(item.id, { lastTurnAt: null });
    }
    finishOver(now.instanceId);
  };
  /**
   * After a hub restart, at `machineId`'s register: each item whose
   * session's `finish_item` turn the hub that stopped never heard end
   * (`lastTurnAt`, stored) is released once its machine says the session is
   * between turns ({@link closeTurn}), and what that hold kept goes. One
   * still in its turn is released at that turn's end ({@link
   * WorkItems.turnOver}).
   */
  const releaseLastTurns = (machineId: string): void => {
    for (const item of db.lastTurnWorkItems()) {
      const [row] = db.getInstancesByIds([item.instanceId]);
      if (row?.machineId !== machineId) {
        continue;
      }
      lifetime.fork(
        "finish_item turn read",
        Effect.tryPromise(() =>
          between(row)
            .then((idle) => {
              if (idle && db.workItem(item.id)?.lastTurnAt) {
                console.log(
                  `[work-items] ${item.id}: the turn that called finish_item ended while the hub was away; what waited on it goes`
                );
                closeTurn(item, true);
              }
            })
            .catch((error: unknown) =>
              console.warn(
                `[work-items] ${item.id}: whether its finish_item turn ended was not read: ${error instanceof Error ? error.message : String(error)}`
              )
            )
        )
      );
    }
  };
  /**
   * `item`'s session called `finish_item`, and the call ends its turn: from
   * here its reopeners' sends wait at the hub ({@link finishingFor}), the
   * hold stored on the row (`lastTurnAt`) so a hub restart keeps it, and
   * what its harness holds of theirs unread is taken back to wait with them
   * ({@link WorkItemDeps.reclaimUnread}).
   */
  const lastTurn = async (item: WorkItemRow): Promise<void> => {
    update(item.id, { lastTurnAt: new Date() });
    await reclaimUnread(item.instanceId);
  };

  /**
   * Hub-started items that ended while their session was in a turn, by
   * session: their conclusion and end wait for that turn's end
   * ({@link WorkItems.turnOver}), so the call that ended the item (a
   * triage's `triage_decide`, a `finish_item`) answers before anything
   * stops its session, and the conclusion comes after its last words.
   */
  const atTurnEnd = new Map<string, string>();
  /** Sessions whose hub item ended by the hub's hand ({@link endHubItem}): they end once at rest, with how it ended. */
  const endsAtRest = new Map<string, string>();

  /**
   * An item that ended: when the hub started it on a project's thing (core
   * `isThingParent`), what it ended with is said as CawCo's notice in its
   * transcript once its session is at rest, now or as its turn ends.
   */
  const concludeAtRest = (item: WorkItemRow): void => {
    if (!isThingParent(item.parentInstanceId)) {
      return;
    }
    const [row] = db.getInstancesByIds([item.instanceId]);
    if (row && inTurn(row)) {
      atTurnEnd.set(item.instanceId, item.id);
      return;
    }
    conclude(item.id);
  };

  /** {@link concludeAtRest}'s word: a done item's headline. */
  const conclude = (itemId: string): void => {
    const item = db.workItem(itemId);
    const words = item?.headline;
    if (item?.state === "done" && words) {
      concluded(item.instanceId, item.id, words);
    }
  };

  /** A hub item's session ends, as {@link endHubItem} asked, once its last turn is over. */
  const endAtRest = (instanceId: string): void => {
    const how = endsAtRest.get(instanceId);
    if (how === undefined) {
      return;
    }
    endsAtRest.delete(instanceId);
    lifetime.fork(
      "hub item session end",
      Effect.tryPromise(() =>
        end(instanceId).catch((error: unknown) =>
          console.warn(
            `[work-items] ${instanceId}'s item ${how}, and its session did not end: ${error instanceof Error ? error.message : String(error)}`
          )
        )
      )
    );
  };

  /** Every write to an item goes out to the dashboards as it lands. */
  const published = (
    item: WorkItemRow | undefined
  ): WorkItemRow | undefined => {
    if (item) {
      publish(summaryOf(item));
    }
    return item;
  };
  /**
   * What `finish_item` named it made, read: each artifact by the whole id
   * its handle names for the item's session, and each link as written, with
   * what it made in earlier rounds before it, each once. Undefined when it
   * names nothing; a sentence when an artifact names none the session can
   * name, or a link's address or state does not read.
   */
  const madeOf = (
    item: WorkItemRow,
    request: WorkItemSubmission
  ): Made | string | undefined => {
    const artifacts = madeArtifacts(item, request.artifacts ?? []);
    if (typeof artifacts === "string") {
      return artifacts;
    }
    const links = madeLinks(item, request.links ?? []);
    if (typeof links === "string") {
      return links;
    }
    return artifacts.length > 0 || links.length > 0
      ? { artifacts, links }
      : undefined;
  };

  /** The artifacts it made before and the ones `asked` names now, each by its whole id once; the refusal of one that names none. */
  const madeArtifacts = (
    item: WorkItemRow,
    asked: readonly string[]
  ): string[] | string => {
    const artifacts: string[] = [...(item.made?.artifacts ?? [])];
    for (const one of asked) {
      const id = artifactNamed(item.instanceId, one.trim());
      if (id instanceof ElysiaStatus) {
        return madeRefusal.artifact(one, id.response.detail);
      }
      if (!artifacts.includes(id)) {
        artifacts.push(id);
      }
    }
    return artifacts;
  };

  /** The links it made before and the ones `named` now, each address once, as it was named last (a draft since sent); the refusal of one that does not read. */
  const madeLinks = (
    item: WorkItemRow,
    named: readonly NamedLink[]
  ): NamedLink[] | string => {
    const links = new Map(
      (item.made?.links ?? []).map((link) => [link.url, link])
    );
    for (const link of named) {
      const said = madeRefusal.link(link);
      if (said) {
        return said;
      }
      const url = link.url.trim();
      links.set(url, { ...link, url });
    }
    return [...links.values()];
  };

  /**
   * What `finish_item` named it made, kept on the item before it is
   * checked and lands: the checks and the landing's report read it
   * (landing-run.ts `reportLanding`, which hands back a report that names
   * nothing and lands nothing). The sentence that refuses it when one of
   * them does not read.
   */
  const keepMade = (
    item: WorkItemRow,
    request: WorkItemSubmission
  ): string | undefined => {
    const made = madeOf(item, request);
    if (typeof made === "string") {
      return made;
    }
    if (made) {
      update(item.id, { made });
    }
    return undefined;
  };

  /**
   * The sentence that sends a `finish_item` back unread: the parent reads
   * the report alone, so one that points at the chat for its result hands in
   * nothing, blocked or not (report-pointer.ts), and what it names it made
   * must be there ({@link keepMade}).
   */
  const reportUnread = (
    item: WorkItemRow,
    asked: WorkItemSubmission
  ): string | undefined => {
    const pointer = chatPointer(asked.headline) ?? chatPointer(asked.summary);
    return pointer ? chatPointerRefusal(pointer) : keepMade(item, asked);
  };

  const update = (
    id: string,
    asked: Parameters<DbShape["updateWorkItem"]>[1]
  ): WorkItemRow | undefined => {
    // A landing that stops leaves no phase of it behind.
    const change =
      asked.landingSince === null ? { ...asked, landingPhase: null } : asked;
    if (change.state && !LIVE.has(change.state)) {
      quiet.delete(id);
      woken.delete(id);
      resting.delete(id);
      const before = db.workItem(id);
      // Ended while its start was held: the inputs it was to be handed go
      // with it, never sent ({@link handInsHeld}).
      if (before && handInsHeld.get(before.instanceId)?.itemId === id) {
        handInsHeld.delete(before.instanceId);
      }
      const after = published(db.updateWorkItem(id, change));
      if (after && before && LIVE.has(before.state)) {
        concludeAtRest(after);
        itemEnded?.(after);
        // After the step that ended it, and after the failure report the
        // caller sends in that same step.
        soon(() => afterEnd(after));
      }
      return after;
    }
    return published(db.updateWorkItem(id, change));
  };
  // --- the project's conversation: co-parent of its project's items -----------------

  /** A project's conversation, when it has one that is none of `not`. */
  const projectLead = (
    projectId: string | null,
    ...not: string[]
  ): InstanceRow | undefined => {
    const id = projectId
      ? db.project(projectId)?.conversationInstanceId
      : undefined;
    const [lead] = id ? db.getInstancesByIds([id]) : [];
    return lead && !not.includes(lead.id) ? lead : undefined;
  };

  /**
   * Whether files may go with a handoff from `sender` to `receiver`, whose
   * work item is `item` (none for a session with none): where handoff's own
   * relations reach, both ways. Down to a session it directs or started,
   * or to an item whose project's conversation it is; up to its parent, or
   * to its project's conversation.
   */
  const inputsGo = (
    sender: InstanceRow,
    receiver: InstanceRow,
    item: WorkItemRow | undefined
  ): boolean =>
    receiver.parentInstanceId === sender.id ||
    controllerOf(receiver) === sender.id ||
    controllerOf(sender) === receiver.id ||
    item?.parentInstanceId === sender.id ||
    (item !== undefined && leadFor(item)?.id === sender.id) ||
    receiver.id === sender.parentInstanceId ||
    projectLead(sender.projectId ?? null, sender.id)?.id === receiver.id;

  /** The first lines of an item's brief, report and error, as its chip shows them. */
  const firstLinesOf = (item: WorkItemRow) => {
    const words = db.workItemTexts(item.id);
    return {
      brief: firstLine(words.brief),
      result: item.headline ?? firstLine(words.result),
      error: firstLine(item.error),
    };
  };

  /** The item's project's conversation, when it has one that is not the item's own session. */
  const leadFor = (item: WorkItemRow): InstanceRow | undefined =>
    isHubParent(item.parentInstanceId)
      ? undefined
      : projectLead(item.projectId, item.instanceId);

  /** The pause of the machine a workspace is on, in words; undefined when it is not paused. */
  const pausedWorkspace = (workspaceId: string): string | undefined => {
    const [workspace] = db.workspacesNamed(workspaceId);
    return workspace ? machinePaused(workspace.machineId) : undefined;
  };

  /** What the item's landing waits for, as its status says it; while a check of its work holds it, what that check waits on ({@link WorkItemDeps.checkChip}). */
  const waitOf = (itemId: string): LandingWait | null => {
    const wait = landingRun.landingWaitOf(itemId);
    return wait && checkChip(itemId, wait);
  };

  /** An item as its parent's delegate tray reads it. */
  const summaryOf = (item: WorkItemRow): WorkItemSummary => ({
    id: item.id,
    parentInstanceId: item.parentInstanceId,
    instanceId: item.instanceId,
    title: item.title,
    state: item.state,
    machinePaused: LIVE.has(item.state)
      ? (pausedWorkspace(item.workspaceId) ?? null)
      : null,
    stalled: LIVE.has(item.state) ? (stalled(item.instanceId) ?? null) : null,
    step: item.step,
    queued: null,
    createdAt: item.createdAt.getTime(),
    endedAt: item.endedAt?.getTime() ?? null,
    checkQueue: waitOf(item.id),
    firstLines: firstLinesOf(item),
  });

  /**
   * A queued `delegate` as the trays read it: starting, under the ids its
   * item takes, with the files it owns; cancelled at `endedAt` once it
   * leaves the queue without starting, so its chip holds and leaves as any
   * ended item's does.
   */
  const queuedSummaryOf = (
    queued: QueuedWorkItemRow,
    endedAt: Date | null = null
  ): WorkItemSummary => {
    const { request } = queued;
    // A held one's call did not read: it starts on no machine of its own.
    const asked = queued.requestUnread === null ? queued.request : undefined;
    const [parent] = db.getInstancesByIds([queued.parentInstanceId]);
    const machineId = asked?.workspace
      ? db.workspacesNamed(asked.workspace)[0]?.machineId
      : (asked?.machineId ?? parent?.machineId);
    const owns = [...new Set((request.owns ?? []).map(globOf))];
    const paused = (machineId && machinePaused(machineId)) || null;
    const until = machineId ? machinePausedUntil(machineId) : undefined;
    // What its chip says it waits for: the live work its files wait on, by
    // its title; the files themselves are its panel's.
    const wait = (): WaitWords => {
      if (queued.requestUnread !== null) {
        return delegateWaitWords.unread;
      }
      if (placeHolds.has(queued.id)) {
        return delegateWaitWords.place;
      }
      if (paused && until !== undefined) {
        return delegateWaitWords.paused(pauseClock(until), paused);
      }
      const why = uncutWhy.get(queued.id);
      if (why !== undefined) {
        return delegateWaitWords.uncut(why);
      }
      const held = asked && parent ? heldBy(asked, parent) : undefined;
      return held
        ? delegateWaitWords.behind(held.item.title, held.globs)
        : delegateWaitWords.queued(owns);
    };
    return {
      id: queued.id,
      parentInstanceId: queued.parentInstanceId,
      instanceId: request.queuedAs.instanceId,
      title: queued.title,
      state: endedAt ? "cancelled" : "starting",
      machinePaused: null,
      stalled: null,
      step: queued.step,
      queued: endedAt
        ? null
        : {
            owns,
            paused,
            ...(queued.requestUnread === null
              ? {}
              : { unread: queued.requestUnread }),
            ...wait(),
          },
      createdAt: queued.queuedAt.getTime(),
      endedAt: endedAt?.getTime() ?? null,
      checkQueue: null,
      firstLines: {
        brief: asked ? firstLine(asked.prompt) : "",
        result: "",
        error: "",
      },
    };
  };

  /** Whether a message from `origin` may reopen `item`: {@link reopens}, its conversation counting. */
  const mayReopen = (item: WorkItemRow, origin: NeutralOrigin): boolean =>
    reopens(item.parentInstanceId, origin, leadFor(item)?.id);

  /**
   * The Caw an item's report must not wake: its project's, while he is off
   * and the item is not yours (its origin `event`, or `kept`); null otherwise.
   */
  const cawOff = (item: WorkItemRow): string | null => {
    const led = item.projectId ? db.project(item.projectId) : undefined;
    return led && !led.eventsOn && item.origin !== "you"
      ? led.conversationInstanceId
      : null;
  };

  /**
   * Whether a session's reports and asks go to another at all: to the one
   * that directs it (core `controllerOf`), a delegate's parent or the
   * session that took charge of it. One another session started with
   * `start_session` nests under it and reports to no one, its asks the
   * person's, until a session takes charge of it. A
   * routine's run has no parent row: routines.ts reads how it ended and
   * routes its result as a trigger on the routine (triggers.ts) or says it
   * on the routine's thread, so a run that answers NO_REPLY wakes no model
   * and nothing reaches the project's Caw chat.
   */
  const reportsBack = (row: ControlledRow): boolean =>
    controllerOf(row) !== null;

  /**
   * Who hears a session's reports and asks: the session that directs it as
   * its row reads now, so one handed over while its turn or its landing ran
   * reports to the session it was handed to, and no one else. A
   * project's conversation hears only the work he started himself, never another
   * session's work in his project because it is in his project. While a
   * project's Caw is off, an item he started whose work is not yours
   * waits: off, only your words wake him (caw.ts), so its report is held
   * on the project (ask-routing.ts `holdReport`) and its asks are yours.
   * Your work reaches him on or off.
   */
  const reportees = (asked: ControlledRow & { id: string }): InstanceRow[] => {
    // A delegate that never started has no row: it is as it was handed here.
    const row = db.getInstancesByIds([asked.id])[0] ?? asked;
    const controller = controllerOf(row);
    if (!controller) {
      return [];
    }
    const [parent] = db.getInstancesByIds([controller]);
    const item = itemOf(row);
    const sleeping = item ? cawOff(item) : null;
    return parent && parent.id !== sleeping ? [parent] : [];
  };

  // --- file ownership ---------------------------------------------------------

  /** Owned globs held by starts that have checked and not yet filed their item. */
  const reserved = new Map<
    symbol,
    { repo: RepoRef; owns: string[]; title: string }
  >();

  /** The repository a live item works in. */
  const repoOfItem = (item: WorkItemRow): RepoRef | undefined => {
    const [workspace] = db.workspacesNamed(item.workspaceId);
    return workspace
      ? {
          projectId: item.projectId,
          machineId: workspace.machineId,
          path: workspace.repoRoot,
        }
      : undefined;
  };

  /**
   * The folder a request's work is cut from: the one it names, else the one
   * its parent was started in. One inside a session's own folder is the
   * checkout that folder was cut from, which outlives the session.
   */
  const cutFrom = (
    request: Pick<WorkItemRequest, "cwd" | "machineId">,
    parent: Parent
  ): string => {
    const cwd = request.cwd ?? startedInOf(parent);
    return (
      db.sourceOfOwnFolder(request.machineId ?? parent.machineId, cwd) ?? cwd
    );
  };

  /** The repository a request would work in: the workspace it names, else its machine and folder. */
  const repoOfRequest = (
    request: WorkItemRequest,
    parent: Parent,
    projectId: string | null
  ): RepoRef => {
    const named = request.workspace ?? request.reuse;
    const [workspace] = named ? db.workspacesNamed(named.trim()) : [];
    return workspace
      ? { projectId, machineId: workspace.machineId, path: workspace.repoRoot }
      : {
          projectId,
          machineId: request.machineId ?? parent.machineId,
          path: cutFrom(request, parent),
        };
  };

  /** The live item whose owned files overlap `owns` in `repo`, and the globs that do. */
  const ownsBlocker = (
    repo: RepoRef,
    owns: string[]
  ): { item: { id: string; title: string }; globs: string } | undefined => {
    for (const { item, globs: theirs } of db.liveOwningWorkItems()) {
      const where = repoOfItem(item);
      const globs =
        where && sameRepo(repo, where) && globsOverlap(owns, theirs);
      if (globs) {
        return { item, globs };
      }
    }
    for (const claim of reserved.values()) {
      const globs =
        sameRepo(repo, claim.repo) && globsOverlap(owns, claim.owns);
      if (globs) {
        return { item: { id: "(starting)", title: claim.title }, globs };
      }
    }
    return undefined;
  };

  /**
   * The session `parent` started that already holds `request`'s work, and
   * what it holds: the newest live or reported item of `parent`'s whose
   * owned files overlap `request.owns` in the same repository, else the
   * item that last worked in the workspace `request.from` names. A
   * reported item counts while its workspace stands, as a follow-up there
   * needs it.
   */
  const ownerOf = (
    request: DelegateCall,
    parent: PublicInstanceRow,
    projectId: string | null
  ): { item: WorkItemRow; owns: string; workspace: string } | undefined => {
    const standing = (item: WorkItemRow) => {
      const [workspace] = db.workspacesNamed(item.workspaceId);
      return workspace !== undefined && workspace.state !== "archived";
    };
    const owns = request.owns ?? [];
    if (owns.length > 0) {
      const repo = repoOfRequest(request, parent, projectId);
      for (const { item, globs } of db.owningWorkItemsOf(parent.id)) {
        const where = repoOfItem(item);
        const overlap =
          where && sameRepo(repo, where) && globsOverlap(owns, globs);
        if (overlap && standing(item)) {
          return { item, owns: overlap, workspace: item.workspaceId };
        }
      }
    }
    const [from] = request.from ? db.workspacesNamed(request.from.trim()) : [];
    const [last] = from ? db.workItemsIn(from.id) : [];
    return last &&
      last.parentInstanceId === parent.id &&
      (LIVE.has(last.state) || last.state === "done") &&
      standing(last)
      ? {
          item: last,
          owns: `workspace ${shortId(from.id)}`,
          workspace: last.workspaceId,
        }
      : undefined;
  };

  /**
   * THE WARM OWNER (tsk-607): what the answer to a `delegate` call of a
   * type that builds says when a session its caller started already owns the
   * work ({@link ownerOf}) and that session's cache is warm: who it is, and
   * the call that gives it the work instead. The call goes ahead either way,
   * since the caller alone knows whether the two pieces are one. A call that
   * names a workspace already goes to its owner; a type with `freshContext`
   * starts fresh by design. A call naming its task never comes here
   * (work-item-calls.ts): an attempt is the task's own item, which no
   * handoff or follow-up carries.
   */
  const warmOwner = (request: DelegateCall): string | undefined => {
    const held = heldWork(request);
    if (!held) {
      return;
    }
    const { owner, row } = held;
    const now = Date.now();
    const cache = cacheOf(row, now);
    return cache.kind === "warm"
      ? workWords.warmOwner({
          link: sessionLink(row.id, boardTitle(row)),
          handle: sessionLabel(row).tag,
          owns: owner.owns,
          minutes: Math.max(1, Math.round((cache.until - now) / MINUTE_MS)),
          ...(LIVE.has(owner.item.state) ? {} : { workspace: owner.workspace }),
        })
      : undefined;
  };

  /**
   * A `delegate` call {@link warmOwner} reads, and the session its caller
   * started that already holds its work ({@link ownerOf}) with that
   * session's row. Nothing for a call that names a workspace (it goes to
   * its owner already) or runs on the host, one that names neither owned
   * files nor `from`, one of a type with `freshContext` (it always starts
   * fresh) or whose type does not resolve (its start says why), or one
   * nobody holds the work of.
   */
  const heldWork = (request: DelegateCall) => {
    const [parent] =
      request.workspace || request.host
        ? []
        : db.getInstancesByIds([request.parentInstanceId]);
    if (!(parent && (request.owns?.length || request.from))) {
      return;
    }
    const projectId = parent.projectId ?? null;
    const resolved = resolveSpawnType(types(projectId), request);
    if (resolved instanceof ElysiaStatus || resolved.type?.freshContext) {
      return;
    }
    const owner = ownerOf(request, parent, projectId);
    const [row] = owner ? db.getInstancesByIds([owner.item.instanceId]) : [];
    return owner && row ? { owner, row } : undefined;
  };

  /**
   * Holds a start's owned files from its check until its item is filed;
   * stopped with the overlap's problem while a live item's overlap them. The
   * check and the hold are one step. Answers the release.
   */
  const claimOwns = (
    request: WorkItemRequest,
    parent: Parent,
    projectId: string | null
  ) => {
    const owns = request.owns ?? [];
    if (owns.length === 0) {
      return () => undefined;
    }
    const repo = repoOfRequest(request, parent, projectId);
    const blocker = ownsBlocker(repo, owns);
    if (blocker) {
      return problem(409, {
        code: "work-item-owns-overlap",
        detail: `${blocker.item.title} (work item ${blocker.item.id}) is live and owns files this work owns too (${blocker.globs}); one writer per file, so this waits until it ends.`,
      });
    }
    const key = Symbol("owns");
    reserved.set(key, { repo, owns, title: request.title });
    return () => reserved.delete(key);
  };

  // --- budgets ------------------------------------------------------------------

  /**
   * THE CLOCK OF A WAIT: a live item with a budget of minutes whose session
   * has a question open ({@link onAnswer}) and nothing under way, neither
   * its own work ({@link WorkItemDeps.atWork}) nor its delegates' ({@link
   * othersAtWork}), waits on whoever is to answer, and its budget does not
   * run. A session that asked and goes on working is working. The wait is
   * written as it begins and as it ends, so it goes on through a hub's
   * restart. Read as the session starts or stops working ({@link
   * WorkItems.workMoved}) and at every sweep, which hears of an answer or
   * a delegate's end no pulse told. Answers the item as it stands after.
   */
  const clockWait = (item: WorkItemRow): WorkItemRow => {
    if (item.budgetMinutes === null || !LIVE.has(item.state)) {
      return item;
    }
    const { instanceId, waitedMs, waitingSince } = item;
    const waiting =
      onAnswer(instanceId) && !atWork(instanceId) && !othersAtWork(instanceId);
    if (waiting === (waitingSince !== null)) {
      return item;
    }
    const change = waitingSince
      ? {
          waitedMs: waitedMs + Date.now() - waitingSince.getTime(),
          waitingSince: null,
        }
      : { waitingSince: new Date() };
    return update(item.id, change) ?? item;
  };

  /** What an item has used: its session's reported dollars past its base, its turns, its minutes at work. */
  const usedBy = (item: WorkItemRow): BudgetUse => {
    const [row] = db.getInstancesByIds([item.instanceId]);
    const spent = row?.sessionId ? db.sessionCostUsd(row.sessionId) : 0;
    const now = Date.now();
    const waited =
      item.waitedMs +
      (item.waitingSince ? now - item.waitingSince.getTime() : 0);
    return {
      usd: Math.max(0, spent - item.spendBaseUsd),
      turns: item.turns,
      minutes: (now - item.createdAt.getTime() - waited) / MINUTE_MS,
    };
  };

  /**
   * Stops a live item that has reached its budget ({@link overBudget}), or
   * whose budget does not read (`budgetUnread`): it fails with the sentence
   * that names the budget, its parent (and its project's conversation) are
   * told, and its session is ended. An item whose landing is running is left
   * to it.
   */
  const enforceBudget = (item: WorkItemRow): void => {
    if (
      !(budgetHeld(item) && LIVE.has(item.state)) ||
      itemHold(item, ["landing"], {})
    ) {
      return;
    }
    const reason =
      item.budgetUnread === null
        ? overBudget(budgetOf(item), usedBy(item))
        : workWords.budgetUnreadStopped(
            workWords.budgetUnread(item.budgetUnread)
          );
    if (!reason) {
      return;
    }
    const [row] = db.getInstancesByIds([item.instanceId]);
    const ended = finish(item, { state: "failed", error: reason });
    console.log(`[work-items] ${item.id}: ${reason}`);
    if (row) {
      report(
        row,
        `${reason}${landingCutLine(ended)}${reportLine(ended)}`,
        ended.state === "failed"
      );
    }
    lifetime.fork(
      "budget session end",
      Effect.tryPromise(() =>
        end(item.instanceId).catch((error: unknown) =>
          console.warn(
            `[work-items] ${item.id} reached its budget, and its session did not end: ${error instanceof Error ? error.message : String(error)}`
          )
        )
      )
    );
  };

  // --- items their session can no longer finish ------------------------------------

  /**
   * The item's session as its report names it, once its row is gone: the
   * fields the report path reads (its id and machine, its parent and item,
   * its title as its label), from the item and its workspace.
   */
  const standIn = (item: WorkItemRow): ReportingSession => {
    const [workspace] = db.workspacesNamed(item.workspaceId);
    return {
      id: item.instanceId,
      machineId: workspace?.machineId ?? "",
      parentInstanceId: item.parentInstanceId,
      projectId: item.projectId,
      workItemId: item.id,
      title: item.title,
      launchDir: "unknown",
      harness: item.harness,
    };
  };

  /**
   * A live item whose session can't go on — its row in `error`
   * ({@link followSessions}), or asleep where no wake can reach it or nobody
   * would hear it ({@link wakeAsleep}): the item fails with `reason`, and whoever
   * hears its reports is told, once — {@link finish} moves only a live item.
   */
  const sessionFailed = (row: InstanceRow, reason: string): void => {
    const failed = failLive(row, reason);
    if (failed) {
      console.log(`[work-items] ${failed}: its session failed: ${reason}`);
    }
  };

  /** `row`'s item failed with `reason` and reported, when it is live: its id, else undefined. */
  const failLive = (row: InstanceRow, reason: string): string | undefined => {
    const item = itemOf(row);
    if (!(item && LIVE.has(item.state))) {
      return;
    }
    quiet.delete(item.id);
    const ended = finish(item, { state: "failed", error: reason });
    report(
      row,
      `${reason}${landingCutLine(ended)}${reportLine(ended)}`,
      ended.state === "failed"
    );
    return item.id;
  };

  /**
   * THE RULE: a live item follows its session's life. Its session's row in
   * `error` — a start refused, a process that failed, a conversation found
   * gone at a register, nothing left to resume after a restart — the item
   * fails with the row's own reason; its row gone, with {@link SESSION_GONE}.
   * Whoever hears its reports is told, once: {@link finish} moves only a
   * live item. It reads the row, never the path that wrote it, so no writer
   * of `error` has an item to remember. An end (a stop, a discard) is filed
   * with its item's cancel in one step (server.ts `sessionEnding`), before a
   * discard can take the row. An item whose landing this hub runs now is left
   * to that run; one whose session still has a row and whose landing a
   * stopped hub left running is its landing's to settle ({@link resumeLandings}).
   * `only` limits the read to those sessions: the ones whose rows just moved
   * (server.ts, off the database's change log of `instances`); without it,
   * every live item (the sweep, which reads what a hub before this one wrote).
   * The sweep alone fails an item whose session's row no longer names it: the
   * two are written in one step, so between steps nothing is on its way to
   * finish it, and it would hold its workspace for good.
   */
  /**
   * Whether {@link followSessions} leaves a live item as it is: its landing
   * runs, or THE CUSTODY WAIT: while
   * its machine's reconnect has not decided whether the session's process is
   * still there, nothing fails or reports the item, and the next look after
   * the decision follows it ({@link WorkItemDeps.custodyPending}).
   */
  const leftToFollow = (
    item: WorkItemRow,
    row: InstanceRow | undefined
  ): boolean =>
    itemHold(item, row ? FOLLOW_HOLDS : ["custody"], {
      custody: () =>
        custodyPending(
          row?.machineId ?? standIn(item).machineId,
          item.instanceId
        ),
    }) !== undefined;

  /** The session rows of `items`, by id. */
  const sessionRows = (
    items: readonly WorkItemRow[]
  ): Map<string, InstanceRow> =>
    new Map(
      db
        .getInstancesByIds(items.map((item) => item.instanceId))
        .map((row) => [row.id, row])
    );

  /** A live item whose session `row` went on to other work ({@link followSessions}): failed, and whoever hears that session's reports told. */
  const leftBehind = (item: WorkItemRow, row: InstanceRow): void => {
    quiet.delete(item.id);
    const ended = finish(item, {
      state: "failed",
      error: SESSION_MOVED_ON,
      ...LANDING_ENDED,
    });
    console.log(`[work-items] ${item.id}: ${SESSION_MOVED_ON}`);
    report(
      row,
      `${item.title}: ${SESSION_MOVED_ON}.${landingCutLine(ended)}${reportLine(ended)}`,
      ended.state === "failed"
    );
  };

  /** Live item `item` after its session's `row` ({@link followSessions}); `moved`, read as that row was written, which another step may still be writing. */
  const followRow = (
    item: WorkItemRow,
    row: InstanceRow,
    moved: boolean
  ): void => {
    if (row.workItemId !== item.id) {
      if (!moved) {
        leftBehind(item, row);
      }
      return;
    }
    // One that waits for its folder or its conversation goes on once that is back (places-back.ts).
    if (row.status === "error" && db.waitsForPlace(row.id) === undefined) {
      sessionFailed(row, row.lastError ?? SESSION_FAILED_UNSAID);
    }
  };

  const followSessions = (only?: ReadonlySet<string>): void => {
    const live = db
      .liveWorkItems()
      .filter(
        (item) =>
          (!only || only.has(item.instanceId)) &&
          !landingRun.landingRuns(item.id) &&
          !item.stoppingAt
      );
    if (live.length === 0) {
      return;
    }
    const rows = sessionRows(live);
    for (const item of live) {
      const row = rows.get(item.instanceId);
      if (leftToFollow(item, row)) {
        continue;
      }
      if (row) {
        followRow(item, row, only !== undefined);
        continue;
      }
      quiet.delete(item.id);
      const ended = finish(item, {
        state: "failed",
        error: SESSION_GONE,
        ...LANDING_ENDED,
      });
      const failed = ended.state === "failed";
      console.log(`[work-items] ${item.id}: ${SESSION_GONE}`);
      report(
        standIn(item),
        `${failed ? `${item.title} failed` : `${item.title}'s follow-up ended; its landed work stays`}: ${SESSION_GONE}. The hub has no row for its session ${shortId(item.instanceId)} any more, so nothing can run it or call finish_item. Delegate the work again if it is still needed.\n\n[Work item ${shortId(ended.id)} is ${ended.state} in workspace ${shortId(ended.workspaceId)}.]`,
        failed
      );
    }
  };

  /**
   * THE REST ON AN ANSWER: a live item's session with an open question of
   * its own ({@link WorkItemDeps.answerWait}: an ask, for the person or for
   * the session that directs it, a reach ask, a decision page or canvas of
   * its own, or one it made into the panel of the session it reports to)
   * rests on it, whoever is to answer, one rule for all: `ask` tells it to
   * end its turn, and the answer wakes it.
   * Its turn's end is not quiet: it is not told its item is still
   * open, and no count of quiet turns fails it ({@link openItemTurnEnded});
   * asleep, the sweep neither wakes nor holds it ({@link leftAsleep}). Its
   * workspace, uncommitted files and the previews it serves stay, as its
   * live item holds them, and the answer wakes it. Its parent's
   * `delegate_list` names what it waits on, on whom and since when. On
   * 2026-11-13 a shaping run whose own card waited on the person was told to
   * finish, refused by finish_item for the frame code its card's previews
   * were served from, and failed twice for idling; until 2026-12-23 one that
   * had asked its parent failed so after three turns.
   */
  const onAnswer = (instanceId: string): boolean =>
    answerWait(instanceId) !== undefined;

  /**
   * Whether others are at work for session `instanceId`, whose end comes to
   * it as a report and is its next turn: a delegate of its own live, or
   * queued to start (a held one never starts, so it waits for nothing), or
   * a session it directs with no work item in a turn, or about to be.
   */
  const othersAtWork = (instanceId: string): boolean =>
    db.liveWorkItemsOf(instanceId).length > 0 ||
    db
      .queuedWorkItems()
      .some(
        (one) =>
          one.parentInstanceId === instanceId && one.requestUnread === null
      ) ||
    db.control
      .directedBy([instanceId])
      .some((id) => db.turnOpen(id) || awaitsSend(id));

  /**
   * Whether the sweep leaves a live item's session as it is: it has a
   * process, or something holds the item on purpose or will move it anyway.
   * An interrupt's hold (`heldAt`, until its parent or the reader writes); a
   * paused machine under its workspace; a declared wait; a landing in flight
   * (here, or left by a hub before this one); a session that has moved on to
   * another item; a machine that is not connected (it settles its sessions
   * when it registers); a session whose reports go to one whose machine has
   * yet to say how it stands ({@link hearing}); a session waiting for an account, at its limit or
   * for its sign-in; a check of its result, or of the work it checks, under
   * way: the reviewer's word, or the worker's next hand-in, is its next
   * turn; a send on its way to the session, which is its next
   * turn (a cut turn's hand-back included); a session resting on an answer
   * ({@link onAnswer}), or whose own delegates are at work ({@link
   * othersAtWork}): the answer or the report is its next turn.
   */
  const leftAsleep = (item: WorkItemRow, row: InstanceRow): boolean => {
    const hold = itemHold(item, HOLD_ORDER, {
      // One that runs has a process its machine holds: nothing is to be decided.
      custody: () =>
        row.status !== "running" && custodyPending(row.machineId, row.id),
      paused: () => pausedWorkspace(item.workspaceId) !== undefined,
      finishing: () => landingRun.landingRuns(item.id),
      movedOn: () => row.workItemId !== item.id,
      offline: () => !online(row.machineId),
      hearerUnknown: () => hearing(item, row) === "unknown",
      waiting: () => db.planWaitsOpen(row.id) > 0,
      verifying: () => checkHeld(item.id),
      accountHeld: () => stalled(row.id) !== undefined,
      sendComing: () => awaitsSend(row.id),
      onAnswer: () => onAnswer(row.id),
      othersAtWork: () => othersAtWork(row.id),
    });
    if (hold !== undefined) {
      resting.delete(item.id);
      return true;
    }
    return !(
      row.status === "sleeping" ||
      GONE.has(row.status) ||
      restsOn(item, row)
    );
  };

  /** The live items whose session rested at the last sweep with nothing to move it ({@link restsOn}), each with the turns it had ended by then. */
  const resting = new Map<string, number>();

  /**
   * Whether a live item's session, its process up and nothing holding the
   * item, still rests where the sweep before this one found it, on a message
   * that no turn answered: in no turn, with no work of its own to wake it,
   * and sent something that asks for a turn since its last one ended. A
   * turn's end leaves the item what it waits for ({@link openItemTurnEnded}:
   * a word on its way, a wait, its end), and such a rest is no concern of
   * this. Two sweeps, as what a start or a send sets going is under way by
   * the second.
   */
  const restsOn = (item: WorkItemRow, row: InstanceRow): boolean => {
    const endedAt = row.turnEndedAt ? new Date(row.turnEndedAt) : undefined;
    const rests =
      row.status === "running" &&
      !(row.wakesItself || atWork(row.id) || db.turnOpen(row.id)) &&
      db
        .sendsIn(row.id, ["read", "failed"])
        .some(
          (sent) =>
            opensTurn(sent.body) && (!endedAt || sent.acceptedAt > endedAt)
        );
    const before = resting.get(item.id);
    if (rests) {
      resting.set(item.id, item.turns);
    } else {
      resting.delete(item.id);
    }
    return rests && before === item.turns;
  };

  /**
   * THE RULE FOR WORK ASLEEP: a live item whose session has no process, or
   * has one and rests on ({@link restsOn}), while
   * nothing holds it ({@link leftAsleep}) is woken or ended, never left. Its
   * session asleep, the hub tells it {@link STILL_OPEN} through the one send
   * path a handoff takes, which starts its process; one that cannot take
   * that message (the hub's input gate refuses it, it never began a
   * conversation, its workspace is archived, nobody is left to hear its
   * reports ({@link hearing}), or the hub's word may not start a turn in it
   * because it was stopped) fails with why, its parent told. A session woken
   * {@link SLEEP_WAKES} times in a row with no turn ended and found asleep
   * again fails too: something keeps stopping it.
   *
   * Its process lost without a turn ending is how it gets here: a process
   * that exits on its own between turns or mid-turn with no turn recorded
   * open (the agent files it asleep, `#gone`), one a signal killed with no
   * turn recorded to hand back (cut-turns.ts `processDied`), a heartbeat that
   * no longer lists it (an OpenCode server restart; db `reconcileHeartbeat`),
   * a register that restored no process for it (a turn a restart cut, its
   * row older than the restore's horizon or past its cap: the first sweep
   * once its machine is connected wakes it), an interrupted turn left at
   * rest until the agent slept it, and a spawn whose session came up and
   * lost its process before its first turn. A row in `error` or gone is
   * {@link followSessions}'s. A session the register did restore is handed
   * its cut turn by the restore itself (cut-turns.ts `resumeCutTurn`); it has a
   * process, or a send on its way, and the sweep leaves it.
   */
  const wakeAsleep = (): void => {
    const live = db.liveWorkItems();
    if (live.length === 0) {
      return;
    }
    const rows = sessionRows(live);
    for (const item of live) {
      const row = rows.get(item.instanceId);
      if (row && !leftAsleep(item, row)) {
        wakeOrFail(item, row);
      }
    }
  };

  /**
   * {@link wakeAsleep} for one item: its session woken, however long it
   * slept (a machine closed for a week comes back to work its parent still
   * waits on, hub-words.ts `finish`), or the item failed with why.
   */
  const wakeOrFail = (item: WorkItemRow, row: InstanceRow): void => {
    if (holdSignedOut(row.id)) {
      return;
    }
    const refused = asleepRefusal(item, row);
    if (refused) {
      sessionFailed(row, refused);
      return;
    }
    const before = woken.get(item.id);
    const count = before && before.turns === item.turns ? before.count : 0;
    if (count >= SLEEP_WAKES) {
      sessionFailed(
        row,
        `Its session came to rest again after each of the hub's ${counted(count, "wake")}, without ending a turn in between, so the hub stopped waking it.`
      );
      return;
    }
    const sent = tell(row, `${STILL_OPEN} ${FINISH_LINE}`);
    if (sent.state === "failed") {
      sessionFailed(
        row,
        `Its session was at rest with its work item open, and the hub's wake did not reach it: ${sent.reason ?? "the send failed"}.`
      );
      return;
    }
    woken.set(item.id, { count: count + 1, turns: item.turns });
    console.log(
      `[work-items] ${item.id}: its session ${row.id} was ${row.status === "running" ? "at rest" : "asleep"} with the item open; woke it (wake ${count + 1} of ${SLEEP_WAKES})`
    );
  };

  /**
   * Why a live item's session with no process cannot take the sweep's wake,
   * as the sentence its failure carries; nothing when it can.
   */
  const asleepRefusal = (
    item: WorkItemRow,
    row: InstanceRow
  ): string | undefined => {
    if (GONE.has(row.status)) {
      return `Its session was ${row.status} with its work item open, and only its parent or the reader may start a stopped session again.`;
    }
    const [workspace] = db.workspacesNamed(item.workspaceId);
    if (workspace?.state !== "active") {
      return `Its session was at rest with its work item open, and its workspace ${shortId(item.workspaceId)} is ${workspace?.state ?? "gone"}: there is nowhere for it to carry on.`;
    }
    if (!row.sessionId) {
      return "Its session was at rest with its work item open, and it never began a conversation, so there is nothing to wake it into.";
    }
    if (hearing(item, row) === "nobody") {
      return "Its session was at rest with its work item open, and nobody is left to hear its reports.";
    }
    const gate = inputRefusal(row.id, WAKE_ORIGIN);
    return gate ? gate.reason : undefined;
  };

  /**
   * THE RULE FOR A BLOCKED ITEM: a live item whose session is to be started
   * again (a wake for a send, a restart's resume) while its delegate type,
   * its machine or its account is missing ({@link WorkItemDeps.missingFor})
   * is blocked, the reason stored on its row and told you in Needs you
   * (`tellYou`), never failed for it; what it is sent waits at the hub (server.ts
   * `deliverToSession`). Answers the block, or nothing when nothing is
   * missing, which ends a block it had ({@link unblock}).
   */
  const blockIfMissing = (row: InstanceRow): ItemBlock | undefined => {
    const item = itemOf(row);
    if (!(item && LIVE.has(item.state))) {
      return;
    }
    const missing = missingFor(row);
    if (!missing) {
      if (isBlocked(item)) {
        unblock(item);
      }
      return;
    }
    const stands = itemBlockOf(item);
    if (stands?.kind === missing.kind && stands.name === missing.name) {
      return stands;
    }
    const block: ItemBlock = { ...missing, since: Date.now() };
    update(item.id, {
      blockedKind: block.kind,
      blockedName: block.name,
      blockedSince: new Date(block.since),
      blockedUnread: null,
    });
    console.log(`[work-items] ${item.id} is blocked: ${blockWords(block)}`);
    // It stands until the block clears, whatever you write to the item
    // (fleet-watch.ts `humanSend`).
    tellYou(row, workWords.blockedTitle(item.title), blockWords(block));
    return block;
  };

  /** `item`'s block is over: its row says so, and what waited for it goes. */
  const unblock = (item: WorkItemRow): void => {
    update(item.id, {
      blockedKind: null,
      blockedName: null,
      blockedSince: null,
      blockedUnread: null,
    });
    untellYou(item.instanceId);
    console.log(
      `[work-items] ${item.id}: no longer blocked; what it was sent goes now`
    );
    unblocked(item.instanceId);
  };

  /**
   * Each blocked live item whose missing type, machine or account is back
   * goes on, at the sweep ({@link BUDGET_SWEEP_MS}): the release rule of a
   * block.
   */
  const unblockReady = (): void => {
    for (const item of db.blockedWorkItems()) {
      const [row] = db.getInstancesByIds([item.instanceId]);
      if (row && !missingFor(row)) {
        unblock(item);
      }
    }
  };

  /**
   * Whether someone will hear how an item ends, so waking its work is worth
   * it: its routine (which reads its run's end, routines.ts), its project's
   * conversation while events are off (its report is held on the project
   * until they are on, ask-routing.ts `holdReport`), its task when it is an
   * attempt (dispatch.ts `keepReport`), or a
   * reportee that can still take a turn: running, starting, or asleep on a
   * conversation of its own. `unknown` while that one's machine has not said
   * how it stands: nobody is left only on its machine's word.
   */
  const hearing = (
    item: WorkItemRow,
    row: InstanceRow
  ): "nobody" | "someone" | "unknown" => {
    const told = reportees(row);
    if (
      isHubParent(item.parentInstanceId) ||
      item.taskId !== null ||
      cawOff(item) === item.parentInstanceId ||
      told.some(
        (reportee) =>
          reportee.status === "running" ||
          reportee.status === "starting" ||
          (reportee.status === "sleeping" && reportee.sessionId !== null)
      )
    ) {
      return "someone";
    }
    return told.some((reportee) => reportee.status === "unknown")
      ? "unknown"
      : "nobody";
  };

  lifetime.every("budget sweep", BUDGET_SWEEP_MS, () => {
    for (const item of db.liveWorkItems()) {
      if (budgetHeld(item) && !item.stoppingAt) {
        enforceBudget(clockWait(item));
      }
    }
    followSessions();
    unblockReady();
    wakeAsleep();
    providersLook();
    // A held item is the stops' to settle: one whose end was taken back
    // is stopped again (tree-stops.ts `look`).
    stopsLook();
  });

  // --- groups ---------------------------------------------------------------------

  /** One item's part of its group's combined report. */
  const groupPart = (item: WorkItemRow, index: number): string => {
    const head = `${index + 1}. ${item.title} (work item ${shortId(item.id)}, workspace ${shortId(item.workspaceId)}): ${item.state}`;
    if (item.state === "done") {
      const words = db.workItemTexts(item.id);
      return `${head}\n${(words.digest ?? firstLine(words.result)).trim()}`;
    }
    if (item.state === "cancelled") {
      return `${head}: stopped before it finished.`;
    }
    const why = firstLine(item.error) || "no reason was kept";
    return `${head}, reported when it failed: ${why}`;
  };

  /**
   * An item of a group ended: once every item of the group has, the parent
   * hears ONE report of them all — each one's summary and landing line, and
   * each failure in a line (it reported at once). A group none of whose items
   * is done has nothing held, and needs no word.
   */
  const settleGroup = (item: WorkItemRow): void => {
    if (!item.group) {
      return;
    }
    const members = db.groupWorkItems(item.parentInstanceId, item.group);
    if (members.length === 0 || members.some((each) => LIVE.has(each.state))) {
      return;
    }
    const now = new Date();
    for (const member of members) {
      db.updateWorkItem(member.id, { groupReportedAt: now });
    }
    const done = members.filter((each) => each.state === "done").length;
    if (done === 0) {
      return;
    }
    const [row] = db.getInstancesByIds([item.instanceId]);
    if (!row) {
      return;
    }
    const tally =
      done === members.length
        ? `all ${members.length} done`
        : `${done} done, ${members.length - done} not`;
    const headline = `Group “${item.group}”: every item has ended (${tally}).`;
    report(
      row,
      `${headline}\n\n${members.map(groupPart).join("\n\n")}`,
      false,
      false,
      headline
    );
  };

  // --- to-dos at finish ----------------------------------------------------------------

  /** The task an item is an attempt at, when its to-dos are kept. */
  const taskOf = (
    item: WorkItemRow
  ): { projectId: string; taskId: string } | undefined =>
    todos && item.projectId && item.taskId
      ? { projectId: item.projectId, taskId: item.taskId }
      : undefined;

  /** Items whose session was asked once, at finish_item, about the task's unticked to-dos. */
  const todosAsked = new Set<string>();

  /**
   * The words that send a `finish_item` back once while the task has open
   * to-dos: each listed, to tick or explain. Nothing on the second call, or
   * when every to-do is ticked.
   */
  const untickedText = async (
    item: WorkItemRow
  ): Promise<string | undefined> => {
    const task = taskOf(item);
    if (!(task && todos) || todosAsked.has(item.id)) {
      return;
    }
    // A task that cannot be read (deleted, a folder that refuses) asks nothing.
    const listed = await todos
      .read(task.projectId, task.taskId)
      .catch(() => []);
    const open = (Array.isArray(listed) ? listed : []).filter(
      (todo) => !(todo.done || todo.promoted)
    );
    if (open.length === 0) {
      return;
    }
    todosAsked.add(item.id);
    return `Not yet: ${open.length === 1 ? "this to-do" : `these ${open.length} to-dos`} of your task ${open.length === 1 ? "is" : "are"} not ticked.\n\n${open
      .map(
        (todo) =>
          `- ${todo.id ? todoLink(task.projectId, task.taskId, todo.id, todo.text) : `${todo.path} ${todo.text}`}`
      )
      .join(
        "\n"
      )}\n\nTick each one you finished with todo_write, and say in your summary why each other one stays open. Then call finish_item again: the next call lands the work whatever is ticked.`;
  };

  /**
   * The words that send a `finish_item` back while it leaves an acceptance
   * criterion of its task unstated: each listed as the task writes it, to
   * state met, unmet or not shown yet with its evidence, before the
   * acceptance check reads them (acceptance-check.ts).
   */
  const unstatedText = async (
    item: WorkItemRow,
    request: WorkItemSubmission
  ): Promise<string | undefined> => {
    const task = taskOf(item);
    if (!(task && todos)) {
      return;
    }
    const criteria = await todos
      .criteria(task.projectId, task.taskId)
      .catch(() => []);
    const unstated = criteria.filter(
      (line) => !statementOf(request.acceptance, line)
    );
    if (unstated.length === 0) {
      return;
    }
    return `Not yet: state ${unstated.length === 1 ? "this acceptance criterion" : `these ${unstated.length} acceptance criteria`} of your task in \`acceptance\`, each with \`line\` word for word, \`met\` (true, false, or "not shown yet" when only the landed work can show it), and its \`evidence\`:\n\n${unstated.map((line) => `- ${line}`).join("\n")}\n\nThen call finish_item again.`;
  };

  /**
   * What holds a `finish_item` back before the item ends, in words or as the
   * problem that stopped it, or nothing when it goes on: the task's unticked
   * to-dos once, an acceptance criterion unstated, the design check's and
   * then the acceptance check's verdict pending (none asked of a blocked
   * finish), and what its clone holds outside its commits.
   */
  const finishHeld = async (item: WorkItemRow, request: WorkItemSubmission) => {
    if (!request.blocked) {
      // The task's to-dos first: unticked ones are listed once, to tick or
      // explain; the next call goes on.
      const unticked = await untickedText(item);
      if (unticked) {
        return unticked;
      }
      const unstated = await unstatedText(item, request);
      if (unstated) {
        return unstated;
      }
      // Design work in a project with a design system: a verifier session
      // judges the working tree as it stands, committed or not
      // (design-verify.ts), and its pass runs this again. Holding ends
      // nothing, so it comes before the leftovers below.
      const held = await designHold(item, request);
      if (held !== undefined) {
        return held;
      }
      // Its task's acceptance criteria, checked by whoever Decision rules
      // name for marking tasks done (acceptance-check.ts), on the tree the
      // design check passed; a pass runs this again.
      const checked = await acceptanceHold(item, request);
      if (checked !== undefined) {
        return checked;
      }
    }
    // The item ends past here, blocked or landed: nothing outside its
    // commits may be left in its clone.
    return await leftoversIn(item);
  };

  /** What follows an item's end, off the step that ended it. */
  const afterEnd = (item: WorkItemRow): void => {
    settleGroup(item);
    // The item that delegated it may be completing on its group's end.
    const [owner] = db.getInstancesByIds([item.parentInstanceId]);
    const owning = owner ? itemOf(owner) : undefined;
    if (owning) {
      completeIfDrained(owning);
    }
    drainSoon();
  };

  // --- delegates waiting on owned files ----------------------------------------------

  let draining = false;
  let drainAgain = false;

  /**
   * Starts the `delegate` calls that waited for owned files, oldest first,
   * each once no live item overlaps it: its chip in the trays becomes its
   * item's, and its parent hears from it as from any delegate, or is told
   * why it could not start. One drain at a time; an end during one runs it
   * again.
   */
  const drainQueued = async (): Promise<void> => {
    if (draining) {
      drainAgain = true;
      return;
    }
    draining = true;
    try {
      do {
        drainAgain = false;
        for (const queued of db.queuedWorkItems()) {
          await startQueued(queued);
        }
      } while (drainAgain);
    } finally {
      draining = false;
    }
  };

  /** {@link drainQueued}, off the step that asks for it. */
  const drainSoon = (): void => {
    lifetime.fork(
      "queued delegates start",
      Effect.tryPromise(() =>
        drainQueued().catch((error: unknown) =>
          console.warn(
            `[work-items] queued delegates did not start: ${error instanceof Error ? error.message : String(error)}`
          )
        )
      )
    );
  };

  /**
   * A queued delegate leaves the queue without starting: its chip leaves the
   * trays, unless an item was filed under its id and failed, whose own chip
   * stands.
   */
  const unqueue = (queued: QueuedWorkItemRow): void => {
    db.dropQueuedWorkItem(queued.id);
    cutOver(queued.id);
    holdsForPlace(queued.id, undefined);
    if (!db.workItem(queued.id)) {
      publish(queuedSummaryOf(queued, new Date()));
    }
    // The item that queued it may be completing on its group's end.
    const [owner] = db.getInstancesByIds([queued.parentInstanceId]);
    const owning = owner ? itemOf(owner) : undefined;
    if (owning) {
      completeIfDrained(owning);
    }
  };

  /** The parent of `queued`, whose call as kept did not read (`unread`), told so once. */
  const tellHeldOnce = (
    queued: QueuedWorkItemRow & { heldToldAt: Date | null },
    parent: InstanceRow,
    unread: Parameters<typeof workWords.queuedRequestUnread>[0]
  ): void => {
    if (queued.heldToldAt !== null) {
      return;
    }
    db.heldToldQueued(queued.id, new Date());
    tell(
      parent,
      workWords.queuedHeld(
        queued.title,
        shortId(queued.id),
        workWords.queuedRequestUnread(unread)
      )
    );
  };

  /**
   * One queued delegate, started when its files are free under the ids its
   * chip stood under; a start that fails takes the chip off and tells the
   * parent why, as it waits for a report that will not come. A held one,
   * whose call as kept did not read (`requestUnread`), never starts: none
   * of its call is read as what it asked, so it is neither started with
   * its limits, its may-start, its outputs or its owned files read as none
   * nor dropped with what it held. Its parent is told why once, the row
   * marked (`heldToldAt`), as it waits for a report, and it waits in the
   * tray until its parent withdraws it ({@link withdrawQueued}).
   */
  const startQueued = async (queued: QueuedWorkItemRow): Promise<void> => {
    const [parent] = db.getInstancesByIds([queued.parentInstanceId]);
    if (!parent) {
      unqueue(queued);
      return;
    }
    if (queued.requestUnread !== null) {
      tellHeldOnce(queued, parent, queued.requestUnread);
      return;
    }
    const { request } = queued;
    if (heldBy(request, parent)) {
      // The work it waits behind may have changed as another ended: its
      // chip names what holds it now.
      publish(queuedSummaryOf(queued));
      return;
    }
    startingQueued.add(queued.id);
    /** The queued delegate leaves without starting, and its parent is told why. */
    const couldNotStart = (why: string): void => {
      unqueue(queued);
      tell(
        parent,
        `Your queued delegate “${queued.title}” could not start: ${why}`
      );
    };
    try {
      const started = await start({ ...request, ...anyways.get(queued.id) });
      holdsForPlace(queued.id, heldIn(started));
      if (!(started instanceof ElysiaStatus)) {
        db.dropQueuedWorkItem(queued.id);
        cutOver(queued.id);
      } else if (!queuesStart(started)) {
        couldNotStart(started.response.detail);
      }
    } catch (error) {
      if (!waitsForCut(queued, parent, error)) {
        couldNotStart(error instanceof Error ? error.message : String(error));
      }
    } finally {
      startingQueued.delete(queued.id);
    }
  };

  /** The failures of a first cut ({@link cutFresh}), which left nothing made: what waited for it can start again from its beginning. */
  const cutFailures = new WeakSet<Error>();
  /** When each cut that waits is asked for again: a session's kept messages', by its id, and a queued delegate's, by its queued id. */
  const cutTries = createCutTries(lifetime);
  /** Why the workspace of each queued delegate whose files are free can't be made yet, by its queued id. */
  const uncutWhy = new Map<string, string>();

  /** Whether queued delegate `queued`, whose start threw `error`, stays queued as its workspace isn't made yet, and may be (workspaces.ts `cutStop`): its chip says why, its parent hears it once, and it is tried again. */
  const waitsForCut = (
    queued: QueuedWorkItemRow,
    parent: InstanceRow,
    error: unknown
  ): boolean => {
    const stop = cutStop(error);
    if (
      !(error instanceof Error && cutFailures.has(error)) ||
      stop === "never"
    ) {
      return false;
    }
    const why = error.message;
    const isNew = !uncutWhy.has(queued.id);
    uncutWhy.set(queued.id, why);
    publish(queuedSummaryOf(queued));
    if (isNew) {
      tell(parent, workWords.queuedCutWaits(queued.title, why));
    }
    cutTries.notYet(queued.id, stop === "away", drainSoon);
    return true;
  };

  /** Queued delegate `queuedId` waits for no cut any more. */
  const cutOver = (queuedId: string): void => {
    uncutWhy.delete(queuedId);
    cutTries.done(queuedId);
  };

  /**
   * The queued delegates no folder can take now, by their queued id, as each
   * was last tried: read again at every hub start, which tries every queued
   * delegate ({@link drainQueued}).
   */
  const placeHolds = new Map<string, HeldForPlace>();

  /** What held a start no folder could take ({@link placeHeld}); nothing for any other outcome. */
  const heldIn = (
    started: Awaited<ReturnType<typeof start>>
  ): HeldForPlace | undefined =>
    started instanceof ElysiaStatus && "held" in started.response
      ? started.response.held
      : undefined;

  /** Where a queued delegate runs whatever it needs, by its queued id: the person said so ({@link WorkItems.runAnyway}). */
  const anyways = new Map<
    string,
    Required<Pick<WorkItemRequest, "cwd" | "machineId" | "placeWhy">>
  >();

  /** A queued delegate's hold moved: `held` now, or none. */
  const holdsForPlace = (
    queuedId: string,
    held: HeldForPlace | undefined
  ): void => {
    const had = placeHolds.delete(queuedId);
    if (held) {
      placeHolds.set(queuedId, held);
    } else {
      anyways.delete(queuedId);
    }
    if (had || held) {
      placeHeldMoved();
    }
  };

  /** Queued delegates whose start is running now: a withdraw would race their filed item. */
  const startingQueued = new Set<string>();

  /** The live item and the globs that hold a queued delegate back; nothing once its files are free. */
  const heldBy = (
    request: QueuedCall,
    parent: InstanceRow
  ): ReturnType<typeof ownsBlocker> => {
    const repo = repoOfRequest(
      request,
      parent,
      request.task?.projectId ?? parent.projectId ?? null
    );
    return ownsBlocker(repo, request.owns ?? []);
  };

  /**
   * The queued delegates `caller` may withdraw: those it queued, and, as its
   * project's conversation, those of its project. One that has filed its item is that
   * item now, and is left out.
   */
  const queuedFor = (caller: string): QueuedWorkItemRow[] =>
    db
      .queuedWorkItems()
      .filter((row) => !db.workItem(row.id))
      .filter(
        (row) =>
          row.parentInstanceId === caller || queuedLead(row)?.id === caller
      );
  /** The conversation of a queued delegate's project, unless it queued it. */
  const queuedLead = (queued: QueuedWorkItemRow): InstanceRow | undefined => {
    const [parent] = db.getInstancesByIds([queued.parentInstanceId]);
    return projectLead(
      queued.request.task?.projectId ?? parent?.projectId ?? null,
      queued.parentInstanceId
    );
  };

  /** Whether a session works where Caw talks, or in a workspace cut from there: no folder of its project's, so nothing is cut from it. */
  const atHome = (parent: Parent, projectId: string): boolean => {
    const [row] = db.getInstancesByIds([parent.id]);
    const item = row?.workItemId ? db.workItem(row.workItemId) : undefined;
    const [workspace] = item ? db.workspacesNamed(item.workspaceId) : [];
    return workPlaces.isHome(
      projectId,
      workspace?.machineId ?? parent.machineId,
      workspace?.repoRoot ?? startedInOf(parent)
    );
  };

  /** The problem of a delegate that names no folder on a machine its project's Runs on leaves out; nothing for any other. */
  const machineLeftOut = (project: ProjectRow, machineId: string) => {
    const machine = db.machineFactsOf(machineId);
    return project.runsOn && machine && !fits(project.runsOn, machine)
      ? problem(400, {
          code: "work-item-machine-needs-cwd",
          detail: workPlaceWords.leftOut(
            project.name,
            project.runsOn,
            machineName(db, machineId)
          ),
        })
      : undefined;
  };

  /**
   * A delegate cut from the project's folder picked for it (work-place.ts),
   * on the machine it names when it names one. With none that can take it,
   * its parent's own folder does when `ownTakes` it, else it is held and the
   * person asked for a folder, on the machine it named: a session's word
   * makes no folder of a project's (Projects spec §5.1).
   */
  const placedByPick = async (
    request: WorkItemRequest,
    parent: Parent,
    project: ProjectRow,
    ownTakes: (held: HeldForPlace) => boolean
  ) => {
    const { machineId } = request;
    const leftOut = machineId ? machineLeftOut(project, machineId) : undefined;
    if (leftOut) {
      return leftOut;
    }
    const place = await workPlaces.pick(
      project,
      {
        runsOn: machineId ?? project.runsOn,
        near: { machineId: parent.machineId, cwd: startedInOf(parent) },
      },
      { kept: null, title: request.title, text: request.prompt }
    );
    if (place.kind === "folder") {
      const { cwd, why } = place;
      return { ...request, machineId: place.machineId, cwd, placeWhy: why };
    }
    const { held } = place;
    if (ownTakes(held)) {
      return request;
    }
    // The machine it named, by the name the person's question says.
    const named = machineId && db.machineFactsOf(machineId)?.hostname;
    return placeHeld(
      project.name,
      named ? { ...held, runsOn: named } : held,
      held.machines.map((id) => machineName(db, id))
    );
  };

  /** Whether the project's account is signed in on `parent`'s machine; true with none set. */
  const accountHere = (project: ProjectRow, parent: Parent): boolean => {
    const account = project.inEffect.account.value;
    return (
      !account || signedInOn(db.accounts.signins(), account, parent.machineId)
    );
  };

  /** Whether a delegate no folder can take only reads and answers, while its project has none: it is cut from its parent's own folder. */
  const readsOnly = (
    request: WorkItemRequest,
    parent: Parent,
    held: HeldForPlace
  ): boolean =>
    held.why === "none" &&
    request.lands === "none" &&
    startedInOf(parent) !== "";

  /** A fork whose parent works in no folder of the project's: cut from the project's on its parent's machine, where its conversation is. */
  const forkPlaced = (
    request: WorkItemRequest,
    parent: Parent,
    project: ProjectRow
  ) => {
    const here = workPlaces.now(project, { runsOn: parent.machineId });
    if (here.kind === "folder") {
      return { ...request, machineId: here.machineId, cwd: here.cwd };
    }
    return readsOnly(request, parent, here.held)
      ? request
      : problem(409, {
          code: "work-item-fork-no-folder",
          detail: workPlaceWords.forkElsewhere(
            project.name,
            machineName(db, parent.machineId)
          ),
        });
  };

  /**
   * Where a delegate whose brief names no folder is cut, when its parent's
   * own folder can't take it ({@link placedByPick}): it names another
   * machine; or its parent works in no folder of the project's ({@link
   * atHome}), or on a machine where the project's account is not signed in,
   * whose folder still takes it, on an account placement picks, when none
   * else can. A brief that names a folder keeps it, and one whose parent
   * works in a folder of the project's, or in one the person started it in,
   * is cut from that. While the project has no folder at all, so is one that
   * only reads and answers, wherever its parent is: one that lands nothing
   * ({@link readsOnly}), and a member in Decision rules settling a card. A fork
   * goes on its parent's machine alone, where its conversation is: one on
   * another is refused as such ({@link targetMachine}).
   */
  const placedFor = async (
    request: WorkItemRequest,
    parent: Parent,
    projectId: string | null
  ) => {
    const project = projectId ? db.project(projectId) : undefined;
    if (!project || request.settlesCards || request.cwd?.trim()) {
      return request;
    }
    const { fork, machineId } = request;
    const home = atHome(parent, project.id);
    const away = !!machineId && machineId !== parent.machineId;
    if (fork) {
      return home && !away ? forkPlaced(request, parent, project) : request;
    }
    const ownFolder =
      !(home || away) && (!!machineId || accountHere(project, parent));
    return ownFolder
      ? request
      : await placedByPick(
          request,
          parent,
          project,
          (held) => !away && (!home || readsOnly(request, parent, held))
        );
  };

  /** A new workspace's machine; a remote one needs its own repository and cannot fork. */
  const targetMachine = (request: WorkItemRequest, parent: Parent) => {
    const machineId = request.machineId ?? parent.machineId;
    if (machineId !== parent.machineId) {
      if (request.fork) {
        return problem(400, {
          code: "work-item-fork-machine",
          detail:
            "A fork copies a conversation stored on the parent's machine; drop machine, or delegate without fork.",
        });
      }
      if (!(request.host || request.cwd?.trim())) {
        return problem(400, {
          code: "work-item-machine-needs-cwd",
          detail:
            "This session is in no project, so nothing says which folder of that machine to work in. Name cwd: the repository's absolute path there.",
        });
      }
    }
    return machineId;
  };

  const settingsOf = (request: WorkItemRequest, parent: Parent) => {
    const resolved = resolveSpawnType(types(parent.projectId), request);
    if (resolved instanceof ElysiaStatus) {
      return resolved;
    }
    const { type, harness, model } = resolved;
    const skills = request.skills?.length ? request.skills : type?.skills;
    const settings: Settings = {
      type,
      harness,
      model,
      // A clean session loads no skill, its type's included.
      skills: request.clean ? undefined : skills,
      ...(request.clean ? { clean: true } : {}),
      mayStart: narrowMayStart(
        request.mayStart ?? type?.mayStart ?? [],
        parent.mayStart
      ),
      ...askedOver(request),
    };
    if (!request.fork) {
      return settings;
    }
    const forked = forkOf(request, parent);
    return forked instanceof ElysiaStatus ? forked : { ...settings, ...forked };
  };

  /**
   * The delegate a `delegate` call briefs: a follow-up's, the session its
   * workspace continues; any other's, the type and model it starts on.
   */
  const briefTarget = (request: WorkItemRequest, parent: Parent) => {
    if (request.workspace) {
      const [named] = db.workspacesNamed(request.workspace.trim());
      const previous = named ? db.workItemsIn(named.id)[0] : undefined;
      const [session] = previous
        ? db.getInstancesByIds([previous.instanceId])
        : [];
      if (session) {
        const target: BriefTarget = {
          delegateType: session.delegateType ?? null,
          model: session.model ?? "",
        };
        return target;
      }
    }
    const settings = settingsOf(request, parent);
    if (settings instanceof ElysiaStatus) {
      return settings;
    }
    const target: BriefTarget = {
      delegateType: settings.type?.name ?? null,
      model: settings.model ?? "",
    };
    return target;
  };

  /**
   * The briefing guidance a `delegate` call's caller has yet to read for its
   * delegate (briefings.ts), recorded as handed; nothing when it has read
   * it, or when the call is one {@link start} refuses in its own words.
   */
  const briefingOf = (request: WorkItemRequest) => {
    const [parent] = db.getInstancesByIds([request.parentInstanceId]);
    if (!parent) {
      return;
    }
    const target = briefTarget(request, parent);
    if (target instanceof ElysiaStatus) {
      return target;
    }
    return mayStartRefusal(parent, target.delegateType)
      ? undefined
      : briefingFor(db, parent.id, target);
  };

  /**
   * What a fork takes from its parent: the conversation as it stands, and the
   * harness and model that wrote it. The prompt cache is keyed on both, so a
   * fork onto anything else would re-read the whole history at full price;
   * asking for one is refused rather than quietly overridden.
   */
  const forkOf = (request: WorkItemRequest, parent: Parent) => {
    const { harness } = parent;
    if (!(parent.sessionId && harness)) {
      return problem(409, {
        code: "work-item-fork-unnamed",
        detail:
          "This session has not named its conversation yet, so there is nothing to fork. Delegate without fork.",
      });
    }
    const model = parent.model ?? undefined;
    if (request.account) {
      return problem(400, {
        code: "work-item-fork-account",
        detail:
          "A fork runs on its parent's account, which is what keeps the prompt cache. Drop account, or delegate without fork.",
      });
    }
    if (
      (request.harness && request.harness !== harness) ||
      (request.model && request.model !== model)
    ) {
      return problem(400, {
        code: "work-item-fork-settings",
        detail: `A fork runs on its parent's harness and model (${harness}${model ? `, ${model}` : ""}), which is what keeps the prompt cache. Drop harness/model, or delegate without fork.`,
      });
    }
    const forked: Pick<Settings, "forkOf" | "harness" | "model"> = {
      forkOf: parent.sessionId,
      harness,
      model,
    };
    return forked;
  };

  /** The project whose board session `sessionId`'s plan names its tasks on; undefined for a parent that is no session. */
  const boardOf = (sessionId: string): string | undefined => {
    const [row] = db.getInstancesByIds([sessionId]);
    return row && recordsProjectOf(db, row);
  };

  /**
   * The step of its parent's plan a delegate stands on (plans.ts `stepAt`),
   * null for none: an item, or a queued one under the ids its item takes, as
   * it is filed or as its parent writes its plan. `board`: its parent's
   * ({@link boardOf}), the one whose tasks that plan names.
   */
  const stepOf = (
    item: Pick<WorkItemRow, "instanceId" | "parentInstanceId"> &
      Partial<Pick<WorkItemRow, "projectId" | "state" | "step" | "taskId">>,
    board: string | undefined
  ): string | null =>
    stepAt(
      item.parentInstanceId,
      {
        session: item.instanceId,
        ...(item.taskId && item.projectId === board
          ? { task: item.taskId }
          : {}),
        over: item.state !== undefined && !LIVE.has(item.state),
      },
      item.step
    ) ?? null;

  /**
   * Session `parentId` wrote its plan: each of its delegates stands on the
   * step the plan now says ({@link stepOf}). One a tray no longer holds is
   * moved without a frame, which would put it back in the apps' trays: a
   * reader of ended delegates reads them again at the plan's frame, which
   * goes out after this (plans.ts `settle`).
   */
  const placeOnSteps = (parentId: string): void => {
    const board = boardOf(parentId);
    const inTray = Date.now() - TRAY_HOLD_MS;
    for (const item of db.workItemsOfParents([parentId])) {
      const step = stepOf(item, board);
      if (step === item.step) {
        continue;
      }
      const moved = db.updateWorkItem(item.id, { step });
      if (moved && (moved.endedAt?.getTime() ?? Date.now()) >= inTray) {
        publish(summaryOf(moved));
      }
    }
    for (const queued of db.queuedWorkItems()) {
      if (queued.parentInstanceId !== parentId || db.workItem(queued.id)) {
        continue;
      }
      const step = stepOf(queuedOnPlan(queued), board);
      if (step !== queued.step) {
        db.placeQueued(queued.id, step);
        publish(queuedSummaryOf({ ...queued, step }));
      }
    }
  };

  /** A queued delegate as {@link stepOf} reads one. */
  const queuedOnPlan = ({
    parentInstanceId,
    request,
    step,
  }: Pick<QueuedWorkItemRow, "parentInstanceId" | "request" | "step">) => ({
    instanceId: request.queuedAs.instanceId,
    parentInstanceId,
    projectId: request.task?.projectId ?? null,
    step,
    taskId: request.task?.id ?? null,
  });

  /**
   * Files a work item on `machineId`, on the step of its parent's plan it
   * stands on now ({@link stepOf}; a queued one's, else the one it was
   * queued at). Its project's first there, where the
   * project has no checkout, tells the hub the machine holds that project's
   * rows from now on ({@link WorkItemDeps.projectReached}).
   */
  const fileItem = (
    machineId: string,
    row: Parameters<typeof db.createWorkItem>[0]
  ): WorkItemRow => {
    const { projectId } = row;
    const reaches =
      typeof projectId === "string" &&
      !db.projectsWorkedOn(machineId).includes(projectId) &&
      !db
        .project(projectId)
        ?.places.some(
          (place) => place.machineId === machineId && place.kind === "checkout"
        );
    const queued = db.queuedWorkItems().find((one) => one.id === row.id);
    const item = db.createWorkItem({
      ...row,
      step: stepOf(
        { ...row, step: queued?.step ?? null },
        boardOf(row.parentInstanceId)
      ),
    });
    if (reaches) {
      projectReached(machineId);
    }
    return item;
  };

  /**
   * A follow-up in a workspace whose last session has a conversation: a new
   * item on that same session, its brief the session's next message, read on
   * the transcript its provider still has cached. The session now answers to
   * the caller, and its reports come here.
   */
  const continueIn = (
    workspace: WorkspaceRow,
    previous: WorkItemRow,
    session: InstanceRow,
    parent: Parent,
    request: WorkItemRequest,
    inputs: Inputs
  ) => {
    const item = fileItem(workspace.machineId, {
      // A queued follow-up's item takes the id its chip stood under.
      id: request.queuedAs?.id ?? crypto.randomUUID(),
      workspaceId: workspace.id,
      parentInstanceId: parent.id,
      instanceId: session.id,
      brief: request.prompt,
      title: request.title.trim(),
      type: previous.type,
      ...placing(request, parent),
      harness: previous.harness,
      model: previous.model,
      effort: previous.effort,
      state: "running",
      // The session has history: what it spent before is not this item's.
      spendBaseUsd: session.sessionId
        ? db.sessionCostUsd(session.sessionId)
        : 0,
    });
    db.patchInstance(session.id, {
      workItemId: item.id,
      parentInstanceId: parent.id,
    });
    published(item);
    const brief = withInputsLine(
      `${handoffMarker(sessionLabel(parent).name, parent.id)}${request.prompt}`,
      inputs.files
    );
    // The session read how its last item landed; this one is told when it
    // lands otherwise or hands in outputs.
    const outputs = db.workItemOutputs(item.id);
    const told =
      (item.lands === "main" && outputs.length === 0) ||
      isFolderOverlay(workspace)
        ? brief
        : withLandingLine(brief, workspace.base, landingOf(item, outputs));
    const sent = send(messageOf(session.id, session.machineId, parent, told));
    if (sent.state === "failed") {
      update(item.id, {
        state: "failed",
        error: sent.reason,
        endedAt: new Date(),
      });
      const words = sent.reason ?? `could not reach ${session.id}`;
      // Its machine away is answered as one; any other refusal of the send
      // is the hub's, by what the session or its item stands at (core
      // SendRefusal): a conflict, never the machine's failure.
      return sent.refusal?.kind === "machine-away"
        ? awayProblem(sent.refusal.machineId, words)
        : problem(409, { code: "work-item-session-unreached", detail: words });
    }
    const label = sessionLabel(session).tag;
    const continued: WorkItemStart = {
      item,
      workspace,
      text:
        `Continued ${sessionLink(session.id, boardTitle(session))}, ${label}, as work item ${shortId(item.id)} in workspace ${shortId(workspace.id)} (${placeOf(workspace)}): ` +
        "the brief is its next message, in the same session and its cached transcript. " +
        `${REPORT_ARRIVES} Guide it, or continue it after it ` +
        `reports, with handoff("${label}", ...).${extrasLine(item)}${inputsSaid(inputs)}`,
    };
    return continued;
  };

  /**
   * A follow-up in the workspace `needle` names: continued in the session its
   * last item ran ({@link continueIn}), or, when that session never started,
   * the workspace alone for a new session to start in. The session's settings
   * are its own, so a request naming others is refused ({@link otherThan});
   * one naming what it runs on already goes.
   */
  const followUp = (
    needle: string,
    request: WorkItemRequest,
    parent: Parent,
    inputs: Inputs
  ) => {
    const claimed = workspaces.claim(needle);
    if (claimed instanceof ElysiaStatus) {
      return claimed;
    }
    const { previous } = claimed;
    const [session] = previous
      ? db.getInstancesByIds([previous.instanceId])
      : [];
    const others = otherThan(
      request,
      claimed.workspace,
      session?.sessionId ? session : undefined
    );
    if (others.length > 0) {
      return problem(400, {
        code: "work-item-follow-up-settings",
        detail: `A follow-up goes on in workspace ${shortId(claimed.workspace.id)} on ${machineName(db, claimed.workspace.machineId)}, in the session it has. Leave out ${others.join(", ")}, or delegate without workspace for a new session.`,
      });
    }
    // Continuing a held workspace ends its hold: its work is live again.
    const workspace = workspaces.continued(claimed.workspace);
    // One transaction, as a new session's is ({@link spawnIn}): never the item on record without its brief on the way.
    return previous && session?.sessionId
      ? db.atomically(() =>
          continueIn(workspace, previous, session, parent, request, inputs)
        )
      : workspace;
  };

  /** What a follow-up's request names that `workspace`, or the `session` it goes on in, is not: nothing when it names only what they are. */
  const otherThan = (
    { fork, harness, machineId, model, skills, type }: WorkItemRequest,
    workspace: WorkspaceRow,
    session: InstanceRow | undefined
  ): string[] => {
    const named = {
      machine: machineId && machineId !== workspace.machineId,
      fork,
      ...(session
        ? {
            type: type && type !== session.delegateType,
            model: model && model !== session.model,
            harness: harness && harness !== session.harness,
            skills: skills?.length,
          }
        : {}),
    };
    return Object.entries(named).flatMap(([name, other]) =>
      other ? [name] : []
    );
  };

  /**
   * The sessions of a workspace's items whose process is not confirmed gone
   * (a failed attempt's session stays up after its item fails; a stopping
   * one may still run until its machine confirms).
   */
  const sessionsUpIn = (workspaceId: string): InstanceRow[] =>
    db
      .getInstancesByIds([
        ...new Set(db.workItemsIn(workspaceId).map((item) => item.instanceId)),
      ])
      .filter((row) => !GONE.has(row.status));

  /**
   * Stops the sessions of a workspace's earlier items as `stop_delegate`
   * does (`end`: the stored stop, then the machine's confirmation), so a
   * retry's fresh session is the only one there. Stopped with a problem when a
   * machine does not confirm: no fresh session starts beside one still running.
   */
  const endEarlierSessions = async (workspace: WorkspaceRow) => {
    const up = sessionsUpIn(workspace.id);
    const stops = await Promise.allSettled(up.map((row) => end(row.id)));
    const unconfirmed = stops.find(
      (stop): stop is PromiseRejectedResult => stop.status === "rejected"
    );
    if (unconfirmed) {
      const { reason } = unconfirmed;
      return problem(409, {
        code: "work-item-earlier-session-unconfirmed",
        detail: `The last attempt's session in workspace ${shortId(workspace.id)} was told to stop and has not confirmed it, so no fresh session starts beside it: ${reason instanceof Error ? reason.message : String(reason)} Retry once its machine has ended it.`,
      });
    }
    if (up.length > 0) {
      console.log(
        `[work-items] workspace ${workspace.id}: stopped ${up.map((row) => row.id).join(", ")} before a retry's fresh session`
      );
    }
  };

  /**
   * The workspace a retry or a continuation goes on in, with its clone
   * there: a retired one cut again (workspaces.ts `recut`, which files a
   * settled host-scope one active again); one that never retired as it
   * stands, while its copy is on its machine (workspaces.ts `standsThere`).
   * Undefined when that is gone.
   */
  const withClone = async (workspace: WorkspaceRow) => {
    // A settled host-scope row is filed active again; nothing is cut.
    if (workspaces.recuttable(workspace)) {
      return await workspaces.recut(workspace);
    }
    // A host-scope row's folder is the machine's own: there is no clone.
    if (isHostFolder(workspace)) {
      return workspace;
    }
    return (await workspaces.standsThere(workspace)) ? workspace : undefined;
  };

  /** Why no message reaches finished `item`'s session any more, when its `workspace` is archived and not made again (workspaces.ts `recuttable`). */
  const goneFor = (
    item: WorkItemRow,
    workspace: WorkspaceRow
  ): string | undefined =>
    workspace.state === "archived" && !workspaces.recuttable(workspace)
      ? `${item.title} (${shortId(item.id)}) is ${item.state}, and ${workspaces.archivedWords(workspace)}`
      : undefined;

  /** The refusal of a retry whose last attempt's workspace can't be used right now: `why`, in words or as it was thrown. */
  const retryWaits = (
    { id, machineId }: Pick<WorkspaceRow, "id" | "machineId">,
    why: unknown
  ) =>
    problem(409, {
      code: "work-item-retry-waits",
      detail: workWords.retryWaits(
        shortId(id),
        machineName(db, machineId),
        why instanceof Error ? why.message : String(why)
      ),
    });

  /**
   * The workspace of an earlier attempt a retry runs in again: its earlier
   * sessions stopped ({@link endEarlierSessions}), its clone cut again by id
   * at its own path when it retired (workspaces.ts `recut`), its boundary started
   * again, and the workspace filed active (a held one's hold ends).
   *
   * `fresh`, why and where its work is, only when it can never be used again,
   * and the retry cuts a new workspace: it was cleared for good, its clone or
   * its commit is gone, or it is on none of the machines `on` names (the
   * request's `reuseOn`). Stopped with a problem while an item there is
   * live, and while it can't be used for now ({@link readyAgain}).
   */
  const reusable = async (id: string, on: string[] | undefined) => {
    const { retryFresh } = workWords;
    const [filed] = db.workspacesNamed(id);
    if (!filed) {
      return { fresh: retryFresh.unrecorded(shortId(id)) };
    }
    const machine = machineName(db, filed.machineId);
    // A host-scope attempt has no clone to go on in: its retry files a host
    // row of its own (startHost).
    if (isHostFolder(filed)) {
      return { fresh: retryFresh.host(filed.path, machine) };
    }
    if (on && !on.includes(filed.machineId)) {
      return {
        fresh: retryFresh.elsewhere(shortId(id), filed.path, machine),
      };
    }
    // Before anything reaches the machine, as a new clone is stopped.
    const stopped = busyProblem(filed) ?? notPaused(filed.machineId);
    if (stopped) {
      return stopped;
    }
    const workspace = await workspaces
      .inWorkspaceTurn(id, () => workspaces.asItStands(id))
      .then(
        (stands) =>
          stands instanceof ElysiaStatus
            ? retryWaits(filed, stands.response.detail)
            : stands,
        (error: unknown) => retryWaits(filed, error)
      );
    if (!workspace || workspace instanceof ElysiaStatus) {
      return workspace ?? { fresh: retryFresh.unrecorded(shortId(id)) };
    }
    if (workspace.state === "archived" && !workspaces.recuttable(workspace)) {
      return { fresh: workspaces.archivedWords(workspace) };
    }
    return await readyAgain(workspace);
  };

  /**
   * A retired or stopped attempt's workspace made ready for its retry: its
   * earlier sessions stopped, its clone there, its boundary started and the
   * workspace filed active.
   *
   * ONLY WHAT CAN NEVER COME BACK IS STARTED AFRESH (`fresh`): its machine
   * answered that the clone is not there, or that the commit it retired on is
   * nowhere. Anything else, its machine away or slow, a boundary that didn't
   * start, may be over in a minute with the work still there, so the retry
   * is refused in its words and starts nothing.
   */
  const readyAgain = async (workspace: WorkspaceRow) => {
    const machine = machineName(db, workspace.machineId);
    const waits = (why: string) => retryWaits(workspace, why);
    try {
      const unconfirmed = await endEarlierSessions(workspace);
      if (unconfirmed) {
        return unconfirmed;
      }
      const here = await withClone(workspace);
      if (here instanceof ElysiaStatus) {
        return waits(here.response.detail);
      }
      return here
        ? await filedActive(workspace, here)
        : {
            fresh: workWords.retryFresh.cloneGone(
              shortId(workspace.id),
              workspace.path,
              machine
            ),
          };
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error);
      return cutStop(error) === "never" ? { fresh: why } : waits(why);
    }
  };

  /** The problem of a workspace that already has a live work item: a workspace runs one at a time. */
  const busyProblem = (workspace: WorkspaceRow) => {
    const live = db
      .workItemsIn(workspace.id)
      .find((item) => LIVE.has(item.state));
    return live
      ? problem(409, {
          code: "work-item-workspace-busy",
          detail: `Workspace ${shortId(workspace.id)} already has a live work item: ${live.title} (${shortId(live.id)}) is ${live.state}. A workspace runs one work item at a time.`,
        })
      : undefined;
  };

  /** A retry's workspace `here`, its clone there, filed active again with its boundary started (a held one's hold ends). */
  const filedActive = async (workspace: WorkspaceRow, here: WorkspaceRow) => {
    const boundaryPid = await call(here.machineId, CONTROL_WORKSPACE_BOUNDARY, [
      refOf(here),
    ]);
    // Awaited above: the one-writer check again, in the step that files the item.
    return (
      busyProblem(workspace) ??
      db.updateWorkspace(workspaces.continued(here).id, {
        boundaryPid,
        state: "active",
      }) ??
      here
    );
  };

  /**
   * Refuses a start its parent may not make (its may-start list, core
   * `MayStart`), before anything spawns: a leaf starts only the types its
   * list names, judged by the type this start runs as (a follow-up's, its
   * session's). A card-settling start is the hub's, whoever asks.
   */
  const mayStartIt = (request: WorkItemRequest, parent: Parent) => {
    if (request.settlesCards || startsAny(parent.mayStart)) {
      return;
    }
    const target = briefTarget(request, parent);
    if (target instanceof ElysiaStatus) {
      return target;
    }
    const refused = mayStartRefusal(parent, target.delegateType);
    return refused
      ? problem(403, { code: "work-item-may-not-start", detail: refused })
      : undefined;
  };

  /**
   * The request as {@link start} files it (its outputs as paths), its parent,
   * and the project it works for; the problem when any of it cannot stand.
   */
  const admitted = (
    asked: WorkItemRequest,
    /** The parent when it is no session (a routine's): read off the hub otherwise. */
    given?: Parent
  ) => {
    const outputs = outputsOf(asked.outputs);
    if (outputs instanceof ElysiaStatus) {
      return outputs;
    }
    const request = {
      ...asked,
      outputs: outputs ?? undefined,
      owns: asked.owns?.length
        ? [...new Set(asked.owns.map(globOf))]
        : undefined,
    };
    const [parent] = given
      ? [given]
      : db.getInstancesByIds([request.parentInstanceId]);
    if (!parent) {
      return problem(404, {
        code: "work-item-parent-unknown",
        detail: `unknown session ${request.parentInstanceId}`,
      });
    }
    const stopped = admissionProblem(request, parent);
    if (stopped) {
      return stopped;
    }
    const admittedStart: {
      parent: Parent;
      projectId: string | null;
      request: WorkItemRequest;
    } = {
      request,
      parent,
      projectId: request.task?.projectId ?? parent.projectId ?? null,
    };
    return admittedStart;
  };

  /**
   * The problem that stops `parent` starting `request`: it may not start
   * that type, the request does not stand, its task's project holds its
   * attempts, its project's budget does not read, or its outputs have no
   * project's folder to go to.
   */
  const admissionProblem = (request: WorkItemRequest, parent: Parent) => {
    const unmayed = mayStartIt(request, parent);
    if (unmayed) {
      return unmayed;
    }
    const unfit = requestProblem(request);
    if (unfit) {
      return problem(400, { code: "work-item-request-unfit", detail: unfit });
    }
    // An attempt spends the project's money: none starts past its cap.
    const capped = request.task ? pauses(request.task.projectId) : undefined;
    if (capped) {
      return problem(409, {
        code: "work-item-attempts-paused",
        detail: capped,
      });
    }
    // Every item of a project runs under its budget: one that does not read
    // holds them all, as a cap that pauses does.
    const projectId = request.task?.projectId ?? parent.projectId;
    const project = projectId ? db.project(projectId) : undefined;
    if (project && project.budgetUnread !== null) {
      return problem(409, {
        code: "work-item-attempts-paused",
        detail: workWords.projectBudgetUnread(
          project.name,
          workWords.budgetUnread(project.budgetUnread)
        ),
      });
    }
    return request.outputs && !(request.task?.projectId ?? parent.projectId)
      ? problem(400, {
          code: "work-item-outputs-need-project",
          detail:
            "outputs are copied into the project's folder, and this session belongs to no project. Drop outputs, or delegate from a session in a project.",
        })
      : undefined;
  };

  /**
   * `paths` admitted on `reader`'s machine (agent inputs.ts) against its
   * workspace when it runs in one (`bound`) and its project: refused in the
   * machine's words when one may not leave it. One outside `reader`'s own
   * clone and scratch dir may not, when it runs inside a boundary ({@link
   * boundOf}); a file in the folder of its project, which its delegates'
   * boundaries read, may. No byte of them is read here: {@link handIn}
   * moves them once their workspace is known.
   */
  const admitPaths = async (
    paths: string[],
    reader: Pick<Parent, "machineId" | "projectId">,
    bound: WorkspaceRef | null
  ) => {
    if (paths.length === 0) {
      return [];
    }
    const older = olderBuild(reader.machineId);
    if (older) {
      return problem(400, {
        code: "work-item-inputs-older-build",
        detail: inputsLine(older),
      });
    }
    const judged = await call(reader.machineId, CONTROL_INPUTS_ADMIT, [
      paths,
      bound,
      reader.projectId ?? null,
    ]);
    if ("refused" in judged) {
      return problem(400, {
        code: "work-item-inputs-unadmitted",
        detail: inputsLine(judged.refused),
      });
    }
    return judged.files;
  };

  /**
   * What `held` names, resolved now for `reader` (handed-inputs.ts), of any
   * size: a problem in words naming it when it names nothing `reader` may
   * read. A file on the hub's disk (an item's asset) is read only as it is
   * sent ({@link handInto}).
   */
  const resolveHeld = async (held: HeldInput[], reader: InstanceRow) => {
    const resolved: HandedFile[] = [];
    for (const input of held) {
      // A handed input's problem is the delegate's, said in the words that name the input.
      const files = await resolveHanded(reader, input);
      if (files instanceof ElysiaStatus) {
        return problem(400, {
          code: "work-item-inputs-unresolved",
          detail: inputsLine(files.response.detail),
        });
      }
      for await (const file of files) {
        if (file instanceof ElysiaStatus) {
          return problem(400, {
            code: "work-item-inputs-unresolved",
            detail: inputsLine(file.response.detail),
          });
        }
        resolved.push(file);
      }
    }
    return resolved;
  };

  /** The problem of two inputs that would land under one name in `inputs/`. */
  const oneNameEach = (files: InputNamed[]) => {
    const landing = new Map<string, string>();
    for (const file of files) {
      const twin = landing.get(file.name);
      if (twin !== undefined) {
        return problem(400, {
          code: "work-item-inputs-name-twice",
          detail: `inputs: ${twin} and ${file.from} would both land as ${file.name} in the inputs folder; hand one under another name.`,
        });
      }
      landing.set(file.name, file.from);
    }
  };

  /**
   * What `entries` hands on (hub handed-input.ts), before anything is cut:
   * none for none. Each entry is checked against the core's shapes; paths
   * are admitted on `reader`'s machine ({@link admitPaths}), every other
   * entry resolved by the hub ({@link resolveHeld}); two that would land
   * under one name are refused. The hub's own reader (a routine, a design
   * check's verifier: {@link isHubParent}) has no session row and runs in no
   * boundary: its paths are admitted on its machine for its project, and
   * it hands nothing held, which is read for a session.
   */
  const readInputs = async (
    entries: unknown[] | undefined,
    reader: Pick<Parent, "id" | "machineId" | "projectId">
  ) => {
    if (!entries?.length) {
      return NO_INPUTS;
    }
    const checked = handedInputs(entries);
    if ("refused" in checked) {
      return problem(400, {
        code: "work-item-inputs-unfit",
        detail: inputsLine(checked.refused),
      });
    }
    const paths = checked.inputs.filter(
      (input): input is string => typeof input === "string"
    );
    return isHubParent(reader.id)
      ? await hubInputsOf(reader, checked.inputs, paths)
      : await sessionInputsOf(reader, checked.inputs, paths);
  };

  /** What the hub's own reader hands: paths only, admitted on its machine for its project. */
  const hubInputsOf = async (
    reader: Pick<Parent, "machineId" | "projectId">,
    inputs: unknown[],
    paths: string[]
  ) => {
    if (paths.length < inputs.length) {
      return problem(400, {
        code: "work-item-inputs-hub-paths-only",
        detail:
          "inputs: the hub's own work hands paths only; what the hub holds by name is read for a session.",
      });
    }
    const files = await admitPaths(paths, reader, null);
    if (files instanceof ElysiaStatus) {
      return files;
    }
    const twice = oneNameEach(files);
    if (twice) {
      return twice;
    }
    const hubInputs: Inputs = {
      admitted: files,
      paths,
      bound: null,
      project: reader.projectId ?? null,
      machineId: reader.machineId,
      files,
      held: [],
    };
    return hubInputs;
  };

  /** What a session hands: paths admitted against its boundary, and what the hub holds by name, resolved for it. */
  const sessionInputsOf = async (
    reader: Pick<Parent, "id" | "machineId">,
    inputs: unknown[],
    paths: string[]
  ) => {
    const [row] = db.getInstancesByIds([reader.id]);
    if (!row) {
      return problem(404, {
        code: "work-item-inputs-session-unknown",
        detail: `unknown session ${reader.id}`,
      });
    }
    const bound = worksIn(row) ?? null;
    const [pathFiles, hubFiles] = await Promise.all([
      admitPaths(paths, row, bound),
      resolveHeld(
        inputs.filter((input): input is HeldInput => typeof input !== "string"),
        row
      ),
    ]);
    if (pathFiles instanceof ElysiaStatus) {
      return pathFiles;
    }
    if (hubFiles instanceof ElysiaStatus) {
      return hubFiles;
    }
    const files: InputNamed[] = [
      ...pathFiles,
      ...hubFiles.map(({ name, from, bytes }) => ({
        name,
        from,
        mode: OWNER_ONLY_MODE,
        // What is made for its reader as it is written (a preview's pass)
        // is known only then: a few hundred bytes.
        size: typeof bytes === "function" ? 0 : handedSize(bytes),
      })),
    ];
    const twice = oneNameEach(files);
    if (twice) {
      return twice;
    }
    const sessionInputs: Inputs = {
      admitted: pathFiles,
      paths,
      bound,
      project: row.projectId ?? null,
      machineId: reader.machineId,
      files,
      held: hubFiles,
    };
    return sessionInputs;
  };

  /**
   * `entries` read as `reader` hands them, written into session `row`'s
   * inputs folder, then `sendLanded` called with where: in one step of its
   * workspace's turn, or, for a session with no work item, its own folder.
   */
  const landInputs = async <T>(
    row: InstanceRow,
    item: WorkItemRow | undefined,
    reader: InstanceRow,
    entries: unknown[],
    sendLanded: (landed: HandoffInputs) => T
  ) => {
    // Read before a retired workspace is cut again: an input that may not
    // go stops the handoff before anything is cut.
    const inputs = await readInputs(entries, reader);
    if (inputs instanceof ElysiaStatus) {
      return inputs;
    }
    const named = inputs.files.map(({ name, from: read }) => ({
      name,
      from: read,
    }));
    if (!item) {
      const folder = await handInto(
        row.machineId,
        { session: row.id, cwd: row.cwd, ...workplaceWord(row) },
        inputs,
        row
      );
      if (folder instanceof ElysiaStatus) {
        return folder;
      }
      // No folder: the inputs named no file, so the message names none.
      return sendLanded({ folder: folder ?? "", inputs: named });
    }
    return await workspaces.goOnIn(item.workspaceId, async (workspace, cut) => {
      if (!workspace || workspace.state === "archived") {
        return problem(409, {
          code: "work-item-handoff-workspace-gone",
          detail: `${item.title} (${shortId(item.id)}) is in workspace ${shortId(item.workspaceId)}, which is ${workspace?.state ?? "gone"}: nowhere to put inputs.`,
        });
      }
      const unhanded = await handIn(workspace, inputs, row);
      if (unhanded) {
        return unhanded;
      }
      return sendLanded({
        folder: `$TMPDIR/${INPUTS_DIR}/`,
        inputs: named,
        ...(cut ? { cut: workspaces.reopenedAs(workspace) } : {}),
      });
    });
  };

  /**
   * `inputs` put into `workspace`'s `$TMPDIR/inputs/` on its machine for
   * `receiver`, the session that reads them, before a brief names them
   * ({@link handInto}).
   */
  const handIn = async (
    workspace: WorkspaceRow,
    inputs: Inputs,
    receiver: InstanceRow
  ) => {
    const handed = await handInto(
      workspace.machineId,
      scratchRefOf(workspace),
      inputs,
      receiver
    );
    return handed instanceof ElysiaStatus ? handed : undefined;
  };

  /**
   * `inputs` put into the inputs folder `place` names on `machineId` (core
   * `InputsPlace`: a workspace's scratch dir, or a session with no work
   * item's own) for `receiver`, the session that reads them, before the
   * message that names them goes; of any size and count. Refused only when
   * together they need more than the disk there has free, asked before the
   * first byte is written. A set that fails partway is taken out again
   * (core `CONTROL_INPUTS_CLEAR`) and the failure said, so nothing of it is
   * taken for delivered ({@link sendInputs}). Answers the folder as the
   * machine named it, none when there was nothing to hand; or, before
   * anything is written, the problem of a file it could not make for
   * `receiver` (a preview its browser opens nothing of).
   */
  const handInto = async (
    machineId: string,
    place: InputsPlace,
    inputs: Inputs,
    receiver: InstanceRow
  ) => {
    if (inputs.held.length === 0 && inputs.paths.length === 0) {
      return;
    }
    // Both ends speak this hub's inputs controls, or no byte moves: an
    // older agent answers another epoch's shapes (core runtime.ts
    // `protocolRange`), and is offered the hub's build.
    const older =
      olderBuild(machineId) ??
      (inputs.paths.length > 0 ? olderBuild(inputs.machineId) : undefined);
    if (older) {
      return problem(400, {
        code: "work-item-inputs-older-build",
        detail: inputsLine(older),
      });
    }
    const held = await heldFor(inputs.held, { session: receiver, machineId });
    if (held instanceof ElysiaStatus) {
      return held;
    }
    const needed = [...held, ...inputs.admitted].reduce(
      (sum, file) => sum + file.size,
      0
    );
    const room = await call(machineId, CONTROL_INPUTS_ROOM, [place]);
    if (needed > room.free) {
      return problem(400, {
        code: "work-item-inputs-no-room",
        detail: inputsLine(
          workWords.inputsNoRoom(
            humanSize(needed),
            humanSize(room.free),
            machineName(db, machineId)
          )
        ),
      });
    }
    const names = inputs.files.map(({ name }) => name);
    const clear = () =>
      call(machineId, CONTROL_INPUTS_CLEAR, [place, names]).catch(
        (error: unknown) =>
          console.warn(
            `[work-items] inputs that failed partway on ${machineName(db, machineId)} were not cleared: ${error instanceof Error ? error.message : String(error)}`
          )
      );
    try {
      const refused = await sendInputs(machineId, place, inputs, held, clear);
      if (refused) {
        return refused;
      }
    } catch (error) {
      await clear();
      throw thrownAgain(
        error,
        workWords.inputsCleared(
          inputsLine(error instanceof Error ? error.message : String(error))
        )
      );
    }
    return room.folder;
  };

  /**
   * The inputs folder of `session`, one `source` is or was, copied from
   * `source`'s machine to where `to` runs, under the same id there: where it
   * was and where it is now, or why it could not go; undefined when it holds
   * nothing.
   */
  const bringInputs = async (
    source: InstanceRow,
    session: string,
    to: Pick<InstanceRow, "cwd" | "machineId">
  ): Promise<
    { now: string; was: string } | { was: string; why: string } | undefined
  > => {
    const held = await call(source.machineId, CONTROL_INPUTS_LIST, [
      { session, cwd: source.cwd, ...workplaceWord(source) },
    ]);
    if ("refused" in held) {
      return {
        was: `the inputs folder of session ${shortId(session)}`,
        why: held.refused,
      };
    }
    const { files, folder: was = "its inputs folder" } = held;
    if (files.length === 0) {
      return;
    }
    const now = await handInto(
      to.machineId,
      { session, cwd: to.cwd },
      {
        admitted: files,
        bound: null,
        files,
        held: [],
        machineId: source.machineId,
        paths: files.map((file) => file.from),
        project: source.projectId ?? null,
      },
      source
    );
    return now instanceof ElysiaStatus
      ? { was, why: now.response.detail }
      : { was, now: now ?? was };
  };

  /**
   * The bytes of `inputs` written into `place` on `machineId`, batch by
   * batch as core `inputBatches` plans them, so no message nears the wire's
   * ceiling and no process holds the whole set: `held`, made for their
   * reader, read here; paths on the machine that holds them copied there
   * by that machine, none of their bytes crossing its link; paths from
   * another machine read there and written here, through the hub, each file
   * admitted again where it is read. THE ONE DECISION for paths. Answers
   * why a path may not go, in its machine's words, once what had landed is
   * taken out again (`clear`).
   */
  const sendInputs = async (
    machineId: string,
    place: InputsPlace,
    inputs: Inputs,
    held: HeldFile[],
    clear: () => Promise<unknown>
  ) => {
    await sendHeld(call, machineId, place, held);
    if (inputs.paths.length === 0) {
      return;
    }
    if (machineId === inputs.machineId) {
      const copied = await call(machineId, CONTROL_INPUTS_COPY, [
        inputs.paths,
        inputs.bound,
        place,
        inputs.project,
      ]);
      if (!("refused" in copied)) {
        return;
      }
      await clear();
      return problem(400, {
        code: "work-item-inputs-uncopied",
        detail: workWords.inputsCleared(inputsLine(copied.refused)),
      });
    }
    for (const batch of inputBatches(inputs.admitted)) {
      const read = await call(inputs.machineId, CONTROL_INPUTS_READ, [
        inputs.bound,
        inputs.project,
        batch.map(({ file, at, length }): InputWant => ({
          from: file.from,
          at,
          length,
          size: file.size,
        })),
      ]);
      if ("refused" in read) {
        await clear();
        return problem(400, {
          code: "work-item-inputs-unread",
          detail: workWords.inputsCleared(inputsLine(read.refused)),
        });
      }
      await call(machineId, CONTROL_INPUTS_WRITE, [
        place,
        batch.map(({ file, at, last }, index): InputPiece => ({
          name: file.name,
          mode: file.mode,
          at,
          last,
          content: read.contents[index] ?? "",
        })),
      ]);
    }
  };

  /**
   * Files and spawns an item. Stopped with the overlap's problem while a live
   * item owns files it owns too; the files it owns are held from that check
   * until its item is filed, so two starts never both pass it. Its inputs are
   * read first: one that may not go stops the start before anything is cut.
   */
  const start = async (asked: WorkItemRequest, given?: Parent) => {
    const cleared = admitted(asked, given);
    if (cleared instanceof ElysiaStatus) {
      return cleared;
    }
    const { parent, projectId } = cleared;
    // A session a stop walks starts nothing more: its tree is ending.
    if (db.treeStops.get(parent.id)) {
      return problem(409, {
        code: "work-item-tree-stopping",
        detail: workWords.stoppingRefused,
      });
    }
    const named =
      cleared.request.workspace ||
      cleared.request.from ||
      cleared.request.host ||
      cleared.request.reuse;
    const request = named
      ? cleared.request
      : await placedFor(cleared.request, parent, projectId);
    if (request instanceof ElysiaStatus) {
      return request;
    }
    const inputs = await readInputs(request.inputs, parent);
    if (inputs instanceof ElysiaStatus) {
      return inputs;
    }
    const release = claimOwns(request, parent, projectId);
    if (release instanceof ElysiaStatus) {
      return release;
    }
    try {
      return await startAdmitted(request, parent, projectId, inputs);
    } finally {
      release();
    }
  };

  /** The problem of a start on a machine the owner paused, `delegate` queues it ({@link PAUSED_TAIL}). */
  const notPaused = (machineId: string) => {
    const paused = machinePaused(machineId);
    return paused
      ? problem(409, {
          code: "work-item-machine-paused",
          detail: `${paused}${PAUSED_TAIL}`,
          waits: `${paused}, and nothing starts on it until then.`,
        })
      : undefined;
  };

  /** The problem of settings whose model the machine does not run ({@link WorkItemDeps.modelRefusal}). */
  const modelOffered = (machineId: string, settings: Settings) => {
    const unlisted = modelRefusal(machineId, settings.harness, settings.model);
    return unlisted
      ? problem(400, { code: "work-item-model-unavailable", detail: unlisted })
      : undefined;
  };

  /** `request`, a retry in a new workspace, its brief saying so and why ({@link reusable} `fresh`). */
  const freshRetry = (
    request: WorkItemRequest,
    fresh: string
  ): WorkItemRequest => {
    const { briefFromClone } = request;
    const told = (brief: string): string =>
      `${brief}\n\n${workWords.retryFresh.brief(fresh)}`;
    return {
      ...request,
      prompt: told(request.prompt),
      ...(briefFromClone
        ? {
            briefFromClone: async (clone) => {
              const brief = await briefFromClone(clone);
              return typeof brief === "string" ? told(brief) : brief;
            },
          }
        : {}),
    };
  };

  const startAdmitted = async (
    request: WorkItemRequest,
    parent: Parent,
    projectId: string | null,
    inputs: Inputs
  ) => {
    if (request.reuse) {
      const again = await reusable(request.reuse, request.reuseOn);
      if (again instanceof ElysiaStatus) {
        return again;
      }
      if (!("fresh" in again)) {
        const settings = settingsOf(request, parent);
        if (settings instanceof ElysiaStatus) {
          return settings;
        }
        // It goes on where its last attempt ran, whatever was picked now.
        const { placeWhy: _picked, ...kept } = request;
        return spawnBriefed(again, settings, parent, kept, inputs);
      }
      // It can never be used again, or is on a machine the attempt may not
      // run on: the retry runs in a new workspace, and the old one's sessions are
      // stopped all the same, the stop stored for a machine that is away.
      console.warn(
        `[work-items] a retry can't go on in workspace ${request.reuse}, so it starts in a new one: ${again.fresh}`
      );
      for (const row of sessionsUpIn(request.reuse)) {
        lifetime.fork(
          "earlier attempt session stop",
          Effect.tryPromise(() =>
            end(row.id).catch((error: unknown) =>
              console.warn(
                `[work-items] ${row.id}, an earlier attempt's session, is told to stop and has not confirmed it: ${error instanceof Error ? error.message : String(error)}`
              )
            )
          )
        );
      }
      const started = await startNew(
        freshRetry(request, again.fresh),
        parent,
        projectId,
        inputs
      );
      return started instanceof ElysiaStatus
        ? started
        : { ...started, fresh: again.fresh };
    }
    return await startNew(request, parent, projectId, inputs);
  };

  /** A start that goes on in no earlier attempt's workspace: on the machine itself, as a follow-up, or in a workspace of its own. */
  const startNew = async (
    request: WorkItemRequest,
    parent: Parent,
    projectId: string | null,
    inputs: Inputs
  ) => {
    if (request.host) {
      return await startHost(request, parent, projectId, inputs);
    }
    return request.workspace
      ? await startFollowUp(request.workspace, request, parent, inputs)
      : await startFresh(request, parent, projectId, inputs);
  };

  /**
   * Why a host-scope delegate may not run in `path` on `machineId`, in the
   * words {@link hostProblem} refuses with, or nothing: what stands in a
   * clone is its workspace's to write, and a host-scope session, which the
   * hub says is in none ({@link spawnPlace}), would run it on the machine
   * itself. Inside a workspace the
   * hub holds a clone of on that machine (active or held), or one whose
   * session made what is there by the machine's own records, in its scratch
   * folder too ({@link CONTROL_CLONE_HOLDING}).
   */
  const hostFolderProblem = async (
    machineId: string,
    path: MachinePath
  ): Promise<string | undefined> => {
    const inside = (root: string): boolean =>
      path === root || path.startsWith(`${root}/`);
    // A Linux view's path is the person's folder, no clone of its own
    // ({@link ownCopy}): a session there runs on the host as theirs do.
    const filed = [
      ...db.activeWorkspacesOn(machineId),
      ...db.heldWorkspaces().filter((one) => one.machineId === machineId),
    ].find((one) => ownCopy(one) && !isSessionFolder(one) && inside(one.path));
    const held =
      filed ?? (await call(machineId, CONTROL_CLONE_HOLDING, [path]));
    if (!held) {
      return;
    }
    const named = {
      machine: machineName(db, machineId),
      path,
      ws: shortId(held.id),
    };
    return workWords.hostRefused([
      inside(held.path)
        ? workWords.hostInClone({ ...named, clone: held.path })
        : workWords.hostInScratch(named),
    ]);
  };

  /**
   * A host-scope item ({@link WorkItemRequest.host}): its row of the host
   * kind filed for the folder it runs in (`cwd` on its machine, the agent
   * user's home by default), with nothing cut, then its session spawned
   * there with no boundary ({@link spawnOf}). Its machine and model are
   * checked as a new workspace's are, and its folder refused inside a clone
   * ({@link hostFolderProblem}); the folder is the machine's own, so no
   * project place, repository or clone is recorded for it. Its inputs go
   * into its scratch dir's `inputs/` (agent host-scratch.ts), as a
   * workspace's do.
   */
  const startHost = async (
    request: WorkItemRequest,
    parent: Parent,
    projectId: string | null,
    inputs: Inputs
  ) => {
    const readied = readiedOn(request, request, parent);
    if (readied instanceof ElysiaStatus) {
      return readied;
    }
    const { machineId, settings } = readied;
    const path = workspaces.cwdOn(machineId, request.cwd?.trim() || "~");
    if (path instanceof ElysiaStatus) {
      return path;
    }
    const cloned = await hostFolderProblem(machineId, path);
    if (cloned) {
      return problem(400, { code: "work-item-host-in-clone", detail: cloned });
    }
    // Placed before anything is filed, as a new clone's session is
    // ({@link startFresh}): a start no account takes leaves nothing behind.
    const instanceId = request.queuedAs?.instanceId ?? crypto.randomUUID();
    const placement = placeAhead(
      machineId,
      sessionOf(instanceId, request.title.trim(), parent, settings),
      { projectId, taskId: request.task?.id }
    );
    if (placement instanceof ElysiaStatus) {
      return placement;
    }
    const workspace = db.createWorkspace({
      id: crypto.randomUUID(),
      machineId,
      repoRoot: path,
      path,
      branch: "",
      base: "",
      state: "active",
      host: true,
      createdByInstanceId: parent.id,
    });
    console.log(
      `[workspaces] ${workspace.id} on ${machineName(db, machineId)}: a host-scope delegate's folder ${path}, no clone and no boundary`
    );
    return spawnIn(workspace, settings, parent, request, inputs, {
      instanceId,
      placement,
    });
  };

  /**
   * An item in a new workspace: cut from the request's repository (the
   * parent's directory by default) at its default branch's tip, or, with
   * `from`, on that workspace's machine from its repository and moved to
   * its head (workspaces.ts `cutFrom`); then its session spawned there.
   */
  const startFresh = async (
    asked: WorkItemRequest,
    parent: Parent,
    projectId: string | null,
    inputs: Inputs
  ) => {
    const source = asked.from ? workspaces.fromSource(asked.from) : undefined;
    if (source instanceof ElysiaStatus) {
      return source;
    }
    // A retry whose last clone is gone is placed here; any other start was.
    const request =
      source || !asked.reuse
        ? asked
        : await placedFor(asked, parent, projectId);
    if (request instanceof ElysiaStatus) {
      return request;
    }
    const readied = readiedOn(
      source
        ? { ...request, machineId: source.machineId, cwd: source.repoRoot }
        : request,
      request,
      parent
    );
    if (readied instanceof ElysiaStatus) {
      return readied;
    }
    const { machineId, settings } = readied;
    // Placed before the clone is cut: the boundary starts with the account
    // the session launches on, and the session opens on that same account.
    const instanceId = request.queuedAs?.instanceId ?? crypto.randomUUID();
    const placement = placeAhead(
      machineId,
      sessionOf(instanceId, request.title.trim(), parent, settings),
      { projectId, taskId: request.task?.id }
    );
    if (placement instanceof ElysiaStatus) {
      return placement;
    }
    const workspace = await cutFresh(request, parent, projectId, source, {
      machineId,
      placement,
      first: { instanceId, harness: settings.harness, resume: null },
    });
    if (workspace instanceof ElysiaStatus) {
      return workspace;
    }
    // In its scratch dir before its session starts ({@link spawnIn}).
    return spawnBriefed(workspace, settings, parent, request, inputs, {
      instanceId,
      placement,
    });
  };

  /**
   * The machine a new workspace is cut on and the settings its session runs
   * on, before anything reaches the machine: `placed` names the machine
   * (the request, or the workspace it is cut from), `request` the settings.
   * The problem when the machine is paused, which cuts no clone, or does not
   * run the model, which starts nothing.
   */
  const readiedOn = (
    placed: WorkItemRequest,
    request: WorkItemRequest,
    parent: Parent
  ) => {
    const machineId = targetMachine(placed, parent);
    if (machineId instanceof ElysiaStatus) {
      return machineId;
    }
    const paused = notPaused(machineId);
    if (paused) {
      return paused;
    }
    const settings = settingsOf(request, parent);
    if (settings instanceof ElysiaStatus) {
      return settings;
    }
    const unlisted = modelOffered(machineId, settings);
    if (unlisted) {
      return unlisted;
    }
    const readied: { machineId: string; settings: Settings } = {
      machineId,
      settings,
    };
    return readied;
  };

  /** A new workspace moved to `source`'s head, and to the commit the request names, with that work's story files; one cut from neither gets its project's newest. The problem that stopped it. */
  const movedTo = async (
    workspace: WorkspaceRow,
    projectId: string | null,
    source: WorkspaceRow | undefined,
    { detachAt }: Pick<WorkItemRequest, "detachAt">
  ) => {
    if (!(source || detachAt)) {
      await workspaces.giveMocks(workspace, projectId);
      return;
    }
    const uncut =
      source && (await workspaces.cutFrom(workspace, source, projectId));
    return (
      uncut ??
      (detachAt && (await workspaces.detachNew(workspace, detachAt, projectId)))
    );
  };

  /**
   * A new workspace for a fresh item, cut on `machineId` from the request's
   * folder (the parent's by default, or `source`'s repository), moved to
   * `source`'s head or the commit the request names, and recorded as its
   * project's repository; or the problem that stopped it.
   */
  const cutFresh = async (
    request: WorkItemRequest,
    parent: Parent,
    projectId: string | null,
    source: WorkspaceRow | undefined,
    {
      machineId,
      placement,
      first,
    }: {
      first: { harness: HarnessKind; instanceId: string; resume: null };
      machineId: string;
      placement: ItemPlacement;
    }
  ) => {
    const cwd = workspaces.cwdOn(
      machineId,
      source?.repoRoot ?? cutFrom(request, parent)
    );
    if (cwd instanceof ElysiaStatus) {
      return cwd;
    }
    const workspace = await workspaces
      .openWorkspace(parent.id, cwd, machineId, projectId, {
        account: placement.launchesOn,
        first,
      })
      .catch((error: Error) => {
        cutFailures.add(error);
        throw error;
      });
    if (workspace instanceof ElysiaStatus) {
      return workspace;
    }
    const unmoved = await movedTo(workspace, projectId, source, request);
    if (unmoved) {
      return unmoved;
    }
    if (projectId) {
      // The machine placed the project's rows in the clone as it cut it.
      const gone = projectStands(projectId);
      if (gone) {
        return gone;
      }
    }
    return workspace;
  };

  /**
   * {@link spawnIn}, the request's brief written from `workspace`'s clone
   * first when it asks for that ({@link WorkItemRequest.briefFromClone}):
   * the brief's problem stops the start.
   */
  const spawnBriefed = async (
    workspace: WorkspaceRow,
    settings: Settings,
    parent: Parent,
    request: WorkItemRequest,
    inputs: Inputs,
    ahead?: { instanceId: string; placement: ItemPlacement }
  ) => {
    if (!request.briefFromClone) {
      return spawnIn(workspace, settings, parent, request, inputs, ahead);
    }
    const prompt = await request.briefFromClone({
      id: workspace.id,
      machineId: workspace.machineId,
      path: workspace.path,
    });
    return prompt instanceof ElysiaStatus
      ? prompt
      : spawnIn(
          workspace,
          settings,
          parent,
          { ...request, prompt },
          inputs,
          ahead
        );
  };

  /**
   * The follow-up in the workspace `needle` names, going on there in one
   * step of its turn (workspaces.ts `goOnIn`): a retired one cut again at its own
   * path first (workspaces.ts `recut`), so no settle retires it before its item is
   * filed. Its boundary is up and, when it continues a session, its inputs
   * are written for that session before the claim, which files the item in
   * the same step as its one-writer check; the inputs land only in a
   * workspace the claim would take, and the claim is made again as the item
   * is filed. A workspace whose last session never started gets a new
   * session, its item filed in that step and its inputs written for it
   * once it stands, as every new delegate's are.
   */
  const startFollowUp = async (
    needle: string,
    request: WorkItemRequest,
    parent: Parent,
    inputs: Inputs
  ) => {
    const named = workspaces.namedWorkspace(needle);
    if (named instanceof ElysiaStatus) {
      return named;
    }
    const paused = notPaused(named.machineId);
    if (paused) {
      return paused;
    }
    return await workspaces.goOnIn(named.id, () =>
      followedUp(needle, request, parent, inputs)
    );
  };

  /**
   * The follow-up in its workspace's turn: its boundary up, its claim made,
   * its inputs written for the session it continues, then its item filed
   * ({@link followUp}) or a new session spawned there.
   */
  const followedUp = async (
    needle: string,
    request: WorkItemRequest,
    parent: Parent,
    inputs: Inputs
  ) => {
    await workspaces.boundaryUp(needle);
    const claimed = workspaces.claim(needle);
    if (claimed instanceof ElysiaStatus) {
      return claimed;
    }
    const { workspace, previous } = claimed;
    const [resumed] = previous
      ? db.getInstancesByIds([previous.instanceId])
      : [];
    if (resumed?.sessionId && inputs.files.length > 0) {
      const unhanded = await handIn(workspace, inputs, resumed);
      if (unhanded) {
        return unhanded;
      }
    }
    const followed = followUp(needle, request, parent, inputs);
    if (followed instanceof ElysiaStatus) {
      return followed;
    }
    if ("item" in followed) {
      return followed;
    }
    const settings = settingsOf(request, parent);
    if (settings instanceof ElysiaStatus) {
      return settings;
    }
    return spawnIn(followed, settings, parent, request, inputs);
  };

  /**
   * Where an item lands and what it hands in, and the project it works for
   * (its task's, else its parent's), as its row keeps them.
   */
  /**
   * Whose work a new item is ({@link WorkItemRequest.origin}): the request's,
   * else its parent's. A routine's run is an event's; a work item's
   * session's, its own item's; anyone else's, the project's conversation's
   * among them, yours.
   */
  const originOf = (request: WorkItemRequest, parent: Parent): WorkOrigin => {
    if (request.origin) {
      return request.origin;
    }
    if (isRoutineParent(parent.id)) {
      return "event";
    }
    const [row] = db.getInstancesByIds([parent.id]);
    return (row?.workItemId && db.workItem(row.workItemId)?.origin) || "you";
  };

  /**
   * Whether a new item is background work (its `background`): a routine's
   * run, or what a session starts in a turn an event woke while its own
   * work is not an event's (Caw's routine turn). Work under a background
   * item is that item's own tree, not background of its own.
   */
  const backgroundOf = (origin: WorkOrigin, parent: Parent): boolean => {
    if (isRoutineParent(parent.id)) {
      return true;
    }
    if (origin !== "event") {
      return false;
    }
    const [row] = db.getInstancesByIds([parent.id]);
    const own = row?.workItemId ? db.workItem(row.workItemId) : undefined;
    return own?.origin !== "event";
  };

  const placing = (request: WorkItemRequest, parent: Parent) => {
    const projectId = request.task?.projectId ?? parent.projectId;
    const project = projectId ? db.project(projectId) : undefined;
    const origin = originOf(request, parent);
    return {
      origin,
      background: backgroundOf(origin, parent),
      ...(request.task ? { taskId: request.task.id } : {}),
      ...(projectId ? { projectId } : {}),
      ...pickedColumns(request.placeWhy),
      // Host scope lands nothing ({@link startHost}).
      lands: request.host ? "none" : (request.lands ?? "main"),
      outputs: request.outputs?.length ? request.outputs : null,
      group: request.group?.trim() || null,
      owns: request.owns?.length ? request.owns : null,
      waitedOn: request.waitedOn?.length ? request.waitedOn : null,
      ...budgetColumns(
        budgetFrom(request.budget, project ? budgetOf(project) : null)
      ),
    };
  };

  /** What the caller's start text adds for inputs copied in: their names, a folder's once. */
  const inputsSaid = (inputs: Inputs): string =>
    inputs.files.length > 0
      ? ` Copied ${counted(inputs.files.length, "input")} into its $TMPDIR/inputs/: ${inputsOnce(
          inputs.files
        )
          .map(({ files, name }) => workWords.inputNamed({ files, name }))
          .join(", ")}.`
      : "";

  /** What the caller's start text adds for a group, owned files and a budget. */
  const extrasLine = (item: WorkItemRow): string => {
    const owns = db.workItemGlobs(item.id);
    return [
      item.group
        ? ` It is in group “${item.group}”: its report waits until every item of the group has ended (a failure reports at once).`
        : "",
      owns.length > 0 ? ` It owns ${owns.join(", ")}.` : "",
      budgetOf(item)
        ? ` Its budget: ${[
            item.budgetUsd === null ? "" : `$${item.budgetUsd}`,
            item.budgetTurns === null ? "" : counted(item.budgetTurns, "turn"),
            item.budgetMinutes === null
              ? ""
              : counted(item.budgetMinutes, "minute"),
          ]
            .filter(Boolean)
            .join(", ")}.`
        : "",
    ].join("");
  };

  /**
   * The session of a filed item spawned, its row standing from now as its
   * item does: a live item whose session has no row is one whose session is
   * gone ({@link followSessions}). The item fails in the words it got when
   * its session does not start, and those words are the problem; a
   * machine's cause thrown is answered as it is, anything else thrown is the
   * hub's own failure.
   */
  const spawnItemSession = (
    item: WorkItemRow,
    workspace: WorkspaceRow,
    settings: Settings,
    parent: Parent,
    ahead: { placement: ItemPlacement } | undefined
  ) => {
    /** Its session did not start: the item fails in the words it was told. */
    const notStarted = (message: string): void => {
      update(item.id, {
        state: "failed",
        error: `Its session did not start: ${message}`,
        endedAt: new Date(),
      });
    };
    try {
      const spawned = spawn(
        workspace.machineId,
        spawnOf(item.instanceId, item.title, parent, workspace, settings),
        item.id,
        // Autonomous by definition: it must never sit waiting on a tool
        // permission prompt nobody is watching for. Questions still ask.
        // Its parent caused it: Full Send only when the parent is in it now,
        // read off its row as it stands after the workspace was cut.
        settings.mode ??
          unwatchedMode(db.getInstancesByIds([parent.id])[0]?.permissionMode),
        ahead && {
          ...(ahead.placement.accountId
            ? { accountId: ahead.placement.accountId }
            : {}),
          model: ahead.placement.model,
          hubModel: ahead.placement.hubModel,
        }
      );
      if (spawned instanceof ElysiaStatus) {
        notStarted(spawned.response.detail);
        return spawned;
      }
    } catch (error) {
      // An Error with no message still names its kind: String() gives "TypeError".
      const message =
        (error instanceof Error && error.message) || String(error);
      notStarted(message);
      // A machine's cause is answered as it is; anything else thrown is the
      // hub's own failure, Elysia's 500.
      if (error instanceof MachineProblem) {
        return error.value();
      }
      throw error;
    }
  };

  /** `item`'s inputs did not go, for `why`: it fails in their words, its parent is told, and its session ends. */
  const inputsNotIn = (item: WorkItemRow, why: string): Promise<void> => {
    const reason = `Its inputs did not reach its $TMPDIR/inputs/, so its brief was not sent: ${why}`;
    const ended = finish(item, { state: "failed", error: reason });
    const [row] = db.getInstancesByIds([item.instanceId]);
    if (row) {
      report(
        row,
        `${reason}${landingCutLine(ended)}${reportLine(ended)}`,
        true
      );
    }
    return end(item.instanceId);
  };

  /**
   * `inputs` put into `item`'s workspace for its new session, then `brief`
   * sent; inputs that cannot go fail the item in their words
   * ({@link inputsNotIn}). They go as soon as the machine can take them:
   * at once while its agent is connected and speaks this hub's contract,
   * whatever holds the start (start-holds.ts `startHold`: a pause, an
   * install, its turn among the hub's paced launches), the brief then
   * owed behind the start as any send is. A start kept on its row on a
   * machine that cannot take them now (not connected, or an older build:
   * {@link WorkItemDeps.olderBuild}) keeps them until its launch has gone
   * ({@link startSent}); the item waits, it does not fail on the hold.
   */
  const handInWhenStarted = (
    item: WorkItemRow,
    workspace: WorkspaceRow,
    inputs: Inputs,
    brief: () => void
  ): void => {
    const { instanceId } = item;
    const handAndBrief = (): void => {
      const [receiver] = db.getInstancesByIds([instanceId]);
      lifetime.fork(
        "inputs handed in",
        Effect.tryPromise(() =>
          (receiver
            ? handIn(workspace, inputs, receiver)
            : Promise.reject(new Error(`its session ${instanceId} has no row`))
          )
            .then((unhanded) => {
              if (unhanded) {
                return unhanded.response.detail;
              }
              brief();
            })
            // A brief that could not be recorded ends the item too: live and
            // never briefed, it would hold back what is written on its task.
            .catch(
              (error: unknown) =>
                (error instanceof Error && error.message) || String(error)
            )
            .then((why) =>
              why === undefined ? undefined : inputsNotIn(item, why)
            )
            .catch((stopped: unknown) =>
              console.warn(
                `[work-items] ${item.id}: its session, whose inputs did not go in, is told to stop and has not confirmed it: ${stopped instanceof Error ? stopped.message : String(stopped)}`
              )
            )
        )
      );
    };
    const { machineId } = workspace;
    if (
      db.startStands(instanceId) &&
      (!online(machineId) || olderBuild(machineId) !== undefined)
    ) {
      handInsHeld.set(instanceId, { itemId: item.id, go: handAndBrief });
    } else {
      handAndBrief();
    }
  };

  /**
   * Whether an item was stopped, or ended, while its inputs went in: its
   * brief is that work's opening, and sent now it would start the session
   * again on it.
   */
  const briefOverdue = (itemId: string): boolean => {
    const now = db.workItem(itemId);
    if (now && LIVE.has(now.state) && !now.stoppingAt) {
      return false;
    }
    console.info(
      `[work-items] ${itemId}: its brief is not sent, as its work ${now?.stoppingAt ? "is being stopped" : `is ${now?.state ?? "gone"}`}`
    );
    return true;
  };

  /**
   * {@link spawnNow} in one transaction: a hub that ends in the middle of it
   * leaves the item with its session's start and its brief on record, each to
   * go from there, or none of them. What it throws undoes it only where the
   * caller lets go of something with it ({@link WorkItemRequest.briefed}).
   */
  const spawnIn = (...spawned: Parameters<typeof spawnNow>) => {
    const [, , , { briefed }] = spawned;
    const ran = db.atomically(() => {
      try {
        return { started: spawnNow(...spawned) };
      } catch (error) {
        if (briefed) {
          throw error;
        }
        return { error };
      }
    });
    if ("error" in ran) {
      throw ran.error;
    }
    return ran.started;
  };

  /**
   * A new session in `workspace`, running a new item from the request's
   * brief; `inputs` are put in for it once it stands, after the item is
   * answered and before its brief ({@link handIn}). `ahead`: its id and
   * account, placed before a new workspace was cut ({@link ItemPlacement});
   * absent, it is placed as it spawns.
   */
  const spawnNow = (
    workspace: WorkspaceRow,
    settings: Settings,
    parent: Parent,
    request: WorkItemRequest,
    inputs: Inputs,
    ahead?: { instanceId: string; placement: ItemPlacement }
  ) => {
    const unready =
      notPaused(workspace.machineId) ??
      modelOffered(workspace.machineId, settings);
    if (unready) {
      return unready;
    }
    const { harness, mayStart } = settings;
    // A queued delegate's session and item take the ids its chip stood under.
    const instanceId =
      ahead?.instanceId ?? request.queuedAs?.instanceId ?? crypto.randomUUID();
    // Not a row yet: it is launched in the workspace's root.
    const label = `${leafOf(workspace.path)}#${shortId(instanceId)}`;
    const item = fileItem(workspace.machineId, {
      id: request.queuedAs?.id ?? crypto.randomUUID(),
      workspaceId: workspace.id,
      parentInstanceId: parent.id,
      instanceId,
      brief: request.prompt,
      title: request.title.trim(),
      type: settings.type?.name,
      ...placing(request, parent),
      harness,
      model: settings.model,
      effort: settings.effort ?? settings.type?.effort,
      state: "starting",
      briefOwed: inputs.files.length > 0,
    });
    published(item);

    // A fork opens with what it is.
    const fork = settings.forkOf ? forkLine(workspace) : "";
    const notStarted = spawnItemSession(
      item,
      workspace,
      settings,
      parent,
      ahead
    );
    if (notStarted) {
      return notStarted;
    }
    /**
     * Its first message, which names its inputs: sent once they are in. A
     * hub-started item's opens with why it was started, CawCo's notice
     * ({@link WorkItemRequest.notice}), and what its place says follows it.
     */
    const brief = (): void => {
      const { notice } = request;
      const opening = notice
        ? fork
        : `${handoffMarker(sessionLabel(parent).name, parent.id)}${fork}`;
      const asked = withInputsLine(`${opening}${request.prompt}`, inputs.files);
      // Its browser's loopback is its own: it is told where the dashboard is.
      const dashboard = browserDashboard(
        workspace.machineId,
        item.projectId ?? null
      );
      const content = dashboard ? withDashboardLine(asked, dashboard) : asked;
      const placed = isHostFolder(workspace)
        ? withHostLine(
            content,
            workspace.path,
            machineName(db, workspace.machineId),
            item.projectId ? outputsFolder(item) : undefined,
            isHubParent(item.parentInstanceId)
          )
        : withWorkspaceLine(
            content,
            {
              ...workspace,
              ...workspaces.askedIn(workspace, cutFrom(request, parent)),
            },
            workspace.base,
            landingOf(item, db.workItemOutputs(item.id))
          );
      const message = messageOf(
        instanceId,
        workspace.machineId,
        parent,
        notice ? `${notice}\n\n${placed}` : placed,
        request
      );
      const { briefed } = request;
      db.atomically(() => {
        const sent = send(message);
        if (briefed) {
          // Not taken: nothing is let go for it, and nothing it was filed with stays.
          if (sent.state === "failed") {
            throw new Error(sent.reason ?? `could not reach ${instanceId}`);
          }
          briefed(instanceId);
        }
        if (item.briefOwed) {
          db.updateWorkItem(item.id, { briefOwed: false });
        }
      });
    };
    if (inputs.files.length > 0) {
      // The caller is answered now, with its workspace, item and session:
      // putting the inputs in waits on nothing the answer says, and behind a
      // conductor's burst it held the answer past the caller's own deadline
      // (2026-10-20, link-under-load: "the hub did not answer within 30000
      // ms" for 10 of 16 lanes, each clone cut and its inputs still on their
      // way). The session is spawned with its item; its brief, which names
      // the inputs, goes once they are in. Spawning only then left a live
      // item with no session row while they went, which reads as a session
      // gone: the item failed, its workspace retired under the inputs still
      // being written ("ENOENT … rename …/inputs/…", 2026-10-20). Inputs that
      // cannot go fail the item in their words, its report says so, and its
      // session ends.
      handInWhenStarted(item, workspace, inputs, () => {
        if (!briefOverdue(item.id)) {
          brief();
          briefGone?.(item);
        }
      });
    } else {
      brief();
    }

    // Its machine takes no start now: the caller is told it is held, and why.
    const held = startHeld(instanceId);
    return {
      item,
      workspace,
      text:
        (held
          ? workWords.heldStart(
              sessionLink(instanceId, request.title),
              label,
              held
            )
          : `Started ${sessionLink(instanceId, request.title)}, ${label}: `) +
        workWords.ranAs(
          settings.type?.name,
          settings.model ?? settings.type?.model,
          settings.effort ?? settings.type?.effort
        ) +
        (settings.forkOf
          ? `a fork of this conversation on ${harness}${settings.model ? ` (${settings.model})` : ""}, starting with every turn of yours so far, `
          : `a fresh ${harness} session, `) +
        (isHostFolder(workspace)
          ? `work item ${shortId(item.id)} with host scope on ${machineName(db, workspace.machineId)} (${placeOf(workspace)}; nothing lands).`
          : `work item ${shortId(item.id)} in workspace ${shortId(workspace.id)} (${placeOf(workspace)}).`) +
        ` ${REPORT_ARRIVES} Guide it, or continue it after it ` +
        `reports, with handoff("${label}", ...): the message lands in the same session and its cached transcript.` +
        ` ${workWords.startsDelegates(mayStart)}` +
        extrasLine(item) +
        inputsSaid(inputs),
    };
  };

  /** What a spawn or an inputs ask of a session with no work item says of where it works: nothing while the hub has no word of it. */
  const workplaceWord = ({
    id,
  }: Pick<InstanceRow, "id">): { workplace?: SessionWorkplace } => {
    const workplace = db.workplaceOf(id);
    return workplace ? { workplace } : {};
  };

  /**
   * Where every spawn of a session runs, a launch's and a takeover's alike:
   * a work item's workspace whose boundary bounds it ({@link workspaceOf});
   * none for a host-scope item's, whose scratch dir is its `TMPDIR` (core
   * `SpawnPayload.hostScratch`); for any other session what its machine
   * read as it first started ({@link keepWorkplace}). Nothing while the hub
   * has no word: a session not read yet, or one whose item's workspace it
   * has no row of, is never said to be in none.
   */
  const spawnPlace = (
    row: InstanceRow
  ): Pick<SpawnPayload, "hostScratch" | "workplace" | "workspace"> => {
    if (!row.workItemId) {
      return workplaceWord(row);
    }
    const item = itemOf(row);
    const [workspace] = item ? db.workspacesNamed(item.workspaceId) : [];
    if (!workspace) {
      return {};
    }
    return isHostFolder(workspace)
      ? { hostScratch: workspace.id, workplace: { workspace: null } }
      : { workspace: refOf(workspace) };
  };

  /**
   * The workspace a session works in, by the word its every spawn carries
   * ({@link spawnPlace}), so the hub and its machine never answer apart: its
   * work item's, or, with no work item, the one whose clone it was started
   * in. Undefined for a session in none, and while the hub has no word of it.
   */
  const worksIn = (row: InstanceRow): WorkspaceRef | undefined => {
    const { workplace, workspace } = spawnPlace(row);
    return workspace ?? workplace?.workspace ?? undefined;
  };

  /** The workspaces standing on `machineId` whose own clone holds `path`. */
  const clonesHolding = (
    machineId: string,
    path: MachinePath
  ): WorkspaceRow[] =>
    [
      ...db.activeWorkspacesOn(machineId),
      ...db.heldWorkspaces().filter((one) => one.machineId === machineId),
    ].filter(
      (one) =>
        !(isHostFolder(one) || isSessionFolder(one)) &&
        ownCopy(one) &&
        (path === one.path || path.startsWith(`${one.path}/`))
    );

  /** {@link clonesHolding}, with the archived ones, whose clone may be gone. */
  const clonesEverHolding = (
    machineId: string,
    path: MachinePath
  ): WorkspaceRow[] => {
    const above = path
      .split("/")
      .map((_, at, parts) => parts.slice(0, at + 1).join("/"))
      .filter(isMachinePath);
    return [
      ...clonesHolding(machineId, path),
      ...db.archivedWorkspacesAt(machineId, above).filter(ownCopy),
    ];
  };

  /**
   * A machine read where session `row` works, which the hub had no word of
   * (core `SessionWorkplace`): kept for the session's life, but where the
   * hub's own records say the folder may not be the one it was started in,
   * as for a session from before this was kept. Those are read in none
   * where a clone of a workspace stands or stood (it may be that one's,
   * its clone put away), and read in a clone that came to stand there after
   * the session began, or may have. Its machine goes on reading the folder
   * at each of their starts.
   */
  const keepWorkplace = (
    row: NonNullable<ReturnType<DbShape["ownedInstance"]>>,
    workplace: SessionWorkplace
  ): void => {
    if (row.workItemId) {
      return;
    }
    const { workspace } = workplace;
    const doubted = workspace
      ? db
          .workspacesNamed(workspace.id)
          .some((one) => one.cutAt === null || one.cutAt > row.createdAt)
      : clonesEverHolding(row.machineId, row.cwd).length > 0;
    if (doubted) {
      console.info(
        `[hub] ${row.id}: its machine reads it in ${workspace ? `workspace ${shortId(workspace.id)}, whose clone may have come there after it began` : "no workspace, where one's clone has stood"}, so that is not kept`
      );
      return;
    }
    db.recordWorkplace(row.id, workplace);
  };

  /** The item a session runs, when it runs one. */
  const itemOf = (
    row: Pick<InstanceRow, "workItemId">
  ): WorkItemRow | undefined =>
    row.workItemId ? db.workItem(row.workItemId) : undefined;

  /**
   * The work session `instanceId` delegated that has not ended: its live
   * items and its delegates still queued. A completing item lands once
   * this is empty ({@link completeIfDrained}).
   */
  const ownedLive = (instanceId: string): { id: string; title: string }[] => [
    ...db
      .liveWorkItemsOf(instanceId)
      .map((one) => ({ id: one.id, title: one.title })),
    ...db
      .queuedWorkItems()
      .filter((one) => one.parentInstanceId === instanceId)
      .map((one) => ({ id: one.id, title: one.title })),
  ];

  /** A completing item's group, as a line names it: `“Theme” (1a2b3c4d), …`. */
  const groupWords = (group: readonly { id: string; title: string }[]) =>
    group.map((one) => `“${one.title}” (${shortId(one.id)})`).join(", ");

  /** A completing item's status, as its chip says it. */
  const completingWords = (group: readonly { id: string; title: string }[]) =>
    delegateWaitWords.delegates(group.length, groupWords(group));

  /** What `finish_item` answers an item whose own delegates are still live. */
  const completingText = (group: readonly { id: string; title: string }[]) =>
    `Stored, not landed yet: your work lands once ${group.length === 1 ? "the item" : `the ${group.length} items`} you delegated ${group.length === 1 ? "has" : "have"} ended: ${groupWords(group)}. Their reports still come to you, and a finish_item meanwhile replaces this one. End your turn.`;

  /**
   * A completing item whose own delegates have all ended lands now, on its
   * stored submission ({@link landStored}); while any is live it waits,
   * its chip naming them. Asked as each item ends ({@link afterEnd}), and
   * at its machine's register after a hub restart ({@link resumeLandings}).
   */
  const completeIfDrained = (owner: WorkItemRow): void => {
    const now = db.workItem(owner.id) ?? owner;
    if (!(
      LIVE.has(now.state) &&
      now.landingPhase === "completing" &&
      now.submission
    )) {
      return;
    }
    const group = ownedLive(now.instanceId);
    if (group.length > 0) {
      landingRun.landingWait(now.id, completingWords(group));
      return;
    }
    console.log(
      `[work-items] ${now.id}: every item it delegated has ended; it lands now`
    );
    landingRun.landingWait(now.id, null);
    update(now.id, { landingPhase: null });
    landStored(now);
  };

  /**
   * A `finish_item` that lands, stored first: it runs now, or, while work
   * the item delegated is still live, it completes once all of that has
   * ended ({@link completeIfDrained}). Answers what the tool returns.
   */
  const landOrComplete = async (
    item: WorkItemRow,
    request: WorkItemSubmission
  ) => {
    // What it stated of its task's acceptance outlives the landing's run.
    update(item.id, { acceptance: request.acceptance ?? null });
    const group = ownedLive(item.instanceId);
    if (group.length > 0) {
      update(item.id, {
        submission: request,
        landingSince: new Date(),
        landingPhase: "completing",
      });
      landingRun.landingWait(item.id, completingWords(group));
      console.log(
        `[work-items] ${item.id}: finish_item stored; it lands once ${group.length} item(s) it delegated have ended`
      );
      return completingText(group);
    }
    update(item.id, { submission: request, landingSince: new Date() });
    const settled = await landItem(item);
    return settled.text;
  };

  /** `item`'s stored landing run to what it comes to, kept where the item did not end with it ({@link keepCameTo}). */
  const landItem = async (item: WorkItemRow) => {
    const settled = await keepingThrown(item.id, () =>
      landingRun.settleLanding(item.id)
    );
    if (!settled.done) {
      keepCameTo(item.id, settled.text, settled.about);
    }
    return settled;
  };

  /**
   * A stored submission's landing, run to its end with no session's call
   * waiting on it (a hub restart's resume, a completing item's group's
   * end): a landing needs no word to the session, as its parent has the
   * report; a failure, or a landing that cannot run, is sent to the
   * session as the tool would have answered.
   */
  const landStored = (item: WorkItemRow): void => {
    const [row] = db.getInstancesByIds([item.instanceId]);
    /** The landing could not run: logged, and the session told to call finish_item again. */
    const notRun = (reason: string): void => {
      console.error(`[work-items] ${item.id}: ${reason}`);
      if (row) {
        tell(
          row,
          `The landing of your work item could not run: ${reason}. Call finish_item again.`
        );
      }
    };
    lifetime.fork(
      "landing settle",
      Effect.tryPromise(() =>
        landItem(item)
          .then((settled) => {
            // One that stands goes on by itself: nothing is asked of it.
            if (!(settled.done || settled.stands) && row) {
              tell(row, settled.text);
            }
          })
          .catch((error: unknown) =>
            notRun(error instanceof Error ? error.message : String(error))
          )
      )
    );
  };

  /** What the end of `item` says of a landing of its workspace in the person's folder that began and has not finished (schema.ts `workspaces.landingOpen`); nothing where there is none. */
  const landingCutLine = (item: WorkItemRow): string => {
    const [workspace] = db.workspacesNamed(item.workspaceId);
    return workspace?.landingOpen
      ? ` ${workWords.landingCutEnd(shortId(workspace.id), workspace.repoRoot)}`
      : "";
  };

  /** `change`, an end of `item`: why it ended short of done, a stop's too, with {@link landingCutLine}. */
  const withLandingCut = (
    item: WorkItemRow,
    change: Parameters<DbShape["updateWorkItem"]>[1]
  ): Parameters<DbShape["updateWorkItem"]>[1] => {
    const cut = change.state === "done" ? "" : landingCutLine(item);
    return cut
      ? { ...change, error: `${change.error ?? ""}${cut}`.trim() }
      : change;
  };

  /**
   * Moves a live item to a finished state; finished work stays as it ended.
   * Its workspace is settled next (workspaces.ts `settleSoon`): retired or held once
   * nothing holds it, which its session, still in the turn that ended it,
   * does until it sleeps.
   *
   * An item whose work landed (project-work.ts `landedWork`) and that runs
   * again (a word from the reader, its parent or its project's conversation,
   * {@link reopen}; a continuation of its session, `continuedIn`; work found
   * since its landing, {@link finishable}) stays done however its follow-up
   * ends without landing: blocked, a failed or third quiet turn, its session
   * failing or gone, its budget, a stop. The reason is its `error`, and its
   * task goes to review with it (dispatch.ts `settle`). On nightly 3944 Caw's send-back
   * of a landed design build ended blocked and failed the attempt that had
   * landed it, its task back in its first stage.
   */
  const finish = (
    item: WorkItemRow,
    asked: Parameters<DbShape["updateWorkItem"]>[1],
    { stopped = false }: { stopped?: boolean } = {}
  ): WorkItemRow => {
    if (!LIVE.has(item.state)) {
      return item;
    }
    // A held stop ({@link report}): only the stop itself ends it, once its
    // session's end is confirmed.
    const current = db.workItem(item.id) ?? item;
    if (current.stoppingAt && !stopped) {
      return current;
    }
    const change = withLandingCut(item, asked);
    // Its landing, if one runs, ends with it: every command of it stops.
    landingRun.stopLanding(item.id);
    workedThisTurn.delete(item.id);
    toldWhileWaiting.delete(item.id);
    const kept =
      landedWork(db.workItem(item.id) ?? item) &&
      (change.state === "failed" || change.state === "cancelled")
        ? {
            state: "done" as const,
            error: change.error ?? FOLLOW_UP_STOPPED,
          }
        : {};
    // Ended past every finish_item: what those handed in is its result.
    const { handedIn } = db.workItemTexts(item.id);
    const unheard =
      handedIn && change.result === undefined
        ? { result: `${change.error ?? ""}${earlierBlock(handedIn)}`.trim() }
        : {};
    const ended =
      update(item.id, {
        ...change,
        ...unheard,
        ...kept,
        endedAt: new Date(),
      }) ?? item;
    workspaces.settleSoon(item.workspaceId);
    return ended;
  };

  /**
   * Whether the session still has something coming as its turn ends at
   * `endedAt`: a send that opens a turn it has not read, one it read since,
   * or work others do for it ({@link othersAtWork}).
   */
  const busyAfter = (row: InstanceRow, endedAt: Date): boolean =>
    db
      .sendsIn(row.id, ["pending", "read"])
      .some(
        (handed) =>
          opensTurn(handed.body) &&
          (handed.state === "pending" || handed.acceptedAt > endedAt)
      ) || othersAtWork(row.id);

  /**
   * Whether an item that just ended keeps its report for its group's one
   * report ({@link settleGroup}): a done item of a group not yet reported.
   * A failure reports at once. The one rule for every way an item ends done.
   */
  const heldForGroup = (ended: WorkItemRow): boolean =>
    ended.state === "done" && ended.group !== null && !ended.groupReportedAt;

  /**
   * A live item's turn that failed with `error`: the item fails with it,
   * unless its session is busy again, and its parent hears it either way.
   */
  const failedTurn = (
    item: WorkItemRow,
    error: string,
    busy: boolean
  ): { body: string; failed: boolean } => {
    quiet.delete(item.id);
    if (busy) {
      return { body: `${error}${reportLine(item)}`, failed: true };
    }
    const ended = finish(item, { state: "failed", error });
    console.log(`[work-items] ${item.id}: its turn failed: ${error}`);
    return {
      body: `${error}${landingCutLine(ended)}${reportLine(ended)}`,
      failed: ended.state === "failed",
    };
  };

  /**
   * A live item's turn that ended with nothing coming for its session: the
   * "still open" message. A turn that called a tool of its own starts the
   * count over; one that did nothing adds to it, and the {@link QUIET_TURNS}th
   * in a row fails the item, its parent told.
   */
  const quietTurn = (
    row: InstanceRow,
    item: WorkItemRow,
    worked: boolean
  ): { body: string; failed: boolean } | undefined => {
    toldWhileWaiting.delete(item.id);
    const turns = worked ? 0 : (quiet.get(item.id) ?? 0) + 1;
    if (turns >= QUIET_TURNS) {
      quiet.delete(item.id);
      const { cameTo, handedIn } = db.workItemTexts(item.id);
      const error = workWords.quiet(cameTo, handedIn !== null);
      const ended = finish(item, { state: "failed", error });
      console.log(`[work-items] ${item.id}: ${error}`);
      return {
        body: `${error}${landingCutLine(ended)}${reportLine(ended)}`,
        failed: ended.state === "failed",
      };
    }
    quiet.set(item.id, turns);
    tell(
      row,
      `Your work item is still open. ${FINISH_LINE} ${stepWaitWords.instead}`
    );
    return undefined;
  };

  /**
   * A live item's turn that ended with its session's own background work
   * running: that work's end wakes it, so the turn counts for nothing. It is
   * told it is still open once a stretch: a delegate that left a server running
   * and forgot finish_item is woken by nothing, and its session never sleeps.
   */
  const waitsInBackground = (row: InstanceRow, item: WorkItemRow): void => {
    quiet.delete(item.id);
    if (toldWhileWaiting.has(item.id)) {
      return;
    }
    toldWhileWaiting.add(item.id);
    tell(
      row,
      `Your work item is still open, with background work of yours running. If you wait on it, end your turn: its end wakes you. If not, ${FINISH_LINE}`
    );
  };

  /**
   * A live item's turn, nothing holding it, ended at `endedAt`: failed, with
   * something coming for its session, resting on an answer ({@link
   * onAnswer}), waiting on its own background work, or none of these.
   * Answers what its parent is sent, or nothing.
   */
  const openItemTurnEnded = (
    row: InstanceRow,
    item: WorkItemRow,
    turn: { error?: string; wakes?: TurnWakes },
    endedAt: Date,
    worked: boolean
  ): { body: string; failed: boolean } | undefined => {
    const busy = busyAfter(row, endedAt);
    const waits = waitsOnItself(turn.wakes);
    if (turn.error !== undefined) {
      return failedTurn(item, turn.error, busy || waits);
    }
    if (busy || onAnswer(row.id)) {
      quiet.delete(item.id);
      return undefined;
    }
    if (waits) {
      waitsInBackground(row, item);
      return undefined;
    }
    return quietTurn(row, item, worked);
  };

  /** A word from the hub about an item, to the item's session: how its send went. */
  const tell = (row: InstanceRow, content: string, personSaid?: string[]) =>
    send(
      sessionWord(
        row,
        content,
        WAKE_ORIGIN,
        personSaid ? { personSaid } : undefined
      )
    );

  const uiMocks = createUiMocks({ call, command, db, online });
  const workspaces = createWorkspaces({
    ...forWorkspaces,
    call,
    command,
    db,
    end,
    report,
    landingRuns: (itemId) => landingRun.landingRuns(itemId),
    leadFor,
    lifetime,
    mayReopen,
    notPaused,
    online,
    standIn,
    uiMocks,
  });
  const landingRun = createLandingRun({
    ...forLandings,
    call,
    command,
    db,
    report,
    closeTurn,
    published,
    update,
    finish,
    heldForGroup,
    lifetime,
    uiMocks,
    workspaces,
  });

  /**
   * A finished item running again in the same session: its held workspace's
   * hold ended, its result and end cleared, what it said of that end with
   * them unless its work landed, which stands as said. It ends again the
   * usual way, with a new report to its parent.
   */
  const rerun = (item: WorkItemRow): WorkItemRow => {
    const [workspace] = db.workspacesNamed(item.workspaceId);
    if (workspace) {
      workspaces.continued(workspace);
    }
    return (
      update(item.id, {
        state: "running",
        ...(landedWork(item)
          ? {}
          : { headline: null, summary: null, digest: null }),
        result: null,
        error: null,
        endedBlocked: false,
        stoppedBy: null,
        endedAt: null,
        heldAt: null,
        ...PROVIDER_ANSWERED,
      }) ?? item
    );
  };

  /**
   * Whether a done item's workspace holds work since it landed: commits no
   * branch of `origin` has, or changes not committed (its outputs passed
   * over). Its session made them after the item ended, in the turn that
   * landed it, and a `finish_item` lands them. A call repeated after its
   * landing settled (a hub restarted under it) finds none: everything it
   * landed is on `origin`.
   * A held workspace holds such work by its record. Git inside its boundary,
   * never waiting; a read git cannot answer throws its words.
   */
  const followsUp = async (item: WorkItemRow): Promise<boolean> => {
    const [workspace] = db.workspacesNamed(item.workspaceId);
    if (
      !workspace ||
      workspace.state === "archived" ||
      isHostFolder(workspace)
    ) {
      return false;
    }
    if (workspaces.isHeld(workspace)) {
      return true;
    }
    // A folder's work since is its change set not yet in its folder.
    if (isFolderOverlay(workspace)) {
      const changes = await call(
        workspace.machineId,
        CONTROL_WORKSPACE_CHANGES,
        [refOf(workspace)]
      );
      return changes.changed.length > 0;
    }
    const read = await command(
      workspace.machineId,
      workspace.path,
      `${SAFE_GIT_SHELL}git rev-list --count HEAD --not --remotes && ${statusCommand(db.workItemOutputs(item.id))} | wc -l`,
      undefined,
      refOf(workspace),
      { noWait: true }
    );
    const counts = read.stdout.trim().split(SPACES).map(Number);
    if (
      read.exitCode !== 0 ||
      counts.length !== 2 ||
      counts.some((count) => !Number.isInteger(count))
    ) {
      throw new Error(
        `git in workspace ${shortId(workspace.id)} on ${machineName(db, workspace.machineId)} said: ${(read.stderr || read.stdout).trim() || `exit ${read.exitCode}`}`
      );
    }
    // Story files that wait for their pull request are no work since.
    return (
      counts.some((count) => count > 0) ||
      (workspaces.mocksTree(workspace) !== undefined &&
        (item.lands === "main" || workspaces.merged(item)) &&
        (await workspaces.mocksChanged(workspace)).length > 0)
    );
  };

  /**
   * The session's live item that `finish_item` may finish; the done result,
   * when it is done already with nothing since ({@link followsUp}); or the
   * refusal. A done item whose workspace holds work since runs again
   * ({@link rerun}), and this call lands that work: on 2026-10-17 a
   * follow-up commit could not land, the call answering the old report.
   */
  const finishable = async (instanceId: string, asked: WorkItemSubmission) => {
    const [row] = db.getInstancesByIds([instanceId]);
    const item = row ? itemOf(row) : undefined;
    if (!(row && item)) {
      return problem(409, {
        code: "work-item-none-open",
        detail: "No work item is open on this session.",
      });
    }
    if (item.state === "done") {
      if (!(await followsUp(item))) {
        return `The item is done.\n\n${db.workItemTexts(item.id).result ?? ""}\n\nEnd your turn.`;
      }
      console.log(
        `[work-items] ${item.id}: finish_item on done work whose workspace holds work since it landed: it runs again to land it`
      );
      const again: { row: InstanceRow; item: WorkItemRow } = {
        row,
        item: rerun(item),
      };
      return again;
    }
    if (!LIVE.has(item.state)) {
      return problem(409, {
        code: "work-item-not-live",
        detail: `${item.title} (${shortId(item.id)}) is ${item.state}; finish_item finishes live work only.`,
      });
    }
    const hold = itemHold(item, ["stopping", "landing", "finishing"], {
      finishing: () => landingRun.landingRuns(item.id),
    });
    // The stop's report carries what it hands in ({@link report}), and its
    // workspace's close keeps its outputs (workspaces.ts `keepScratchOutputs`).
    if (hold === "stopping") {
      keepHandedIn(item, asked);
      return problem(409, {
        code: "work-item-stopping",
        detail: workWords.stoppingFinish(item.projectId !== null),
      });
    }
    // A completing item's submission waits on its own delegates: a new
    // call replaces it ({@link completeIfDrained}).
    if (hold === "landing") {
      return problem(409, {
        code: "work-item-landing-runs",
        detail:
          "this item is landing already; its outcome comes to you when it ends",
      });
    }
    // A stop cancels every command its landing has running (landingStops);
    // the landing settles once they answer, and one runs at a time per item.
    if (hold === "finishing") {
      return problem(409, {
        code: "work-item-landing-ending",
        detail:
          "the landing this item's stop cut short is still ending (its commands are being cancelled); call finish_item again in a minute",
      });
    }
    const open: { row: InstanceRow; item: WorkItemRow } = { row, item };
    return open;
  };

  /**
   * What `item`'s clone holds outside its commits that would keep its
   * workspace held once the item ends (agent workspace.ts `holding`), read
   * inside its boundary: changed and untracked files (`git status`), stashes,
   * and files kept out of git by the clone's own excludes rather than a
   * tracked `.gitignore` (core `excludedPaths`); the item's outputs, which
   * the hub collects, pass. The words that send `finish_item` back naming
   * them, or nothing when there are none. Before this, scratch a delegate
   * left in its clone (eval output, captures, notes, a stash) held its
   * workspace after its work had landed, for the owner to sort (2026-10-18).
   */
  const leftoversIn = async (
    item: WorkItemRow
  ): Promise<string | undefined> => {
    const [workspace] = db.workspacesNamed(item.workspaceId);
    // A folder's changes are its change set, which is what lands.
    if (
      workspace?.state !== "active" ||
      isHostFolder(workspace) ||
      isFolderOverlay(workspace)
    ) {
      return;
    }
    const run = landingRun.runIn(workspace, item);
    const read = async (what: string, cmd: string): Promise<string> => {
      const result = await run(cmd, undefined);
      if (result.exitCode !== 0) {
        throw new Error(
          `the hub could not read ${what} in workspace ${shortId(workspace.id)}: ${failedWith(result)}`
        );
      }
      return result.stdout;
    };
    const outputs = db.workItemOutputs(item.id);
    const pathspec =
      outputs.length > 0
        ? ` -- .${outputs.map((path) => ` ${shellQuote(`:(exclude,literal)${path}`)}`).join("")}`
        : "";
    const status = (
      await read("its uncommitted files", statusCommand(outputs))
    ).trimEnd();
    const stashes = (await read("its stashes", "git stash list")).trimEnd();
    // Exit 1 from check-ignore: nothing ignored, which is no failure.
    const rules = await read(
      "its excluded files",
      `git ${IGNORED_STATUS.join(" ")}${pathspec} | tr '\\0' '\\n' | sed -n 's/^!! //p' | tr '\\n' '\\0' | git check-ignore -v -z --stdin; [ $? -le 1 ]`
    );
    const excluded = rules
      ? excludedPaths(
          workspace.path,
          await read(
            "its tracked .gitignore files",
            "git ls-files -z -- ':(glob)**/.gitignore'"
          ),
          rules
        )
      : [];
    if (!(status || stashes || excluded.length > 0)) {
      return;
    }
    return [
      "Not finished: your clone holds work that is in no commit, so its workspace would be kept after this item ends, for someone else to sort out. Commit what belongs to the work, delete what does not, or move scratch (notes, captures, eval output, logs) to $TMPDIR, which goes with the workspace; then call finish_item again.",
      ...(status ? [`Changed and untracked files:${fenced(status)}`] : []),
      ...(stashes
        ? [
            `Stashes (apply and commit, or \`git stash drop\`):${fenced(stashes)}`,
          ]
        : []),
      ...(excluded.length > 0
        ? [
            `Kept out of git by the clone's own excludes (.git/info/exclude or an untracked .gitignore), not the repository's:${fenced(excluded.join("\n"))}`,
          ]
        : []),
    ].join("\n\n");
  };

  /**
   * The hub's own live item (a hub parent's) ended by the hub with `change`
   * (core `isHubParent`): its session ends, and it reports to no session.
   * `how` says it in the log when its session does not end.
   */
  const endHubItem = (
    itemId: string,
    how: string,
    change: (item: WorkItemRow) => Parameters<DbShape["updateWorkItem"]>[1]
  ): void => {
    const item = db.workItem(itemId);
    if (!(item && LIVE.has(item.state) && isHubParent(item.parentInstanceId))) {
      return;
    }
    quiet.delete(item.id);
    endsAtRest.set(item.instanceId, how);
    finish(item, { ...change(item), ...LANDING_ENDED });
    if (!atTurnEnd.has(item.instanceId)) {
      endAtRest(item.instanceId);
    }
  };

  return {
    start: (asked: WorkItemRequest) => start(asked),

    /** While the item's landing waits (a shared machine slot, a pause, its turn to land): what its status says, and since when. */
    landingWaitOf: (itemId: string): { words: string; since: number } | null =>
      waitOf(itemId),
    /** The items whose landing this hub process runs now. */
    landingItems: (): string[] => landingRun.landingItems(),

    /**
     * The hub's own work: a routine's run (routines.ts, work-item-state.ts `routineParent`),
     * a design check's verifier (design-verify.ts, work-item-state.ts `verifierParent`),
     * a fresh session for a trigger or an attempt nobody named a session for
     * (triggers.ts, dispatch.ts; core `thingParentId`). A fresh session in a
     * new workspace cut from the parent's folder on `parent.machineId`, or a retry's
     * last one (`reuse`). It reports to no session, the project's conversation
     * included: its owner reads how it ended from {@link WorkItemDeps.itemEnded}.
     */
    startForHub: (request: HubStart, parent: Parent) =>
      start({ ...request, parentInstanceId: parent.id }, parent),

    /** Story files between the projects' folders and the trees they are worked on in (ui-mocks.ts). */
    uiMocks,
    /** A pull request merged: what waited for it in its work's workspace goes (workspaces.ts `pullMerged`). */
    pullMerged: workspaces.pullMerged,
    /** Workspace `id` given its project's story files when it has none or changed none (workspaces.ts `giveMocks`); the words for its session when it could not be. */
    giveMocks: async (id: string): Promise<string | undefined> => {
      const [workspace] = db.workspacesNamed(id);
      return workspace?.state === "active"
        ? await workspaces.giveMocks(workspace)
        : undefined;
    },
    /** What whoever judges workspace `id`'s work reads of the story files it changed; empty for none. */
    judgedMocks: async (id: string): Promise<string> => {
      const [workspace] = db.workspacesNamed(id);
      return uiMocksWords.judged(
        workspace ? await workspaces.mocksChanged(workspace) : []
      );
    },
    /** The story files of workspace `of` as they stand, given to `judge`'s item's workspace for another round on them. */
    handMocks: async (
      judge: Pick<WorkItemRow, "projectId" | "workspaceId">,
      of: string
    ) => {
      const [workspace] = db.workspacesNamed(judge.workspaceId);
      return (
        workspace &&
        (await workspaces.handMocks(workspace, of, judge.projectId))
      );
    },

    /** What an item's session has spent since the item began (its budget's dollars). */
    spentBy: (item: WorkItemRow): number => usedBy(item).usd,

    /**
     * A check of `item`'s change sent it back: `words` to its session, and
     * `why`, `about` what each is named, kept as what its `finish_item` came
     * to ({@link keepCameTo}).
     */
    sentBack: (
      item: WorkItemRow,
      words: string,
      why = words,
      about?: readonly string[]
    ): void => {
      keepCameTo(item.id, why, about);
      const [row] = db.getInstancesByIds([item.instanceId]);
      if (row) {
        tell(row, words);
      }
    },

    /** A word from the hub to a session, as its own item's notices go (`tell`); `personSaid`: what the person wrote of it. */
    tellSession: (
      instanceId: string,
      content: string,
      personSaid?: string[]
    ): void => {
      const [row] = db.getInstancesByIds([instanceId]);
      if (row) {
        tell(row, content, personSaid);
      }
    },

    /**
     * The hub's own item ended as done by the hub: a fresh session for a
     * trigger idle with nothing pending (triggers.ts). Its headline is the
     * one it wrote, else `headline`; its session ends, and it reports to no
     * session.
     */
    endForHub(itemId: string, headline: string): void {
      endHubItem(itemId, "was ended idle", (item) => ({
        state: "done",
        headline: item.headline ?? headline,
      }));
    },

    /**
     * The hub's own item failed by the hub: a fresh session for a trigger
     * whose message no process read (triggers.ts). Its session ends, and it
     * reports to no session; its owner reads `error` from how it ended.
     */
    failForHub(itemId: string, error: string): void {
      endHubItem(itemId, "was failed: its message went unread", () => ({
        state: "failed",
        error,
      }));
    },

    /**
     * What an item's chip says while the hub holds it for something other
     * than its landing (a design check's verifier, design-verify.ts); null
     * clears it.
     */
    holdWords: (itemId: string, words: string | null): void =>
      landingRun.landingWait(
        itemId,
        words === null ? null : delegateWaitWords.held(words)
      ),

    /**
     * The hub's own item stopped by the hub, `why` kept as who stopped it: a
     * design check's verifier whose builder ended (design-verify.ts). Its
     * session ends; it reports to no session.
     */
    stopForHub(itemId: string, why: string): void {
      endHubItem(itemId, `was stopped (${why})`, () => ({
        state: "cancelled",
        stoppedBy: { kind: "hub", why },
      }));
    },

    /**
     * The fleet's briefing guidance a `delegate` call's caller has yet to
     * read for its delegate ({@link briefingOf}), recorded as handed: what
     * a `delegate` naming its task, which starts on the dispatcher's path
     * (dispatch.ts `AttemptAsk`), is refused with first, as any is here.
     */
    briefing(request: WorkItemRequest) {
      return briefingOf(request);
    },

    /**
     * `delegate`: {@link start}, or, while a live item owns files this one
     * owns too, the request queued until no live item overlaps it, a chip in
     * its parent's tray from now on under the ids its item and session take
     * when it starts. Either answer names the warm session that already owns
     * the work, when there is one ({@link warmOwner}). Every refusal is the
     * caller's.
     */
    async delegate(asked: DelegateCall) {
      // The fleet's guidance for briefing this delegate, before anything
      // starts, when the caller has not read it since its start or its
      // last compaction (briefings.ts).
      const guide = briefingOf(asked);
      if (guide instanceof ElysiaStatus) {
        return guide;
      }
      if (guide) {
        return problem(409, {
          code: "work-item-briefing-first",
          detail: guide,
        });
      }
      const unclean = cleanProblem(asked);
      if (unclean) {
        return problem(400, { code: "work-item-clean-unfit", detail: unclean });
      }
      // Read before the start, whose own item would else own the files.
      const owned = warmOwner(asked);
      const owner = owned ? ` ${owned}` : "";
      const started = await start(asked);
      if (!(started instanceof ElysiaStatus)) {
        return { ...started, text: `${started.text}${owner}` };
      }
      if (!queuesStart(started)) {
        return started;
      }
      const id = crypto.randomUUID();
      const request: QueuedCall = {
        ...asked,
        queuedAs: { id, instanceId: crypto.randomUUID() },
      };
      const queued = db.queueWorkItem({
        id,
        parentInstanceId: asked.parentInstanceId,
        request,
        step: stepOf(
          queuedOnPlan({
            parentInstanceId: asked.parentInstanceId,
            request,
            step: null,
          }),
          boardOf(asked.parentInstanceId)
        ),
        title: asked.title.trim(),
      });
      const held = heldIn(started);
      holdsForPlace(id, held);
      publish(queuedSummaryOf(queued));
      const { code, detail } = started.response;
      const waits = (): string => {
        if (held) {
          return `${detail} It waits in your delegate tray and starts once a folder can take it`;
        }
        return code === "work-item-machine-paused"
          ? `${detail.slice(0, -PAUSED_TAIL.length)}. It waits in your delegate tray and starts there when the pause ends`
          : `${detail} It waits in your delegate tray and starts when no live item owns its files any more`;
      };
      return {
        queued: queued.id,
        text: `Queued “${queued.title}” (${shortId(queued.id)}): ${waits()}; its report reaches you as any delegate's does.${owner}`,
      };
    },

    /**
     * A machine's pause began or ended: the trays say so again, for every
     * live item on it and every delegate still queued.
     */
    pauseChanged(machineId: string): void {
      // Every live item on it, a host-scope one's too (no active clone lists it).
      for (const item of db.liveWorkItemsOn(machineId)) {
        published(item);
      }
      for (const queued of db.queuedWorkItems()) {
        if (!db.workItem(queued.id)) {
          publish(queuedSummaryOf(queued));
        }
      }
    },

    /**
     * The person said to run what waits for a need in `place` anyway: each
     * delegate of the project a need holds is started in it, whatever it
     * needs. Kept until it starts; a hub restart before that asks again.
     */
    runAnyway(projectId: string, place: { cwd: string; machineId: string }) {
      for (const queued of db.queuedWorkItems()) {
        const [parent] = db.getInstancesByIds([queued.parentInstanceId]);
        if (
          placeHolds.get(queued.id)?.need &&
          parent?.projectId === projectId
        ) {
          anyways.set(queued.id, {
            cwd: place.cwd,
            machineId: place.machineId,
            placeWhy: { reason: "named", need: null },
          });
        }
      }
    },

    /** The delegates that wait for a folder, each with its project and what holds it: what the person's place question names (offers-waiting.ts). */
    heldForPlace(): {
      at: Date;
      held: HeldForPlace;
      projectId: string;
      title: string;
    }[] {
      return db.queuedWorkItems().flatMap((queued) => {
        const held = placeHolds.get(queued.id);
        const [parent] = db.getInstancesByIds([queued.parentInstanceId]);
        return held && parent?.projectId
          ? [
              {
                at: queued.queuedAt,
                held,
                projectId: parent.projectId,
                title: queued.title,
              },
            ]
          : [];
      });
    },

    /** Starts the queued delegates whose files are free or whose folder is there: at hub start, after a machine returns, and as a project's folders move. */
    resumeQueued(): void {
      drainSoon();
    },

    /**
     * `stop_delegate` on a queued delegate: the one `target` names (by id as
     * every tool reads one, handles.ts `byId`) leaves the queue through
     * {@link unqueue}, its chip with it. Only its parent or its project's
     * conversation may withdraw it; anyone else is refused as `stop_delegate`
     * refuses a session that is not theirs. Undefined when `target` names no
     * queued delegate, so the caller looks among sessions.
     */
    withdrawQueued(from: string, target: string) {
      const named = (rows: QueuedWorkItemRow[]) =>
        byId(target, rows, (row) => row.id);
      const mine = named(queuedFor(from));
      if (mine.length === 0) {
        const theirs = named(db.queuedWorkItems()).some(
          (row) => !db.workItem(row.id)
        );
        return theirs
          ? problem(403, {
              code: "work-item-queued-not-yours",
              detail: `"${target}" is not your delegate — you can only stop or interrupt your own delegates.`,
            })
          : undefined;
      }
      if (mine.length > 1) {
        return problem(400, {
          code: "work-item-queued-ambiguous",
          detail: `"${target}" names ${mine.length} queued delegates: ${mine.map((row) => `“${row.title}” (${row.id})`).join(", ")}. Pass the full id.`,
        });
      }
      const [queued] = mine;
      if (startingQueued.has(queued.id)) {
        return problem(409, {
          code: "work-item-queued-starting",
          detail: `Your queued delegate “${queued.title}” (${shortId(queued.id)}) is starting now that its files are free. Stop it by its id once delegate_list shows its session.`,
        });
      }
      unqueue(queued);
      return `Withdrew your queued delegate “${queued.title}” (${shortId(queued.id)}): it never started, so it has no session or workspace.`;
    },

    /**
     * The queued delegates `caller` may withdraw, for `delegate_list`: each
     * with when it was queued and the live item and globs that hold it.
     */
    queuedOf(caller: string): QueuedDelegate[] {
      return queuedFor(caller).map((queued) => {
        const [parent] = db.getInstancesByIds([queued.parentInstanceId]);
        const held =
          parent && queued.requestUnread === null
            ? heldBy(queued.request, parent)
            : undefined;
        return {
          id: queued.id,
          title: queued.title,
          state: "queued",
          queuedAt: queued.queuedAt.toISOString(),
          unreadable: queued.requestUnread !== null,
          heldBy: held
            ? {
                itemId: held.item.id,
                title: held.item.title,
                globs: held.globs,
              }
            : null,
        };
      });
    },

    /**
     * A turn of a delegated session ended: its item's turn count goes up and
     * its budget is looked at ({@link enforceBudget}). Every turn counts,
     * whatever answers it.
     */
    countTurn(row: InstanceRow): void {
      const item = itemOf(row);
      if (!(item && LIVE.has(item.state))) {
        return;
      }
      enforceBudget(update(item.id, { turns: item.turns + 1 }) ?? item);
    },

    /** The session started or stopped working (its pulse): its item's wait on an answer begins or ends ({@link clockWait}). */
    workMoved(instanceId: string): void {
      const [row] = db.getInstancesByIds([instanceId]);
      const item = row ? itemOf(row) : undefined;
      if (item && !item.stoppingAt) {
        clockWait(item);
      }
    },

    reportees,
    reportsBack,

    /** Whether `leadId` is the conversation of the project of the work item `instanceId` runs: it may answer, steer and stop it. */
    ledBy(instanceId: string, leadId: string): boolean {
      const [row] = db.getInstancesByIds([instanceId]);
      const item = row ? itemOf(row) : undefined;
      return !!item && leadFor(item)?.id === leadId;
    },

    /**
     * The tools a session's model called in one message: one that is work of
     * its own ({@link restsInWait} is false for it) makes its turn no quiet
     * one, and ends a wait at rest, so a session working again is not shown
     * waiting. The declaring turn's own calls end nothing.
     */
    worked(instanceId: string, tools: readonly string[]): void {
      const [row] = db.getInstancesByIds([instanceId]);
      const item = row ? itemOf(row) : undefined;
      if (!(item && tools.some((tool) => !restsInWait(tool)))) {
        return;
      }
      if (LIVE.has(item.state)) {
        workedThisTurn.add(item.id);
      }
    },

    /**
     * An interrupt cut the session's turn: when `hold`, its live item is held ({@link heldFor}): the turn's
     * end hands nothing back and starts nothing, and nothing the hub sends
     * on its own wakes it until its parent, its conversation or the reader writes to
     * it ({@link unhold}). A pause's interrupt does not hold: the pause sends
     * the session its own word to carry on when it ends.
     */
    interrupted(instanceId: string, hold: boolean): void {
      const [row] = db.getInstancesByIds([instanceId]);
      const item = row ? itemOf(row) : undefined;
      if (hold && item && LIVE.has(item.state) && !item.heldAt) {
        quiet.delete(item.id);
        update(item.id, { heldAt: new Date() });
        console.log(`[work-items] ${item.id}: held by an interrupt`);
      }
    },

    /**
     * Whether a send from `origin` waits at the hub because an interrupt
     * holds the session's item ({@link interrupted}): anything but its
     * parent's, its conversation's or the reader's words. Such a send is kept owed
     * and goes, in order, once one of them wakes it.
     */
    heldFor(instanceId: string, origin: NeutralOrigin): boolean {
      const [row] = db.getInstancesByIds([instanceId]);
      const item = row ? itemOf(row) : undefined;
      return (
        (!!item?.heldAt && LIVE.has(item.state) && !mayReopen(item, origin)) ||
        workspaces.retiredFor(instanceId, origin)
      );
    },

    /**
     * Whether a send from `origin` waits at the hub because the session's
     * finished item's workspace retired and is cut again first
     * (workspaces.ts `recut`): the handoff that reopens it, from its parent, its
     * project's conversation or the reader (workspaces.ts `retiredFor`). Its hold's words say so.
     */
    recutHold: (instanceId: string, origin: NeutralOrigin): boolean =>
      workspaces.retiredFor(instanceId, origin),

    /** How a send kept for {@link recutHold} finds the workspace of session `instanceId`'s item, as its sender is told (workspaces.ts `reopening`); undefined for a session with none. */
    async reopening(instanceId: string): Promise<Reopening | undefined> {
      const [row] = db.getInstancesByIds([instanceId]);
      const item = row ? itemOf(row) : undefined;
      const [workspace] = item ? db.workspacesNamed(item.workspaceId) : [];
      return workspace && (await workspaces.reopening(workspace));
    },

    /**
     * A send kept for {@link recutHold}: after whatever runs in the
     * workspace's turn (a settle that may be retiring it as the send came),
     * the workspace retired is cut again at its own path (workspaces.ts `recut`),
     * then what was kept for it goes ({@link WorkItemDeps.recutDone}); its
     * settle meanwhile is deferred by the send on its way (workspaces.ts `holdsOf`).
     * Fails it with why the cut can never be made
     * ({@link WorkItemDeps.recutFailed}); for any other reason
     * (workspaces.ts `cutStop`) it stays kept, its session's row says why
     * ({@link WorkItemDeps.recutWaits}), and the cut is asked again
     * ({@link WorkItemDeps.recutKept}). Nothing for a session whose
     * workspace is neither retired nor in a turn. Never throws.
     */
    recutFor(instanceId: string): void {
      const [row] = db.getInstancesByIds([instanceId]);
      const item = row ? itemOf(row) : undefined;
      const [workspace] = item ? db.workspacesNamed(item.workspaceId) : [];
      if (!(item && workspace && workspaces.goneOrGoing(workspace))) {
        return;
      }
      const ws = shortId(workspace.id);
      const ask = (): void => recutKept?.(instanceId);
      /** Nothing makes it again, for `reason`: what was kept fails with it. */
      const never = (reason: string): void => {
        cutTries.done(instanceId);
        console.warn(`[workspaces] ${instanceId}: ${reason}`);
        recutFailed?.(instanceId, reason);
      };
      /** The cut was not made, for `message`, which leads to `stop`. */
      const notCut = (message: string, stop: CutStop): void => {
        if (stop === "never") {
          never(workWords.notCutAgain(ws, message, workspace.headCarry));
          return;
        }
        if (stop === "cut-off") {
          console.info(
            `[workspaces] ${instanceId}: its workspace ${ws} is not cut again yet: ${message}; what was sent to it is kept at the hub, and the cut is asked again once its machine is back (at the latest in ${RESTART_RECUT_MS / 1000} s)`
          );
          lifetime.after("kept workspace recut", RESTART_RECUT_MS, ask);
          return;
        }
        const reason = workWords.cutAgainWaits(ws, message);
        // Said once for each reason, not at every try: its row holds the last one.
        const [now] = db.getInstancesByIds([instanceId]);
        if (now?.lastError !== reason) {
          console.info(`[workspaces] ${instanceId}: ${reason}`);
        }
        recutWaits?.(instanceId, reason);
        cutTries.notYet(instanceId, stop === "away", ask);
      };
      const recut = workspaces.recutInTurn(instanceId, workspace.id);
      if (recut !== undefined) {
        lifetime.fork(
          "workspace recut",
          Effect.tryPromise(() =>
            recut.then(
              (stopped) => {
                const [now] = db.workspacesNamed(workspace.id);
                const gone = now && goneFor(item, now);
                if (gone !== undefined) {
                  never(gone);
                } else if (stopped) {
                  notCut(stopped.response.detail, stoppedCut(stopped.response));
                } else {
                  cutTries.done(instanceId);
                  recutDone?.(instanceId);
                }
              },
              (error: unknown) =>
                notCut(
                  error instanceof Error ? error.message : String(error),
                  cutStop(error)
                )
            )
          )
        );
      }
    },

    /**
     * How CawCo moved session `instanceId`'s workspace's checkout since a
     * message was last handed to a session of it (its row's `movedUntold`:
     * cut again by workspaces.ts `recut`, rebased as it landed by landing-run.ts
     * `landOnBase`);
     * taken, so only the first message handed there says so. Called as a
     * message is handed to the machine.
     */
    movedTold(instanceId: string): CheckoutMove | undefined {
      const [row] = db.getInstancesByIds([instanceId]);
      const item = row ? itemOf(row) : undefined;
      // With no work item, it may go on in a folder a deleted session left.
      const workspace = item
        ? db.workspacesNamed(item.workspaceId)[0]
        : row && db.ownFolders.leftHolding(row.machineId, row.cwd);
      const move = workspace?.movedUntold ?? undefined;
      if (workspace && move) {
        db.updateWorkspace(workspace.id, { movedUntold: null });
      }
      return move;
    },

    /**
     * The writes the hub made where session `instanceId` works for someone
     * else since a message was last handed to it ({@link writtenFor});
     * taken, so only the first message handed to it says them. Called as a
     * message is handed to the machine.
     */
    writesTold(instanceId: string): UntoldWrite[] {
      return db.reachGrants.takeWrites(instanceId);
    },

    /**
     * The hub wrote `file` for `by` (the person, or a session) into the
     * tree sessions `workers` work in (a clone workspace's sessions, or
     * those working in a folder, server.ts `workersAt`): owed to each of
     * them with its next message ({@link writesTold}) but the one it was
     * written for: `by`, or for the person's Save `holder`, who hears it
     * with the person's marks.
     */
    writtenFor(
      workers: readonly InstanceRow[],
      file: string,
      by: InstanceRow | "person",
      holder: InstanceRow | undefined
    ): void {
      const told = by === "person" ? holder : by;
      db.reachGrants.writeUntold(
        workers.flatMap((one) => (one.id === told?.id ? [] : [one.id])),
        {
          file,
          by:
            by === "person"
              ? workWords.writtenForPerson
              : sessionLink(by.id, sessionLabel(by).name),
        }
      );
    },

    /**
     * A send from `origin` reached the session: its parent's, its conversation's or
     * the reader's ends the interrupt's hold on its item. Answers whether it
     * did, so what the hold kept goes right behind it.
     */
    unhold(instanceId: string, origin: NeutralOrigin): boolean {
      const [row] = db.getInstancesByIds([instanceId]);
      const item = row ? itemOf(row) : undefined;
      if (!(item?.heldAt && mayReopen(item, origin))) {
        return false;
      }
      update(item.id, { heldAt: null });
      console.log(`[work-items] ${item.id}: woken from its hold`);
      return true;
    },

    /** Replays durable discards, including creates whose reply a previous hub never received. */
    discardUnfiled: workspaces.discardUnfiled,

    /**
     * THE gate on input to a session: why a message from `origin` may not
     * give it a turn, or nothing when it may. A live item takes input from
     * anyone. Finished work takes it from the reader or its parent only
     * ({@link reopens}), and only while it is still its workspace's latest
     * item — one writer per checkout; the send that passes reopens it
     * ({@link reopen}). Every other session, one another session started
     * with `start_session` included, is not delegated work, and takes
     * messages as it always has.
     */
    refusal(
      row: InstanceRow,
      origin: NeutralOrigin
    ): { reason: string; refusal: SendRefusal } | undefined {
      const item = itemOf(row);
      if (item) {
        if (LIVE.has(item.state)) {
          return undefined;
        }
        // Its own ask's fate, a note that reopens nothing (server.ts `tellOfAsk`).
        if (origin.kind === "system" && origin.name === ASK_TOLD_ORIGIN) {
          return undefined;
        }
        if (!mayReopen(item, origin)) {
          return {
            reason: finishedText(item),
            refusal: { kind: "item-closed", itemId: item.id },
          };
        }
        const [workspace] = db.workspacesNamed(item.workspaceId);
        // A retired one is cut again for the send ({@link recutHold}).
        const gone = workspace && goneFor(item, workspace);
        if (gone !== undefined) {
          return {
            reason: gone,
            refusal: {
              kind: "workspace-archived",
              itemId: item.id,
              workspaceId: item.workspaceId,
            },
          };
        }
        const [latest] = db.workItemsIn(item.workspaceId);
        return latest.id === item.id
          ? undefined
          : {
              reason: supersededText(item, latest),
              refusal: {
                kind: "item-superseded",
                itemId: item.id,
                latest: {
                  id: latest.id,
                  title: latest.title,
                  instanceId: latest.instanceId,
                },
              },
            };
      }
      return undefined;
    },

    /**
     * A send {@link refusal} let through reached finished work and a live
     * process has read it: the item runs again, in the same session, and ends
     * again the usual way — on a turn nothing answers — with a new report to
     * its parent. Called on the read, never on the send: a send nothing takes
     * up (a revive or fresh start that failed) leaves the item as it ended,
     * with its reason.
     */
    reopen(instanceId: string, sentAt: Date): void {
      const [row] = db.getInstancesByIds([instanceId]);
      const item = row ? itemOf(row) : undefined;
      // Only a send made to finished work reopens it: one accepted while the
      // item was live and read after it ended was never addressed to a
      // finished item. A reopener's send made while the item was finishing
      // waited at the hub ({@link finishingFor}) and is accepted again as it
      // goes, after the end, so it reopens it.
      if (
        item &&
        !LIVE.has(item.state) &&
        item.endedAt !== null &&
        item.endedAt.getTime() <= sentAt.getTime()
      ) {
        rerun(item);
      }
    },

    /**
     * Item `itemId`'s workspace with its clone there, held for a
     * continuation of its session: in the workspace's turn, after any settle
     * already under way, a retired one cut again ({@link withClone}), and
     * from then on held (workspaces.ts `holdsOf`) until the answered release, called
     * once the continuation's job is filed (its record holds it from there)
     * or has failed to be. Why there is no clone is the hub's own 409
     * `continuation-unplaced`: no workspace, an archived one that is not cut
     * again, or a clone gone from its machine.
     */
    async continuable(itemId: string) {
      const unplaced = (detail: string) =>
        problem(409, { code: "continuation-unplaced", detail });
      const item = db.workItem(itemId);
      if (!item) {
        return unplaced(`work item ${itemId} has no workspace`);
      }
      const { workspaceId } = item;
      return await workspaces.inWorkspaceTurn(workspaceId, async () => {
        const workspace = await workspaces.asItStands(workspaceId);
        if (workspace instanceof ElysiaStatus) {
          return unplaced(workspace.response.detail);
        }
        if (!workspace) {
          return unplaced(`work item ${itemId} has no workspace`);
        }
        if (
          workspace.state === "archived" &&
          !workspaces.recuttable(workspace)
        ) {
          return unplaced(workspaces.archivedWords(workspace));
        }
        if (!(await withClone(workspace))) {
          return unplaced(
            `the clone of workspace ${shortId(workspace.id)} is gone from ${machineName(db, workspace.machineId)}`
          );
        }
        return workspaces.holdForContinuation(itemId, workspaceId);
      });
    },

    /**
     * Item `itemId` goes on in session `to`, the continuation of its
     * session, whoever asked for it: the item and `to` name each other, its
     * old session no longer does, so `to` finishes it. A finished item runs
     * again ({@link rerun}) and a live one loses an interrupt's hold, so the
     * continuation's opening and every turn after are the item's. Nothing
     * when `to` holds it already (a restart in between).
     */
    continuedIn(itemId: string, to: string): void {
      const item = db.workItem(itemId);
      if (!item || item.instanceId === to) {
        return;
      }
      db.carryWorkItem(item.id, item.instanceId, to);
      quiet.delete(item.id);
      toldWhileWaiting.delete(item.id);
      if (LIVE.has(item.state)) {
        update(item.id, { heldAt: null, ...PROVIDER_ANSWERED });
      } else {
        rerun(item);
      }
      console.log(
        `[work-items] ${item.id}: goes on in ${shortId(to)}, the continuation of ${shortId(item.instanceId)}`
      );
    },

    /** Its session is up: the item is running. */
    started(row: InstanceRow): void {
      const item = itemOf(row);
      if (item?.state === "starting") {
        update(item.id, { state: "running" });
      }
    },

    /**
     * A turn of a delegated session ended at `endedAt`, not by an interrupt,
     * and no standing instruction answered it. `turn.error` is the harness's
     * error when the turn failed. Answers what the parent is sent, or nothing.
     *
     * An item ends only through {@link finishItem}, or here when its turn
     * failed. A turn with something coming (a send, its own delegated work),
     * resting on an answer ({@link onAnswer}), or with its own background
     * work running, which its harness says on the result (`wakes`), is not
     * quiet, and starts the count over. Any other
     * gets the "still open" message ({@link quietTurn}), and the third in a
     * row that did nothing fails the item, whoever started those turns, and
     * reports that failure to the parent. A declared wait stays on the tray
     * and is summarized only with the next actionable message. A session
     * that runs no item reports nothing.
     */
    turnEnded(
      row: InstanceRow,
      turn: { text: string; error?: string; wakes?: TurnWakes },
      endedAt: Date
    ): { body: string; failed: boolean } | undefined {
      const item = itemOf(row);
      if (!item) {
        return;
      }
      const worked = workedThisTurn.delete(item.id);
      // The turn an interrupt cut: nothing goes back, nothing fails it and
      // nothing nudges it. Before this check, a Claude turn cut by
      // interrupt_delegate (an error result, never OpenCode's `aborted`)
      // failed its item ("[ede_diagnostic] result_type=user … stop_reason=
      // tool_use", seen on the host, 2026-10-15), or, ending quietly, got the
      // "still open" reminder. Here before every such branch. A turn that
      // failed is no waiting turn and waits for no verifier.
      const ok = turn.error === undefined;
      const hold = itemHold(item, ok ? TURN_HOLDS : FAILED_TURN_HOLDS, {
        waiting: () => db.planWaitsOpen(row.id) > 0,
        verifying: () => ok && checkHeld(item.id),
      });
      switch (hold) {
        case "held":
          quiet.delete(item.id);
          return undefined;
        // Its stop settles it once its machine confirms the end; a turn
        // that ended under a stop whose end was taken back has nothing left
        // to confirm it, so the stops are looked at now.
        case "stopping":
          quiet.delete(item.id);
          stopsLook();
          return undefined;
        // That wait's end wakes it: nothing counts, and nothing is said.
        case "waiting":
          quiet.delete(item.id);
          return undefined;
        // A verifier judges its result: the turn that ended waits for its word.
        case "verifying":
          quiet.delete(item.id);
          return undefined;
        // One whose landing is running reports when it settles (its
        // session's own call may have died with the hub).
        case "landing":
        case "completing":
          return undefined;
        case undefined:
          break;
        default:
          unhandled("hold", hold);
      }
      // A finished item has reported.
      if (!LIVE.has(item.state)) {
        return undefined;
      }
      return openItemTurnEnded(row, item, turn, endedAt, worked);
    },

    /**
     * A message reached a session: one from its parent or the reader starts
     * its item's count of quiet turns over.
     */
    heard(instanceId: string, origin: NeutralOrigin): void {
      const [row] = db.getInstancesByIds([instanceId]);
      const item = row ? itemOf(row) : undefined;
      if (item && mayReopen(item, origin)) {
        quiet.delete(item.id);
      }
    },

    /**
     * `finish_item` from the session `instanceId`: with `blocked`, the item
     * fails with that command and error. Otherwise the submission is stored
     * and the item marked landing before its landing starts, so a hub that
     * dies mid-run resumes it ({@link resumeLandings}); then
     * landing-run.ts `settleLanding` runs it to its outcome. An item done already
     * answers its done result, unless its workspace holds work since, which
     * this lands ({@link finishable}); one landing already is refused.
     * Answers what the tool returns.
     */
    async finishItem(instanceId: string, asked: WorkItemSubmission) {
      const open = await finishable(instanceId, asked);
      if (typeof open === "string" || open instanceof ElysiaStatus) {
        return open;
      }
      const { row, item: opened } = open;
      const unread = reportUnread(opened, asked);
      if (unread) {
        return turnedBack(opened.id, unread);
      }
      // Read again: what it made is on the row now, for the design check.
      const item = db.workItem(opened.id) ?? opened;
      keepHandedIn(item, asked);
      const held = await keepingThrown(item.id, () => finishHeld(item, asked));
      if (held !== undefined) {
        return turnedBack(item.id, held);
      }
      // Nothing wakes a session that finished: its plan's waits end here,
      // past every hold that sends it back to work, each named in its
      // answer and its report.
      const waitsEnded = waitsEndWith?.(row.id) ?? [];
      const endedLine =
        waitsEnded.length > 0
          ? `\n\n${stepWaitWords.endedWithItem(waitsEnded)}`
          : "";
      const request = endedLine
        ? { ...asked, summary: `${asked.summary}${endedLine}` }
        : asked;
      const said = <T>(answer: T): T | string =>
        typeof answer === "string" ? `${answer}${endedLine}` : answer;

      if (request.blocked) {
        await lastTurn(item);
        const error = `Blocked: ${request.blocked.command}${fenced(request.blocked.error)}`;
        const earlier = earlierBlock(
          (db.workItemTexts(item.id).handedIn ?? []).slice(0, -1),
          asked
        );
        const body = `${request.summary}\n\n${error}${acceptanceBlock(request.acceptance)}${findingsBlock(request.findings)}${forLandings.madeLines(item)}${earlier}`;
        const ended = finish(item, {
          state: "failed",
          error,
          endedBlocked: true,
          headline: request.headline,
          summary: request.summary,
          result: body,
          handedIn: null,
          ...LANDING_ENDED,
        });
        const failed = ended.state === "failed";
        report(
          row,
          `${body}${landingCutLine(ended)}${reportLine(ended)}`,
          failed,
          false,
          request.headline
        );
        return said(
          failed
            ? "The item failed as blocked; your parent has the command and the error. End your turn."
            : "Your earlier work stays landed, and the item is done with this block noted: its task goes to review with it, and your parent has the command and the error. End your turn."
        );
      }

      await lastTurn(item);
      return said(await landOrComplete(item, request));
    },

    /** {@link blockIfMissing}: the block `row`'s item has as its session is to start again, or nothing. */
    blockIfMissing,

    /**
     * Whether `row`'s live item would be blocked if its session were to
     * start again now, read and nothing written: the question a reader asks
     * (server.ts `inputRefusal`); only a start records the block
     * ({@link blockIfMissing}).
     */
    missingNow(row: InstanceRow): boolean {
      const item = itemOf(row);
      return !!(item && LIVE.has(item.state) && missingFor(row));
    },

    /** Whether `instanceId`'s live item is blocked ({@link blockIfMissing}): what it is sent waits at the hub. */
    blockedFor(instanceId: string): boolean {
      const [row] = db.getInstancesByIds([instanceId]);
      const item = row ? itemOf(row) : undefined;
      return !!item && isBlocked(item) && LIVE.has(item.state);
    },

    /**
     * Whether a send from `origin` waits at the hub because the session's
     * item is finishing: its landing runs, or its session is in the turn
     * that called `finish_item` (`lastTurnAt`). Only the words of one
     * who may reopen the item wait (its parent, its conversation, the reader): such
     * a send handed to the harness now would join a turn that ends as
     * `finish_item` answers, and read after the item ended it would reopen
     * nothing ({@link reopen}: it was accepted while the item was live). Kept,
     * it goes once that turn is over ({@link closeTurn}), as the next turn:
     * a send the item's landing ended before reopens it.
     */
    finishingFor(instanceId: string, origin: NeutralOrigin): boolean {
      const [row] = db.getInstancesByIds([instanceId]);
      const item = row ? itemOf(row) : undefined;
      return (
        !!item &&
        (itemHold(item, ["landing"], {}) !== undefined ||
          item.lastTurnAt !== null) &&
        mayReopen(item, origin)
      );
    },

    /**
     * A turn of `instanceId` ended: when it was the one that called
     * `finish_item`, what the {@link finishingFor} hold kept goes now, unless
     * its landing still runs (it goes as that settles).
     */
    turnOver(instanceId: string): void {
      const [row] = db.getInstancesByIds([instanceId]);
      const item = row ? itemOf(row) : undefined;
      if (item?.lastTurnAt) {
        closeTurn(item, true);
      }
      // The turn a hub-started item ended in is over: its conclusion, then
      // its end when the hub ended it ({@link concludeAtRest}).
      const ended = atTurnEnd.get(instanceId);
      if (ended !== undefined) {
        atTurnEnd.delete(instanceId);
        conclude(ended);
        endAtRest(instanceId);
      }
    },

    /**
     * An agent has registered: every item on its machine left landing by a
     * hub that stopped mid-run has its landing run again on the stored
     * submission ({@link landStored}), from its first step again (a landing
     * is safe to run again); a completing one lands if its own
     * delegates ended meanwhile ({@link completeIfDrained}). An item this
     * hub is running now is left to that run. Then each `finish_item` turn
     * the stopped hub never heard end is released once the machine says the
     * session is between turns ({@link releaseLastTurns}).
     */
    /** The landing gate's clones on `machineId` closed (workspaces.ts `closeGateClones`). */
    closeGateClones: workspaces.closeGateClones,

    resumeLandings(machineId: string): void {
      for (const item of db.liveWorkItemsOn(machineId)) {
        const { submission } = item;
        if (
          !(item.landingSince && submission) ||
          landingRun.landingRuns(item.id)
        ) {
          continue;
        }
        // Completing: it lands once its own delegates have ended, which
        // may have happened while the hub was away.
        if (item.landingPhase === "completing") {
          completeIfDrained(item);
          continue;
        }
        console.log(
          `resumed the landing of item ${item.id}${item.landingPhase ? ` at its phase ${item.landingPhase}` : ""}`
        );
        landStored(item);
      }
      releaseLastTurns(machineId);
    },

    /**
     * `instanceId`'s start has gone to its machine (start-holds.ts
     * `sendStart`, the one path a start takes): the inputs its
     * item held for it go in now, then its brief ({@link handInsHeld}).
     */
    startSent(instanceId: string): void {
      const held = handInsHeld.get(instanceId);
      if (held) {
        handInsHeld.delete(instanceId);
        held.go();
      }
    },

    /**
     * As the hub starts: each live item that still owes its brief lost its
     * inputs, and the brief with them, to the hub that ended as they went
     * in or waited to. It fails in their words, as inputs that cannot go
     * fail it.
     */
    failLostBriefs(): void {
      for (const item of db.liveWorkItems().filter((one) => one.briefOwed)) {
        lifetime.fork(
          "lost inputs session stop",
          Effect.tryPromise(() =>
            inputsNotIn(item, workWords.inputsLostToRestart).catch(
              (stopped: unknown) =>
                console.warn(
                  `[work-items] ${item.id}: its session, whose inputs were lost, is told to stop and has not confirmed it: ${stopped instanceof Error ? stopped.message : String(stopped)}`
                )
            )
          )
        );
      }
    },

    /**
     * The files other sessions handed `source`, as it goes on in a new
     * conversation in `to`: where they are on its own machine, whose old
     * paths its words name (core `sessionScratchDir`); on another, copied
     * there, its own and those of each session that went on as it (db
     * `wentOnAs`). What the opening says of them, or undefined when there is
     * nothing to say. A folder that cannot be brought holds nothing back: the
     * opening says so.
     */
    async filesGoOn(
      source: InstanceRow,
      to: Pick<InstanceRow, "cwd" | "machineId">
    ): Promise<string | undefined> {
      if (source.machineId === to.machineId) {
        return;
      }
      const lines = new Map<string, string>();
      for (const session of [source.id, ...db.wentOnAs(source.id)]) {
        const brought = await bringInputs(source, session, to).catch(
          (error: unknown) => ({
            was: `the inputs folder of session ${shortId(session)}`,
            why: error instanceof Error ? error.message : String(error),
          })
        );
        if (!brought) {
          continue;
        }
        const { was } = brought;
        if ("now" in brought) {
          lines.set(was, workWords.inputsBrought(was, brought.now));
          continue;
        }
        console.warn(
          `[work-items] ${boardTitle(source)} goes on on ${machineName(db, to.machineId)}, and what other sessions handed it (${was}) was not brought: ${brought.why}`
        );
        lines.set(
          was,
          workWords.inputsLeft(
            was,
            machineName(db, source.machineId),
            brought.why
          )
        );
      }
      return lines.size > 0
        ? workWords.inputsWentOn([...lines.values()])
        : undefined;
    },

    /**
     * A handoff with inputs (hub handed-input.ts), sent where handoff's own
     * relations reach ({@link inputsGo}): the inputs written, then
     * `sendLanded` called with what landed, which hands the message that names them to
     * the send path and answers what became of it. For a receiver whose
     * work item runs in a workspace, both go in one step of its turn
     * (workspaces.ts `goOnIn`): a retired one cut again first (workspaces.ts `recut`), the
     * inputs written into its `$TMPDIR/inputs/` (a host-scope one's scratch
     * dir, agent host-scratch.ts), and the message sent there, so it holds
     * the workspace (workspaces.ts `holdsOf`) before any settle can retire it
     * and its scratch dir with the inputs. For a session with no work item,
     * its own inputs folder on its machine (core `InputsPlace`). Refused,
     * with nothing sent, for an input that may not go or cannot be read
     * ({@link readInputs}), one its machine cannot write, and a workspace
     * whose work was discarded.
     */
    async handOff<T>(
      instanceId: string,
      from: string,
      entries: unknown[],
      sendLanded: (landed: HandoffInputs) => T
    ) {
      const [row] = db.getInstancesByIds([instanceId]);
      const [caller] = db.getInstancesByIds([from]);
      if (!row) {
        return problem(404, {
          code: "work-item-handoff-target-unknown",
          detail: `unknown session ${instanceId}`,
        });
      }
      if (!caller) {
        return problem(404, {
          code: "work-item-handoff-caller-unknown",
          detail: `unknown session ${from}`,
        });
      }
      const item = itemOf(row);
      if (!inputsGo(caller, row, item)) {
        return problem(403, {
          code: "work-item-handoff-inputs-not-theirs",
          detail: workWords.inputsNotTheirs(
            sessionLink(row.id, boardTitle(row))
          ),
        });
      }
      return await landInputs(row, item, caller, entries, sendLanded);
    },

    /**
     * What the hub holds, `entry` (hub handed-input.ts), put into session
     * `row`'s own inputs folder, for a read of its own no answer can carry (a
     * PDF on a task's comment): where the file is, to the session.
     */
    async handItself(row: InstanceRow, entry: HeldInput) {
      return await landInputs(
        row,
        itemOf(row),
        row,
        [entry],
        ({ folder, inputs }) =>
          `${folder.replace(TRAILING_SLASH, "")}/${inputs[0]?.name ?? ""}`
      );
    },

    /**
     * Files on a machine the hub's own work reads (`reader`: a check's
     * verifier's parent, core triggers.ts), put into the live session
     * `instanceId`'s inputs folder in its workspace's turn, before the
     * message that names them goes: an acceptance check's next round's
     * patch (acceptance-check.ts). Refused, with nothing handed, as a
     * handoff's inputs are.
     */
    async handFromHub(
      instanceId: string,
      reader: Pick<Parent, "id" | "machineId" | "projectId">,
      paths: string[]
    ) {
      const [row] = db.getInstancesByIds([instanceId]);
      const item = row ? itemOf(row) : undefined;
      if (!(row && item && LIVE.has(item.state))) {
        return problem(409, {
          code: "work-item-hand-not-live",
          detail: `session ${instanceId} runs no live item to hand files to.`,
        });
      }
      const inputs = await readInputs(paths, reader);
      if (inputs instanceof ElysiaStatus) {
        return inputs;
      }
      return await workspaces.goOnIn(item.workspaceId, async (workspace) => {
        if (!workspace || workspace.state === "archived") {
          return problem(409, {
            code: "work-item-hand-workspace-gone",
            detail: `${item.title} (${shortId(item.id)}) is in workspace ${shortId(item.workspaceId)}, which is ${workspace?.state ?? "gone"}: nowhere to put files.`,
          });
        }
        return await handIn(workspace, inputs, row);
      });
    },

    /** What the workspace of session `instanceId`'s item, its copy gone, was last read to hold, and where some of it is saved (workspaces.ts `copyLost`). Undefined for a session with no item. */
    copyLost(instanceId: string): string | undefined {
      const [row] = db.getInstancesByIds([instanceId]);
      const item = row ? itemOf(row) : undefined;
      if (!item) {
        return;
      }
      const [workspace] = db.workspacesNamed(item.workspaceId);
      return workspace && workspaces.copyLost(workspace);
    },

    /** Whether `row`'s item works in a workspace that was closed: nothing opens that again by itself. */
    workspaceClosed(row: Pick<InstanceRow, "workItemId">): boolean {
      const item = row.workItemId ? db.workItem(row.workItemId) : undefined;
      const [workspace] = item ? db.workspacesNamed(item.workspaceId) : [];
      return workspace?.state === "archived";
    },

    /** {@link sessionFailed}: a restart cut its turn and nothing can resume it. */
    sessionFailed,

    /** {@link followSessions}: the items of the sessions whose rows just moved follow them. */
    followSessions,

    /**
     * A stop of its session was asked while the work was live, by `by`
     * (null: a stop whose stopper the hub did not hear), kept on the item so
     * its task says who stopped it. The item is held where it stands (its
     * `stoppingAt`, {@link report}): its landing, if one runs, is cut, its
     * wait cleared, and it takes its final state only once its machine
     * confirms the session ended ({@link stopConfirmed}).
     */
    stopping(row: Pick<InstanceRow, "workItemId">, by: EndedBy | null): void {
      const item = row.workItemId ? db.workItem(row.workItemId) : undefined;
      if (!(item && LIVE.has(item.state)) || item.stoppingAt) {
        return;
      }
      quiet.delete(item.id);
      landingRun.stopLanding(item.id);
      update(item.id, {
        stoppingAt: new Date(),
        stoppedBy: by,
        ...LANDING_ENDED,
      });
      console.log(
        `[work-items] ${item.id}: stopping; held until its machine confirms its session ended`
      );
    },

    /**
     * The machine confirmed `row`'s session ended on a stop: its live item
     * is `cancelled` now, `by` the stop's asker when it named none before.
     * Answers the item as it ended, or nothing when its session ran none
     * that was live.
     */
    stopConfirmed(
      row: Pick<InstanceRow, "workItemId">,
      by: EndedBy | null = null
    ): WorkItemRow | undefined {
      const item = row.workItemId ? db.workItem(row.workItemId) : undefined;
      if (!(item && LIVE.has(item.state))) {
        return undefined;
      }
      quiet.delete(item.id);
      const ended = finish(
        item,
        {
          state: "cancelled",
          stoppedBy: item.stoppedBy ?? by,
          stoppingAt: null,
          ...LANDING_ENDED,
        },
        { stopped: true }
      );
      console.log(
        `[work-items] ${item.id}: its session's end is confirmed; ${ended.state}`
      );
      return ended;
    },

    /**
     * Its session's provider kept retrying past the item's deadline for
     * that (provider-retries.ts): the item fails with `why`, and its parent
     * hears it. Nothing for an item that is no longer live.
     */
    retryPassed(row: InstanceRow, why: string): void {
      failLive(row, why);
    },

    /** The reports of `report`, as {@link WorkItemDeps.report} hands them on: a stop's own report (tree-stops.ts). */
    reportStopped(row: InstanceRow, body: string, headline: string): void {
      report(row, body, false, false, headline);
    },

    /** One item, as `stop_delegate` and its callers read it. */
    item: (id: string): WorkItemRow | undefined => db.workItem(id),

    /**
     * `instanceId`'s stop at its account's limit began, changed or ended:
     * its live item goes out again, its chip saying so.
     */
    stallChanged(instanceId: string): void {
      const [row] = db.getInstancesByIds([instanceId]);
      const item = row ? itemOf(row) : undefined;
      if (item && LIVE.has(item.state)) {
        publish(summaryOf(item));
      }
    },

    /** An ask of session `instanceId` opened, moved or ended: the item whose work it checks goes out again, its chip saying what the check waits on. */
    checkMoved(instanceId: string): void {
      const [row] = db.getInstancesByIds([instanceId]);
      const parent = hubParentOf(row?.parentInstanceId);
      const item =
        parent?.kind === "verifier" ? db.workItem(parent.itemId) : undefined;
      if (item && LIVE.has(item.state)) {
        publish(summaryOf(item));
      }
    },

    /** Delegates handed to another session (control.ts): each one's items and queued follow-ups go out again, to its new parent's tray and off the old one's. */
    handedOver(delegates: readonly string[]): void {
      const moved = new Set(delegates);
      const parents = new Set(
        db
          .getInstancesByIds([...delegates])
          .flatMap((row) => itemOf(row)?.parentInstanceId ?? [])
      );
      // They stand on the new parent's plan from here.
      for (const parent of parents) {
        placeOnSteps(parent);
      }
      for (const row of db.getInstancesByIds([...delegates])) {
        const item = itemOf(row);
        if (item) {
          publish(summaryOf(item));
        }
      }
      for (const item of db.workItemsOfParents([...parents])) {
        if (moved.has(item.instanceId)) {
          publish(summaryOf(item));
        }
      }
      for (const queued of db.queuedWorkItems()) {
        if (parents.has(queued.parentInstanceId)) {
          publish(queuedSummaryOf(queued));
        }
      }
    },

    placeOnSteps,

    /** One item as its tray reads it (a tray's Retry answers with it). */
    summary(id: string): WorkItemSummary | undefined {
      const item = db.workItem(id);
      return item ? summaryOf(item) : undefined;
    },

    /** Whether the session's work item is over: done, failed or cancelled. */
    over(row: InstanceRow): boolean {
      const item = itemOf(row);
      return item !== undefined && !LIVE.has(item.state);
    },

    /**
     * The workspace a session's spawn is bounded to: every spawn of a work
     * item's session — a restore, a revive, a relaunch — carries it, so no
     * way back into a session runs its commands outside the boundary.
     */
    workspaceOf(row: InstanceRow): WorkspaceRef | undefined {
      const item = itemOf(row);
      const [workspace] = item ? db.workspacesNamed(item.workspaceId) : [];
      return workspace ? boundaryOf(workspace) : undefined;
    },

    spawnPlace,

    worksIn,

    /**
     * A launch of session `row` is granted, its machine having read that it
     * works in `workplace` when its spawn had no word. The first launch's
     * reading is where the session was started, whatever stood there before,
     * and is kept; a later one's is weighed ({@link keepWorkplace}).
     */
    launchGranted(
      row: NonNullable<ReturnType<DbShape["ownedInstance"]>>,
      workplace: SessionWorkplace | undefined
    ): void {
      const read = row.workItemId ? undefined : workplace;
      if (!db.noteLaunched(row.id, read) && read) {
        keepWorkplace(row, read);
      }
    },

    keepWorkplace,

    /**
     * Whether a session runs where its work item placed it: a delegate, in
     * its workspace, or, asked for `host`, in the folder its brief names. Not
     * a run the hub itself started on the host (an orchestrator routine's, a
     * project event's: triggers.ts, dispatch.ts), which works on the
     * project's repository as any session does, in a folder of its own.
     */
    delegatedPlace(row: InstanceRow): boolean {
      const item = itemOf(row);
      const [workspace] = item ? db.workspacesNamed(item.workspaceId) : [];
      return (
        !!item &&
        !(
          workspace &&
          isHostFolder(workspace) &&
          isHubParent(item.parentInstanceId)
        )
      );
    },

    /** A machine says how far a new workspace's cut is, and what that is for the session that waits for it (workspaces.ts). */
    cutting: workspaces.cutting,
    gettingStores: workspaces.gettingStores,
    /** {@link holdsProjectOn}: whether a machine holds a delegate workspace of a project, one of its places. */
    holdsProjectOn: workspaces.holdsProjectOn,

    /**
     * The workspace whose own copy on `machineId` holds `path` (its clone,
     * or a folder inside it), with the project its work belongs to: its
     * newest item's.
     * Undefined when `path` is in no workspace's copy. A Linux view's path
     * is the person's folder ({@link ownCopy}), placed as that folder is.
     */
    workspaceHolding(
      machineId: string,
      path: MachinePath
    ): { projectId: string | undefined } | undefined {
      const [workspace] = clonesHolding(machineId, path);
      if (!workspace) {
        return undefined;
      }
      const [item] = db.workItemsIn(workspace.id);
      return { projectId: item?.projectId ?? undefined };
    },

    /** Workspace `id` as a spawn or a stage is bounded to it; undefined when no workspace has that id. */
    workspaceRef(id: string): WorkspaceRef | undefined {
      const workspace = db.workspacesNamed(id).find((one) => one.id === id);
      return workspace ? boundaryOf(workspace) : undefined;
    },

    /**
     * What a held workspace holds that is nowhere else, as its machine read
     * it once its boundary was closed ({@link HeldWork}). The problem for one
     * that is not held: what a workspace holds is read as it is settled,
     * never while its boundary may run.
     */
    async held(needle: string) {
      const workspace = workspaces.namedWorkspace(needle);
      if (workspace instanceof ElysiaStatus) {
        return workspace;
      }
      if (!workspaces.isHeld(workspace)) {
        return problem(409, {
          code: "workspace-not-held",
          detail: `Workspace ${shortId(workspace.id)} is ${workspace.state}, not held: what a workspace holds is read on its machine once its work has ended and its boundary is closed, and kept with it while it is held.`,
        });
      }
      return workspaces.heldWork(
        workspace,
        await workspaces.folderCopyNow(workspace)
      );
    },

    /**
     * What the workspace of session `instanceId`'s item holds that is on no
     * remote ({@link Unlanded}, read by workspaces.ts `unlandedOf`); undefined for a
     * session with no item. Throws the machine's words when git cannot say.
     */
    async unlanded(instanceId: string): Promise<Unlanded | undefined> {
      const [row] = db.getInstancesByIds([instanceId]);
      const item = row ? itemOf(row) : undefined;
      if (!item) {
        return;
      }
      const read = await workspaces.unlandedOf(item.workspaceId);
      return read && { ...read, live: LIVE.has(item.state) };
    },

    /** Every held workspace, with what it holds and where ({@link HeldWork}), newest first. */
    heldWorkspaces: (): HeldWork[] =>
      db
        .heldWorkspaces()
        .filter(workspaces.isHeld)
        .map((one) => workspaces.heldWork(one)),

    /** Each workspace whose work is over that another session alone keeps (workspaces.ts `guestOf`), with that session's link. */
    keptForGuests: (): GuestKept[] =>
      db.guestWorkspaces().flatMap((workspace) => {
        const guest = workspaces.guestOf(workspace);
        return guest
          ? [
              {
                machine: machineName(db, workspace.machineId),
                session: sessionLink(guest.id, boardTitle(guest)),
                workspaceId: workspace.id,
              },
            ]
          : [];
      }),

    /** The sweep's look at the workspaces on a machine (workspaces.ts `settleOn`). */
    settleOn: workspaces.settleOn,

    closingAt: workspaces.closingAt,

    /** A workspace a design is opened from cut again when it went, or why it can't come back (workspaces.ts `revive`). */
    revive: workspaces.revive,

    /** A design's build, its workspace standing while it runs (workspaces.ts `whileBuilt`). */
    whileBuilt: workspaces.whileBuilt,

    /** The workspace what a workspace served is opened in now (workspaces.ts `openedIn`). */
    openedIn: workspaces.openedIn,

    /** Why what a workspace served can't come back as it is opened, from the hub's records alone; null when it can (workspaces.ts `wontComeBack`). */
    wontComeBack: workspaces.wontComeBack,

    /**
     * The workspace of session `instanceId`'s item settled soon
     * (workspaces.ts `settleSoon`), and its own folder (own-folder-settle.ts):
     * it went to sleep, stopped, failed or was deleted, so it may hold
     * neither any longer.
     */
    settleFor(instanceId: string): void {
      const [row] = db.getInstancesByIds([instanceId]);
      const item = row ? itemOf(row) : undefined;
      if (item) {
        workspaces.settleSoon(item.workspaceId);
      }
      if (row) {
        workspaces.settleFolderOf(row.id);
      }
      // Deleted, it left its own folder behind as a workspace of its id.
      const [left] = db.workspacesNamed(instanceId);
      if (left?.id === instanceId && isSessionFolder(left)) {
        workspaces.settleSoon(left.id);
      }
    },

    /**
     * A place's stage clone, as its machine says it is cut and in step
     * (core `StageCloneFrame`), filed as a workspace of the stage kind: a new
     * row, or one archived or held made active again (a sheet after it
     * retired cut it again). `createdBy` is a session working in the place.
     * In its turn, so no settle of it runs meanwhile.
     */
    fileStageClone(
      machineId: string,
      frame: StageCloneFrame,
      createdBy: string
    ): Promise<void> {
      return workspaces.inWorkspaceTurn(frame.id, () => {
        workspaces.fileStage(machineId, frame, createdBy);
        return Promise.resolve();
      });
    },

    /**
     * The clone a stage of `key` ran in settled soon (workspaces.ts
     * `settleSoon`): it slept, and with it its hold. A place's (`key` its
     * place's id) is its stage clone; any other's, the workspace `key` is.
     */
    settleStagesOf(key: string): void {
      switch (workspaceIdKindOf(key)) {
        // A design folder's boundary is the stage's own, no workspace row's: nothing settles.
        case "design":
          return;
        case "clone":
        case undefined: {
          const [workspace] = db.workspacesNamed(key);
          if (workspace?.id === key && workspace.state === "active") {
            workspaces.settleSoon(workspace.id);
          }
          return;
        }
        case "place":
          break;
      }
      const [workspace] = db.workspacesNamed(stageCloneId(key));
      const member = workspace && workspaceOf(workspace);
      if (
        member?.kind === "stageClone" &&
        member.place === key &&
        member.row.state === "active"
      ) {
        workspaces.settleSoon(workspace.id);
      }
    },

    /**
     * Archives a workspace now, a person's or a session's hand on it: its
     * sessions are ended, then its machine kills the boundary with every
     * process in it, never starting one, reads on the host what the clone
     * holds that is nowhere else, and deletes the clone. Refused while an
     * item there is live — stop it first — and for a workspace already
     * archived. A clone that holds work that is nowhere else is kept and the
     * workspace held (workspaces.ts `holdsWorkWords`), unless `discard`
     * clears it (workspaces.ts `closeWorkspace`): its machine saves that to
     * a carry before it deletes anything, and it is made again with it when
     * its session goes on. `by`, who asks: a session's id, the person, or
     * the hub.
     */
    async archive(
      needle: string,
      {
        by = "hub",
        discard = false,
        anyway = false,
      }: {
        /** The person confirmed it, knowing what still waits on him ({@link waiting}). */
        anyway?: boolean;
        by?: string;
        discard?: boolean;
      } = {}
    ) {
      const workspace = workspaces.namedWorkspace(needle);
      if (workspace instanceof ElysiaStatus) {
        return workspace;
      }
      // In its turn: no settle, bundle or read meets this close.
      return await workspaces.inWorkspaceTurn(workspace.id, () =>
        workspaces.archiveNow(
          needle,
          { by, clears: discard },
          anyway ? undefined : workWords.servesWaitingConfirm
        )
      );
    },

    /**
     * What workspace `needle` serves that waits on the person
     * (workspaces.ts `waitingFrom`), each by its id and title: what an archive or
     * discard of it waits on, which the person's confirm names and an
     * approval ask shows.
     */
    waiting(needle: string) {
      const workspace = workspaces.namedWorkspace(needle);
      if (workspace instanceof ElysiaStatus) {
        return workspace;
      }
      const waiting: { id: string; title: string }[] = workspaces
        .waitingFrom(workspace)
        .map((row) => ({
          id: row.id,
          title: row.title,
        }));
      return waiting;
    },

    discardable: (from: string, needle: string) =>
      workspaces.discardable(from, needle),

    /**
     * `discard_workspace` from session `from`: {@link archive} with
     * `discard`, for a workspace that session decides (workspaces.ts
     * `decides`). Refused while
     * what it serves waits on the person, in words that give the session
     * its two ways forward, unless `approved`: the person approved that
     * session's ask to discard it anyway (server.ts, the approve ask's run).
     */
    async discardFor(
      from: string,
      needle: string,
      { approved = false }: { approved?: boolean } = {}
    ) {
      const workspace = workspaces.discardable(from, needle);
      if (workspace instanceof ElysiaStatus) {
        return workspace;
      }
      return await workspaces.inWorkspaceTurn(workspace.id, () =>
        workspaces.archiveNow(
          workspace.id,
          { by: from, clears: true },
          approved ? undefined : workWords.servesWaiting
        )
      );
    },

    /**
     * A session's delegates: the items it delegated, and only those — live
     * work, what ended (done, cancelled or failed) within the tray's hold
     * and, `onPlan`, every ended one that stands on a step of its present
     * plan — and its delegations still queued for owned files. A tray draws
     * all it is answered, so it is never answered the older ended ones
     * unasked. A project's conversation co-parents its
     * project's items (it may reopen them, hand them files, withdraw their
     * queue), but its tray holds what it made: read as the project's, a new
     * Caw conversation opened under "+8 · 101 failed" made by the
     * conversations before it and every other session in the project.
     */
    delegatesOf: (sessionId: string, onPlan: boolean): WorkItemSummary[] => {
      const items = db
        .delegatedItemsOf(sessionId, {
          onPlan,
          since: new Date(Date.now() - TRAY_HOLD_MS),
        })
        .filter((item) => item.instanceId !== sessionId)
        .map(summaryOf);
      const queued = db
        .queuedWorkItems()
        // One that has filed its item is that item, just before it leaves the queue.
        .filter((row) => !db.workItem(row.id))
        .filter((row) => row.parentInstanceId === sessionId)
        .map((row) => queuedSummaryOf(row));
      return [...items, ...queued].sort((a, b) => a.createdAt - b.createdAt);
    },
  };
};

export type WorkItems = ReturnType<typeof createWorkItems>;
