/**
 * The trigger router (tsk-310; PRD §5.3 D3, D4; the owner's cards "Where
 * triggers go", "What a trigger wakes" and "When the owner of a thing has
 * gone quiet"). Every trigger on a project's thing (a task's comment or
 * the person's approval, a pin or a page's Send, a card to settle, a
 * routine's run or report, an inbound event, fleet watch's call for an
 * overseer run) is one {@link TriggerEvent} through {@link route}.
 * Callers say what happened; this module alone decides who hears it. The
 * project's Caw conversation is never one of them: it hears only what the
 * person types to it and the reports of delegates it started (caw.ts).
 *
 * - **The thing's own session** hears it: the fresh session already on the
 *   thing (so a burst on one thing reaches one session), else its live
 *   owner (a task's running attempt, the filer of a task the person
 *   approved, the session whose panel shows a page to the person, then its
 *   writer and up the writer's delegation chain; on an outside item, the
 *   session that owns it, a request or issue it opened or took over
 *   (take-over.ts), told of what happened since it is its own, then the running
 *   attempt of the task that links it, then, for an owner that is over, the
 *   nearest session above it that is not), each followed to the session its
 *   work goes on in (`continuedInto`), when that session is still open,
 *   even idle past its cache: a send wakes one that sleeps. One whose
 *   context is over its token cap (core `STANDING_CONTEXT_SHARE`) goes on
 *   from a summary first, the trigger riding its continuation's opening
 *   (the owner's pick "When the owner of a thing has gone quiet": compressed
 *   first only when it is over half its context). A continuation that fails
 *   or is cancelled hands the trigger back, to be routed past that owner
 *   ({@link sentBack}); a trigger for a session going on already waits for
 *   its new conversation, as any send does.
 * - **An inbound event starts nothing** (the owner, 2026-12-07: "NOT
 *   ALLOWED TO HAVE THIS HAPPEN WITH NO SESSION TO BE RESPONSIBLE FOR"): with
 *   no session responsible for its item, it is kept on its item
 *   (event-routes.ts) and no fresh session is started. A session that is
 *   over is responsible for nothing: what it owns is the nearest open
 *   session's above it. One whose session
 *   can't take it now (its continuation refused, its account signed out) is
 *   `lost`, and the door says it again (intake.ts) until that session hears
 *   it or is over.
 * - **Else a fresh session** takes it: an ordinary hub-started session, a
 *   work item whose parent id names the thing (core `thingParentId`), host
 *   scope in a folder of its own cut from the project's repository
 *   (launches.ts `ownFolderOf`), on its kind's settings
 *   (trigger-settings.ts), briefed with the trigger. Triggers on one thing
 *   at once share its start. It writes its result on the thing, asks the
 *   person for what it needs, and ends once idle {@link idleMs} with nothing
 *   pending: no ask of its waiting on the person, no delegate of its live,
 *   nothing sent to it that it has not read. One whose message the hub
 *   still holds for a wait that ends by itself (its account's limit, an
 *   update, a pause) stays; one whose message no process took (its start
 *   failed, or the process it has never took it) fails, so a session that
 *   never ran is never filed as done ({@link sweep}).
 * - **Fleet watch's trigger starts an overseer run**: its fresh session runs
 *   in the `overseer` role (roles.ts), fenced to its board-only tools (caw.ts
 *   `fencedSpawn`), and is never held: one that cannot start is lost, and
 *   fleet watch tells the person (fleet-watch.ts).
 * - **Off, past the spend cap or with no machine online, nothing starts**:
 *   a live owner still hears its own thing's trigger; anything else is held
 *   on the project (`held_triggers`), for whichever comes first. A session
 *   the thing is its own (a page's writer the person had stopped, a task's
 *   attempt) hears it as it next runs, whatever started it and whatever the
 *   project's switch says ({@link statusMoved}): an answer is the session's
 *   that asked. Or a session can start again (the switch turned on, a
 *   machine come online, the spend cap no longer quieting the project:
 *   project-caps.ts `freed`): each thing's own session that takes input
 *   hears its own, then one fresh session reads the rest, grouped by thing,
 *   a thing gone by then left out ({@link rerunHeld}); nothing held, nothing
 *   starts. A report of Caw's own
 *   delegate he could not be told waits in the same list (ask-routing.ts
 *   `holdReport`), and at the same moments goes on to him, not to that
 *   session.
 */

import { picturesAfter } from "@cawco/core/comments/deliver";
import { ANY_TYPE } from "@cawco/core/delegate-types";
import { type HarnessKind, harnessLabel } from "@cawco/core/harness/kinds";
import type { HeldSends, HoldCause } from "@cawco/core/held-sends";
import { makeKeyedLock } from "@cawco/core/keyed-lock";
import type { InstanceRow } from "@cawco/core/protocol";
import { ENDED_STATUSES, OVER_STATUSES } from "@cawco/core/protocol";
import { sessionLink } from "@cawco/core/references";
import { TAKEN_OVER } from "@cawco/core/session-items";
import type { NeutralOrigin } from "@cawco/core/session-messages";
import { shortId } from "@cawco/core/short-id";
import { MINUTE_MS } from "@cawco/core/time";
import {
  FRESH_IDLE_MS,
  isThingParent,
  type Thing,
  type TriggerKind,
  thingParentId,
  triggerModeDefault,
} from "@cawco/core/triggers";
import { unhandled } from "@cawco/core/unhandled";
import { type HeldThing, triggerWords } from "@cawco/core/words/triggers";
import { workPlaceWords } from "@cawco/core/words/work-place";
import type { HeldForPlace, PlaceWhy } from "@cawco/core/work-place";
import { followedFrom } from "@cawco/providers/reopen";
import { Effect } from "effect";
import { ElysiaStatus } from "elysia";
import { isProjectConversation } from "./caw";
import type { DbShape } from "./db";
import type { ProjectRow } from "./db/projects";
import type { ItemOwner } from "./db/session-items";
import type {
  OwnSaid,
  PersonsSend,
  RiddenTrigger,
  SendHold,
} from "./db/stored-types";
import { HELD_REPORT, type HeldTriggerRow } from "./db/triggers";
import type { GoneOn } from "./gone-on";
import { ROUTINE_ORIGIN } from "./hub-words";
import { boardTitle } from "./labels";
import type { HubLifetimeShape } from "./lifetime";
import type { Caps } from "./project-caps";
import { type AnyProblem, isProblem } from "./refusal";
import type { TaskTurns } from "./task-turns";
import type { Tasks } from "./tasks";
import {
  type Carried,
  EVENT_SKILLS,
  isEventKind,
  PROJECT_ORIGIN,
  type TriggerEvent,
} from "./trigger-event";
import type { TriggerSettingsShape } from "./trigger-settings";
import type { Parent } from "./work-item-state";
import { isLive } from "./work-item-state";
import type { WorkItems } from "./work-items";
import type { WorkPick } from "./work-place";

/**
 * The holds that keep a message at the hub for a wait the hub ends by
 * itself (delegation-actions.ts `HOLD_WORDS`): a fresh session whose
 * unread message waits on one of them is waiting, not idle. Any other
 * (`behind` as the oldest, `starting` past minutes, `resting`, `held`, or
 * handed to a machine whose process never read it) means no process will
 * take it.
 */
const WAITS_ITSELF: ReadonlySet<SendHold> = new Set<SendHold>([
  "agent",
  "blocked",
  "build",
  "compacting",
  "filing",
  "finishing",
  "hub",
  "limit",
  "moving",
  "paused",
  "recut",
  "signin",
  "update",
]);

/** What an artifact's fresh session is keyed by ({@link createTriggers}'s `keyThingOf`): `work:<the root session of its writer's chain>`. */
const WORK_OF = "work:";

/** How often the idle sweep looks at the live fresh sessions. */
const SWEEP_MS = 15_000;

/** Where a trigger went: the session that heard it, or why it waits. */
export type Routed =
  | { instanceId: string; to: "owner" }
  | { instanceId: string; itemId: string; started: boolean; to: "fresh" }
  | { cause: HoldCause; to: "held"; why: string }
  /** Nothing started, by rule: an inbound event no session is responsible for, kept on its item; the person's writing on a task whose project has none read it, kept on the task. */
  | { to: "kept"; why: string }
  /** It reached no session: an inbound event whose session can't take it now, or nothing started; `held` when it is a routine's run no folder of the project could take, which its routine keeps (routines.ts). */
  | { held?: HeldForPlace; to: "lost"; why: string };

/** The kind of setting each kind of trigger starts a fresh session on; undefined: the project's Caw settings. */
const settingKindOf = (event: TriggerEvent): TriggerKind | undefined => {
  switch (event.kind) {
    case "task-input":
      return "comments";
    case "person-request":
      return event.thing.kind === "artifact" ? "comments" : undefined;
    case "routine-run":
      return "routine-results";
    case "task-move":
      return "task-moves";
    case "inbound-event":
    case "fleet-watch":
      return "inbound-events";
    case "connection":
    case "decision":
    case "delegate-report":
    case "held-triggers":
    case "project-setup":
    case "view-request":
      return;
    default:
      return unhandled("trigger kind", event.kind);
  }
};

