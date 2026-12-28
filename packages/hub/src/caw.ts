/**
 * A project's conversation (Projects spec §5.3, §5.6; the one-session
 * build): a session like any other, whose scope is its project. Its project
 * names it (`projects.conversation_instance_id`), and Caw is its name and
 * face on the project's page.
 *
 * - **A switch per project** (`projects.caw`): whether triggers on the
 *   project's things start sessions (triggers.ts). Your words reach the
 *   conversation on or off. Off, what it started still runs or stops as you
 *   choose ({@link turnOff}), and what arrives is held on the project until
 *   it is on again.
 * - **Started by the hub when an event needs one**: in the folder the
 *   project's work runs in now (work-place.ts), else in a folder of its own
 *   ({@link CawDeps.leadHome}), where it talks and no work starts. A plain spawn in the
 *   project, in the permission mode its trigger's layers name
 *   ({@link modeFor}: the event route's, the routine's, the project's, the
 *   fleet's), else the one you last chose for its harness on that machine.
 *   A start that fails says why on the project's head until one goes.
 * - **The person's words, and the reports of what it started** (tsk-310;
 *   the owner's card "Where triggers go"): what the person types to Caw
 *   (the panel, the phone, a view's ask, a project's first words) is one send
 *   through the one send path ({@link Caw.tell}), its context line
 *   ({@link eventContext}) in the send's reminder after their words. A
 *   delegate it started reports to it as any delegate reports to its
 *   parent, whatever its size. Every other trigger (a comment, the
 *   person's approval of a task, a pin, a card, a routine's run or report,
 *   an inbound event) goes
 *   through the trigger router (triggers.ts) and never reaches it.
 * - **Notes of the chat's own acts**: the outcome of what the person's chat
 *   with Caw did (a project made, a setting changed, a type proposal
 *   answered, a view drafted) is a line in its transcript, waking nobody
 *   ({@link Caw.noteOwnAct}). Nothing the hub writes about a project's
 *   thing is: a routine's or task's lines go on its thread, an offer to
 *   Needs you (offers-waiting.ts).
 * - **Views**: a session drafts a view with `view_draft` (views.ts), an
 *   OpenUI Lang program written to the prompt generated from CawCo's library
 *   (openui.ts `VIEW_PROMPT`, which `view_guide` answers; the project-view
 *   skill says how); you keep or discard it. Asked for from a page's end, the draft stands on that page as
 *   a proposed block (blocks.ts).
 * - Each project shows its conversation's spend: what every session of
 *   origin `project` has cost, from the usage buckets budgets already read.
 */

import { accountNameAmong, CLAUDE_PROVIDER } from "@cawco/core/accounts";
import {
  BLOCK_PAGE_TITLES,
  BLOCK_PAGES,
  type BlockPage,
  viewTitle,
} from "@cawco/core/blocks";
import { FILE_REF } from "@cawco/core/comments/model";
import type { ConnectionView } from "@cawco/core/connections";
import type { HubEnvelope } from "@cawco/core/envelopes";
import {
  ACT_ORIGIN,
  type ARTIFACT_ORIGIN,
  descriptorOf,
  HARNESSES,
  type HarnessKind,
  harnessNamed,
  type PLAN_ORIGIN,
} from "@cawco/core/harness/kinds";
import {
  modeOn,
  modeUnchosen,
  type OfferedMode,
} from "@cawco/core/harness/modes";
import { traitsOf } from "@cawco/core/harness/traits";
import { contextLines } from "@cawco/core/injected";
import type { MachinePath } from "@cawco/core/machine-path";
import type { OutsiderRule } from "@cawco/core/outsiders";
import {
  CAW_NO_MACHINE,
  type CawFreeWay,
  type CawInitiated,
  type CawModeInEffect,
  type CawRunning,
  type CawStart,
  type ProjectConversationView,
  type ProjectNote,
  type ProjectSpend,
} from "@cawco/core/project-conversation";
import { SUGGESTIONS_FILE } from "@cawco/core/project-suggestions";
import type { InstanceRow, SpawnPayload } from "@cawco/core/protocol";
import { projectLink } from "@cawco/core/references";
import type { RelayProvider } from "@cawco/core/relays";
import type { NeutralOrigin } from "@cawco/core/session-messages";
import type { StartRefusal } from "@cawco/core/start-check";
import type { StartFix } from "@cawco/core/start-fix";
import { unhandled } from "@cawco/core/unhandled";
import { VIEW_TOOLS } from "@cawco/core/views";
import { areaWords } from "@cawco/core/words/areas";
import { noticeWords } from "@cawco/core/words/notices";
import { projectWords } from "@cawco/core/words/project";
import { conversationWords } from "@cawco/core/words/project-conversation";
import { triggerWords } from "@cawco/core/words/triggers";
import type { WorkspaceRef } from "@cawco/core/workspace/controls";
import { Elysia, ElysiaStatus, problem, t } from "elysia";
import { z } from "zod";
import type { Blocks } from "./blocks";
import type { CawAskShape } from "./caw-ask";
import { topsAtCaw } from "./caw-own";
import type { CawRunsOnOf } from "./caw-runs-on";
import type { DbShape } from "./db";
import type { ProjectRow } from "./db/projects";
import type { StoredSendRefusal } from "./db/stored-types";
import { boardTitle } from "./labels";
import type { createLeadHome } from "./lead-home";
import { awayProblem } from "./machine-answers";
import { defineTool, type McpTool, sentence } from "./mcp-tool";
import { personsTier } from "./memory";
import { VIEW_PROMPT } from "./openui";
import { placeRefOf } from "./place-ref";
import {
  folderReadDetailed,
  folderReadWords,
  folderWrittenWords,
  viewDraftedWords,
  viewQueryWords,
} from "./presenters/project";
import type { Caps } from "./project-caps";
import { typeFileProblem } from "./project-delegate-types";
import type { createProjectEdits } from "./project-edit";
import {
  FOLDER_CONTENT_LIMIT,
  FOLDER_ENCODINGS,
  folderContent,
  folderPath,
  listFolder,
  readFolderPage,
  writeFolderFile,
} from "./project-folder";
import type { ProjectStops } from "./project-stops";
import { suggestionsUnfit } from "./project-suggestions";
import type { AnyProblem, ProblemsOf } from "./refusal";
import type { CawToolName } from "./roles";
import { continueBody } from "./routes/session-bodies";
import {
  SETUP_CARDS,
  SETUP_PARTS,
  type SetupFacts,
  type SetupPart,
  setupFactsWords,
  shippedTemplates,
} from "./setup";
import type { SpawnProblem } from "./spawn-problems";
import { readStages } from "./stages";
import { readAttached } from "./task-attached";
import { MODE, stagesFileOf } from "./tasks";
import {
  type Carried,
  EVENT_SKILLS,
  type EventKind,
  type TriggerEvent,
} from "./trigger-event";
import type { TypeProposals } from "./type-proposals";
import type { Views } from "./views";
import type { WorkItems } from "./work-items";
import { budgetOf } from "./work-limits";
import type { WorkPlaces } from "./work-place";

/**
 * Where a view asked for from a page's end stands once drafted: that page,
 * at `position` in its order (null: its end).
 */
export interface ViewPlace {
  page: BlockPage;
  position: number | null;
}

/** The harness a change names, refused when CawCo runs none of that name; undefined when it names none. */
const harnessOf = (asked: string | undefined) =>
  asked === undefined
    ? undefined
    : (harnessNamed(asked) ??
      problem(400, {
        code: "caw-harness-unknown",
        detail: `CawCo runs no harness called ${asked}.`,
      }));

/**
 * The model Caw runs after a change: the one it names (blank is the
 * harness's default), else none on a new harness (its models are its own),
 * else the one he had.
 */
const modelAfter = (
  had: string | null,
  asked: string | null | undefined,
  rehomed: boolean
): string | null => {
  if (asked !== undefined) {
    return asked?.trim() || null;
  }
  return rehomed ? null : had;
};

/** A fleet-watch triage run's denied tools on `harness` (its descriptor's `boardOnlyDenied`): the board alone. */
const boardOnlyDenied = (harness: string): readonly string[] => {
  const named = harnessNamed(harness);
  if (!named) {
    throw new Error(
      `Fleet-watch triage does not run on ${harness}: it cannot be fenced to CawCo's tools alone.`
    );
  }
  return descriptorOf(named).boardOnlyDenied;
};

/** A trim run's denied tools on `harness` (its descriptor's `trimmerDenied`); refused on one that cannot fence it. */
const trimmerDenied = (harness: string): readonly string[] => {
  const named = harnessNamed(harness);
  if (!named) {
    throw new Error(
      `The unused skills and servers routine does not run on ${harness}: it cannot be fenced to CawCo's tools alone.`
    );
  }
  return descriptorOf(named).trimmerDenied;
};

/**
 * Whether `row` is its project's conversation: the session the project's
 * events reach, which its project's row names (`conversation_instance_id`). In every
 * other way it is a worker like any other.
 */
export const isProjectConversation = (
  row: Pick<InstanceRow, "id" | "projectId">,
  conversationOf: (projectId: string) => string | null
): boolean => !!row.projectId && conversationOf(row.projectId) === row.id;

/**
 * A spawn as it reaches a machine: an overseer row's (a fleet-watch triage
 * run, fleet-watch.ts) denies the board-only list; a trimmer row's (a run
 * of the unused skills and servers routine) that and the web, whatever else it denies.
 * Each says it is fenced ({@link SpawnPayload.fence}): CawCo's MCP server
 * and no other. Any other row's spawn says it is not, whatever its caller
 * sent.
 */
export const fencedSpawn = (
  payload: SpawnPayload,
  row: Pick<InstanceRow, "role">,
  harness: string
): SpawnPayload => {
  const { fence: _callerFence, ...asked } = payload;
  let denied: readonly string[];
  if (row.role === "overseer") {
    denied = boardOnlyDenied(harness);
  } else if (row.role === "trimmer") {
    // A trim run reads the hub's count and asks; nothing else.
    denied = trimmerDenied(harness);
  } else {
    return asked;
  }
  return {
    ...asked,
    fence: true as const,
    denyTools: [...new Set([...(asked.denyTools ?? []), ...denied])],
  };
};

