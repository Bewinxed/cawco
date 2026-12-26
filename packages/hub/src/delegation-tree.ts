/**
 * `delegate_list` (Projects spec §5.2, "Visibility for agents"): a session's
 * own tree of the sessions it directs (core controller.ts: its delegates,
 * and the sessions it took charge of with `orchestrate`, whose answer is
 * these same rows; and, under each of them, the runs the hub started on its
 * work that run now, a check's reviewer among them, whose asks are the
 * caller's to answer: answerers.ts), read once per call from what the hub already keeps —
 * the work items, their sessions' rows, the sends still unread, the plan, and
 * the same prompt-cache test `handoff`'s cold check makes. A project's conversation
 * sees every attempt in its project beside its own delegates, as co-parent
 * (§5.3 conversation authority).
 */

import type { FilingStage } from "@cawco/core/context-filing";
import { mayStartType } from "@cawco/core/delegate-types";
import type { HarnessKind } from "@cawco/core/harness/kinds";
import type { InstanceRow } from "@cawco/core/protocol";
import { shortId } from "@cawco/core/short-id";
import { HOUR_MS } from "@cawco/core/time";
import type { TranscriptPage } from "@cawco/core/transcript-types";
import { timeTarget } from "@cawco/core/wait-targets";
import type { WorkItemState } from "@cawco/core/work-items";
import type { AnswerWait } from "./answer-waits";
import { answerersOf, startedOn } from "./answerers";
import type { DbShape } from "./db";
import type { WorkItemRow } from "./db/project-work";
import { nextTurnPrice, type TurnFacts } from "./decide";
import { byHandle } from "./handles";
import type { CacheState, KeepAliveRow } from "./keep-alive";
import { boardTitle, sessionLabel } from "./labels";
import type { Plans } from "./plans";
import type { ProblemsOf } from "./refusal";
import { type Step, stepsEnough, stepsOf } from "./transcript-steps";
import type { QueuedDelegate } from "./work-items";
import type { GuestKept, HeldWork, Unlanded } from "./workspaces";

/** `live`: items not dismissed that are not ended or ended in the last hour; `all`: every one. */
type DelegateListInclude = "live" | "all";

/**
 * One `delegate_list` read. With `since` or `before`, only what that window
 * holds: delegates whose lifetime touches it (started before `before`, and
 * ended after `since` or still live), workspaces held inside it, and queued
 * delegates queued before its end. With `target`, that one delegate of the
 * caller's tree in full ({@link DelegatePeek}): its steps' `page`, of
 * {@link STEPS_PAGE}, when `steps` is `all`; its last {@link STEPS_RECENT}
 * when `recent`.
 */
export interface DelegateListQuery {
  before?: Date;
  include: DelegateListInclude;
  since?: Date;
  target?: { asked: string; page: number; steps: "recent" | "all" };
}

/** How many of its newest steps a concise look at one delegate names. */
const STEPS_RECENT = 8;
/** How many steps one page of a detailed look holds. */
const STEPS_PAGE = 50;
/** The fewest transcript pages read back for a look; past it the steps say they were cut. */
// @limit measured: a page; the next page's cursor rides the answer. 40 is the rows one page returns
export const PAGES_READ_MOST = 40;

/** How long an ended item stays in a `live` read. */
const ENDED_LIVE_MS = HOUR_MS;

/**
 * What a session's next turn costs by recorded usage (decide.ts
 * `nextTurnPrice`): its cache, its context's tokens (null when its harness
 * reported none), and the dollars (null when unpriced).
 */
export interface TurnCost {
  cache: CacheState["kind"];
  tokens: number | null;
  usd: number | null;
}

/**
 * What a fresh delegate of `type` pays for its first turn on the harness
 * it runs: the median of every recorded one and how many sessions it
 * rests on (db turn-usage.ts `firstTurnUsd`); null with none recorded.
 */
export interface FreshStart {
  first: { sessions: number; usd: number } | null;
  harness: HarnessKind;
  type: string;
}

/** The files a session's folder changed against its base, or why they could not be read. */
export type ChangedFiles =
  | {
      files: string[];
      /** The repository they are in, one name for every checkout of it: its origin, else its root on its machine. */
      repo: string;
      /** The working tree's root, as its machine names it. */
      root: string;
      /** The working tree they stand in, on its machine. */
      tree: string;
    }
  | { unread: string };

/** A working tree listed sessions stand in, by its root. */
interface SharedTree {
  root: string;
  sessions: { instanceId: string; title: string }[];
}

/** One file changed in more than one working tree: the copies meet as they land. */
export interface SharedFile {
  path: string;
  /** The trees it is changed in, two at least, each with the listed sessions that work there. */
  trees: SharedTree[];
}

/** One working tree more than one of the listed sessions works in: its changes are the folder's, no one session's. */
export interface SharedFolder extends SharedTree {
  files: string[];
  machine: string;
  /** The tree's name on its machine ({@link ChangedFiles}). */
  tree: string;
}