/** What of a trigger its fresh session starts on. */
type StartingEvent = Pick<
  TriggerEvent,
  "carried" | "kind" | "personSaid" | "route" | "routine" | "taken" | "title"
>;

/** Whether `event` is the person's word or act on a task: no session can take it now, it waits on its project for one. */
const personOnTask = (event: TriggerEvent): boolean =>
  event.who === "you" && event.thing.kind === "task";

/** The session that reads what a project held ({@link createTriggers}'s `rerunHeld`). */
const HELD_START = { kind: "held-triggers" } as const satisfies StartingEvent;

/** Where a fresh session starts now, or what bars one (`startNow`). */
type Start =
  | { place: Place & { why?: PlaceWhy } }
  | { bar: "folder"; held: HeldForPlace }
  | { bar: Exclude<HoldCause, "folder" | "session" | "stopped">; why: string };

/** Why a held trigger waits, with what refused it when a session did. */
interface Waits {
  cause: HoldCause;
  why?: string;
}

/** `event` on project `projectId`'s thing, as the continuation it rides keeps it. */
const riddenTrigger = (
  projectId: string,
  event: TriggerEvent
): RiddenTrigger => ({
  at: (event.at ?? new Date()).getTime(),
  delta: event.delta,
  ...(event.inbound ? { inbound: event.inbound } : {}),
  kind: event.kind,
  ...(event.own ? { own: event.own } : {}),
  ...(event.personSaid ? { personSaid: event.personSaid } : {}),
  ...(event.pieces ? { pieces: event.pieces } : {}),
  projectId,
  thing: event.thing,
  what: event.what,
  who: event.who,
});

/** The trigger a held row is of; undefined for a kind this hub has no skill for. */
const heldEvent = (held: HeldTriggerRow): TriggerEvent | undefined =>
  isEventKind(held.kind)
    ? {
        at: held.at,
        ...(held.carried ? { carried: held.carried } : {}),
        ...(held.pieces ? { pieces: held.pieces } : {}),
        delta: held.delta,
        kind: held.kind,
        ...(held.own ? { own: held.own } : {}),
        ...(held.personSaid ? { personSaid: held.personSaid } : {}),
        thing: { kind: held.thingKind, id: held.thingId, name: held.thingName },
        what: held.what,
        who: held.who,
      }
    : undefined;

export interface TriggersDeps {
  /** What a project holds of what the person sent of artifact `artifactId`, and why, moved: null once it holds none, `by` the session that has it (core held-sends.ts). */
  readonly artifactWaits: (
    artifactId: string,
    waits: HeldSends | null,
    by?: string
  ) => void;
  /** Whether the task's attempt has yet to get its brief (task-input.ts `TaskInputDeps.briefOwed`). */
  readonly briefOwed: (projectId: string, taskId: string) => boolean;
  readonly caps: Pick<Caps, "quiets">;
  /** Whether the machine has yet to say if it runs the harness: its agent registers before it has read its harnesses. */
  readonly checking: (machineId: string, harness: HarnessKind) => boolean;
  /**
   * The session `instanceId`'s work goes on in now: the last of its
   * continuations (sends.ts `continuationNow`), or itself.
   */
  readonly continuationNow: (instanceId: string) => string;
  /**
   * An owner over its token cap goes on from a summary (continuations.ts),
   * `said` riding its continuation's opening, and `trigger` kept with its
   * job, handed back should it not get there ({@link Triggers.sentBack}).
   * One whose last continuation for a trigger came to nothing is refused
   * with why for as long as that job is kept.
   */
  readonly continueWith: (
    owner: InstanceRow,
    said: { name: string; note: string; text: string },
    trigger: RiddenTrigger
  ) => Promise<GoneOn>;
  readonly db: Pick<
    DbShape,
    | "artifacts"
    | "atomically"
    | "connections"
    | "getInstancesByIds"
    | "liveWorkItems"
    | "liveWorkItemsOf"
    | "project"
    | "projectAttempts"
    | "routines"
    | "triggers"
    | "workItem"
  >;
  /** The folder the project's work runs in now, or why none can (work-place.ts): where a trigger's session starts, its work being the project's. */
  readonly folder: (project: ProjectRow) => WorkPick;
  /** Whether the session is going on from a summary (continuations.ts `goingOn`): what is sent to it waits for its new conversation. */
  readonly goingOn: (instanceId: string) => boolean;
  /** The person's answers on the artifact `artifactId`, told to the session that asked, which reads them from `since` (server.ts `answersHeard`): whether it took them. */
  readonly hearAnswers: (
    session: InstanceRow,
    artifactId: string,
    since: number
  ) => Promise<boolean>;
  /** The person's marks on the artifact `artifactId`, told to `session`, folded with what is still unread there (artifact-events.ts `marksHeard`): whether it took them. */
  readonly hearMarks: (
    session: InstanceRow,
    artifactId: string,
    marks: { carried?: Carried; text: string }
  ) => Promise<boolean>;
  /** Whether the session is in a turn now, and when its last turn ended (ms); null: never. */
  readonly idle: (instanceId: string) => {
    busy: boolean;
    lastTurnAt: number | null;
  };
  /** How long a fresh session may sit idle; {@link FRESH_IDLE_MS} unless the scratch fleet names less. */
  readonly idleMs?: number;
  /** The sessions that own the project's outside item at `url`, a request or issue each opened or took over, one that is over among them (db session-items.ts). */
  readonly itemOwners: (projectId: string, url: string) => ItemOwner[];
  readonly lifetime: Pick<HubLifetimeShape, "every" | "fork">;
  /** A machine's name as the person reads it. */
  readonly machineName: (machineId: string) => string;
  /** What of the session waits on the person now (an open ask); undefined when nothing does. */
  readonly openAsk: (instanceId: string) => string | undefined;
  /** Why the session's context is over its token cap, or nothing (server.ts, core `STANDING_CONTEXT_SHARE`). */
  readonly overCap: (row: InstanceRow) => Promise<string | undefined>;
  /** Whether a session takes none of the hub's word on its project ever again (server.ts `overForGood`): its work reported, its conversation gone. */
  readonly overForGood: (row: InstanceRow) => boolean;
  /** Where Caw talks (caw.ts `placeFor`): a project's folder, else one of his own; undefined while no machine of its is online. */
  readonly place: (
    project: ProjectRow
  ) => Promise<Place | AnyProblem | undefined>;
  /** A trigger was held for a folder, or what was held went: the person's question moves (offers-waiting.ts). */
  readonly placeHeldMoved: () => void;
  /** Why a session takes no input now (server.ts `inputRefusal`), or nothing. */
  readonly refusal: (row: InstanceRow) => string | undefined;
  /** Hands on a delegate's report held for the project's Caw (ask-routing.ts `reportHeld`), which holds it again while he still can't be told. */
  readonly reportHeld: (held: HeldTriggerRow) => void;
  /** The stored event `eventId`, which no session has after all, is its door's to say again (intake.ts). */
  readonly sayAgain: (eventId: string) => void;
  /** Delivers the hub's word through the one send path. */
  readonly send: (
    row: InstanceRow,
    message: {
      carried?: Carried;
      content: string;
      origin: NeutralOrigin;
      personSaid?: string[];
    }
  ) => { reason: string | null; state: string };
  /** The person's words to a session, theirs alone with CawCo's note beside them, and the pictures and files that came with them (server.ts `sendYours`): why it did not take them, or nothing. */
  readonly sendYours: (
    row: InstanceRow,
    said: PersonsSend,
    carried?: Carried
  ) => string | undefined;
  readonly settings: Pick<TriggerSettingsShape, "forEvent">;
  /** Whether the project is still being set up: its sessions then set it up, which needs no folder of its. */
  readonly settingUp: (project: ProjectRow) => boolean;
  /** The sessions whose panel shows the artifact `artifactId` to the person now (preview.ts `previewTargets`). */
  readonly showing: (artifactId: string) => string[];
  readonly tasks: Pick<Tasks, "get">;
  /** What a project holds of the person's comments on task `taskId`, or why, moved (tasks.ts `heldMoved`). */
  readonly taskWaits: (projectId: string, taskId: string) => void;
  /** Each task's turn (task-turns.ts): held as what its project holds on it goes. Taken before the project's own, never inside it. */
  readonly turns: TaskTurns;
  /**
   * The oldest message the session has not read, a keep-alive ping aside,
   * with the hold that keeps it at the hub (null: the hub has handed it to
   * its machine); undefined when it has read everything sent to it.
   */
  readonly unread: (
    instanceId: string
  ) => { hold: SendHold | null } | undefined;
  readonly workItems: Pick<
    WorkItems,
    "endForHub" | "failForHub" | "startForHub"
  >;
}

/** A session that answers for an outside item: it owns it, it is the running attempt of the task that links it, or it is the nearest open session above an owner that is over. */
export interface Answers {
  as: "above" | "attempt" | "owner";
  session: InstanceRow;
}