/**
 * A clean session's spawn (core `SpawnPayload.clean`), on every launch of
 * its row: said clean, so its machine starts its harness without the
 * instruction context; fenced, so it takes CawCo's MCP server and no other
 * (no fleet server, no placed hook, no fleet settings, no MCP config of the
 * person's); and with no skills, its delegate type's among them.
 */
export const cleanSpawn = ({
  skills: _skills,
  ...payload
}: SpawnPayload): SpawnPayload => ({ ...payload, clean: true, fence: true });

/**
 * The place a sheet's stage is named by for a session with no workspace of
 * its own (live components): a place over the folder it works in, on its
 * machine. The machine runs the stage in that place's stage clone (agent stage-clone.ts):
 * a clone of the checkout at its HEAD with its uncommitted changes, kept in
 * step with it, in a boundary of its own, so the toolchain writes its own
 * tree and never the person's, while the session's own commands stay on the
 * host. Its id names the machine and folder ({@link placeRefOf}), so every
 * session there shares one stage.
 */
export const stagePlaceRef = (
  row: Pick<InstanceRow, "machineId" | "cwd">
): WorkspaceRef => placeRefOf(row.machineId, row.cwd);

/** What every event says of itself: its kind, and what triggered it in words with its link. */
interface EventBase {
  /** What rode with it (pictures, files). */
  carried?: Carried;
  kind: EventKind;
  /** What triggered it, a phrase with its link: "the routine [Nightly](…), its 09:00 run". */
  trigger: string;
}

/**
 * The person's words from another place (their phone, a page's ask): the
 * message is `words` and nothing else, drawn as theirs. Its context
 * ({@link eventContext}) and `note`, CawCo's word on what the agent needs
 * beside them, ride in the send's reminder after the words (core
 * `NeutralUserMessage.reminder`). It reaches the conversation on or off.
 */
export interface YourWords extends EventBase {
  by: "you";
  /** CawCo's word to the agent beside the words: facts, never a procedure (that is the kind's skill). */
  note?: string;
  words: string;
}

/**
 * One of the person's acts that carries none of their words (a project made
 * from an offer set up, marks on an artifact whose session ended, a plan's
 * change, a decision page's Make tasks), told in CawCo's words on the
 * `system` origin `origin` names, which wakes as their words do (core
 * `byPerson`): drawn as CawCo's notice, its line `origin.line` or its kind's.
 * Its context rides in the send's reminder, so a notice the transcript reads
 * by its opening tag (an artifact's) still opens the message. It reaches
 * the conversation on or off.
 */
export interface YourAct extends EventBase {
  by: "act";
  origin: { line?: string; name: PersonsActOrigin };
  text: string;
}

/** The `system` origins of the person's acts (core `byPerson`). */
export type PersonsActOrigin =
  typeof ACT_ORIGIN | typeof ARTIFACT_ORIGIN | typeof PLAN_ORIGIN;

/**
 * What the project's conversation hears, as one send to its session
 * ({@link Caw.tell}): the person's words ({@link YourWords}) or acts
 * ({@link YourAct}), on or off, waking it stopped. Only {@link YourWords} is
 * drawn as the person's. Every other trigger is the router's (triggers.ts).
 */
export type ProjectEvent = YourWords | YourAct;

/**
 * The two lines every event's send carries: the conversation's project, what
 * triggered it, and the skill for its kind. Never a folder: the session is
 * started from the project's checkout and works in one of its own.
 */
export const eventContext = (
  project: { id: string; name: string },
  kind: EventKind,
  trigger: string
): string =>
  contextLines(
    projectLink(project.id, project.name),
    trigger,
    kind.replaceAll("-", " "),
    EVENT_SKILLS[kind]
  );

/**
 * One send as it goes to the conversation's session: its content (the
 * person's words alone, or CawCo's text), the origin it is drawn by, the
 * reminder that rides after it, a routine's run, and what it carries.
 */
interface Said {
  carried?: Carried;
  content: string;
  origin: NeutralOrigin;
  reminder?: string;
}

/** `event` as it is said to a session of `project` ({@link Said}). */
const saidOf = (
  project: { id: string; name: string },
  event: ProjectEvent
): Said => {
  const context = eventContext(project, event.kind, event.trigger);
  const carried = event.carried ? { carried: event.carried } : {};
  switch (event.by) {
    case "you":
      return {
        ...carried,
        content: event.words,
        origin: { kind: "human" },
        reminder: event.note ? `${context}\n\n${event.note}` : context,
      };
    case "act":
      return {
        ...carried,
        content: event.text,
        origin: { kind: "system", ...event.origin },
        reminder: context,
      };
    default:
      return unhandled("project event", event);
  }
};

const STAGES_FILE = "stages.md";
/** A project's delegate types: a write there is a proposal the person approves (type-proposals.ts `proposeType`). */
const DELEGATES_DIR = "delegates/";

/** stages.md as Caw writes it, refused with what does not read; undefined when it reads. */
const stagesRead = (body: string | Uint8Array) => {
  const reading = readStages(
    typeof body === "string" ? body : new TextDecoder().decode(body)
  );
  return reading.ok
    ? undefined
    : problem(422, {
        code: "caw-stages-unfit",
        detail: `stages.md was not written: ${reading.problems.join(" ")}`,
      });
};

/**
 * A `delegates/` write's text, refused when it is bytes; with the setup
 * page's Send as its approval (`approved`), refused too when it makes no
 * whole type, as an approved proposal is (type-proposals.ts `proposeType`).
 */
const typeText = (
  rel: string,
  body: string | Uint8Array,
  approved: boolean
) => {
  if (typeof body !== "string") {
    return problem(422, {
      code: "caw-delegate-type-bytes",
      detail: `${rel} was not ${approved ? "written" : "proposed"}: a delegate type is text, not bytes.`,
    });
  }
  const misfit = approved ? typeFileProblem(rel, body) : undefined;
  if (misfit) {
    return problem(422, {
      code: "caw-delegate-type-unfit",
      detail: `${rel} was not written: ${misfit}`,
    });
  }
  return body;
};

/** Statuses a conversation cannot be woken from: its row is gone for good. */
const GONE: ReadonlySet<string> = new Set(["discarded"]);

/** What a thrown error says. */
const errorWords = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** Why a send went nowhere when its record names no reason. */
const NOT_TAKEN = "Its session didn't take the message.";

export interface CawDeps {
  /** Puts the person's words on the conversation's going on from a summary where that is the decision, and answers it (caw-ask.ts `continued`). */
  readonly askContinued: CawAskShape["continued"];
  /** Stands a draft a session writes for a page there, as a proposed block (blocks.ts). */
  readonly blocks: Pick<Blocks, "propose">;
  /** The project's spend cap and the fleet's default for it (project-caps.ts). */
  readonly caps: Pick<Caps, "capOf" | "quiets">;
  readonly db: Pick<
    DbShape,
    | "accounts"
    | "areas"
    | "cawMode"
    | "cawSpentSince"
    | "chosenMode"
    | "getInstancesByIds"
    | "ingress"
    | "listProjects"
    | "conversationOf"
    | "project"
    | "projectNotes"
    | "projectSpend"
    | "routines"
    | "sendRecord"
    | "setCawMode"
    | "setProjectCaw"
    | "spendOnCap"
    | "taskHeads"
    | "taskIndex"
    | "updateWorkItem"
    | "workItem"
  >;
  /** Why a decision page's path holds no file: its page is not decided yet, or there is none by its name (decisions.ts `missing`). */
  readonly decisionMissing: (
    projectId: string,
    path: string
  ) => Promise<AnyProblem | undefined>;
  /**
   * Ends a session and deletes it, as a session nothing was said in is
   * deleted (server.ts `DELETE /api/instances/:id`): a start of the
   * conversation whose words did not go leaves nothing standing.
   */
  readonly discard: (instanceId: string) => void;
  /** Ends a session (the conversation, when its harness or model moves). */
  readonly end: (instanceId: string) => void;
  /** The project's folder changed under its tasks (stages.md, a task file). */
  readonly folderChanged: (projectId: string) => void;
  /** OpenCode's free model on a machine where nobody is signed in (caw-runs-on.ts). */
  readonly freeWay: (machineId: string) => CawFreeWay | null;
  /** What a task's comment carries (its path, `/api/files/<sha256>`), copied to the inputs folder of session `to`, which reads it there (work-items.ts `handItself`): where it is. */
  readonly handItself: WorkItems["handItself"];
  /**
   * Where the conversation starts while no folder of the project is online:
   * one of its own (lead-home.ts); undefined while no machine is.
   */
  readonly leadHome: ReturnType<typeof createLeadHome>;
  /** The machines online now, and the name CawCo shows a machine by. */
  readonly machines: {
    name: (machineId: string) => string;
    online: () => string[];
  };
  /** A project note placed in a conversation's transcript as it is written (session-notes.ts `noteProject`). */
  readonly noted: (
    instanceId: string,
    note: { at: number; id: string; note: ProjectNote }
  ) => void;
  /** Whether a machine is connected now; without one, whether any is. */
  readonly online: (machineId?: string) => boolean;
  /** Every dashboard and the app read the projects again: the switch, harness, model or conversation moved. */
  readonly projectsChanged: () => void;
  /**
   * A `folder_write` of a `delegates/` file, parked as the person's proposal
   * and drawn at the call `toolUseId` (type-proposals.ts `proposeType`): nothing is
   * committed until they approve it.
   */
  readonly proposeType: TypeProposals["proposeType"];
  /**
   * Renames the project as the dashboard's rename does (project-edit.ts
   * `edit`), every client reading it again; answers the name as kept, or
   * the edit's problem.
   */
  readonly rename: (
    projectId: string,
    name: string
  ) => Promise<
    | string
    | ProblemsOf<ReturnType<ReturnType<typeof createProjectEdits>["edit"]>>
  >;
  /** What a project's Caw runs on, on a machine where one is named (caw-runs-on.ts). */
  readonly runsOn: CawRunsOnOf;
  /** Delivers one message to a session through the hub's one send path: its record, `pending` when the hub took it, else why not. */
  readonly send: (envelope: HubEnvelope<"send">) => {
    reason: string | null;
    refusal: StoredSendRefusal | null;
    state: string;
  };
  /**
   * Starts the project's conversation as any session starts (server.ts
   * `spawnSession`): in the mode its payload names ({@link modeFor}), else
   * the one you last chose for its harness on that machine. Answers the
   * folder it runs in, or why it did not start.
   */
  readonly spawn: (
    machineId: string,
    payload: SpawnPayload
  ) => Promise<MachinePath | SpawnProblem>;
  /**
   * Why the hub would refuse `start` in the project now, its press's own
   * checks run alone and nothing started (server.ts `checkStarts`);
   * undefined when it would take it.
   */
  readonly startRefusal: (
    start: CawStart,
    projectId: string
  ) => Promise<StartRefusal | undefined>;
  /**
   * A project's forget stop path (project-stops.ts): its running sessions as
   * a tree, and their stop, each end reported as `project.stop` once its
   * machine confirms it (or deferred to an away machine's next register).
   */
  readonly stops: {
    running: (
      projectId: string
    ) => Omit<CawRunning, "kind" | "taskId" | "taskTitle">[];
    stop: ProjectStops["stop"];
  };
  /**
   * The project's trigger switch moved. On, what was held while it was off
   * goes to one fresh session (triggers.ts `rerunHeld`); off, what it holds
   * says he sleeps (`heldWhyMoved`).
   */
  readonly switched: (projectId: string, on: boolean) => void;
  /** A trigger on a thing of the project, to the router (triggers.ts `routeQuietly`). */
  readonly trigger: (projectId: string, event: TriggerEvent) => void;
  /**
   * A session's turn ended (routines.ts `turnEnded`): the conversation runs
   * whose wake it read and that it gave no result fail, `why` when it is
   * not the plain end of a turn. `gone`, the project whose conversation it
   * was, when the session itself is over.
   */
  readonly turnEnded: (instanceId: string, why?: string, gone?: string) => void;
  /**
   * Writes drafted views, answers the view tools, and reads a kept view to
   * change (views.ts).
   */
  readonly views: Pick<Views, "draft" | "kept" | "query" | "view">;
  /** Where the project's work would run now (work-place.ts). */
  readonly workPlaces: Pick<WorkPlaces, "now">;
}