/** What the listed sessions share: the files that collide between folders, and the folders they work in together. */
export interface SharedWork {
  files: SharedFile[];
  folders: SharedFolder[];
}

export interface DelegateNode {
  /** Its prompt cache now (keep-alive.ts `cacheState`), the one test every line of `delegate_list` reads; unknown with no row. */
  cache: CacheState["kind"];
  /** While it is live: what its folder holds that its base does not; absent outside a repository. */
  changed?: ChangedFiles;
  children: DelegateNode[];
  /** When its newest item ended; null while it is live. */
  endedAt: string | null;
  /** While it is live: the folder it works in. */
  folder?: string;
  instanceId: string;
  /** While its landing waits (the Mac's build slot, its turn to land): "queued for the Mac's build slot behind …", since when. */
  landingWait?: { words: string; since: string };
  lastActivityAt: string;
  machine: string;
  /** The session's directory name, as `list_sessions` shows it. */
  name: string;
  /**
   * While it has open questions (answer-waits.ts; its live item rests on
   * them, work-items.ts `onAnswer`): its asks and cards, on whom each waits
   * and since when. Its state reads `waiting`; one whose item ended keeps
   * its state, its questions open and answerable still.
   */
  onAnswer?: AnswerWait;
  /** While its machine is paused: "studio-mac is paused until 00:57"; it runs no turn until then. */
  paused?: string;
  plan?: { done: number; total: number };
  /** Messages handed to it that it has not read yet. */
  queued: number;
  /** What taking it up again costs: its next turn while warm, resuming its context once cold. */
  reentry?: TurnCost;
  /** The first line of its last report, or of why it failed; of the last thing it said, for a session with no work item. */
  report?: string;
  /**
   * While its account's limit (or a refused sign-in) has stopped it: "Stopped
   * at A's limit; continues on B", or "…; continues at 15:40" with `until`
   * that moment. It runs no turn until then; what is sent to it meanwhile
   * waits at the hub and goes once it runs. Held past the cutoff, its state
   * is `stale`: nothing carries it on until its parent or a person writes.
   */
  stalled?: { words: string; until?: string };
  /** When its session's first item started. */
  startedAt: string;
  /** While its start is held at the hub: "studio-mac is installing an update"; it starts once that is over. */
  startHeld?: string;
  /**
   * `stalled` while {@link stalled} says so: never `running` at its limit;
   * `stale` once its hold is past the cutoff (at-limit.ts `goneStale`). A
   * session with no work item has its own states: a turn of it runs, or it
   * rests ({@link RestState}).
   */
  state:
    WorkItemState | "stalled" | "stale" | "waiting" | "working" | RestState;
  title: string;
  waitingOn?: { reason: string; until?: string };
  /** The workspace its work item runs in; absent on a session with no work item. */
  workspaceId?: string;
}

/** How a session with no work item stands while no turn of it runs. */
type RestState = "asleep" | "error" | "idle" | "stopped";

/** Its context window now, as its harness last reported the request it sent. */
export type PeekContext =
  | {
      /**
       * Its filing at its context threshold since its harness last compacted
       * it (compaction.ts `fileAtThreshold`): where it stands, and where its
       * harness compacts it. Absent when none came.
       */
      filing?: { compactsAt: number; stage: FilingStage };
      /** Tokens its last request sent. */
      tokens: number;
      /** Its model's window; null when the fleet does not know it, with why. */
      window: number | null;
      windowWhy?: string;
    }
  /** Its harness reported no figure yet. */
  | { tokens: null };

/** What its workspace holds so far, or why it could not be read. */
export type PeekMade =
  | (Omit<Unlanded, "live" | "workspaceId"> & {
      /** The artifacts it handed its parent (artifacts/service.ts `ownerFor`), by title. */
      handed: { id: string; title: string }[];
    })
  | { handed: { id: string; title: string }[]; unread: string };

/** `delegate_list` with a `target`: one delegate in full. */
export interface DelegatePeek {
  /** A turn is in flight, as its transcript's tail says. */
  busy: boolean;
  context: PeekContext;
  /** The same node the list shows, its children aside. */
  delegate: DelegateNode;
  /** Its latest assistant text, whole; the presenter cuts it. */
  lastWords?: { at?: string; text: string };
  made: PeekMade;
  steps:
    | {
        /** This page's steps, newest first. */
        list: Step[];
        /** Steps older than this page exist: the next page holds them. */
        more: boolean;
        page: number;
        /** How many steps the read counted: all of them unless `cut`. */
        total: number;
        /** The read stopped at {@link PAGES_READ_MOST} pages: older steps went unread. */
        cut: boolean;
      }
    | { unread: string };
}