/** Where a fresh session starts: a folder on a machine that is online. */
interface Place {
  cwd: string;
  machineId: string;
}

/** A refused start, to whoever sent what the session was to read (core spawn.ts `StartRefused`). */
const waitsWhy = (refused: { detail: string; waits?: string }): string =>
  refused.waits ?? refused.detail;

/** Whether a trigger no session can take now is said again by its caller, who logs why once (intake.ts), rather than held or started fresh. */
const saidAgain = (event: TriggerEvent): boolean =>
  event.kind === "inbound-event";

const errorWords = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

export const createTriggers = (deps: TriggersDeps) => {
  const { db } = deps;
  const idleMs = deps.idleMs ?? FRESH_IDLE_MS;
  const idleMinutes = Math.max(1, Math.round(idleMs / MINUTE_MS));
  /**
   * One trigger routed at a time per project and thing ({@link route}): one
   * that comes while a fresh session starts for its thing waits for that
   * start, and so reaches the session it started.
   */
  const routing = makeKeyedLock<string>();
  /** Fresh sessions the sweep found idle and held open, said once each. */
  const heldSaid = new Set<string>();
  /** Why each project's held list last reached no session, as the log said it. */
  const refusedSaid = new Map<string, string>();
  /** One run of a project's held list at a time ({@link rerunHeld}). */
  const heldTurns = makeKeyedLock<string>();

  const keyOf = (projectId: string, thing: Thing): string =>
    `${projectId}\0${thing.kind}\0${thing.id}`;

  const row = (id: string): InstanceRow | undefined =>
    db.getInstancesByIds([id])[0];

  /**
   * The fresh session on `thing`: the session of the live item the hub
   * started for it, and that item, whatever its process is doing. One whose
   * launch failed, or whose process is gone, is still the thing's own: a
   * trigger said to it wakes it (server.ts `wakeForSend`), so a second
   * trigger on the thing never starts a second session beside it
   * (2026-12-06: a launch refused its mode, and the next wake of the same
   * cause started another that failed the same way).
   */
  const freshOn = (projectId: string, thing: Thing) => {
    const item = db
      .liveWorkItemsOf(thingParentId(thing))
      // An attempt the hub started under its task (dispatch.ts
      // `taskParentOf`) shares the parent id; it is no fresh session.
      .find(
        (one) => one.projectId === projectId && !one.taskId && isLive(one.state)
      );
    const session = item ? row(item.instanceId) : undefined;
    return item && session ? { item, session } : undefined;
  };

  /** The session that wrote the artifact `thing`, by id, as its work goes on now; undefined for any other thing. */
  const writerOf = (thing: Thing): string | undefined => {
    const writer =
      thing.kind === "artifact"
        ? db.artifacts.get(thing.id)?.instanceId
        : undefined;
    return writer ? deps.continuationNow(writer) : undefined;
  };

  /**
   * Whether `session` is the project's Caw conversation, which hears no
   * trigger, but for what the person did on a page it wrote itself.
   */
  const cawDeaf = (
    session: InstanceRow,
    project: ProjectRow,
    thing: Thing
  ): boolean =>
    isProjectConversation(session, () => project.conversationInstanceId) &&
    writerOf(thing) !== session.id;

  /**
   * Why `session` takes no trigger on `thing` now, `over` when it never will
   * again; undefined when it takes it. Over (ended, failed), refusing input,
   * and the project's Caw conversation ({@link cawDeaf}) take none. A
   * session idle past its cache takes it.
   */
  const deafWhy = (
    session: InstanceRow,
    project: ProjectRow,
    thing: Thing
  ): { over?: true; why: string } | undefined => {
    if (OVER_STATUSES.has(session.status)) {
      return { why: `it is ${session.status}`, over: true };
    }
    if (cawDeaf(session, project, thing)) {
      return { why: "it is the project's Caw conversation", over: true };
    }
    const refused = deps.refusal(session);
    if (refused === undefined) {
      return;
    }
    return deps.overForGood(session)
      ? { why: refused, over: true }
      : { why: refused };
  };

  /**
   * Whether `session` can hear a trigger as `thing`'s owner: it can, or why
   * not ({@link deafWhy}), `continue` when the only why is its context over
   * its token cap, so it goes on from a summary first.
   */
  const fitness = async (
    session: InstanceRow,
    project: ProjectRow,
    thing: Thing
  ): Promise<{ why?: string; continue?: true; over?: true }> => {
    const deaf = deafWhy(session, project, thing);
    if (deaf) {
      return deaf;
    }
    // What it is told waits for the conversation its summary opens.
    const over = deps.goingOn(session.id)
      ? undefined
      : await deps.overCap(session);
    return over ? { why: over, continue: true } : {};
  };

  /** A task's running attempts. */
  const attemptsOf = (project: ProjectRow, taskId: string): InstanceRow[] =>
    db
      .projectAttempts(project.id, taskId)
      .filter((one) => isLive(one.state))
      .flatMap((one) => row(one.instanceId) ?? []);

  /** A task's owners for `event`: its running attempt; for a move the person approved with none, its filer. */
  const taskOwners = async (
    project: ProjectRow,
    event: TriggerEvent
  ): Promise<InstanceRow[]> => {
    const taskId = event.thing.id;
    const deaf = event.kind === "task-input" && !project.attemptsHearComments;
    const attempts = deaf ? [] : attemptsOf(project, taskId);
    if (attempts.length > 0 || event.kind !== "task-move") {
      return attempts;
    }
    // The person approved it: its filer decides what comes next.
    const task = await deps.tasks.get(project.id, taskId);
    const by = task instanceof ElysiaStatus ? undefined : task.createdBy;
    // The task's file names it by the id it had then.
    const filer =
      by?.mover === "session" && by.id
        ? row(deps.continuationNow(by.id))
        : undefined;
    return filer ? [filer] : [];
  };

  /** `session`, then the session that started it and up, each once, to the first that no session started (core `isHubParent`: the hub's own parent has no row). */
  const chainOf = (session: InstanceRow): InstanceRow[] => {
    const chain = [session];
    const seen = new Set([session.id]);
    let up = session.parentInstanceId
      ? row(session.parentInstanceId)
      : undefined;
    while (up && !seen.has(up.id)) {
      chain.push(up);
      seen.add(up.id);
      up = up.parentInstanceId ? row(up.parentInstanceId) : undefined;
    }
    return chain;
  };

  /**
   * The thing a fresh session for `thing` is keyed by, so a burst on it
   * reaches one session: the thing itself, but for an artifact the work it
   * belongs to, the root of its writer's delegation chain ({@link
   * chainOf}): marks on several pages of one piece of work reach one
   * session (2026-12-06: two pins on two design graphs one delegate wrote
   * started two). An artifact whose writer the hub keeps no row of is its
   * own.
   */
  const keyThingOf = (thing: TriggerEvent["thing"]): TriggerEvent["thing"] => {
    if (thing.kind !== "artifact") {
      return thing;
    }
    const writer = db.artifacts.get(thing.id)?.instanceId;
    const written = writer ? row(writer) : undefined;
    const root = written ? chainOf(written).at(-1) : undefined;
    return root ? { ...thing, id: `${WORK_OF}${root.id}` } : thing;
  };

  /**
   * The sessions that own `thing` for `event`, most specific first, each
   * the session its work goes on in now ({@link TriggersDeps.continuationNow}),
   * once.
   */
  const ownersOf = async (
    project: ProjectRow,
    event: TriggerEvent
  ): Promise<InstanceRow[]> => {
    const now = (await namedOwners(project, event)).flatMap(
      (one) => row(deps.continuationNow(one.id)) ?? []
    );
    return now.filter(
      (one, at) => now.findIndex((each) => each.id === one.id) === at
    );
  };

  /**
   * The first of `session` and those above it ({@link chainOf}), each as its
   * work goes on now, that is not over: one that merely can't take `thing`'s
   * trigger at the moment is it, and is waited for. Undefined when every one
   * is over.
   */
  const nearestOpen = (
    session: InstanceRow,
    project: ProjectRow,
    thing: Thing
  ): InstanceRow | undefined =>
    chainOf(session)
      .flatMap((one) => row(deps.continuationNow(one.id)) ?? [])
      .find((one) => !deafWhy(one, project, thing)?.over);

  /**
   * Who is responsible for an outside item `owners` own, in the order they
   * are asked: each owner, the running attempt of `task`, the task that
   * links it, then who answers for each owner that is over.
   */
  const responsibleFor = (
    project: ProjectRow,
    thing: Thing,
    owners: readonly Pick<ItemOwner, "id">[],
    task: string | undefined
  ): Answers[] => {
    const owning = owners.flatMap(({ id }) => row(id) ?? []);
    return [
      ...owning.map((session): Answers => ({ as: "owner", session })),
      ...(task ? attemptsOf(project, task) : []).map((session): Answers => ({
        as: "attempt",
        session,
      })),
      ...owning
        .flatMap((one) => nearestOpen(one, project, thing) ?? [])
        .map((session): Answers => ({ as: "above", session })),
    ];
  };

  /**
   * Who answers now for the outside item at `url`, which `owners` own under
   * project `projectId` and `task` links there ({@link responsibleFor}):
   * each that is not over, as its work goes on now, one that only can't take
   * input at the moment among them. What a take over asks (take-over.ts).
   */
  const answering = (
    projectId: string,
    url: string,
    owners: readonly Pick<ItemOwner, "id">[],
    task?: string
  ): Answers[] => {
    const project = db.project(projectId);
    const thing: Thing = { kind: "event", id: url };
    return project
      ? responsibleFor(project, thing, owners, task).flatMap(
          ({ as, session }) => {
            const now = row(deps.continuationNow(session.id));
            return now && !deafWhy(now, project, thing)?.over
              ? [{ as, session: now }]
              : [];
          }
        )
      : [];
  };

  /** Why `session` would never hear of an outside item of project `projectId`, were it its own; undefined when it would. */
  const neverHears = (
    session: InstanceRow,
    projectId: string
  ): string | undefined => {
    const project = db.project(projectId);
    if (!project) {
      return "its project is gone";
    }
    const deaf = deafWhy(session, project, { kind: "event", id: "" });
    return deaf?.over ? deaf.why : undefined;
  };

  /** `event` as `session` is told it: one on an outside item other sessions own says which, and how each came to it. */
  const toldTo = (
    session: InstanceRow,
    project: ProjectRow,
    event: TriggerEvent
  ): TriggerEvent => {
    const owners = (
      event.thing.kind === "event"
        ? deps.itemOwners(project.id, event.thing.id)
        : []
    ).flatMap(({ id, via }) => {
      const owner = row(id);
      return owner
        ? [{ id, link: sessionLink(id, boardTitle(owner)), via }]
        : [];
    });
    if (
      owners.length === 0 ||
      owners.some(({ id }) => deps.continuationNow(id) === session.id)
    ) {
      return event;
    }
    const linksOf = (took: boolean): string[] =>
      owners.flatMap(({ link, via }) =>
        (via === TAKEN_OVER) === took ? [link] : []
      );
    return {
      ...event,
      what: triggerWords.ownedElsewhere(
        { opened: linksOf(false), took: linksOf(true) },
        event.what
      ),
    };
  };

  /** The sessions `thing`'s records name its owners for `event`, most specific first. */
  const namedOwners = async (
    project: ProjectRow,
    event: TriggerEvent
  ): Promise<InstanceRow[]> => {
    const { thing } = event;
    switch (thing.kind) {
      case "task":
        return await taskOwners(project, event);
      case "artifact": {
        // The session whose panel shows it to the person now, its writer,
        // then the writer's parent and up its delegation chain (the owner's
        // card "What a trigger wakes": "the writer of the page, a delegate's
        // parent"), which can reopen the ended writer in its own session.
        // 2026-12-06: two design graphs written by an ended delegate, shown
        // by its live parent, were pinned, and each pin started a fresh
        // session that knew nothing of them.
        const writer = db.artifacts.get(thing.id)?.instanceId;
        const showing = deps.showing(thing.id).filter((id) => id !== writer);
        const written = writer ? row(writer) : undefined;
        const owners = [
          ...showing.flatMap((id) => row(id) ?? []),
          ...(written ? chainOf(written) : []),
        ];
        return owners.filter(
          (one, at) => owners.findIndex((each) => each.id === one.id) === at
        );
      }
      case "event": {
        // An owner is told of what happened since the item is its own: what
        // came before a take over was nobody's to hear, and is no news to
        // the session that took it.
        const { happened = Number.POSITIVE_INFINITY, task } = event;
        const owners = deps
          .itemOwners(project.id, thing.id)
          .filter(({ toldFrom }) => followedFrom(toldFrom) <= happened);
        return responsibleFor(project, thing, owners, task).map(
          ({ session }) => session
        );
      }
      case "card":
      case "cause":
      case "connection":
      case "project":
      case "routine":
      case "session":
        return [];
      default:
        return unhandled("thing kind", thing.kind);
    }
  };

  /**
   * The first owner of `thing` that can hear it now, and whether it hears
   * it from a continuation: one over its token cap goes on from a summary
   * first, a trigger of words alone riding its opening ({@link continued}).
   * One going on already is told as any other, and reads it there.
   * `event` is the trigger as that owner is told it ({@link toldTo}).
   * With none, `waits`: why each that is not over can't take it now, in a
   * line; undefined when every one is over.
   */
  const liveOwner = async (
    project: ProjectRow,
    event: TriggerEvent
  ): Promise<
    | {
        continued: boolean;
        event: TriggerEvent;
        owner: InstanceRow;
        waits?: undefined;
      }
    | { waits: string | undefined }
  > => {
    const waits: string[] = [];
    for (const owner of await ownersOf(project, event)) {
      const fit = await fitness(owner, project, event.thing);
      const told = toldTo(owner, project, event);
      if (fit.why === undefined) {
        return { owner, event: told, continued: false };
      }
      // What rides a continuation's opening is text: marks, an act, or a
      // trigger carrying pictures or files passes over it.
      const rides =
        fit.continue &&
        !(event.carried || (event.own && event.own.kind !== "answers"));
      const went: GoneOn = rides
        ? await continued(project.id, owner, event, told)
        : { kind: "refused", why: fit.why };
      if (went.kind !== "refused") {
        return { owner, event: told, continued: went.kind === "filed" };
      }
      waits.push(...passOver(owner, event, went.why, fit.over));
    }
    return { waits: waits.length > 0 ? waits.join("; ") : undefined };
  };

  /** `owner` passed over for `event`, said in the log unless the event's caller says it; why it waits on `owner`, none when it is over. */
  const passOver = (
    owner: InstanceRow,
    event: TriggerEvent,
    why: string,
    over = false
  ): string[] => {
    if (over || !saidAgain(event)) {
      console.log(triggerWords.passedOver(shortId(owner.id), why));
    }
    return over ? [] : [triggerWords.waits(shortId(owner.id), why)];
  };

  /** `owner`, over its token cap, goes on from a summary with `event` riding its continuation's opening, as it is `told` it. */
  const continued = (
    projectId: string,
    owner: InstanceRow,
    event: TriggerEvent,
    told: TriggerEvent
  ): Promise<GoneOn> =>
    deps.continueWith(
      owner,
      {
        name: told.thing.name,
        note: triggerWords.continuedFor(told.what),
        text: triggerWords.again(linesOf(told)),
      },
      riddenTrigger(projectId, event)
    );

  /** The trigger as a session reads it. */
  const linesOf = (event: TriggerEvent) => ({
    at: (event.at ?? new Date()).toISOString(),
    delta: event.delta,
    skill: EVENT_SKILLS[event.kind],
    what: event.what,
    who: event.who,
  });

  /** The origin a trigger is drawn by: the hub's word, a routine's naming its routine. */
  const originOf = (event: Pick<TriggerEvent, "routine">): NeutralOrigin => ({
    kind: "system",
    name: event.routine ? `${ROUTINE_ORIGIN}${event.routine}` : PROJECT_ORIGIN,
  });

  /** Whether `event`'s own words are `session`'s: it is the one that asked, or its work goes on in it. */
  const askedBy = (
    session: InstanceRow,
    own: Extract<OwnSaid, { to: string }>
  ): boolean => deps.continuationNow(own.to) === session.id;

  /** How `session` hears `event` as the artifact's own notice: marks, or the answers to what it asked; undefined when it hears it as words. */
  const ownWay = (
    session: InstanceRow,
    { carried, delta, own, thing }: TriggerEvent
  ): (() => Promise<boolean>) | undefined => {
    if (own?.kind === "marks") {
      return () =>
        deps.hearMarks(session, thing.id, {
          text: delta,
          ...(carried ? { carried } : {}),
        });
    }
    return own?.kind === "answers" && askedBy(session, own)
      ? () => deps.hearAnswers(session, thing.id, own.since)
      : undefined;
  };

  /**
   * The person's words or act as `session` is told them: the one that asked
   * as they were made for it; any other an act with the trigger's words, or
   * nothing of its own.
   */
  const ownSaid = (
    session: InstanceRow,
    { delta, own, personSaid }: TriggerEvent
  ): PersonsSend | undefined => {
    if (own?.kind !== "said") {
      return;
    }
    if (askedBy(session, own)) {
      return own.said;
    }
    return own.said.by === "act"
      ? { ...own.said, personSaid: personSaid ?? [], text: delta }
      : undefined;
  };

  /** `event`, on project `projectId`'s thing, said to a session already on it: why it did not take it, or nothing. */
  const tell = async (
    projectId: string,
    session: InstanceRow,
    event: TriggerEvent
  ): Promise<string | undefined> => {
    const own = event.by === session.id ? undefined : ownWay(session, event);
    if (own) {
      if (!(await own())) {
        return "its session did not take it";
      }
      event.taken?.();
      return;
    }
    return db.atomically(() => {
      const why = said(projectId, session, event);
      if (why === undefined) {
        event.taken?.();
      }
      return why;
    });
  };

  /** The comments on a task of `projectId`'s that `event` carries, as the message that says them keeps them (core `NeutralUserMessage.onTask`). */
  const onTask = (projectId: string, { pieces, thing }: TriggerEvent) => {
    const comments = (pieces ?? []).flatMap(({ at, kind }) =>
      kind === "comment" ? [at] : []
    );
    return thing.kind === "task" && comments.length > 0
      ? { onTask: { projectId, taskId: thing.id, comments } }
      : {};
  };

  /** `event` in the hub's own way to a session: why it did not take it, or nothing. */
  const said = (
    projectId: string,
    session: InstanceRow,
    event: TriggerEvent
  ): string | undefined => {
    if (event.by === session.id) {
      return;
    }
    const own = ownSaid(session, event);
    if (own) {
      return deps.sendYours(session, own, event.carried);
    }
    if (event.who === "you") {
      // The person's words, drawn as theirs (sends.ts `personsMessage`).
      return deps.sendYours(
        session,
        {
          by: "you",
          words: event.delta,
          personSaid: event.personSaid ?? [],
          note: `${event.what} Follow the \`${EVENT_SKILLS[event.kind]}\` skill.`,
          ...onTask(projectId, event),
        },
        event.carried
      );
    }
    const sent = deps.send(session, {
      ...(event.carried ? { carried: event.carried } : {}),
      content: triggerWords.again(linesOf(event)),
      origin: originOf(event),
      ...(event.personSaid ? { personSaid: event.personSaid } : {}),
    });
    return sent.state === "pending"
      ? undefined
      : (sent.reason ?? "its session did not take it");
  };

  /**
   * A fresh session for `thing` at `place`, on the settings its kind takes,
   * named for it (its trigger's `title`, else its thing's name and what
   * happened), its brief opening with `notice`, why it was started, as
   * CawCo's notice, then `prompt`, and carrying what came with its trigger.
   * `briefed` runs in the transaction that records that brief as sent to it (work-items.ts `WorkItemRequest`).
   */
  const startFresh = async (
    project: ProjectRow,
    place: Place & { why?: PlaceWhy },
    thing: Thing & { name: string },
    kind: TriggerKind | undefined,
    event: StartingEvent,
    notice: string,
    prompt: string,
    briefed: ((instanceId: string) => void) | undefined = event.taken
  ): Promise<Routed> => {
    const set = deps.settings.forEvent(project, kind, event);
    const title = event.title ?? triggerWords.title(thing.name, event.kind);
    const parent: Parent = {
      id: thingParentId(thing),
      projectId: project.id,
      machineId: place.machineId,
      cwd: place.cwd,
      title,
      launchDir: "unknown",
      harness: null,
      model: null,
      sessionId: null,
      delegateType: null,
      mayStart: [ANY_TYPE],
    };
    const begun = await deps.workItems.startForHub(
      {
        title,
        notice,
        prompt,
        ...(event.carried ? { carried: event.carried } : {}),
        ...(event.personSaid ? { personSaid: event.personSaid } : {}),
        ...(briefed ? { briefed } : {}),
        host: true,
        cwd: place.cwd,
        machineId: place.machineId,
        ...(place.why ? { placeWhy: place.why } : {}),
        harness: set.harness,
        ...(set.model ? { model: set.model } : {}),
        ...(set.account ? { account: set.account } : {}),
        // Fleet watch's run asks the person for what it proposes (an admin
        // write): never in Full Send, which would run it unasked (asks.ts).
        mode:
          event.kind === "fleet-watch" && set.mode === "fullSend"
            ? triggerModeDefault(set.harness)
            : set.mode,
        mayStart: [ANY_TYPE],
        skills: [EVENT_SKILLS[event.kind]],
        origin: "event",
        // Fleet watch's run reads and decides; it never edits.
        ...(event.kind === "fleet-watch" ? { role: "overseer" as const } : {}),
      },
      parent
    );
    if (begun instanceof ElysiaStatus) {
      return { to: "lost", why: waitsWhy(begun.response) };
    }
    console.log(
      `[triggers] ${project.name}: a fresh session for ${thing.kind} ${thing.id} started (item ${begun.item.id}, session ${shortId(begun.item.instanceId)})`
    );
    return {
      to: "fresh",
      started: true,
      instanceId: begun.item.instanceId,
      itemId: begun.item.id,
    };
  };

  /**
   * Why `event` waits, its project having `cause` to start no session for
   * it: `stopped` when the one thing in the way is the project's switch and
   * a session its thing is its own can run again, which hears it then; what
   * refuses that session's input now, when that is all that keeps it.
   */
  const waitsFor = async (
    project: ProjectRow,
    event: TriggerEvent,
    { cause, why }: Waits
  ): Promise<Waits> => {
    if (cause !== "asleep") {
      return { cause, ...(why ? { why } : {}) };
    }
    const own = (await ownersOf(project, event)).filter(
      (one) => !(cawDeaf(one, project, event.thing) || deps.overForGood(one))
    );
    if (own.some((one) => ENDED_STATUSES.has(one.status))) {
      return { cause: "stopped" };
    }
    const [refused] = own.flatMap(
      (one) => deafWhy(one, project, event.thing) ?? []
    );
    return refused && !refused.over
      ? { cause: "session", why: refused.why }
      : { cause };
  };

  /** What the person sent of artifact `id` that is held now, said on it: the oldest, with why it waits; nothing once none is. */
  const sayWaits = (id: string): void => {
    const [oldest] = db.triggers.heldOf(id);
    deps.artifactWaits(
      id,
      oldest?.cause
        ? {
            at: oldest.at.toISOString(),
            cause: oldest.cause,
            ...(oldest.causeWhy ? { why: oldest.causeWhy } : {}),
          }
        : null
    );
  };

  /** The artifacts among what `held` is on, once each. */
  const artifactsOf = (held: HeldTriggerRow[]): Set<string> =>
    new Set(
      held.flatMap((one) => (one.thingKind === "artifact" ? [one.thingId] : []))
    );

  /** The tasks `held` carries comments of read again, once each: whether each still waits, or why, moved. */
  const sayTasks = (held: HeldTriggerRow[]): void => {
    const tasks = new Map(
      held.flatMap((one) =>
        one.pieces ? [[`${one.projectId}\0${one.thingId}`, one] as const] : []
      )
    );
    for (const { projectId, thingId } of tasks.values()) {
      deps.taskWaits(projectId, thingId);
    }
  };

  /** Why each of `held` waits now ({@link waitsFor} the `cause` its project has), kept on it and said on every artifact and task among them. */
  const sayAllWait = async (
    project: ProjectRow,
    held: HeldTriggerRow[],
    waits: Waits
  ): Promise<void> => {
    const moved: HeldTriggerRow[] = [];
    for (const one of held) {
      const event = heldEvent(one);
      const { cause, why = null } = event
        ? await waitsFor(project, event, waits)
        : waits;
      if (one.cause !== cause || one.causeWhy !== why) {
        db.triggers.sayWhy([one.id], cause, why);
        moved.push(one);
      }
    }
    for (const id of artifactsOf(held)) {
      sayWaits(id);
    }
    sayTasks(moved);
  };

  /** Session `by` has `taken`: no artifact or task's comment among them waits on its project any more, but one held anew since, which says why by itself. */
  const sayTaken = (taken: HeldTriggerRow[], by: string): void => {
    for (const id of artifactsOf(taken)) {
      if (db.triggers.heldOf(id).length === 0) {
        deps.artifactWaits(id, null, by);
      }
    }
    sayTasks(taken);
  };

  /** Holds `event` on its project for `cause`, `refused` by a session in the words it shows: nothing started for it. `why` is the log's. Its row's id. */
  const keep = (
    project: ProjectRow,
    event: TriggerEvent,
    cause: HoldCause,
    why: string,
    refused?: string
  ): string => {
    const id = db.atomically(() => {
      const kept = db.triggers.hold(project.id, {
        at: event.at ?? new Date(),
        ...(event.carried ? { carried: event.carried } : {}),
        delta: event.delta,
        kind: event.kind,
        thing: event.thing,
        what: event.what,
        who: event.who,
        cause,
        ...(refused ? { causeWhy: refused } : {}),
        ...(event.pieces ? { pieces: event.pieces } : {}),
        ...(event.own ? { own: event.own } : {}),
        ...(event.personSaid ? { personSaid: event.personSaid } : {}),
      });
      event.taken?.();
      return kept;
    });
    console.log(
      `[triggers] ${project.name}: ${event.kind} on ${event.thing.kind} ${event.thing.id} is held: ${why}`
    );
    if (event.thing.kind === "artifact") {
      sayWaits(event.thing.id);
    } else if (event.pieces) {
      deps.taskWaits(project.id, event.thing.id);
    }
    return id;
  };

  /** {@link keep}, as where the trigger went. */
  const hold = (...held: Parameters<typeof keep>) => {
    keep(...held);
    const [, , cause, why] = held;
    return { to: "held" as const, cause, why };
  };

  /**
   * The session already on `event`'s thing that took it: the thing's fresh
   * session, its live owner; undefined when none did. A fresh session that
   * refuses it is where it is lost, and so is an inbound event whose owner
   * can't take it now.
   */
  const heardOnThing = async (
    project: ProjectRow,
    event: TriggerEvent,
    keyed: Thing
  ): Promise<Routed | undefined> => {
    const on = freshOn(project.id, keyed);
    if (on) {
      const why = await tell(project.id, on.session, event);
      if (why === undefined) {
        return {
          to: "fresh",
          started: false,
          instanceId: on.session.id,
          itemId: on.item.id,
        };
      }
      // Its own session refused it: it waits on the project, never on a
      // second session; fleet watch's is never held (the person is told),
      // nor is an inbound event, which the door says again (intake.ts).
      return event.kind === "fleet-watch" || saidAgain(event)
        ? { to: "lost", why }
        : hold(project, event, "session", why);
    }
    return await heardByOwner(project, event);
  };

  /** `event` told to its thing's live owner; undefined when there is none, or it can't take it now and the caller does not say it again. */
  const heardByOwner = async (
    project: ProjectRow,
    event: TriggerEvent
  ): Promise<Routed | undefined> => {
    const live = await liveOwner(project, event);
    let { waits } = live;
    if ("owner" in live) {
      const why = live.continued
        ? undefined
        : await tell(project.id, live.owner, live.event);
      if (why === undefined) {
        if (live.continued) {
          event.taken?.();
        }
        return { to: "owner", instanceId: live.owner.id };
      }
      [waits] = passOver(live.owner, event, why);
    }
    return waits !== undefined && saidAgain(event)
      ? { to: "lost", why: waits }
      : undefined;
  };

  /**
   * `event` with no folder that can take its session: held on the project,
   * the person asked. A routine's run is its routine's to keep, which goes
   * once a folder can take it (routines.ts): held here too, it would run
   * twice.
   */
  const noFolderFor = (
    project: ProjectRow,
    event: TriggerEvent,
    held: HeldForPlace
  ): Routed => {
    const why = workPlaceWords.held(
      project.name,
      held,
      held.machines.map(deps.machineName)
    );
    if (event.kind === "routine-run") {
      return { to: "lost", why, held };
    }
    const routed = hold(project, event, "folder", why);
    deps.placeHeldMoved();
    return routed;
  };

  /**
   * Where a fresh session for `event` starts: a folder of the project's, its
   * work being the project's. Two need none, and start where Caw talks: one
   * that sets the project up, and fleet watch's run, which reads a session's
   * record and decides.
   */
  const placeFor = async (
    project: ProjectRow,
    event: Pick<TriggerEvent, "kind">
  ) => {
    if (event.kind === "fleet-watch" || deps.settingUp(project)) {
      return await deps.place(project);
    }
    const picked = deps.folder(project);
    return picked.kind === "held" ? { held: picked.held } : picked;
  };

  /**
   * Where a fresh session for `event` starts now ({@link placeFor}), or what
   * bars one: `gate`'s triggers off, its spend cap reached, no machine
   * online, no folder that can take the work, or the machine still checking
   * which harnesses it runs.
   */
  const startNow = async (
    project: ProjectRow,
    event: StartingEvent,
    kind: TriggerKind | undefined,
    gate = project
  ): Promise<Start | AnyProblem> => {
    if (!gate.eventsOn) {
      return { bar: "asleep", why: triggerWords.heldOff };
    }
    const capped = deps.caps.quiets(gate.id);
    if (capped !== undefined) {
      return { bar: "cap", why: triggerWords.heldCapped(capped) };
    }
    const place = await placeFor(project, event);
    if (!place) {
      return { bar: "machine", why: triggerWords.heldNoMachine };
    }
    if (isProblem(place)) {
      return place;
    }
    if ("held" in place) {
      return { bar: "folder", held: place.held };
    }
    const { harness } = deps.settings.forEvent(project, kind, event);
    return deps.checking(place.machineId, harness)
      ? {
          bar: "checking",
          why: triggerWords.heldChecking(
            deps.machineName(place.machineId),
            harnessLabel(harness)
          ),
        }
      : { place };
  };

  /** {@link startNow} for `event` itself, on the settings its kind takes and the project whose triggers gate it. */
  const startFor = (project: ProjectRow, event: TriggerEvent) =>
    startNow(
      project,
      event,
      settingKindOf(event),
      event.gate ? db.project(event.gate) : undefined
    );

  /**
   * Whether no session can take `event` now, so {@link route} would hold it
   * on its project: none on its thing hears it, and something bars a fresh
   * one. Nothing is told, started or held by asking.
   */
  const barred = async (
    projectId: string,
    event: TriggerEvent
  ): Promise<boolean> => {
    const project = db.project(projectId);
    if (!project) {
      return false;
    }
    const keyed = keyThingOf(event.thing);
    return await routing.run(keyOf(projectId, keyed), async () => {
      const on = freshOn(project.id, keyed);
      if (on) {
        return deps.refusal(on.session) !== undefined;
      }
      for (const owner of await ownersOf(project, event)) {
        const fit = await fitness(owner, project, event.thing);
        if (fit.why === undefined || fit.continue) {
          return false;
        }
      }
      if (event.kind === "task-input" && !project.hearsTasks) {
        return false;
      }
      const start = await startFor(project, event);
      return !isProblem(start) && "bar" in start;
    });
  };

  /** {@link route} once no start for its thing is under way. */
  const routeNow = async (
    project: ProjectRow,
    event: TriggerEvent,
    keyed: TriggerEvent["thing"]
  ): Promise<Routed> => {
    const heard = await heardOnThing(project, event, keyed);
    if (heard) {
      return heard;
    }
    if (event.kind === "task-input" && !project.hearsTasks) {
      return { to: "kept", why: triggerWords.notHeard };
    }
    // No session is responsible for it: nothing starts.
    if (event.kind === "inbound-event") {
      return { to: "kept", why: triggerWords.noOwner };
    }
    // Fleet watch's trigger is never held: the person is told instead.
    const start = await startFor(project, event);
    if (isProblem(start)) {
      return { to: "lost", why: start.response.detail };
    }
    if ("held" in start) {
      return noFolderFor(project, event, start.held);
    }
    if ("bar" in start) {
      if (event.kind === "fleet-watch") {
        return { to: "lost", why: start.why };
      }
      const { cause, why } = await waitsFor(project, event, {
        cause: start.bar,
      });
      return hold(
        project,
        event,
        cause,
        why ?? (cause === "stopped" ? triggerWords.heldStopped : start.why),
        why
      );
    }
    return await startFresh(
      project,
      start.place,
      keyed,
      settingKindOf(event),
      event,
      triggerWords.headline(event.what, event.who),
      triggerWords.brief(
        `the project “${project.name}”`,
        event.thing.name,
        idleMinutes,
        linesOf(event)
      )
    );
  };

  /**
   * One trigger on a thing of a project, to the session that hears it: the
   * thing's fresh session, else its live owner, else a fresh one; held on
   * the project while its triggers are off, it is past its spend cap, or no
   * machine of its is online, until one of them can hear it.
   * Triggers on one thing (on an artifact, on any of its work's: {@link
   * keyThingOf}) are routed one at a time: one that comes while its fresh
   * session starts waits for it.
   */
  const route = async (
    projectId: string,
    event: TriggerEvent
  ): Promise<Routed> => {
    const project = db.project(projectId);
    if (!project) {
      return { to: "lost", why: `The hub keeps no project ${projectId}.` };
    }
    const keyed = keyThingOf(event.thing);
    return await routing.run(keyOf(projectId, keyed), async () => {
      const routed = await routeNow(project, event, keyed).catch(
        (error: unknown): Routed => ({ to: "lost", why: errorWords(error) })
      );
      // What the person did on a task has no page to say it wasn't sent.
      return routed.to === "lost" && personOnTask(event)
        ? hold(project, event, "session", routed.why)
        : routed;
    });
  };

  /** {@link route} for callers that only log where it did not go: a trigger is never lost silently. */
  const routeQuietly = (projectId: string, event: TriggerEvent): void => {
    deps.lifetime.fork(
      "trigger route",
      Effect.tryPromise(() =>
        route(projectId, event).then(
          (routed) => {
            if (routed.to === "lost") {
              console.warn(
                `[triggers] ${projectId}: ${event.kind} on ${event.thing.kind} ${event.thing.id} reached nobody: ${routed.why}`
              );
            }
          },
          (error: unknown) =>
            console.warn(
              `[triggers] ${projectId}: ${event.kind} on ${event.thing.kind} ${event.thing.id} reached nobody: ${errorWords(error)}`
            )
        )
      )
    );
  };

  /**
   * `trigger` rode a continuation that did not come, for `reason`: no
   * session has it, so it is routed again, its owner passed over with why
   * ({@link TriggersDeps.continueWith}). It is held on its project first,
   * before this returns, so a hub that ends here has it still, and stays
   * held when no session takes it. An inbound event is its door's to say
   * again.
   */
  const sentBack = (trigger: RiddenTrigger, reason: string): void => {
    const { at, inbound, kind, projectId, ...rest } = trigger;
    if (inbound) {
      deps.sayAgain(inbound);
      return;
    }
    const project = db.project(projectId);
    if (!(project && isEventKind(kind))) {
      console.warn(
        `[triggers] ${projectId}: ${kind} on ${rest.thing.kind} ${rest.thing.id} reached nobody: ${reason}`
      );
      return;
    }
    const event: TriggerEvent = { ...rest, at: new Date(at), kind };
    const why = triggerWords.notContinued(reason);
    const id = keep(project, event, "session", why, why);
    deps.lifetime.fork(
      "trigger sent back",
      Effect.tryPromise(() =>
        deps.turns.runAll(
          projectId,
          event.thing.kind === "task" ? [event.thing.id] : [],
          () => heldTurns.run(projectId, () => routeHeld(projectId, id, event))
        )
      ).pipe(
        Effect.catch(({ cause }) =>
          Effect.sync(() =>
            console.warn(
              `[triggers] ${projectId}: ${kind} on ${rest.thing.kind} ${rest.thing.id} stays held: ${errorWords(cause)}`
            )
          )
        )
      )
    );
  };

  /** `event`, held as row `id`, routed as it was the first time, its row let go of by whoever has it; nothing once the row went another way. In the project's held turn. */
  const routeHeld = async (
    projectId: string,
    id: string,
    event: TriggerEvent
  ): Promise<void> => {
    const held = db.triggers.heldOn(projectId).find((one) => one.id === id);
    if (!held) {
      return;
    }
    const letGo = () => db.triggers.letGo([id]);
    const routed = await route(projectId, { ...event, taken: letGo });
    switch (routed.to) {
      case "owner":
      case "fresh":
        sayTaken([held], routed.instanceId);
        return;
      case "kept":
        letGo();
        sayTasks([held]);
        return;
      // Held anew with its own reason, or as it was.
      case "held":
      case "lost":
        return;
      default:
        unhandled("route", routed);
    }
  };

  /** Why the task `taskId` is gone, or nothing while the project has it. */
  const taskGone = async (
    projectId: string,
    taskId: string
  ): Promise<string | undefined> => {
    const task = await deps.tasks.get(projectId, taskId);
    return isProblem(task) && task.response.code === "task-missing"
      ? task.response.detail
      : undefined;
  };

  /** Why the artifact or decision page `id` is gone, or nothing while it stands. */
  const artifactGone = (kind: "artifact" | "card", id: string) => {
    // A decision page no artifact names yet (decisions.ts) is its folder's.
    if (id.startsWith("decisions/") || db.artifacts.get(id)) {
      return;
    }
    return `the ${kind === "card" ? "decision page" : "artifact"} ${id} was deleted`;
  };

  /** Why a thing the hub keeps a row of is gone, or nothing while it stands; a task is {@link taskGone}'s. */
  const rowGone = (thing: Thing): string | undefined => {
    switch (thing.kind) {
      case "artifact":
      case "card":
        return artifactGone(thing.kind, thing.id);
      case "connection":
        return db.connections.byName(thing.id)
          ? undefined
          : `the connection “${thing.id}” was removed`;
      case "routine":
        return db.routines.get(thing.id)
          ? undefined
          : `the routine ${thing.id} was deleted`;
      case "session":
        return row(thing.id) ? undefined : `the session ${thing.id} is gone`;
      // A fleet-watch cause's trigger is never held (fleet-watch.ts).
      case "cause":
      case "event":
      case "project":
      case "task":
        return;
      default:
        return unhandled("thing kind", thing.kind);
    }
  };

  /** Why `thing` is gone, so a trigger held on it is closed, not routed; undefined while it stands. */
  const goneWhy = async (
    project: ProjectRow,
    thing: Thing
  ): Promise<string | undefined> =>
    thing.kind === "task"
      ? await taskGone(project.id, thing.id)
      : rowGone(thing);

  /** Where the project's held list starts a session now ({@link startNow}); nothing while something bars one, which every artifact it holds a send of then says. */
  const rerunPlace = async (
    project: ProjectRow
  ): Promise<(Place & { why?: PlaceWhy }) | undefined> => {
    const start = await startNow(project, HELD_START, undefined);
    if (isProblem(start)) {
      console.warn(
        `[triggers] ${project.name}: what it holds stays held: ${start.response.detail}`
      );
      return;
    }
    if ("place" in start) {
      return start.place;
    }
    await sayAllWait(project, db.triggers.heldOn(project.id), {
      cause: start.bar,
    });
  };

  /**
   * `event`, held till now, told to the session its thing is its own
   * ({@link freshOn}, else the first of {@link ownersOf} that takes it now):
   * that session, or undefined when none took it. `ran`: only when that
   * session is among them. One over its token cap hears it all the same: it
   * runs already, and what it hears is a line of the person's.
   */
  const heardByOwn = async (
    project: ProjectRow,
    event: TriggerEvent,
    ran?: string
  ): Promise<string | undefined> => {
    const on = freshOn(project.id, keyThingOf(event.thing));
    const own = on ? [on.session] : await ownersOf(project, event);
    if (ran !== undefined && !own.some((one) => one.id === ran)) {
      return;
    }
    for (const session of own) {
      if (
        deafWhy(session, project, event.thing) === undefined &&
        (await tell(project.id, session, event)) === undefined
      ) {
        return session.id;
      }
    }
  };

  /**
   * Each of `held` told to the session its thing is its own
   * ({@link heardByOwn}), oldest first, let go of in the step that tells it;
   * what none of them took.
   */
  const toTheirOwn = async (
    project: ProjectRow,
    held: HeldTriggerRow[],
    ran?: string
  ): Promise<HeldTriggerRow[]> => {
    const rest: HeldTriggerRow[] = [];
    for (const one of held) {
      const event = heldEvent(one);
      const heard =
        event &&
        (await routing.run(keyOf(project.id, keyThingOf(event.thing)), () =>
          heardByOwn(
            project,
            { ...event, taken: () => db.triggers.letGo([one.id]) },
            ran
          )
        ));
      if (heard === undefined) {
        rest.push(one);
        continue;
      }
      console.log(
        `[triggers] ${project.name}: ${one.kind} on ${one.thingKind} ${one.thingId}, held since ${one.at.toISOString()}, went to its session ${shortId(heard)}`
      );
      sayTaken([one], heard);
    }
    return rest;
  };

  /**
   * What `projectId` holds that is a session's to hear now: a report held for
   * Caw is his (ask-routing.ts), and what waits on a task whose attempt has
   * yet to get its brief waits for that, which may say it
   * ({@link TriggersDeps.briefOwed}).
   */
  const heldForSessions = (projectId: string): HeldTriggerRow[] =>
    db.triggers
      .heldOn(projectId)
      .filter(
        (one) =>
          one.kind !== HELD_REPORT &&
          !(one.thingKind === "task" && deps.briefOwed(projectId, one.thingId))
      );

  /** The tasks `projectId` holds something on. */
  const heldTasks = (projectId: string): string[] =>
    db.triggers
      .heldOn(projectId)
      .flatMap((one) => (one.thingKind === "task" ? [one.thingId] : []));

  /** The held rows whose thing still stands, an inbound event's aside; each other is closed and let go of, its reason logged. */
  const standing = async (
    project: ProjectRow,
    held: HeldTriggerRow[]
  ): Promise<HeldTriggerRow[]> => {
    const kept: HeldTriggerRow[] = [];
    for (const one of held) {
      // An inbound event held before nothing started for one: it stays on its item.
      const gone =
        one.kind === "inbound-event"
          ? triggerWords.noOwner
          : await goneWhy(project, { kind: one.thingKind, id: one.thingId });
      if (gone === undefined) {
        kept.push(one);
        continue;
      }
      db.triggers.letGo([one.id]);
      console.log(
        `[triggers] ${project.name}: ${one.kind} on ${one.thingKind} ${one.thingId}, held since ${one.at.toISOString()}, is closed: ${gone}`
      );
    }
    return kept;
  };

  /** The held rows grouped by thing, oldest first within each, and the pictures and files that came with them, which one message carries together: each picture is named by its place there. */
  const heldThings = (
    held: HeldTriggerRow[]
  ): { carried?: Carried; things: HeldThing[] } => {
    const things = new Map<string, HeldThing>();
    const images: NonNullable<Carried["images"]> = [];
    const attachments: NonNullable<Carried["attachments"]> = [];
    for (const one of held) {
      const key = `${one.thingKind}\0${one.thingId}`;
      const thing = things.get(key) ?? { name: one.thingName, held: [] };
      thing.held.push({
        at: one.at.toISOString(),
        delta: picturesAfter(one.delta, images.length),
        personSaid: one.personSaid ?? [],
        what: one.what,
        who: one.who,
      });
      things.set(key, thing);
      images.push(...(one.carried?.images ?? []));
      attachments.push(...(one.carried?.attachments ?? []));
    }
    return {
      things: [...things.values()],
      ...(images.length + attachments.length > 0
        ? { carried: { attachments, images } }
        : {}),
    };
  };

  /** {@link rerunHeld} in the project's turn, and in that of each task it holds something on: a session starting on one lets go of what its brief says before this reads it, or starts after. */
  const rerunNow = async (projectId: string): Promise<Routed | undefined> => {
    for (const report of db.triggers.heldOn(projectId)) {
      if (report.kind === HELD_REPORT) {
        // Told to him, or held again, in the step that lets go of it.
        db.atomically(() => {
          db.triggers.letGo([report.id]);
          deps.reportHeld(report);
        });
      }
    }
    const project = db.project(projectId);
    if (!project) {
      return;
    }
    const kept = await toTheirOwn(
      project,
      await standing(project, heldForSessions(projectId))
    );
    const place = await rerunPlace(project);
    if (!place) {
      return;
    }
    if (kept.length === 0) {
      deps.placeHeldMoved();
      return;
    }
    const skill = EVENT_SKILLS["held-triggers"];
    const { carried, things } = heldThings(kept);
    const started = await startFresh(
      project,
      place,
      {
        kind: "project",
        id: project.id,
        name: triggerWords.heldThing(project.name),
      },
      undefined,
      {
        ...HELD_START,
        ...(carried ? { carried } : {}),
        personSaid: things.flatMap((thing) =>
          thing.held.flatMap((one) => one.personSaid.map(triggerWords.heldText))
        ),
        title: triggerWords.title(project.name, "held-triggers"),
      },
      triggerWords.heldNotice(project.name),
      triggerWords.held(
        `the project “${project.name}”`,
        idleMinutes,
        skill,
        things
      ),
      (instanceId) => {
        db.triggers.letGo(kept.map((one) => one.id));
        sayTaken(kept, instanceId);
      }
    ).catch((error: unknown): Routed => ({
      to: "lost",
      why: errorWords(error),
    }));
    deps.placeHeldMoved();
    if (started.to === "lost") {
      await sayAllWait(project, kept, { cause: "session", why: started.why });
      // Tried again at each change of the accounts: said when it moved.
      if (refusedSaid.get(projectId) !== started.why) {
        refusedSaid.set(projectId, started.why);
        console.warn(
          `[triggers] ${project.name}: what was held did not reach a session, and stays held: ${started.why}`
        );
      }
    } else {
      refusedSaid.delete(projectId);
    }
    return started;
  };

  /**
   * What the project held while nothing could start for it, once a session
   * can: first each report held for Caw, handed on to him; then each held
   * trigger whose thing's own session takes input, told to it; then, its
   * triggers on, under its spend cap, a machine of its online, one fresh
   * session reads every other whose thing still stands,
   * grouped by thing, and decides what to act on; a trigger whose thing is
   * gone is closed, its reason logged. Nothing held, nothing starts. A held
   * row goes in the transaction that records that session's brief as sent to
   * it, and one run at a time per project reads the list: a hub that dies
   * before that has it held still, and hands it on when it is back; one that
   * dies after owes it to that session as any send. The one moment it can't
   * tell apart is between the brief leaving for the machine and that
   * transaction's end: the machine's session has read it, the hub has no
   * record of it, and a second session reads it too.
   */
  const rerunHeld = async (projectId: string): Promise<Routed | undefined> => {
    const taken = new Set(heldTasks(projectId));
    const ran = await deps.turns.runAll(projectId, [...taken], () =>
      heldTurns.run(projectId, async () =>
        // Held on another task while these turns were waited for: its turn first.
        heldTasks(projectId).every((taskId) => taken.has(taskId))
          ? { routed: await rerunNow(projectId) }
          : undefined
      )
    );
    return ran ? ran.routed : await rerunHeld(projectId);
  };

  /** Why what the project holds waits moved, no session starting for it (its Caw put to sleep, the session it is for deleted): said on each artifact it holds a send of. */
  const heldWhyMoved = async (projectId: string): Promise<void> => {
    const project = db.project(projectId);
    if (project) {
      await rerunPlace(project);
    }
  };

  /**
   * What a start waits on may have ended (`since`: a machine came online or
   * said which harnesses it runs, the accounts moved): each project that
   * holds a trigger runs its held list ({@link rerunHeld}), which starts a
   * session where one now can.
   */
  const rerunAll = async (since: string): Promise<void> => {
    await Promise.all(
      db.triggers
        .heldProjects()
        .map((projectId) =>
          rerunHeld(projectId).catch((error: unknown) =>
            console.warn(
              `[triggers] ${projectId}: ${since}, and what it holds stays held: ${errorWords(error)}`
            )
          )
        )
    );
  };

  /**
   * Session `instanceId`'s status moved (db board-log.ts `status`, by
   * whichever path wrote it). Running, it hears what each project holds of
   * the things that are its own, whatever started it and whether or not the
   * project starts sessions: a message to a session the person had stopped,
   * its Restart, a delegate's reopening, its restore after a hub's own
   * restart. Ended or gone, what waited for it says what it waits for now.
   */
  const statusMoved = async (instanceId: string): Promise<void> => {
    const projects = db.triggers.heldProjects();
    if (projects.length === 0) {
      return;
    }
    const status = row(instanceId)?.status;
    if (status === "running") {
      for (const projectId of projects) {
        await heldTurns.run(projectId, async () => {
          const project = db.project(projectId);
          if (project) {
            await toTheirOwn(project, heldForSessions(projectId), instanceId);
          }
        });
      }
    } else if (status === undefined || ENDED_STATUSES.has(status)) {
      for (const projectId of projects) {
        await heldWhyMoved(projectId);
      }
    }
  };

  /** Why the fresh session `session` is still pending, or nothing: an ask of its waits, a delegate of its lives. */
  const pendingOf = (session: InstanceRow): string | undefined =>
    deps.openAsk(session.id) ??
    (db.liveWorkItemsOf(session.id).length > 0
      ? "a delegate of its is live"
      : undefined);

  /** Whether the fresh session `session` of `item` has sat idle {@link idleMs}: out of a turn that long since its last, or since it began. */
  const idleLong = (
    item: { createdAt: Date },
    session: InstanceRow,
    now: number
  ): boolean => {
    const state = deps.idle(session.id);
    const since = Math.max(state.lastTurnAt ?? 0, item.createdAt.getTime());
    return !state.busy && now - since >= idleMs;
  };

  /**
   * A fresh session past its idle spell with a message it never read: kept
   * while the hub holds that message for a wait that ends by itself, failed
   * otherwise. True when it had such a message.
   */
  const unreadSettled = (
    item: { id: string; parentInstanceId: string },
    session: InstanceRow
  ): boolean => {
    const unread = deps.unread(session.id);
    if (!unread) {
      return false;
    }
    if (unread.hold && WAITS_ITSELF.has(unread.hold)) {
      if (!heldSaid.has(item.id)) {
        heldSaid.add(item.id);
        console.log(
          `[triggers] ${item.id} stays past its idle spell: a message to it waits at the hub (${unread.hold})`
        );
      }
      return true;
    }
    heldSaid.delete(item.id);
    console.warn(
      `[triggers] ${item.id} (${item.parentInstanceId}) fails: a message to it went unread for ${idleMinutes} minutes (${unread.hold ?? "handed to its machine"})`
    );
    deps.workItems.failForHub(
      item.id,
      triggerWords.endedUnread(
        idleMinutes,
        deps.idle(session.id).lastTurnAt === null
      )
    );
    return true;
  };

  /**
   * The idle sweep: each fresh session idle {@link idleMs} with nothing
   * pending ends. One with a message it never read is not idle: it stays
   * while the hub holds that message for a wait that ends by itself, and
   * fails otherwise, since no process will read it (on 2026-12-02 eleven
   * sessions whose start was refused were filed as done after five quiet
   * minutes, their briefs never read).
   */
  const sweep = (): void => {
    const now = Date.now();
    for (const item of db.liveWorkItems()) {
      const session =
        item.projectId && !item.taskId && isThingParent(item.parentInstanceId)
          ? row(item.instanceId)
          : undefined;
      if (!(session && idleLong(item, session, now))) {
        continue;
      }
      if (unreadSettled(item, session)) {
        continue;
      }
      const pending = pendingOf(session);
      if (pending) {
        if (!heldSaid.has(item.id)) {
          heldSaid.add(item.id);
          console.log(
            `[triggers] ${item.id} stays past its idle spell: ${pending}`
          );
        }
        continue;
      }
      heldSaid.delete(item.id);
      console.log(
        `[triggers] ${item.id} (${item.parentInstanceId}) ends: idle ${idleMinutes} minutes with nothing pending`
      );
      deps.workItems.endForHub(item.id, triggerWords.endedIdle(idleMinutes));
    }
  };
  deps.lifetime.every("fresh session sweep", SWEEP_MS, sweep);

  return {
    answering,
    barred,
    neverHears,
    rerunAll,
    route,
    routeQuietly,
    heldWhyMoved,
    rerunHeld,
    sentBack,
    statusMoved,
    sweep,
  };
};

export type Triggers = ReturnType<typeof createTriggers>;