/** The project's switches and mode after a change: each it names, the rest as they stand. */
const switchesAfter = (
  project: ProjectRow,
  change: {
    attemptsHearComments?: boolean;
    changesSettings?: boolean;
    hearsTasks?: boolean;
    mode?: OfferedMode | null;
    outsiders?: OutsiderRule;
  }
) => ({
  mode: change.mode === undefined ? project.cawMode : change.mode,
  hearsTasks: change.hearsTasks ?? project.hearsTasks,
  attemptsHearComments:
    change.attemptsHearComments ?? project.attemptsHearComments,
  changesSettings: change.changesSettings ?? project.cawChangesSettings,
  outsiders: change.outsiders ?? project.outsiders,
});

/** Why a project's conversation could not start, and what puts it right ({@link createCaw} `startProblems`). */
interface StartProblem {
  checked: boolean;
  fix?: StartFix;
  why: string;
}

/** A start the hub's check refused, as a project keeps it. */
const checkedProblem = ({ fix, words }: StartRefusal): StartProblem => ({
  checked: true,
  why: words,
  ...(fix ? { fix } : {}),
});

export const createCaw = ({
  askContinued,
  blocks,
  caps,
  switched,
  trigger,
  db,
  decisionMissing,
  handItself,
  discard,
  end,
  folderChanged,
  freeWay,
  leadHome,
  machines,
  noted,
  online,
  projectsChanged,
  proposeType,
  rename,
  runsOn,
  send,
  spawn,
  startRefusal,
  stops,
  turnEnded,
  views,
  workPlaces,
}: CawDeps) => {
  /** Conversations being started now, by project: one start per project at a time. */
  const starting = new Map<string, ReturnType<typeof startConversation>>();
  /** The session each start in {@link starting} is making, by project, once its id is minted. */
  const startingIds = new Map<string, string>();

  const projectOf = (projectId: string) =>
    db.project(projectId) ??
    problem(404, {
      code: "caw-project-unknown",
      detail: `The hub keeps no project ${projectId}.`,
    });

  const row = (id: string): InstanceRow | undefined =>
    db.getInstancesByIds([id])[0];

  /**
   * The project's conversation is now `instanceId` (null: none): its notes
   * written while it had none are its own now, and every dashboard and the
   * app read the projects again, whose rows name it.
   */
  const setConversation = (
    projectId: string,
    instanceId: string | null
  ): void => {
    db.setProjectCaw(projectId, { conversationInstanceId: instanceId });
    if (instanceId) {
      db.projectNotes.adopt(projectId, instanceId);
    }
    projectsChanged();
  };

  /** The project's conversation, when it has one the hub can still wake. */
  const standing = (project: ProjectRow): InstanceRow | undefined => {
    const current = project.conversationInstanceId
      ? row(project.conversationInstanceId)
      : undefined;
    return current &&
      current.projectId === project.id &&
      !GONE.has(current.status) &&
      online(current.machineId)
      ? current
      : undefined;
  };

  /** The folder the project's work runs in now (work-place.ts), when one can take it. */
  const folderFor = (
    project: ProjectRow
  ): { cwd: string; machineId: string } | undefined => {
    const place = workPlaces.now(project);
    return place.kind === "folder" ? place : undefined;
  };

  /**
   * Where the conversation starts: the folder the project's work runs in;
   * before it has one online, a folder of Caw's own ({@link
   * CawDeps.leadHome}). Talking cuts no workspace, so a project with no
   * folder still has its conversation; what it starts there is placed as any
   * work is, and waits for the person's folder (work-items.ts `placedFor`).
   */
  const placeFor = async (project: ProjectRow) => {
    const folder = folderFor(project);
    return folder
      ? { machineId: folder.machineId, cwd: folder.cwd }
      : await leadHome.place(project.id);
  };

  /** Why the conversation could not start for the project now, on or off, or null. */
  const problemOf = (project: ProjectRow): string | null => {
    if (standing(project) || folderFor(project)) {
      return null;
    }
    return online() ? null : CAW_NO_MACHINE;
  };

  /**
   * Why the project's conversation last failed to start, by project: its
   * head and his panel say it ({@link problemNow}). `checked`: the hub's own
   * check of the start refuses it too (an agent signed out, a folder gone),
   * so it is read again at each look and goes with its cause. Any other (its
   * machine failing it, its first words not taken) is what happened to that
   * one start, and stands until the next is asked for or what it starts on
   * changes.
   */
  const startProblems = new Map<string, StartProblem>();

  /**
   * The permission mode a start of the project's conversation takes for
   * `event`, the most specific set one: the event route's that delivered
   * it, its routine's, the project's in effect (its own, its area's, the
   * fleet's: db `inEffect`). Undefined: none is set, and {@link startOf}
   * says which it takes.
   */
  const modeFor = (
    project: ProjectRow,
    event: { route?: string; routine?: string } | undefined
  ): OfferedMode | undefined =>
    (event?.route ? db.ingress.route(event.route)?.mode : undefined) ??
    (event?.routine ? db.routines.get(event.routine)?.mode : undefined) ??
    project.inEffect.cawMode.value ??
    undefined;

  /**
   * The mode a start of the project's conversation takes when what starts
   * it names none (core {@link CawModeInEffect}), on `machineId`: the
   * project's in effect, else the one the person last chose for its harness
   * there, else Ask first. As its harness runs it (core `modeOn`).
   */
  const modeInEffect = (
    project: ProjectRow,
    machineId: string | undefined
  ): CawModeInEffect => {
    const { harness } = runsOn(project, machineId);
    const has = traitsOf(harness).permissionModes;
    const { from, value } = project.inEffect.cawMode;
    if (has.length === 0) {
      return { value: null, from: "default" };
    }
    if (value) {
      return { value: modeOn(value, has), from };
    }
    const chosen = machineId ? db.chosenMode(machineId, harness) : undefined;
    return chosen
      ? { value: chosen, from: "chosen" }
      : { value: modeUnchosen(has), from: "default" };
  };

  /**
   * How a start of the project's conversation goes, the one rule for the
   * hub's starts and the person's (his panel's first words,
   * project/conversation.ts on the dashboard; {@link CawStart}): where
   * ({@link placeFor}), on the project's harness and model, in `mode` (the
   * start's own, {@link modeFor}), else the one in effect there ({@link
   * modeInEffect}), none on a harness with none. Refused, in the words the project's head says it, while no machine is
   * online.
   */
  const startOf = async (
    project: ProjectRow,
    mode: OfferedMode | undefined
  ) => {
    const place = await placeFor(project);
    if (place instanceof ElysiaStatus) {
      return place;
    }
    if (!place) {
      return problem(409, { code: "caw-no-machine", detail: CAW_NO_MACHINE });
    }
    const { harness, model } = runsOn(project, place.machineId);
    const start: CawStart = {
      machineId: place.machineId,
      cwd: place.cwd,
      harness,
      model,
      permissionMode:
        traitsOf(harness).permissionModes.length === 0
          ? null
          : (mode ?? modeInEffect(project, place.machineId).value),
    };
    return start;
  };

  /**
   * One message to the conversation's session ({@link Said}). One that
   * carries your words is yours (`human`), as a session's composer sends
   * it: it wakes the session stopped, and at its account's limit it is moved
   * or continued as any person's turn is; so does your act on its `system`
   * origin (core `byPerson`). Any other is CawCo's word (`system`, named
   * `project`): a routine's says so in its origin (`routine:<id>`), the turn
   * it starts that run's (memory.ts). Answers the send's uuid when the hub
   * took it, else why it did not, in the hub's words.
   */
  const message = (
    target: InstanceRow,
    said: Said
  ): { uuid: string } | { why: string; refusal: StoredSendRefusal | null } => {
    const uuid = crypto.randomUUID();
    const record = send({
      verb: "send",
      machineId: target.machineId,
      instanceId: target.id,
      payload: {
        ...said.carried,
        instanceId: target.id,
        message: {
          type: "user",
          uuid,
          message: { role: "user", content: said.content },
          parent_tool_use_id: null,
          origin: said.origin,
          ...(said.reminder ? { reminder: said.reminder } : {}),
        },
      },
    });
    return record.state === "pending"
      ? { uuid }
      : { why: record.reason ?? NOT_TAKEN, refusal: record.refusal };
  };

  /** What starts the conversation: its first send once its row is there, its mode and skills. */
  interface Start {
    first: (session: InstanceRow) => Said;
    mode?: OfferedMode;
    /** Skills in its context before its first send (the spawn's `skills`). */
    skills?: readonly string[];
  }

  /** Its spawn refused `how`, saying `why`: kept as the project's problem, with its fix where the hub's own check refuses it too. */
  const spawnRefused = async (
    project: ProjectRow,
    how: CawStart,
    why: string
  ): Promise<void> => {
    const refused = await startRefusal(how, project.id);
    startProblems.set(
      project.id,
      refused ? { ...checkedProblem(refused), why } : { why, checked: false }
    );
  };

  /**
   * Starts the project's conversation, a plain spawn in the project, sends
   * it the words that started it, and makes it the one the project's events
   * reach: a session is only ever started by something to say. Named only
   * once its words are taken, in the same step, so nothing between sees it
   * unnamed. A start whose words do not go is undone: its session is
   * deleted, the project's conversation stays as it was, and why stands as
   * the project's `problem` ({@link startProblems}). The last start's goes
   * as this one begins, and every open page hears that it did.
   */
  const startConversation = async (project: ProjectRow, start: Start) => {
    startProblems.delete(project.id);
    const how = await startOf(project, start.mode);
    if (how instanceof ElysiaStatus) {
      startProblems.set(project.id, {
        why: how.response.detail,
        checked: true,
      });
      projectsChanged();
      return how;
    }
    const instanceId = crypto.randomUUID();
    startingIds.set(project.id, instanceId);
    projectsChanged();
    const spawned = await spawn(how.machineId, {
      instanceId,
      cwd: how.cwd,
      harness: how.harness,
      ...(how.model ? { model: how.model } : {}),
      ...(how.permissionMode ? { permissionMode: how.permissionMode } : {}),
      ...(start.skills?.length ? { skills: [...start.skills] } : {}),
      projectId: project.id,
      requestId: crypto.randomUUID(),
    });
    if (spawned instanceof ElysiaStatus) {
      await spawnRefused(project, how, spawned.response.detail);
      projectsChanged();
      return spawned;
    }
    const conversation = row(instanceId);
    const sent = conversation
      ? firstSend(conversation, start)
      : { why: `Its session ${instanceId} has no row on this hub.` };
    if (!conversation || "why" in sent) {
      discard(instanceId);
      const why = conversationWords.firstSendRefused(
        "why" in sent ? sent.why : NOT_TAKEN
      );
      startProblems.set(project.id, { why, checked: false });
      projectsChanged();
      console.warn(
        `[caw] ${project.name}: its conversation's start was undone (${instanceId}): ${why}`
      );
      return problem(409, { code: "caw-start-undone", detail: why });
    }
    setConversation(project.id, instanceId);
    console.log(
      `[caw] ${project.name}: started its conversation on ${how.harness} (${instanceId})`
    );
    return { conversation, sent: sent.uuid };
  };

  /** The words that start the conversation, sent: an error thrown on the way is why they did not go. */
  const firstSend = (
    conversation: InstanceRow,
    start: Start
  ): { uuid: string } | { why: string } => {
    try {
      return message(conversation, start.first(conversation));
    } catch (error) {
      return { why: errorWords(error) };
    }
  };

  /**
   * The project's conversation for the person's words: the one it has, or
   * one started now with `start`'s words (its first message), on or off.
   * Callers at once share one start; `started` says whether this call's
   * words went out with it, as the send `sent`.
   */
  const conversationFor = async (projectId: string, start: Start) => {
    const project = projectOf(projectId);
    if (project instanceof ElysiaStatus) {
      return project;
    }
    const current = standing(project);
    if (current) {
      return { row: current, started: false };
    }
    const pending = starting.get(projectId);
    if (pending !== undefined) {
      // A start that fails is the starter's to answer; those sharing it hear it too.
      const shared = await pending;
      return shared instanceof ElysiaStatus
        ? shared
        : { row: shared.conversation, started: false };
    }
    const begun = startConversation(project, start).finally(() => {
      starting.delete(projectId);
      startingIds.delete(projectId);
    });
    starting.set(projectId, begun);
    const made = await begun;
    return made instanceof ElysiaStatus
      ? made
      : { row: made.conversation, sent: made.sent, started: true };
  };

  /** Why the person's words go nowhere now: the project is past its cap; undefined when they go. */
  const heldBack = (project: ProjectRow) => {
    const capped = caps.quiets(project.id);
    return capped === undefined
      ? undefined
      : problem(409, { code: "caw-spend-capped", detail: capped });
  };

  /**
   * The person's words where the project's conversation goes on from a summary
   * with them (caw-ask.ts `continued`), what the send's reminder says beside
   * them on its opening: its session, or why it couldn't. Undefined where
   * they go another way, nothing sent.
   */
  const goesOnWith = async (
    projectId: string,
    { carried = {}, content, reminder }: Said
  ) => {
    const asked = await askContinued(projectId, {
      note: content,
      ...(carried.images ? { images: carried.images } : {}),
      attachments: [
        ...(carried.attachments ?? []),
        ...(reminder
          ? [
              {
                kind: "text" as const,
                name: triggerWords.continuedTrigger,
                content: reminder,
              },
            ]
          : []),
      ],
    });
    if (asked instanceof ElysiaStatus) {
      return notTaken({ refusal: null, why: asked.response.detail });
    }
    return asked.opens === "summary"
      ? { instanceId: asked.instanceId }
      : undefined;
  };

  /**
   * The person's words or act to Caw from another place (their phone, a
   * view's ask, a project's first words), one send to the project's
   * conversation (§5.3), said as {@link saidOf} says it, starting the
   * conversation when it has none (in {@link modeFor}'s mode, with `skills`
   * in its context first), on or off. Past the project's spend cap nothing
   * goes. Standing, it hears the person's words where Ask Caw's one decision
   * puts them (caw-ask.ts): cold or over its token cap, it goes on from a
   * summary first, the words and what the send's reminder says on its
   * opening. An act of theirs opens a project's conversation, which has
   * none to decide of. Answers the conversation's session, or why nothing went.
   */
  const tell = async (
    projectId: string,
    event: ProjectEvent,
    skills?: readonly string[]
  ) => {
    const project = projectOf(projectId);
    if (project instanceof ElysiaStatus) {
      return project;
    }
    const held = heldBack(project);
    if (held) {
      return held;
    }
    const said = saidOf(project, event);
    const asked =
      event.by === "you" ? await goesOnWith(projectId, said) : undefined;
    if (asked) {
      return asked;
    }
    const mode = modeFor(project, undefined);
    const conversation = await conversationFor(projectId, {
      first: () => said,
      ...(skills ? { skills } : {}),
      ...(mode ? { mode } : {}),
    });
    if (conversation instanceof ElysiaStatus) {
      return conversation;
    }
    const sent =
      conversation.started && conversation.sent
        ? { uuid: conversation.sent }
        : message(conversation.row, said);
    return "uuid" in sent
      ? { instanceId: conversation.row.id }
      : notTaken(sent);
  };

  /**
   * A send to the conversation its record says was not taken: its machine
   * away answered as one, naming it; any other refusal is the hub's, by
   * where the conversation stands (core SendRefusal).
   */
  const notTaken = (sent: {
    refusal: StoredSendRefusal | null;
    why: string;
  }) =>
    sent.refusal?.kind === "machine-away"
      ? awayProblem(sent.refusal.machineId, sent.why)
      : problem(409, { code: "caw-send-not-taken", detail: sent.why });

  /**
   * The harness a change gives the project's Caw: the one it names, or with
   * a model alone the one he is on, since a model is picked with its
   * harness; undefined when it gives none. `rehomed`: not the one he is on.
   * With none chosen that is what his conversation runs, whoever has signed
   * in since.
   */
  const harnessAfter = (
    project: ProjectRow,
    named: HarnessKind | undefined,
    model: string | null | undefined
  ): { given: HarnessKind | undefined; rehomed: boolean } => {
    const on =
      project.cawHarness ??
      standing(project)?.harness ??
      runsOn(project).harness;
    const given = named ?? (model?.trim() ? on : undefined);
    return { given, rehomed: given !== undefined && given !== on };
  };

  /** What a start of the conversation runs on moved: how one start failed says nothing of the next ({@link startProblems}). */
  const startsOnMoved = (projectId: string): void => {
    if (startProblems.get(projectId)?.checked === false) {
      startProblems.delete(projectId);
    }
  };

  /** Ends the project's conversation and clears it: its harness or model moved. */
  const retire = (project: ProjectRow): void => {
    if (project.conversationInstanceId) {
      turnEnded(
        project.conversationInstanceId,
        "The project's conversation was replaced before it said how the run went",
        project.id
      );
      end(project.conversationInstanceId);
    }
    setConversation(project.id, null);
  };

  /**
   * What the conversation started that still runs: the project's running
   * sessions (as its forget lists them) whose delegation chain tops at it,
   * each with what it is. Rows under it stand at the top.
   */
  const initiated = (project: ProjectRow): CawRunning[] => {
    const own = project.conversationInstanceId;
    const listed = stops.running(project.id).filter((session) => {
      const one = session.id === own ? undefined : row(session.id);
      return Boolean(
        one?.parentInstanceId && topsAtCaw(db, one.parentInstanceId, project)
      );
    });
    const ids = new Set(listed.map((session) => session.id));
    const titles = new Map(
      listed.length > 0
        ? db.taskHeads(project.id).map((indexed) => [indexed.id, indexed.title])
        : []
    );
    return listed.map((session): CawRunning => {
      const item = row(session.id)?.workItemId;
      const taskId = item ? (db.workItem(item)?.taskId ?? null) : null;
      return {
        ...session,
        parentId:
          session.parentId && ids.has(session.parentId)
            ? session.parentId
            : null,
        kind: taskId ? "attempt" : "delegate",
        taskId,
        taskTitle: taskId ? (titles.get(taskId) ?? null) : null,
      };
    });
  };

  /**
   * The ids in `ids` the conversation did not start, each named in quotes
   * by its session's title: one it started that ended since it was listed
   * is its own, with nothing left to stop.
   */
  const foreignOf = (
    project: ProjectRow,
    running: CawRunning[],
    ids: string[]
  ): string[] => {
    const runs = new Set(running.map((one) => one.id));
    return ids.flatMap((id) => {
      if (runs.has(id)) {
        return [];
      }
      const one = row(id);
      if (
        one?.parentInstanceId &&
        topsAtCaw(db, one.parentInstanceId, project)
      ) {
        return [];
      }
      return [`"${one?.title ?? one?.derivedTitle ?? id}"`];
    });
  };

  /**
   * The switch turned off: you are asked whenever something the
   * conversation started still runs, so nothing is cut, or left running,
   * unseen. `stop` names the ones that stop now, through the forget's stop
   * path, each confirmed as its machine ends it; the rest run to their end,
   * marked `kept`, so they are carried past an account's limit. An id the
   * conversation did not start is refused, named, before anything stops. The
   * conversation itself is a session like any other: it stays, for your
   * next words.
   */
  const turnOff = (project: ProjectRow, choice: CawInitiated | undefined) => {
    const running = initiated(project);
    if (running.length > 0 && !choice) {
      return problem(409, {
        code: "caw-initiated-unnamed",
        detail: `The project's conversation started ${running.length === 1 ? "1 thing that is" : `${running.length} things that are`} still running. Name which stop (\`initiated: { stop: [...] }\`, none to let them all finish), then turn it off.`,
      });
    }
    const foreign = foreignOf(project, running, choice?.stop ?? []);
    if (foreign.length > 0) {
      return problem(409, {
        code: "caw-initiated-foreign",
        detail: `${foreign.join(", ")} ${foreign.length === 1 ? "wasn't" : "weren't"} started by the project's conversation, so nothing stopped and it is still on.`,
      });
    }
    const stopping = new Set(choice?.stop ?? []);
    const stopped = running.filter((one) => stopping.has(one.id));
    const notStopped =
      stopped.length > 0
        ? stops.stop(
            project.id,
            stopped.map((one) => one.id)
          )
        : undefined;
    if (notStopped) {
      return notStopped;
    }
    keep(running.filter((one) => !stopping.has(one.id)));
  };

  /** What runs on as Caw goes off: its work items marked `kept`, so they are carried past an account's limit. */
  const keep = (rows: CawRunning[]): void => {
    for (const one of rows) {
      const itemId = row(one.id)?.workItemId;
      if (itemId && db.workItem(itemId)?.origin === "event") {
        db.updateWorkItem(itemId, { origin: "kept" });
      }
    }
  };

  /**
   * Why the conversation could not start now, or why its last start failed
   * ({@link startProblems}), one the hub's check finds asked of it again: a
   * cause put right takes its words with it, and another cause standing
   * says its own. First words still held say a start of theirs did not go,
   * though the hub that saw why has restarted since: it is asked for them too.
   */
  const problemNow = async (
    project: ProjectRow
  ): Promise<Omit<StartProblem, "checked"> | undefined> => {
    const now = problemOf(project);
    if (now) {
      return { why: now };
    }
    if (standing(project)) {
      return;
    }
    const held = startProblems.get(project.id);
    const asks = held ? held.checked : project.firstWords !== null;
    if (!asks || starting.has(project.id)) {
      return held;
    }
    const how = await startOf(project, modeFor(project, undefined));
    let found: StartProblem | undefined;
    if (how instanceof ElysiaStatus) {
      found = { why: how.response.detail, checked: true };
    } else {
      const refused = await startRefusal(how, project.id);
      found = refused && checkedProblem(refused);
    }
    // A start asked for meanwhile says for itself.
    if (starting.has(project.id) || startProblems.get(project.id) !== held) {
      return startProblems.get(project.id);
    }
    if (found) {
      startProblems.set(project.id, found);
    } else {
      startProblems.delete(project.id);
    }
    return found;
  };

  const view = async (projectId: string) => {
    const asked = projectOf(projectId);
    if (asked instanceof ElysiaStatus) {
      return asked;
    }
    const held = await problemNow(asked);
    const machineId =
      folderFor(asked)?.machineId ?? leadHome.machine(projectId);
    // As it stands once those are read, so the view is of one moment.
    const project = projectOf(projectId);
    if (project instanceof ElysiaStatus) {
      return project;
    }
    const runs = runsOn(project, machineId);
    const conversation: ProjectConversationView = {
      on: project.eventsOn,
      hearsTasks: project.hearsTasks,
      attemptsHearComments: project.attemptsHearComments,
      outsiders: project.outsiders,
      changesSettings: project.cawChangesSettings,
      harness: runs.harness,
      harnessChosen: runs.chosen,
      model: runs.model,
      mode: project.cawMode,
      modeInEffect: modeInEffect(project, machineId),
      firstWords: project.firstWords,
      freeWay: held?.fix === "sign-in" && machineId ? freeWay(machineId) : null,
      instanceId: project.conversationInstanceId,
      problem: held?.why ?? null,
      problemFix: held?.fix ?? null,
      starting: starting.has(projectId),
      startingId: startingIds.get(projectId) ?? null,
      startsOnMachine: machineId ?? null,
      running: initiated(project),
      spendUsd: db.cawSpentSince(projectId, 0),
    };
    return conversation;
  };

  /** Where a view was asked for, as the facts beside the person's words (the project-view skill says what to do with them). */
  const viewPlaceNote = (place: ViewPlace | null): string =>
    place
      ? `They asked from the ${BLOCK_PAGE_TITLES[place.page]} page: page "${place.page}"${place.position === null ? "" : `, position ${place.position}`}.`
      : "They asked from the views strip: no page.";

  /** The views' refusal of project `projectId`; none when it keeps no view `name`, which is refused (a change keeps the view's place, so it is drafted without a page). */
  const keptAlready = async (projectId: string, name: string) => {
    const kept = await views.kept(projectId);
    if (kept instanceof ElysiaStatus) {
      return kept;
    }
    if (kept.includes(name)) {
      return problem(409, {
        code: "caw-view-kept",
        detail: `“${name}” is a kept view already, standing where the person put it: draft its change without a page.`,
      });
    }
  };

  /**
   * Caw's draft written (`view_draft`), as view_draft answers it. For a
   * page, a name that is a kept view's is refused (a change keeps the view's
   * place, so it is drafted without one); with a page, the draft stands
   * there as a proposed block. A refusal of the view's or the block's is
   * answered as it is.
   */
  const draftView = async (
    projectId: string,
    /** The drafting session: told if its draft no longer applies (views.ts). */
    session: string,
    /** Whose draft it is, by the name the board gives the session (labels.ts `boardTitle`). */
    by: string,
    input: {
      name: string;
      page?: BlockPage;
      position?: number;
      source: string;
    }
  ) => {
    const unplaced = input.page
      ? await keptAlready(projectId, input.name)
      : undefined;
    if (unplaced) {
      return unplaced;
    }
    const drafted = await views.draft(
      projectId,
      input.name,
      input.source,
      { name: by },
      session
    );
    if (drafted instanceof ElysiaStatus) {
      return drafted;
    }
    const proposed = input.page
      ? blocks.propose(
          projectId,
          drafted.name,
          input.page,
          input.position ?? null,
          by
        )
      : null;
    if (proposed instanceof ElysiaStatus) {
      return proposed;
    }
    return {
      ok: true as const,
      view: drafted.name,
      draft: true as const,
      ...(proposed
        ? { proposed: { page: proposed.page, position: proposed.position } }
        : {}),
      ...(drafted.dropped.length
        ? {
            dropped: drafted.dropped,
            note: `CawCo's views have no ${drafted.dropped.join(", ")}: ${drafted.dropped.length > 1 ? "they are" : "it is"} left out of the view. Use only the components listed.`,
          }
        : {}),
    };
  };

  const bodyOf = (body: string) =>
    body.trim() ||
    problem(400, {
      code: "caw-message-empty",
      detail: "A message needs words.",
    });

  /**
   * The facts a setup page is built from, for `project_setup` (setup.ts
   * {@link SetupFacts}): the project's name and the template tapped, every
   * shipped template, its stages.md and tasks by stage, its places and the
   * machines online, and the page's card ids with what Send applies.
   */
  const setupFacts = async (
    projectId: string,
    change: readonly SetupPart[]
  ) => {
    const project = projectOf(projectId);
    if (project instanceof ElysiaStatus) {
      return project;
    }
    const stages = await stagesFileOf(projectId);
    if (stages instanceof ElysiaStatus) {
      return stages;
    }
    const tasks: Record<string, string[]> = {};
    for (const indexed of db.taskIndex(projectId)) {
      tasks[indexed.stage] = [
        ...(tasks[indexed.stage] ?? []),
        `${indexed.id} “${indexed.title}”`,
      ];
    }
    const facts: SetupFacts = {
      name: project.name,
      named: project.name !== projectWords.placeholderName,
      tapped: project.tapped ?? null,
      change,
      templates: shippedTemplates(),
      stages: stages ?? null,
      tasks,
      places: project.places
        .filter((place) => place.kind === "checkout")
        .map(
          (place) =>
            `${machines.name(place.machineId)} — ${place.path}${place.isPrimary ? " (primary)" : ""}`
        ),
      machines: machines.online(),
      account: project.inEffect.account.value
        ? `${accountLine(project.inEffect.account.value, false)} (${areaWords.source(
            project.inEffect.account.from,
            areaName(project.areaId)
          )})`
        : null,
      accounts: db.accounts.list().map((one) => accountLine(one.id, true)),
      area: areaName(project.areaId),
      areas: db.areas.list().map((one) => `${one.name} (id ${one.id})`),
      cards: SETUP_CARDS,
    };
    return facts;
  };

  /** An area by its name; null for none, or one gone. */
  const areaName = (id: string | null): string | null =>
    (id && db.areas.get(id)?.name) || null;

  /**
   * An account as `project_setup` names it: its name, and with `whole` its
   * id, provider and the machines it is signed in on.
   */
  const accountLine = (id: string, whole: boolean): string => {
    const all = db.accounts.list();
    const account = all.find((one) => one.id === id);
    if (!account) {
      return id;
    }
    const name = accountNameAmong(account, all);
    if (!whole) {
      return name;
    }
    const on = db.accounts
      .signins()
      .filter((one) => one.accountId === id && one.state === "signed-in")
      .map((one) => machines.name(one.machineId));
    const provider =
      account.provider === CLAUDE_PROVIDER ? "Claude" : account.provider;
    return `${name}: id ${account.id}, ${provider}, ${on.length > 0 ? `signed in on ${on.join(", ")}` : "signed in nowhere"}`;
  };

  /**
   * The setup pages sent and not yet written up, by project: the uuid of the
   * send that told the session of the person's Send. In the turn that reads
   * that send, the reader's own `folder_write` of a delegate type commits
   * it, the Send being the person's approval of it (no proposal follows it).
   * The turn the Send arrived into, its send queued behind it, is not that
   * turn: its idle pulse finds the send still pending and leaves the window
   * be ({@link setupRead}).
   */
  const setupsSent = new Map<string, string>();

  /** Project `projectId`'s setup send, when one waits to be written up. */
  const setupSend = (projectId: string) => {
    const uuid = setupsSent.get(projectId);
    return uuid === undefined ? undefined : db.sendRecord(uuid);
  };

  /**
   * Whether `instanceId` is in the turn that read project `projectId`'s
   * setup send: it read it, and no idle pulse has ended that turn since.
   */
  const setupRead = (projectId: string, instanceId: string): boolean => {
    const told = setupSend(projectId);
    return told?.instanceId === instanceId && told.state === "read";
  };

  /**
   * A `folder_write`'s file, once its session may write it: a delegate
   * type waits for the person's approval unless `approved`, stages.md and
   * suggestions.md must read, any other file is committed as the session
   * (`folder_write`).
   */
  const fileWritten = async (
    calling: { actor: InstanceRow; project: ProjectRow },
    rel: string,
    body: string | Uint8Array,
    approved: boolean,
    toolUseId: string | undefined
  ) => {
    if (rel.startsWith(DELEGATES_DIR)) {
      const type = typeText(rel, body, approved);
      if (type instanceof ElysiaStatus) {
        return type;
      }
      if (!approved) {
        return await proposeType(calling.actor, rel, type, toolUseId);
      }
    }
    if (rel === STAGES_FILE) {
      const unfit = stagesRead(body);
      if (unfit) {
        return unfit;
      }
    }
    if (rel === SUGGESTIONS_FILE) {
      const unfit = suggestionsUnfit(body);
      if (unfit) {
        return unfit;
      }
    }
    const projectId = calling.project.id;
    const committed = await writeFolderFile(projectId, rel, body, {
      author: { name: boardTitle(calling.actor) },
    });
    if (committed instanceof ElysiaStatus) {
      return committed;
    }
    folderChanged(projectId);
    return { ok: true, path: rel, sha: committed.sha };
  };

  /**
   * A change to the project's conversation written: its `next` switches, its
   * model and harness (`moved`: the conversation went to another), every
   * dashboard reading the projects again when any of them moved, and the
   * events that waited going to it once it is turned on.
   */
  const configured = (
    project: ProjectRow,
    next: {
      attemptsHearComments: boolean;
      hearsTasks: boolean;
      mode: OfferedMode | null;
      on: boolean;
      changesSettings: boolean;
      outsiders: OutsiderRule;
    },
    moves: {
      harness: HarnessKind | undefined;
      model: string | null;
      moved: boolean;
    }
  ): void => {
    db.setProjectCaw(project.id, {
      eventsOn: next.on,
      cawModel: moves.model,
      cawMode: next.mode,
      hearsTasks: next.hearsTasks,
      attemptsHearComments: next.attemptsHearComments,
      outsiders: next.outsiders,
      cawChangesSettings: next.changesSettings,
      ...(moves.harness ? { cawHarness: moves.harness } : {}),
    });
    // Every dashboard's switch says where it stands now, not only the one
    // that flipped it.
    if (
      moves.moved ||
      next.on !== project.eventsOn ||
      next.mode !== project.cawMode ||
      next.hearsTasks !== project.hearsTasks ||
      next.attemptsHearComments !== project.attemptsHearComments ||
      next.outsiders !== project.outsiders ||
      next.changesSettings !== project.cawChangesSettings
    ) {
      projectsChanged();
    }
    if (next.on !== project.eventsOn) {
      switched(project.id, next.on);
    }
  };

  /** A line in project `project`'s conversation's transcript, waking nobody: {@link api.noteOwnAct}'s, and a project made. */
  const noticeIn = (project: ProjectRow, note: ProjectNote): void => {
    const kept = db.projectNotes.add(
      project.id,
      project.conversationInstanceId,
      note
    );
    if (project.conversationInstanceId) {
      noted(project.conversationInstanceId, kept);
    }
  };

  const api = {
    tell,
    /**
     * Whether `row` is its project's conversation, or one starting to be
     * (named its project's only once its first words are taken,
     * {@link startConversation}): its process may read its instructions in
     * between.
     */
    isConversation: (session: Pick<InstanceRow, "id" | "projectId">): boolean =>
      isProjectConversation(session, db.conversationOf) ||
      (!!session.projectId &&
        startingIds.get(session.projectId) === session.id),
    /** Where a project's sessions start (triggers.ts): its checkout, else its folder. */
    placeFor: async (project: ProjectRow) => {
      const place = await placeFor(project);
      return place instanceof ElysiaStatus ? undefined : place;
    },
    /**
     * The person sent project `projectId`'s setup page, and send `uuid`
     * told its session: in the turn that reads it, that session's
     * `folder_write` of a delegate type commits, their Send being the
     * approval.
     */
    setupSent(projectId: string, uuid: string): void {
      setupsSent.set(projectId, uuid);
    },
    /** The mode the hub starts a project's conversation in where the project names none (`supervisor_config.caw_mode`). */
    fleetMode: (): OfferedMode | null => db.cawMode(),
    /** Sets {@link fleetMode}; answers it as stored. */
    setFleetMode: (mode: OfferedMode | null): OfferedMode | null => {
      db.setCawMode(mode);
      return db.cawMode();
    },
    view,

    /**
     * §5.5: "Caw offers the relay when you connect a push-only service". The
     * project now has `connection` signed in, whose service pushes its
     * events and is never polled, and no relay for `provider`: a trigger on
     * the connection (triggers.ts), whose session offers one (the
     * project-connection skill).
     */
    offerRelay(
      projectId: string,
      connection: Pick<ConnectionView, "account" | "name" | "service">,
      provider: RelayProvider
    ): void {
      trigger(projectId, {
        kind: "connection",
        thing: {
          kind: "connection",
          id: connection.name,
          name: `the connection “${connection.name}”`,
        },
        what: `The person signed in the connection “${connection.name}” (${connection.service}, ${connection.account}).`,
        delta: `${connection.service} pushes its events instead of being polled, so none reach the project until it has a relay. Offer one for the provider "${provider}".`,
        who: "you",
      });
    },

    /**
     * The outcome of an act of the person's chat with Caw (a setting it
     * changed, a type proposal it made answered): a line in that chat's
     * transcript, waking nobody, written only when `actor` is the project's
     * Caw conversation. Any other session hears its own outcome in its
     * call's or ask's answer (the owner's "Where triggers go", 2026-11-23:
     * nothing a session of its own does goes in that chat).
     */
    noteOwnAct(
      actor: Pick<InstanceRow, "id" | "projectId">,
      note: ProjectNote
    ) {
      if (!(
        actor.projectId && isProjectConversation(actor, db.conversationOf)
      )) {
        return;
      }
      const project = db.project(actor.projectId);
      if (project) {
        noticeIn(project, note);
      }
    },

    /**
     * What the project has spent: today and this month in the hub's zone,
     * its conversation's share and each task's attempts.
     */
    spend(projectId: string) {
      const project = projectOf(projectId);
      if (project instanceof ElysiaStatus) {
        return project;
      }
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const month = new Date(today);
      month.setDate(1);
      const todayStart = today.getTime();
      const monthStart = month.getTime();
      const spent = db.projectSpend(projectId, { todayStart, monthStart });
      const byTask = new Map<string, ProjectSpend["attempts"][number]>();
      for (const item of spent.items) {
        const held = byTask.get(item.taskId);
        byTask.set(item.taskId, {
          taskId: item.taskId,
          title: item.title,
          type: item.type,
          state: item.state,
          lastAt: item.at,
          attempts: (held?.attempts ?? 0) + 1,
          usd: (held?.usd ?? 0) + item.usd,
        });
      }
      const ledger: ProjectSpend = {
        todayStart,
        monthStart,
        todayUsd: spent.todayUsd,
        monthUsd: spent.monthUsd,
        caw: spent.caw,
        others: spent.others,
        budget: budgetOf(project),
        cap: caps.capOf(project),
        fleetOnCap: db.spendOnCap(),
        // This month's ledger: what moved this month, and nothing else.
        attempts: [...byTask.values()]
          .filter((attempt) => attempt.usd > 0 || attempt.lastAt >= monthStart)
          .sort((a, b) => b.lastAt - a.lastAt),
      };
      return ledger;
    },

    /**
     * Turns the switch on or off, or moves the conversation to another
     * harness or model, or sets the mode the hub starts it in (`mode`, null:
     * the fleet's). Off, with anything it started still running, needs
     * `initiated`: the ids that stop, the rest finish ({@link turnOff});
     * refused without it. A move ends the conversation it had. A harness of its own takes
     * its own default model unless the change names one. Turned on, the
     * inbound events that waited for it go to the conversation.
     * `hearsTasks` and `attemptsHearComments` are the switches of the
     * person's writing on tasks: whether the conversation reads it
     * (task-input.ts), and whether a comment reaches the task's attempt
     * (jev-tasks.ts). `outsiders`: what an event from someone an outside
     * service does not vouch for does, held for the person or handled as
     * anyone's (outsiders.ts). `changesSettings`: whether its sessions may change
     * what his chat and each kind of trigger run as (project-settings.ts
     * `set_caw`, `set_trigger`, `set_account`), Caw's settings panel's
     * switch. `firstWords`, null: the words the project was made with went
     * another way (sent in a conversation he already has), and wait no more.
     */
    async configure(
      projectId: string,
      change: {
        attemptsHearComments?: boolean;
        firstWords?: null;
        harness?: string;
        hearsTasks?: boolean;
        initiated?: CawInitiated;
        mode?: OfferedMode | null;
        model?: string | null;
        on?: boolean;
        changesSettings?: boolean;
        outsiders?: OutsiderRule;
      }
    ) {
      const project = projectOf(projectId);
      if (project instanceof ElysiaStatus) {
        return project;
      }
      const harness = harnessOf(change.harness);
      if (harness instanceof ElysiaStatus) {
        return harness;
      }
      const on = change.on ?? project.eventsOn;
      const { given, rehomed } = harnessAfter(project, harness, change.model);
      const model = modelAfter(project.cawModel, change.model, rehomed);
      const moved = rehomed || model !== project.cawModel;
      if (!on && project.eventsOn) {
        const held = turnOff(project, change.initiated);
        if (held) {
          return held;
        }
      }
      if (moved) {
        retire(project);
      }
      if (moved || change.mode !== undefined) {
        startsOnMoved(projectId);
      }
      if (change.firstWords === null) {
        db.setProjectCaw(projectId, { firstWords: null });
      }
      configured(
        project,
        { on, ...switchesAfter(project, change) },
        {
          model,
          harness: given,
          moved,
        }
      );
      return await view(projectId);
    },

    /**
     * How the person's start of the project's conversation goes (his
     * panel's first words, project/conversation.ts on the dashboard): as
     * every start of it does ({@link startOf}), in the project's mode.
     * Refused where the hub's check refuses it, which stands as the
     * project's problem as a start of the hub's own does.
     */
    async start(projectId: string) {
      const project = projectOf(projectId);
      if (project instanceof ElysiaStatus) {
        return project;
      }
      startProblems.delete(projectId);
      const how = await startOf(project, modeFor(project, undefined));
      if (how instanceof ElysiaStatus) {
        return how;
      }
      const refused = await startRefusal(how, projectId);
      if (refused) {
        startProblems.set(projectId, checkedProblem(refused));
        projectsChanged();
        return problem(412, {
          code: "caw-start-refused",
          detail: refused.words,
        });
      }
      return how;
    },

    /**
     * Session `instanceId` is the project's conversation now: one his panel
     * started in the project (its first words the person's, project/
     * conversation.ts on the dashboard), so his events, notes and panel are
     * the one the person talks to him in, as a start of the hub's own makes
     * it ({@link startConversation}). The project's conversation is the one
     * its row names, on every surface (isProjectConversation): a session
     * merely in the project is not one. Refused for a session the hub does
     * not list, one of another project, or one discarded.
     */
    async name(projectId: string, instanceId: string) {
      const project = projectOf(projectId);
      if (project instanceof ElysiaStatus) {
        return project;
      }
      const session = row(instanceId);
      if (!session || session.projectId !== project.id) {
        return problem(404, {
          code: "caw-session-not-in-project",
          detail: `Session ${instanceId} is not one of this project's.`,
        });
      }
      if (GONE.has(session.status)) {
        return problem(409, {
          code: "caw-session-discarded",
          detail: `Session ${instanceId} was discarded.`,
        });
      }
      if (project.conversationInstanceId !== instanceId) {
        startProblems.delete(project.id);
        setConversation(project.id, instanceId);
      }
      return await view(projectId);
    },

    /**
     * "Ask Caw for a view": your words to the project's conversation, the
     * whole of the message, with where you asked from beside them (a page's
     * end: its draft stands on that page as a proposed block; the strip: a
     * draft tab), and the project-view skill for how a view is written.
     * Answers the conversation's session.
     */
    async requestView(
      projectId: string,
      raw: string,
      place: ViewPlace | null = null
    ) {
      const words = bodyOf(raw);
      if (words instanceof ElysiaStatus) {
        return words;
      }
      const told = await tell(projectId, {
        by: "you",
        kind: "view-request",
        trigger: "the person asked for a view of the project",
        words,
        note: viewPlaceNote(place),
      });
      return told instanceof ElysiaStatus
        ? told
        : { instanceId: told.instanceId };
    },

    /**
     * "Ask Caw to change it", on a kept view: your words to the project's
     * conversation, the whole of the message, naming the view beside them.
     * Answers its session.
     */
    async askAboutView(projectId: string, name: string, raw: string) {
      const words = bodyOf(raw);
      if (words instanceof ElysiaStatus) {
        return words;
      }
      const kept = await views.view(projectId, name);
      if (kept instanceof ElysiaStatus) {
        return kept;
      }
      const told = await tell(projectId, {
        by: "you",
        kind: "view-request",
        trigger: `the person asked to change the view “${viewTitle(kept.name)}”`,
        words,
        note: `The view is kept: name "${kept.name}", its program views/${kept.name}.oui.`,
      });
      return told instanceof ElysiaStatus
        ? told
        : { instanceId: told.instanceId };
    },

    /**
     * A project made with Caw (New project, an accepted offer): its
     * conversation starts with the project-setup skill in its context. Made
     * from your words, its first message is your words alone; made from a
     * session's offer, it opens on CawCo's notice of your act (kept as the
     * project's first note too). Your words are the project's from here
     * until its conversation has them (schema `firstWords`), so a start
     * refused loses none: his panel holds them, and sends them, as they stand
     * or changed, through here again. Answers the conversation's session, or
     * why it cannot start, which the project's head says too; the project
     * stands either way.
     */
    async setup(
      projectId: string,
      ask: {
        /** The note a project without a prompt opens with (an offer's). */
        note?: ProjectNote;
        prompt?: string;
      } & Carried
    ) {
      const project = projectOf(projectId);
      if (project instanceof ElysiaStatus) {
        return project;
      }
      const prompt = ask.prompt?.trim();
      const carried: Carried = {
        ...(ask.images?.length ? { images: ask.images } : {}),
        ...(ask.attachments?.length ? { attachments: ask.attachments } : {}),
      };
      if (prompt) {
        db.setProjectCaw(project.id, { firstWords: prompt });
      } else {
        noticeIn(
          project,
          ask.note ?? {
            title: `Made the project ${project.name}`,
            event: { kind: "project", what: "made", name: project.name },
          }
        );
      }
      const told = await tell(
        projectId,
        prompt
          ? {
              by: "you",
              kind: "project-setup",
              trigger: "the person made the project with these words",
              words: prompt,
              carried,
            }
          : {
              by: "act",
              kind: "project-setup",
              trigger: "the person made the project from a session's offer",
              origin: { name: ACT_ORIGIN, line: noticeWords.setupFromOffer },
              text: `The person made the project “${project.name}” from a session's offer. Set it up with them.`,
            },
        [EVENT_SKILLS["project-setup"]]
      );
      if (told instanceof ElysiaStatus) {
        console.warn(
          `[caw] ${project.name}: its setup did not reach its conversation: ${told.response.detail}`
        );
        return told;
      }
      if (prompt) {
        db.setProjectCaw(project.id, { firstWords: null });
        projectsChanged();
      }
      return told.instanceId;
    },

    /**
     * A machine went away: the routine runs its project's conversation had
     * there fail.
     */
    machineGone(machineId: string): void {
      for (const project of db.listProjects()) {
        const current = project.conversationInstanceId
          ? row(project.conversationInstanceId)
          : undefined;
        if (current?.machineId === machineId) {
          turnEnded(
            current.id,
            "The conversation's machine went away before it said how the run went",
            project.id
          );
        }
      }
    },

    /**
     * A session's idle pulse: the routine runs whose wake the turn that just
     * ended read end with it (routines.ts), and a project's conversation's
     * turn end asks its starters again.
     */
    pulse(instanceId: string, busy: boolean): void {
      if (busy) {
        return;
      }
      turnEnded(instanceId);
      const current = row(instanceId);
      // The setup window ends with the turn that read its send. A send
      // still pending was queued behind the turn ending now, which is not
      // the one the person's Send started; one never to be read (failed,
      // cancelled, replaced) or gone closes it too.
      if (current?.projectId) {
        const told = setupSend(current.projectId);
        if (
          setupsSent.has(current.projectId) &&
          (!told ||
            (told.instanceId === instanceId && told.state !== "pending"))
        ) {
          setupsSent.delete(current.projectId);
        }
      }
    },

    /** A session's process ended: the routine runs it had end with it. */
    sessionEnded(instanceId: string): void {
      const current = row(instanceId);
      const project = current?.projectId
        ? db.project(current.projectId)
        : undefined;
      turnEnded(
        instanceId,
        "The conversation's session ended before it said how the run went",
        project?.conversationInstanceId === instanceId ? project.id : undefined
      );
    },

    /**
     * The project's views, folder and Setup's steps, for the session `actor`
     * and its call `toolUseId` (where a proposal it parks is drawn): any
     * session's its scope lists them to (roles.ts `allows`).
     */
    tools(actor: InstanceRow | undefined, toolUseId?: string) {
      /** The calling session and its project, whose views, folder and Setup these are; discovery, with no session, executes nothing. */
      const ours = () => {
        const project = actor?.projectId
          ? db.project(actor.projectId)
          : undefined;
        return actor && project
          ? { actor, project }
          : problem(409, {
              code: "caw-tools-no-project",
              detail:
                "This session belongs to no project, so it has no project folder, views or Setup.",
            });
      };
      /** A file of the project's folder, or, for no path or a folder's, its listing. */
      const folderRead = async (
        projectId: string,
        path: string,
        offset: number | undefined
      ) => {
        const file = await readFolderPage(projectId, path, offset);
        if (!(file instanceof ElysiaStatus)) {
          return file;
        }
        if (file.status === 404) {
          return (await decisionMissing(projectId, path)) ?? file;
        }
        return file.status === 400 || file.status === 409
          ? await listFolder(projectId, path)
          : file;
      };
      return [
        FOLDER_READ_DEFINITION.run(async ({ path, offset }) => {
          const calling = ours();
          if (calling instanceof ElysiaStatus) {
            return calling;
          }
          const { actor: reader, project } = calling;
          return path && FILE_REF.test(path)
            ? await readAttached(project.id, path, offset, () =>
                handItself(reader, { attachment: path })
              )
            : await folderRead(project.id, path ?? "", offset);
        }),
        FOLDER_WRITE_DEFINITION.run(async ({ path, content, encoding }) => {
          const calling = ours();
          if (calling instanceof ElysiaStatus) {
            return calling;
          }
          const projectId = calling.project.id;
          const rel = folderPath(path);
          if (rel instanceof ElysiaStatus) {
            return rel;
          }
          const theirs = personsTier(rel);
          if (theirs) {
            return problem(403, {
              code: "caw-folder-write-barred",
              detail: `${rel} was not written: ${theirs}`,
            });
          }
          const body = folderContent(content, encoding);
          if (body instanceof ElysiaStatus) {
            return body;
          }
          // The setup page sent is the person's approval of the delegate
          // types its writer writes from it.
          const approved = setupRead(projectId, calling.actor.id);
          return await fileWritten(calling, rel, body, approved, toolUseId);
        }),
        VIEW_DRAFT_DEFINITION.run(async (input) => {
          const calling = ours();
          if (calling instanceof ElysiaStatus) {
            return calling;
          }
          const by = boardTitle(calling.actor);
          const drafted = await draftView(
            calling.project.id,
            calling.actor.id,
            by,
            input
          );
          if (drafted instanceof ElysiaStatus) {
            return drafted;
          }
          api.noteOwnAct(calling.actor, {
            title: `${by} drafted the view “${drafted.view}”`,
            event: { kind: "view", name: drafted.view },
          });
          return drafted;
        }),
        VIEW_QUERY_DEFINITION.run(async ({ tool: name, args }) => {
          const calling = ours();
          return calling instanceof ElysiaStatus
            ? calling
            : await views.query(calling.project.id, name, args ?? {});
        }),
        PROJECT_SETUP_DEFINITION.run(async ({ change }) => {
          const calling = ours();
          return calling instanceof ElysiaStatus
            ? calling
            : await setupFacts(calling.project.id, change ?? []);
        }),
        PROJECT_NAME_DEFINITION.run(async ({ name }) => {
          const calling = ours();
          if (calling instanceof ElysiaStatus) {
            return calling;
          }
          const now = calling.project.name;
          if (now !== projectWords.placeholderName) {
            return problem(409, {
              code: "caw-project-named",
              detail: `The project is named “${now}” already; the person renames it from its details or the setup page's name field.`,
            });
          }
          const renamed = await rename(calling.project.id, name);
          return typeof renamed === "string" ? { name: renamed } : renamed;
        }),
        VIEW_GUIDE_DEFINITION.run(async () => VIEW_PROMPT),
        // Only names roles.ts lists: the hub routes those to this list and
        // scopes them to a project; any other is listed and never reached.
      ] satisfies (McpTool & { name: CawToolName })[];
    },
  };
  return api;
};