/** What one `delegate_list` read answers. */
export interface DelegateList {
  /**
   * What the caller weighs before it delegates: its own next turn, and a
   * fresh delegate's first turn for each type it may start.
   */
  costs: { fresh: FreshStart[]; own: TurnCost | undefined };
  delegates: DelegateNode[];
  /** The grants of reach standing under the caller, a line each with its heading (reach-calls.ts `listed`); none when none stands. */
  grants: string[];
  /** The held workspaces of the tree's delegates, and the folders deleted sessions the caller started left behind (work-items `heldWorkspaces`). */
  held: HeldWork[];
  /** The workspaces of the tree's delegates that another session alone keeps. */
  kept: GuestKept[];
  /** The delegates the caller may withdraw, still queued for owned files (work-items `queuedOf`). */
  queued: QueuedDelegate[];
  /** What its live sessions share. */
  shared: SharedWork;
}

/** Sessions as rows, and what they share: what `orchestrate` answers. */
export interface SessionTable {
  rows: DelegateNode[];
  shared: SharedWork;
}

export interface DelegationTreeDeps {
  /** A session's last activity (server.ts `followupState`). */
  activity: (row: KeepAliveRow) => Date;
  /** The open questions the session waits on now (answer-waits.ts); undefined when it has none. */
  answerWait: (instanceId: string) => AnswerWait | undefined;
  /** Whether a turn of the session runs now. */
  busy: (row: KeepAliveRow) => boolean;
  /** What the session's folder changed, read on its machine with no session woken; undefined outside a repository. */
  changed: (row: KeepAliveRow) => Promise<ChangedFiles | undefined>;
  /**
   * The session's context as its harness last reported it (the row's
   * `contextTokens`), against its model's window (server.ts
   * `contextWindowOf`).
   */
  context: (row: KeepAliveRow) => Promise<PeekContext>;
  db: Pick<
    DbShape,
    | "artifacts"
    | "control"
    | "getInstancesByIds"
    | "itemsOnWorkOf"
    | "openPlanWaits"
    | "project"
    | "projectAttempts"
    | "sendsIn"
    | "workItem"
    | "workItemsOfParents"
    | "workItemTexts"
  >;
  /**
   * What a fresh delegate's first turn costs on the harness each runs
   * ({@link FreshStart}), for every delegate type of `projectId` (the
   * fleet's without one).
   */
  freshStarts: (projectId: string | null) => FreshStart[];
  /** The grants of reach standing under `caller`, as `delegate_list` lists them (reach-calls.ts `listed`). */
  grants: (caller: InstanceRow) => string[];
  /** Every held workspace on the fleet (work-items `heldWorkspaces`). */
  held: () => HeldWork[];
  /** Every workspace another session alone keeps (work-items `keptForGuests`). */
  kept: () => GuestKept[];
  /** While the item's landing waits (work-items `landingWaitOf`). */
  landingWait: (itemId: string) => { words: string; since: number } | null;
  /** A machine's name as the fleet shows it. */
  machineName: (machineId: string) => string;
  /** A paused machine's pause in words (machine-pause.ts); undefined when it is not paused. */
  machinePaused: (machineId: string) => string | undefined;
  /**
   * The session's transcript pages, newest first, read back from its newest
   * until `enough` holds, the conversation's start, or `most` pages
   * (server.ts `pagesUntil`); or why it could not be read.
   */
  pages: (
    instanceId: string,
    enough: (pages: readonly TranscriptPage[]) => boolean,
    most: number
  ) => Promise<{ pages: TranscriptPage[] } | { fault: string }>;
  /** The session's plan progress (core plan.ts `planProgress`); or the problem of its read (plans.ts `read`). */
  plan: (
    instanceId: string
  ) => Promise<
    | { done: number; total: number }
    | undefined
    | ProblemsOf<ReturnType<Plans["read"]>>
  >;
  /** The delegates `caller` may withdraw, still queued (work-items `queuedOf`). */
  queued: (caller: string) => QueuedDelegate[];
  /** The session stopped at its account's limit, in words (at-limit.ts `stall`); undefined while it runs. */
  stalled: (
    instanceId: string
  ) => { stale?: true; words: string; until?: number } | undefined;
  /** Why the session's start is held at the hub (start-holds.ts `startHold`); undefined once it went. */
  startHeld: (instanceId: string) => string | undefined;
  /** What `instanceId`'s next turn is priced on now (server.ts `turnFactsOf`); undefined for a session the hub has no row of. */
  turnFacts: (instanceId: string, now: number) => TurnFacts | undefined;
  /** What session's workspace holds on no remote (work-items `unlanded`); throws the machine's words. */
  unlanded: (instanceId: string) => Promise<Unlanded | undefined>;
}

const firstLine = (text: string | null): string | undefined =>
  (text ?? "")
    .split("\n")
    .map((line) => line.trim())
    .find(Boolean);

/** A session's items: a follow-up continues the same session in a newer one. */
interface Session {
  /** Its newest item, the one the node shows. */
  item: WorkItemRow;
  items: WorkItemRow[];
  startedAt: Date;
}

/** One entry per session, in the order they started. */
const sessionsOf = (items: WorkItemRow[]): Session[] => {
  const seen = new Map<string, Session>();
  for (const item of items) {
    const known = seen.get(item.instanceId);
    if (!known) {
      seen.set(item.instanceId, {
        item,
        items: [item],
        startedAt: item.createdAt,
      });
      continue;
    }
    known.items.push(item);
    if (item.createdAt > known.item.createdAt) {
      known.item = item;
    }
    if (item.createdAt < known.startedAt) {
      known.startedAt = item.createdAt;
    }
  }
  return [...seen.values()].sort(
    (a, b) => a.startedAt.getTime() - b.startedAt.getTime()
  );
};

/** When the session's first item started, and when its newest ended (null while live). */
const spanOf = ({
  item,
  startedAt,
}: Session): Pick<DelegateNode, "startedAt" | "endedAt"> => ({
  startedAt: startedAt.toISOString(),
  endedAt: item.endedAt ? item.endedAt.toISOString() : null,
});

/** Whether any of the session's items was live inside the query's window; with no window, true. */
const touches = (session: Session, query: DelegateListQuery): boolean =>
  session.items.some(
    (item) =>
      (!query.before || item.createdAt < query.before) &&
      (!(query.since && item.endedAt) || item.endedAt > query.since)
  );

/** A session of the tree: a delegate by its work items, or one directed with none, by its row. */
type Member =
  | { id: string; row: KeepAliveRow | undefined; session: Session }
  | { id: string; row: KeepAliveRow; session?: undefined };

/** What a session of the tree is called: its item's title, else its own. */
const titleOf = (member: Member): string =>
  member.session ? member.session.item.title : boardTitle(member.row);

/** Every node of `nodes` and under them. */
const everyNode = (nodes: readonly DelegateNode[]): DelegateNode[] =>
  nodes.flatMap((node) => [node, ...everyNode(node.children)]);

/**
 * What the sessions of `nodes` share. Sessions in one working tree see the
 * same changes, so those are said once, of the folder; a file collides when
 * two trees of one repository both changed it.
 */
const sharedOf = (nodes: readonly DelegateNode[]): SharedWork => {
  const trees = new Map<string, SharedFolder>();
  const files = new Map<string, { path: string; trees: Set<string> }>();
  for (const { changed, instanceId, machine, title } of everyNode(nodes)) {
    if (!(changed && "files" in changed)) {
      continue;
    }
    const { repo, root, tree } = changed;
    const at = trees.get(tree) ?? {
      files: changed.files,
      machine,
      root,
      sessions: [],
      tree,
    };
    at.sessions.push({ instanceId, title });
    trees.set(tree, at);
    for (const path of changed.files) {
      const key = `${repo}\0${path}`;
      const file = files.get(key) ?? { path, trees: new Set() };
      file.trees.add(tree);
      files.set(key, file);
    }
  }
  return {
    files: [...files.values()]
      .filter((file) => file.trees.size > 1)
      .map((file) => ({
        path: file.path,
        trees: [...file.trees].flatMap((tree) => {
          const at = trees.get(tree);
          return at ? [{ root: at.root, sessions: at.sessions }] : [];
        }),
      }))
      .sort((a, b) => a.path.localeCompare(b.path)),
    folders: [...trees.values()].filter(
      (at) => at.sessions.length > 1 && at.files.length > 0
    ),
  };
};

/** Whether a moment falls inside the query's window: at or after `since`, before `before`. */
const within = (at: Date, query: DelegateListQuery): boolean =>
  (!query.since || at >= query.since) && (!query.before || at < query.before);

/** Whether the item runs now. */
const runs = (item: WorkItemRow): boolean =>
  item.state === "starting" || item.state === "running";

/** In a `live` read: not ended, or ended within the hour. */
const isLive = (item: WorkItemRow, now: number): boolean =>
  !item.endedAt ||
  item.state === "starting" ||
  item.state === "running" ||
  now - item.endedAt.getTime() < ENDED_LIVE_MS;

/**
 * `caller`'s line, `caller` included: the sessions above it (answerers.ts
 * `answerersOf`, up to one that no session does: the person's, or one a
 * routine started) and
 * every session under it ({@link sessionsUnder}). Never a sibling's or a
 * cousin's: those reach each other only by a grant (reach.ts).
 */
export const lineSessions = (
  db: Pick<DbShape, "getInstancesByIds" | "workItem"> & UnderDb,
  caller: InstanceRow
): Set<string> =>
  new Set([
    ...sessionsUnder(db, caller.id),
    ...answerersOf(db, caller).map((above) => above.id),
  ]);