export type Caw = ReturnType<typeof createCaw>;

const HARNESS = t.UnionEnum(HARNESSES);
const BLOCK_PAGE = t.UnionEnum(BLOCK_PAGES);

/** The routes for a project's conversation and your asks for views. */
export const cawRoutes = (caw: Caw) =>
  new Elysia()
    .get("/api/projects/:id/caw", ({ params }) => caw.view(params.id))
    .patch(
      "/api/projects/:id/caw",
      {
        body: t.Object({
          on: t.Optional(t.Boolean()),
          // Turning the switch off with what it started still running: the
          // ones that stop now; the rest finish.
          initiated: t.Optional(t.Object({ stop: t.Array(t.String()) })),
          harness: t.Optional(HARNESS),
          model: t.Optional(t.Nullable(t.String())),
          // The mode the hub starts its conversation in; null: the fleet's.
          mode: t.Optional(t.Nullable(MODE)),
          // Whether it reads what the person writes on its tasks (task-input.ts).
          hearsTasks: t.Optional(t.Boolean()),
          // Whether the person's comment on a task reaches its attempt (jev-tasks.ts).
          attemptsHearComments: t.Optional(t.Boolean()),
          // What an outsider's event does: held for the person, or handled as anyone's (outsiders.ts).
          outsiders: t.Optional(
            t.Union([t.Literal("hold"), t.Literal("start")])
          ),
          // Whether its sessions may change what his chat and each kind of
          // trigger run as (project-settings.ts `set_caw`, `set_trigger`,
          // `set_account`): Caw's settings panel's switch.
          changesSettings: t.Optional(t.Boolean()),
          // The words the project was made with went another way.
          firstWords: t.Optional(t.Null()),
        }),
      },
      ({ params, body }) => caw.configure(params.id, body)
    )
    // How his panel starts the project's conversation (caw `start`): where,
    // on what and in which mode. It may make the project's folder, so it is
    // asked for, never read.
    .post("/api/projects/:id/caw/place", ({ params }) => caw.start(params.id))
    // The project's first words sent, again after a refused start or from
    // its board (caw `setup`): its conversation sets the project up from
    // them. Answers its session, or why it did not start.
    .post(
      "/api/projects/:id/caw/setup",
      {
        body: t.Object({
          // Something said: words, not spaces alone.
          text: t.String({ pattern: "\\S" }),
          images: continueBody.properties.images,
          attachments: continueBody.properties.attachments,
        }),
      },
      async ({ params, body, request, server }) => {
        server?.timeout(request, 0);
        const instanceId = await caw.setup(params.id, {
          prompt: body.text,
          ...(body.images ? { images: body.images } : {}),
          ...(body.attachments ? { attachments: body.attachments } : {}),
        });
        return instanceId instanceof ElysiaStatus ? instanceId : { instanceId };
      }
    )
    // A conversation his panel started is the project's conversation now.
    .post(
      "/api/projects/:id/caw/conversation",
      { body: t.Object({ instanceId: t.String({ minLength: 1 }) }) },
      ({ params, body }) => caw.name(params.id, body.instanceId)
    )
    // The mode the hub starts every project's conversation in where the
    // project names none; null: the one the person last chose for its
    // harness on that machine.
    .get("/api/fleet/caw-mode", () => ({ mode: caw.fleetMode() }))
    .put(
      "/api/fleet/caw-mode",
      { body: t.Object({ mode: t.Nullable(MODE) }) },
      ({ body }) => ({ mode: caw.setFleetMode(body.mode) })
    )
    .get("/api/projects/:id/spend", ({ params }) => caw.spend(params.id))
    // "Ask Caw for a view": from the strip a draft tab; from a page's end
    // (`page`, and a `position` in its order) a proposed block on that page.
    .post(
      "/api/projects/:id/view-requests",
      {
        body: t.Object({
          text: t.String(),
          page: t.Optional(BLOCK_PAGE),
          position: t.Optional(t.Integer({ minimum: 0 })),
        }),
      },
      async ({ params, body, request, server }) => {
        server?.timeout(request, 0);
        return await caw.requestView(
          params.id,
          body.text,
          body.page
            ? { page: body.page, position: body.position ?? null }
            : null
        );
      }
    )
    // "Ask Caw to change it", on a kept view's tab or block.
    .post(
      "/api/projects/:id/views/:name/asks",
      {
        params: t.Object({ id: t.String(), name: t.String() }),
        body: t.Object({ text: t.String() }),
      },
      async ({ params, body, request, server }) => {
        server?.timeout(request, 0);
        return await caw.askAboutView(params.id, params.name, body.text);
      }
    );

const FOLDER_READ_DEFINITION = defineTool(
  "folder_read",
  "Files and folders of your project's folder on the hub. Use it to read a file there, see a picture (PNG, JPEG, WebP, GIF), list a folder, or read what a task's comment carries, by the path task_read gives it. A long file comes in pages: pass the offset a page names to read the next.",
  {
    path: z.string().optional().describe("No path: the root."),
    offset: z.number().int().min(0).optional().describe("Bytes; default 0."),
  },
  folderReadWords,
  { detailed: folderReadDetailed }
);

const FOLDER_WRITE_DEFINITION = defineTool(
  "folder_write",
  "Commits a file to your project's folder on the hub. Use it to add or change one of the project's own files.",
  {
    path: z
      .string()
      .min(1)
      .describe(
        "stages.md must parse; a delegates/ type waits for the person's approval unless their setup page's Send gave it."
      ),
    content: z
      .string()
      .max(FOLDER_CONTENT_LIMIT)
      .describe("The file's whole text, or its bytes in base64."),
    encoding: z.enum(FOLDER_ENCODINGS).optional().describe("base64 for bytes."),
  },
  folderWrittenWords
);

const VIEW_DRAFT_DEFINITION = defineTool(
  "view_draft",
  "Draft views for the person to keep or discard. Use it when the person asks for a view.",
  {
    name: z.string().describe("Like weekly-review."),
    source: z.string().min(1).describe("openui-lang, no fences."),
    page: z
      .enum(BLOCK_PAGES)
      .optional()
      .describe("Stands there as a block; else a tab."),
    position: z
      .number()
      .int()
      .min(0)
      .optional()
      .describe("With page: its place among the page's blocks; default last."),
  },
  viewDraftedWords
);