/** What {@link sessionsUnder} reads. */
type UnderDb = Pick<
  DbShape,
  "control" | "itemSessionsOfParents" | "sessionsOnWorkOf"
>;

/**
 * `top` and every session under it, one level at a time: by the work items
 * `delegate_list` reads (their sessions alone), and by the sessions each
 * directs with no work item (db/control.ts), so a session is under the one
 * that directs it as it is from its own side. The runs the hub started on
 * the work of those are under `top` too, never the ones on its own work:
 * the session above it answers for them (answerers.ts).
 */
export const sessionsUnder = (db: UnderDb, top: string): Set<string> =>
  walkedFrom(top, (level) => [
    ...db.itemSessionsOfParents(level),
    ...db.control.directedBy(level),
    ...db.sessionsOnWorkOf(level.filter((id) => id !== top)),
  ]);

/**
 * `top` and every session started under it, whoever directs each now: by
 * the work items and the sessions' own `parentInstanceId`. What the account
 * router moves together (account-tools.ts), as it places them.
 */
export const startedUnder = (
  db: Pick<DbShape, "childIdsOfParents" | "itemSessionsOfParents">,
  top: string
): Set<string> =>
  walkedFrom(top, (level) => [
    ...db.itemSessionsOfParents(level),
    ...db.childIdsOfParents(level),
  ]);

/** `top` and all that `below` reaches from it, a level at a time, each once. */
const walkedFrom = (
  top: string,
  below: (level: string[]) => string[]
): Set<string> => {
  const walked = new Set<string>([top]);
  let level = [top];
  while (level.length > 0) {
    level = [...new Set(below(level))].filter((id) => !walked.has(id));
    for (const id of level) {
      walked.add(id);
    }
  }
  return walked;
};