const VIEW_QUERY_DEFINITION = defineTool(
  "view_query",
  "What a view's Query(tool, args) reads, for your project. Use it to see the data a view will show before you draft it.",
  {
    tool: z.enum(VIEW_TOOLS).describe("The Query's tool."),
    args: z
      .record(z.string(), z.unknown())
      .optional()
      .describe("The Query's args, as the view passes them."),
  },
  viewQueryWords
);

const PROJECT_SETUP_DEFINITION = defineTool(
  "project_setup",
  "Facts for the project's setup page. Use it while you run the project-setup skill.",
  {
    change: z
      .array(z.enum(SETUP_PARTS))
      .optional()
      .describe("Parts to ask again."),
  },
  setupFactsWords
);

const PROJECT_NAME_DEFINITION = defineTool(
  "project_name",
  "Names your project. Use it while the project has its placeholder name.",
  { name: z.string().min(1).describe("The project's new name.") },
  (named: { name: string }) => `Named the project “${named.name}”.`
);

const VIEW_GUIDE_DEFINITION = defineTool(
  "view_guide",
  "How a view's program is written. Use it before you draft a view.",
  {},
  sentence
);

/** The tools as a listing reads them, before any session's handlers are bound. */
export const CAW_DEFINITIONS = [
  FOLDER_READ_DEFINITION.listed(),
  FOLDER_WRITE_DEFINITION.listed(),
  VIEW_DRAFT_DEFINITION.listed(),
  VIEW_QUERY_DEFINITION.listed(),
  PROJECT_SETUP_DEFINITION.listed(),
  PROJECT_NAME_DEFINITION.listed(),
  VIEW_GUIDE_DEFINITION.listed(),
];