export const createDelegationTree = (deps: DelegationTreeDeps) => {
  const { db } = deps;

  /** What `instanceId`'s next turn costs now ({@link TurnCost}); undefined with no row. */
  const turnCost = (instanceId: string, now: number): TurnCost | undefined => {
    const facts = deps.turnFacts(instanceId, now);
    if (!facts) {
      return;
    }
    const { cache, context } = facts.session;
    return {
      cache: cache.kind,
      tokens: context.kind === "known" ? context.tokens : null,
      usd: nextTurnPrice(facts),
    };
  };

  /** The project whose conversation `row` is, if it is one. */
  const ledProject = (row: InstanceRow): string | undefined =>
    row.projectId &&
    db.project(row.projectId)?.conversationInstanceId === row.id
      ? row.projectId
      : undefined;

  /** A live item's machine pause, in words; nothing when it is not paused or the item is over. */
  const pausedOf = (
    item: WorkItemRow,
    row: KeepAliveRow | undefined
  ): Pick<DelegateNode, "paused"> => {
    const paused =
      row && (item.state === "starting" || item.state === "running")
        ? deps.machinePaused(row.machineId)
        : undefined;
    return paused ? { paused } : {};
  };

  /** A starting item's start held at the hub, in words; nothing once it went. */
  const startHeldOf = (item: WorkItemRow): Pick<DelegateNode, "startHeld"> => {
    const startHeld =
      item.state === "starting" ? deps.startHeld(item.instanceId) : undefined;
    return startHeld ? { startHeld } : {};
  };

  /**
   * A live session its account's limit stopped: `stalled` its state
   * (`stale` past the cutoff), with the words; nothing when it runs or its
   * item is over.
   */
  const stalledOf = (
    instanceId: string,
    live: boolean
  ): Partial<Pick<DelegateNode, "state" | "stalled">> => {
    const stall = live ? deps.stalled(instanceId) : undefined;
    if (!stall) {
      return {};
    }
    return {
      state: stall.stale ? "stale" : "stalled",
      stalled: {
        words: stall.words,
        ...(stall.until === undefined
          ? {}
          : { until: new Date(stall.until).toISOString() }),
      },
    };
  };

  /**
   * A session's waits: what the steps of its plan wait on
   * (step-waits.ts), and the open questions it waits on
   * (work-items.ts `onAnswer`), either of which reads `waiting`; nothing
   * when it waits on neither. One that is over has no waits but its open
   * questions, which an answer still reaches.
   */
  const waitsOf = (
    instanceId: string,
    live: boolean
  ): Partial<Pick<DelegateNode, "state" | "waitingOn" | "onAnswer">> => {
    const steps = live ? deps.db.openPlanWaits(instanceId) : [];
    const onAnswer = deps.answerWait(instanceId);
    if (!live) {
      return onAnswer ? { onAnswer } : {};
    }
    if (!(steps.length > 0 || onAnswer)) {
      return {};
    }
    const dates = steps.flatMap((step) => {
      const at = [step.waitsUntil, step.waitsOn].flatMap((handle) =>
        handle ? (timeTarget(handle)?.at ?? []) : []
      );
      return at;
    });
    return {
      state: "waiting",
      ...(steps.length > 0
        ? {
            waitingOn: {
              reason: steps.map((step) => step.waitsOn).join("; "),
              ...(dates.length > 0
                ? { until: new Date(Math.min(...dates)).toISOString() }
                : {}),
            },
          }
        : {}),
      ...(onAnswer ? { onAnswer } : {}),
    };
  };

  /** What a session's plan stands at, and where it works and what it changed there, each read side by side. */
  const workOf = async (
    instanceId: string,
    row: KeepAliveRow | undefined,
    live: boolean
  ): Promise<Pick<DelegateNode, "changed" | "folder" | "plan">> => {
    const [plan, changed] = await Promise.all([
      deps.plan(instanceId).then(
        (progress) => (progress && "done" in progress ? progress : undefined),
        () => undefined
      ),
      row && live ? deps.changed(row) : undefined,
    ]);
    return {
      ...(row && live ? { folder: row.cwd } : {}),
      ...(changed ? { changed } : {}),
      ...(plan && plan.total > 0 ? { plan } : {}),
    };
  };

  const delegateNode = async (
    session: Session,
    row: KeepAliveRow | undefined,
    children: DelegateNode[]
  ): Promise<DelegateNode> => {
    const { item } = session;
    const live = item.state === "starting" || item.state === "running";
    // A finished item's headline is its report at a glance; else its
    // report's first line, or why it failed.
    const report =
      item.headline ??
      firstLine(deps.db.workItemTexts(item.id).result) ??
      firstLine(item.error);
    const landingWait = deps.landingWait(item.id);
    const work = await workOf(item.instanceId, row, live);
    const lastActivityAt = row
      ? deps.activity(row)
      : (item.endedAt ?? item.createdAt);
    const reentry = turnCost(item.instanceId, Date.now());
    return {
      instanceId: item.instanceId,
      name: row ? sessionLabel(row).name : shortId(item.instanceId),
      title: item.title,
      state: item.state,
      machine: row ? deps.machineName(row.machineId) : "",
      workspaceId: item.workspaceId,
      ...spanOf(session),
      lastActivityAt: lastActivityAt.toISOString(),
      cache: reentry?.cache ?? "unknown",
      queued: db.sendsIn(item.instanceId, ["pending"]).length,
      ...waitsOf(item.instanceId, live),
      ...(landingWait
        ? {
            landingWait: {
              words: landingWait.words,
              since: new Date(landingWait.since).toISOString(),
            },
          }
        : {}),
      // Stopped at its limit is what it is, whatever wait it declared.
      ...stalledOf(item.instanceId, live),
      ...pausedOf(item, row),
      ...startHeldOf(item),
      ...work,
      ...(reentry ? { reentry } : {}),
      ...(report ? { report } : {}),
      children,
    };
  };

  /** How a session with no work item stands: its turn, or its rest. */
  const standing = (row: KeepAliveRow): "working" | RestState => {
    switch (row.status) {
      case "sleeping":
        return "asleep";
      case "error":
        return "error";
      case "stopping":
      case "stopped":
      case "discarded":
        return "stopped";
      case "moving":
      case "running":
      case "starting":
      case "unknown":
        return deps.busy(row) ? "working" : "idle";
    }
  };

  /** The first line of the last thing the session said, read back off its transcript as far as it stands; undefined when it said nothing, or its machine doesn't answer. */
  const lastLineOf = async (
    instanceId: string
  ): Promise<string | undefined> => {
    const read = await deps.pages(
      instanceId,
      (pages) => stepsOf(pages).lastWords !== undefined,
      PAGES_READ_MOST
    );
    return "fault" in read
      ? undefined
      : firstLine(stepsOf(read.pages).lastWords?.text ?? null);
  };

  /** A session directed with no work item, as its row and its records say it. */
  const standaloneNode = async (
    row: KeepAliveRow,
    children: DelegateNode[]
  ): Promise<DelegateNode> => {
    const state = standing(row);
    const live = state !== "stopped" && state !== "error";
    const paused = live ? deps.machinePaused(row.machineId) : undefined;
    const startHeld = live ? deps.startHeld(row.id) : undefined;
    const reentry = turnCost(row.id, Date.now());
    const [work, report] = await Promise.all([
      workOf(row.id, row, live),
      lastLineOf(row.id),
    ]);
    return {
      instanceId: row.id,
      name: sessionLabel(row).name,
      title: boardTitle(row),
      state,
      machine: deps.machineName(row.machineId),
      startedAt: row.createdAt.toISOString(),
      endedAt: null,
      lastActivityAt: deps.activity(row).toISOString(),
      cache: reentry?.cache ?? "unknown",
      queued: db.sendsIn(row.id, ["pending"]).length,
      ...waitsOf(row.id, live),
      ...stalledOf(row.id, live),
      ...(paused ? { paused } : {}),
      ...(startHeld ? { startHeld } : {}),
      ...work,
      ...(reentry ? { reentry } : {}),
      ...(report ? { report } : {}),
      children,
    };
  };

  const nodeOf = (
    member: Member,
    children: DelegateNode[]
  ): Promise<DelegateNode> =>
    member.session
      ? delegateNode(member.session, member.row, children)
      : standaloneNode(member.row, children);

  /** The sessions of one level: the delegates `items` are, and those `controllers` direct with no work item, none of `seen`, which each joins. */
  const membersOf = (
    items: WorkItemRow[],
    controllers: readonly string[],
    seen: Set<string>
  ): Member[] => {
    const sessions = sessionsOf(items).filter(
      (session) => !seen.has(session.item.instanceId)
    );
    const standalone = db.control
      .directedBy(controllers)
      .filter((id) => !seen.has(id));
    const rows = new Map(
      db
        .getInstancesByIds([
          ...sessions.map((session) => session.item.instanceId),
          ...standalone,
        ])
        .map((row) => [row.id, row])
    );
    const members: Member[] = [
      ...sessions.map((session) => ({
        id: session.item.instanceId,
        row: rows.get(session.item.instanceId),
        session,
      })),
      ...standalone.flatMap((id) => {
        const row = rows.get(id);
        return row ? [{ id, row }] : [];
      }),
    ];
    for (const { id } of members) {
      seen.add(id);
    }
    return members;
  };

  /** The session `item`'s row hangs under: the one it was started by, or, for a run the hub started on a session's work, that session. */
  const aboveItem = (item: WorkItemRow): string =>
    startedOn(db, item.parentInstanceId) ?? item.parentInstanceId;

  /**
   * The caller's delegation tree, in start order, with the held workspaces
   * of every delegate the walk reaches and the caller's queued delegates.
   * Children are read one level at a time; `seen` keeps a session from
   * appearing twice, however the parents run. A session the query leaves out
   * still stands while a child it keeps hangs under it, and its workspaces
   * still count toward `held`: held work is owed whatever the include.
   */
  const list = async (
    caller: InstanceRow,
    query: DelegateListQuery,
    now: number
  ): Promise<DelegateList> => {
    const seen = new Set<string>([caller.id]);
    const workspaces = new Set<string>();
    const kept = ({ row, session }: Member): boolean =>
      session
        ? (query.include === "all" || isLive(session.item, now)) &&
          touches(session, query)
        : !query.before || row.createdAt < query.before;
    const build = async (
      items: WorkItemRow[],
      controllers: readonly string[]
    ): Promise<DelegateNode[]> => {
      const level = membersOf(items, controllers, seen);
      for (const { session } of level) {
        for (const item of session?.items ?? []) {
          workspaces.add(item.workspaceId);
        }
      }
      if (level.length === 0) {
        return [];
      }
      const ids = level.map((member) => member.id);
      const below = Map.groupBy(
        [...db.workItemsOfParents(ids), ...db.itemsOnWorkOf(ids).filter(runs)],
        aboveItem
      );
      const nodes = await Promise.all(
        level.map(async (member) => {
          const children = await build(below.get(member.id) ?? [], [member.id]);
          if (children.length === 0 && !kept(member)) {
            return;
          }
          return nodeOf(member, children);
        })
      );
      return nodes.filter((node): node is DelegateNode => !!node);
    };
    const delegates = await build(db.workItemsOfParents([caller.id]), [
      caller.id,
    ]);
    const project = ledProject(caller);
    if (project) {
      // The conversation's co-parented attempts: each one not already in its own
      // tree, at the root unless another attempt started it (it nests there).
      const attempts = db.projectAttempts(project);
      const attemptIds = new Set(attempts.map((item) => item.instanceId));
      delegates.push(
        ...(await build(
          attempts.filter((item) => !attemptIds.has(item.parentInstanceId)),
          []
        ))
      );
    }
    delegates.sort((a, b) => a.startedAt.localeCompare(b.startedAt));
    return {
      costs: {
        own: turnCost(caller.id, now),
        fresh: deps
          .freshStarts(caller.projectId ?? null)
          .filter((start) => mayStartType(caller.mayStart, start.type)),
      },
      delegates,
      shared: sharedOf(delegates),
      grants: deps.grants(caller),
      held: deps
        .held()
        .filter(
          (work) =>
            (workspaces.has(work.workspaceId) ||
              work.session?.startedBy === caller.id) &&
            within(new Date(work.heldAt), query)
        ),
      kept: deps.kept().filter((one) => workspaces.has(one.workspaceId)),
      // Still queued, so live: inside the window once queued before its end.
      queued: deps
        .queued(caller.id)
        .filter(
          (one) => !query.before || new Date(one.queuedAt) < query.before
        ),
    };
  };

  /**
   * Every session under `caller`, one entry each: those the list walks
   * (and, for a project's conversation, its project's attempts), level by
   * level, each session once.
   */
  const descendants = (caller: InstanceRow): Member[] => {
    const seen = new Set<string>([caller.id]);
    const all: Member[] = [];
    const project = ledProject(caller);
    let level = membersOf(
      [
        ...db.workItemsOfParents([caller.id]),
        ...(project ? db.projectAttempts(project) : []),
      ],
      [caller.id],
      seen
    );
    while (level.length > 0) {
      all.push(...level);
      const ids = level.map((member) => member.id);
      level = membersOf(
        [...db.workItemsOfParents(ids), ...db.itemsOnWorkOf(ids)],
        ids,
        seen
      );
    }
    return all;
  };

  /**
   * Sessions `ids` as the rows `delegate_list` shows, in the order given,
   * and what they share: read off the hub's records and their
   * machines, no session woken.
   */
  const table = async (ids: readonly string[]): Promise<SessionTable> => {
    const rows = new Map(
      db.getInstancesByIds([...ids]).map((row) => [row.id, row])
    );
    const nodes = await Promise.all(
      ids.flatMap((id) => {
        const row = rows.get(id);
        if (!row) {
          return [];
        }
        const item = row.workItemId ? db.workItem(row.workItemId) : undefined;
        return [
          item
            ? nodeOf(
                {
                  id,
                  row,
                  session: { item, items: [item], startedAt: item.createdAt },
                },
                []
              )
            : nodeOf({ id, row }, []),
        ];
      })
    );
    return { rows: nodes, shared: sharedOf(nodes) };
  };

  /** The artifacts `instanceId` made that stand in another session's panel: handed up (artifacts/service.ts `ownerFor`), to its parent or its project's Caw. */
  const handedUp = (instanceId: string): { id: string; title: string }[] =>
    db.artifacts
      .ofMaker(instanceId)
      .filter((artifact) => artifact.instanceId !== instanceId)
      .map((artifact) => ({ id: artifact.id, title: artifact.title }));

  /** What the session's workspace holds so far, or the machine's words on why it could not be read. */
  const madeOf = async (instanceId: string): Promise<PeekMade> => {
    const handed = handedUp(instanceId);
    try {
      const read = await deps.unlanded(instanceId);
      if (!read) {
        return { handed, unread: "it has no workspace of its own" };
      }
      const { live: _live, workspaceId: _workspace, ...made } = read;
      return { ...made, handed };
    } catch (error) {
      return {
        handed,
        unread: error instanceof Error ? error.message : String(error),
      };
    }
  };

  /** Its steps for the query's page, read back from its transcript as far as the page needs. */
  const stepsFor = async (
    instanceId: string,
    target: NonNullable<DelegateListQuery["target"]>
  ): Promise<{
    busy: boolean;
    lastWords?: DelegatePeek["lastWords"];
    steps: DelegatePeek["steps"];
  }> => {
    const [from, size] =
      target.steps === "all"
        ? [(target.page - 1) * STEPS_PAGE, STEPS_PAGE]
        : [0, STEPS_RECENT];
    const read = await deps.pages(
      instanceId,
      stepsEnough(from + size),
      PAGES_READ_MOST
    );
    if ("fault" in read) {
      return { busy: false, steps: { unread: read.fault } };
    }
    const said = stepsOf(read.pages);
    const reached = said.steps.length > from + size;
    return {
      busy: said.busy,
      ...(said.lastWords ? { lastWords: said.lastWords } : {}),
      steps: {
        list: said.steps.slice(from, from + size),
        more: reached || !said.whole,
        cut: !(said.whole || reached),
        page: target.page,
        total: said.steps.length,
      },
    };
  };

  /** `delegate_list` with a `target`: the one delegate of `caller`'s tree it names, in full. */
  const peek = async (
    caller: InstanceRow,
    target: NonNullable<DelegateListQuery["target"]>
  ): Promise<DelegatePeek> => {
    const member = byHandle(
      target.asked,
      descendants(caller),
      {
        id: (one) => one.id,
        names: (one) => {
          const label = one.row ? sessionLabel(one.row) : undefined;
          return [titleOf(one), label?.name, label?.tag, one.row?.cwd];
        },
        said: (one) => `${shortId(one.id)} “${titleOf(one)}”`,
      },
      "session you direct"
    );
    const { id, row } = member;
    const [delegate, context, made, steps] = await Promise.all([
      nodeOf(member, []),
      row ? deps.context(row) : Promise.resolve({ tokens: null }),
      madeOf(id),
      stepsFor(id, target),
    ]);
    return { delegate, context, made, ...steps };
  };

  const read = (
    caller: InstanceRow,
    query: DelegateListQuery,
    now = Date.now()
  ): Promise<DelegateList | DelegatePeek> =>
    query.target ? peek(caller, query.target) : list(caller, query, now);

  return { read, table };
};
