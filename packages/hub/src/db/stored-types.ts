/**
 * The TypeScript types of what the hub stores as JSON and in typed text
 * columns: the storage layer's own contract, so a table, a generated schema
 * and a feature all read them from here and the db layer imports nothing up
 * for them. Types only; `scripts/stored-shapes.ts` makes each schema from
 * these declarations and proves it equal in stored-shapes.proof.ts.
 */
import type {
  AccountMove,
  MoveBecause,
  NamedAccount,
} from "@cawco/core/accounts";
import type { SendAttachment } from "@cawco/core/attachments";
import type { Extracted } from "@cawco/core/continuation-read";
import type { MayStart } from "@cawco/core/delegate-types";
import type { ExternalState } from "@cawco/core/external-items";
import type {
  FolderMoveCopied,
  FolderMoveLeft,
  FolderMoveProgressFrame,
  FolderMoveStep,
  FolderWalk,
} from "@cawco/core/folder-move";
import type { EffortLevel, HarnessKind } from "@cawco/core/harness/kinds";
import type { PermissionMode } from "@cawco/core/harness/modes";
import type { LandsMode } from "@cawco/core/injected";
import type { Install, InstallDraft } from "@cawco/core/install";
import type { NamedLink } from "@cawco/core/linked";
import type { MachinePath } from "@cawco/core/machine-path";
import type {
  MoveAsk,
  MoveError,
  MoveJob,
  MoveLargeFile,
  MoveLfsResult,
  MoveSnapshotResult,
  MoveStep,
} from "@cawco/core/move";
import type { PresenceClient } from "@cawco/core/notifications";
import type { ScratchWorktree, SendPayload } from "@cawco/core/protocol";
import type { MoveEnded } from "@cawco/core/session/controls";
import type {
  AuthState,
  ModeAsk,
  SendRefusal,
} from "@cawco/core/session-messages";
import type {
  GithubProject,
  GithubStatusesAdded,
  GithubStatusStages,
} from "@cawco/core/trackers";
import type { Thing } from "@cawco/core/triggers";
import type { WorkspaceHolding } from "@cawco/core/workspace/controls";
import type { HookScheme } from "@cawco/providers/connection/descriptor";
import type { ProviderId, WatchSyncMode } from "@cawco/providers/provider";

/** The session being continued, as the header names it. */
export interface ContinuationSource {
  cwd: string;
  harness: HarnessKind;
  instanceId: string;
  model: string;
  title: string;
}

/** What "continue in new session" is asked: who summarises, what starts. */
export interface ContinueRequest {
  /**
   * The new session opens on the messages it was asked alone (the
   * person's, and a delegate's parent's brief and hand-offs:
   * {@link Extracted.asks}), verbatim and in order ({@link asksOpening}):
   * nothing is summarised, and nothing the agent said or did is carried.
   */
  asksOnly?: true;
  /**
   * What rides the new session's opening message beside its words, as a
   * send carries it: texts and the hub's files, and images (base64). Kept
   * with the job until the opening goes; the summariser never sees them.
   */
  attachments?: SendAttachment[];
  images?: SendPayload["images"];
  note?: string;
  /**
   * Who writes the summary; absent, the source's provider's policy (core
   * `Compaction.summarizer`). Unread with {@link asksOnly}, which writes
   * none. Absent `model`: the harness's own default. Absent `account`:
   * placed as any start is.
   */
  summarizer?: { harness: HarnessKind; model?: string; account?: string };
  /** The same options a dashboard spawn sends; machine and cwd default to the source's. */
  target: {
    /** The account it runs on; absent, placed as any start is. */
    account?: string;
    bootstrap?: { repo: string; baseDir: string };
    cwd?: string;
    effort?: EffortLevel;
    harness: HarnessKind;
    machineId?: string;
    /** Absent: the harness's own default. */
    model?: string;
    /**
     * The mode asked for; none asked, the mode of the session that caused
     * the job as it starts (continuations.ts `continuationCauseMode`), settled by
     * the hub's one rule (`settleMode`).
     */
    permissionMode?: PermissionMode;
    projectId?: string;
    scratch?: Record<string, unknown>;
  };
  /** The trigger on its project's thing it was asked for, whose words ride the opening: handed back to the router should the job not get there (hub triggers.ts `sentBack`). */
  trigger?: RiddenTrigger;
}

/** A trigger as the continuation it rides keeps it (hub trigger-event.ts `TriggerEvent`), with its project. */
export interface RiddenTrigger {
  /** When it happened, ms. */
  at: number;
  delta: string;
  /** The stored event an inbound one says (schema `inbound_events`). */
  inbound?: string;
  kind: string;
  own?: OwnSaid;
  personSaid?: string[];
  pieces?: TaskPiece[];
  projectId: string;
  thing: Thing & { name: string };
  what: string;
  who: string;
}

/**
 * A continuation's inputs as read when it was asked for: the source, what was
 * extracted from it, the summariser's prompt (none when there is nothing
 * before the tail) and the sizes the fit was judged by. Kept with the job, so
 * a job resumed after a restart hands on exactly what it was started with.
 */
export interface PreparedContinuation {
  compacted: boolean;
  entries: { live: number; whole: number; scope: number };
  extracted: Extracted;
  liveContextTokens: number;
  openingTokens: number;
  prompt?: string;
  source: ContinuationSource & { machineId: string };
  summariseInputTokens: number;
}

export interface InstallsRecord {
  draft: InstallDraft | null;
  /** `keys` is absent from a record written before the hub kept it: none known. */
  installs: (Omit<Install, "keys"> & {
    code?: string | null;
    keys?: Install["keys"];
  })[];
}

/** One file a proposal changes (proposal-base.ts). */
export type ProposalFile = ProposedFile;

/** A delegate type proposal as `memory/proposals/<id>.json` keeps it (type-proposals.ts). */
export interface Proposal {
  /** The folder's commit when it was proposed. */
  base: string;
  /** Who proposed it: the session that wrote the type, by its title. */
  by: string;
  /** Every file it changes, in the order the card draws them. */
  files: ProposalFile[];
  id: string;
  projectId: string;
  /** The proposing session. */
  session: string;
  time: string;
  /** The `folder_write` call that made it (Claude Code's `_meta`): where it is drawn. */
  toolUseId?: string;
  why: string;
}

/**
 * One session whose folder a folder move moves (folder-moves.ts): what it
 * was before the move, how its conversation follows, and how it came out.
 */
export interface FolderMoveSession {
  /** The account its Claude data lives under; null: the machine's own login. */
  accountId: string | null;
  /** Its process was carried, its conversation filed for the new folder. */
  carried?: boolean;
  /** Across computers: the continuation that summarises it while the old folder stands, then starts it in the new one (continuations.ts). */
  continuation?: string;
  /** What the pause ended with its process (background commands, wake-ups). */
  ended?: MoveEnded;
  /** The folder it ran in, and the one it runs in after. */
  from: string;
  harness: HarnessKind;
  instanceId: string;
  /** Its name as the board shows it. */
  name: string;
  /**
   * Its own folder as the move leaves it (core `ScratchWorktree`), for one
   * that has one: on the other computer, or where it was, its repository moved.
   */
  own?: ScratchWorktree;
  /** Its process has ended between turns for the move. */
  paused?: boolean;
  /** In the middle of a reply: the move waits for it, and the person may interrupt. */
  replying?: boolean;
  /** It runs again in the new folder, or continues from a summary there. */
  resumed?: boolean;
  /** Why it did not start again, in words. */
  resumeWhy?: string;
  /** Its harness's own id for its conversation; null: none begun yet. */
  sessionId: string | null;
  to: MachinePath;
  /** For a summary: the harness it continues on. */
  tool: HarnessKind;
  /** Its process ran as the move began: it is started again after. */
  wasRunning: boolean;
  /** Its conversation moves as it is (`same`), or continues from a summary. */
  way: "same" | "summary";
  /** Why it continues from a summary, in words; null for `same`. */
  why: string | null;
}

/** A session's own folder a move to another computer takes with the project's (core `folderMovePart`: its job id by its place in the list). */
export interface FolderMoveOwn {
  from: string;
  to: MachinePath;
}

/** A place a folder move re-points: the one moved, and any project's place inside it. */
export interface FolderMovePlace {
  from: string;
  placeId: string;
  projectId: string;
  to: MachinePath;
}

/** Everything a folder move has learned and decided, as its record keeps it (folder-moves.ts). */
export interface FolderMoveState {
  /** The stage it was called off at. */
  calledOffAt?: FolderMoveStep;
  /** What its copy proved. */
  copied?: FolderMoveCopied;
  /** A step that failed: which, and the tool's words. */
  error?: { step: FolderMoveStep; words: string };
  /** The commit the folder stood at as it was read. */
  head: string | null;
  /** What the removal left in the old folder. */
  left?: FolderMoveLeft[];
  /** CawCo made the folder: the copy, in its place, is recorded as made too. */
  made: boolean;
  /** To another computer, the sessions' own folders that go with it; none on a move recorded before they did. */
  own?: FolderMoveOwn[];
  places: FolderMovePlace[];
  /** How far the step in flight is on its machine. */
  progress?: Omit<FolderMoveProgressFrame, "jobId" | "kind">;
  sessions: FolderMoveSession[];
  sourceHome: string;
  sourcePath: string;
  steps: FolderMoveStep[];
  targetHome: string;
  targetPath: MachinePath;
  /** The folder's walk as read before it started: what a copy carries. */
  walk?: FolderWalk;
  /** One rename on one disk, a copy on one machine, or a copy the hub relays between two. */
  way: "rename" | "copy" | "relay";
}

/** Everything a job has learned and decided, as its record keeps it. */
export interface MoveState {
  /** The person said "Move it": in New session, or on the parked ask. */
  approved?: boolean;
  /** Set when `approval` is a step: what "Move it" does. */
  ask?: MoveAsk;
  /** The ask parked for a yes nobody gave in New session: its request id. */
  askId?: string;
  /** The uncommitted large files the approval sends to LFS. */
  bigFiles: MoveLargeFile[];
  bytes: number;
  /**
   * The source's `origin` URL carries a credential. It is never kept here:
   * each target step that reaches the remote has the source read it for
   * that one call (`remoteAuthFor`).
   */
  cloneCredential?: true;
  /** The outside remote's URL, as the source's `origin` names it, with no credential in it. */
  cloneUrl?: string;
  error?: MoveError;
  from: MoveJob["from"];
  ignoredSecrets: string[];
  ignores: boolean;
  kept?: string;
  lfs?: MoveLfsResult;
  lfsFile?: MoveJob["lfsFile"];
  /** The clone made the target's folder, nothing having stood there (core `MoveCloned`): its place is filed as made. */
  made?: true;
  moved?: string;
  progress?: MoveJob["progress"];
  /** The first prompt's send, so it goes once whatever restarts. */
  promptUuid: string;
  /** The source's root commit: the target's checkout is that repository, recorded as it is added. */
  root?: string;
  /** The snapshot taken, or (no snapshot step) the source's HEAD to check out. */
  snapshot?: MoveSnapshotResult;
  /** The branch a snapshot goes to. */
  snapshotBranch: string;
  sourceHome: string;
  sourceMachineId: string;
  sourcePath: string;
  stayed?: string;
  steps: MoveStep[];
  /** A Cancel that the machine running the step has not heard yet: told at its register. */
  stopOn?: string;
  /** Once cancelled: the step it stopped at. */
  stoppedAt?: MoveStep;
  targetHome: string;
  targetInstanceId: string;
  targetMachineId: string;
  targetPath: MachinePath;
}

/** One file a proposal changes: as it stood when proposed, and as proposed. */
export interface ProposedFile {
  /** The file as it stood then: the base its change merges from; "" for a file it makes. */
  before: string;
  /** The file's whole proposed text. */
  content: string;
  path: string;
}

/** What a config delete can move into the config trash (schema `configTrash`). */
export type TrashKind =
  | "rule"
  | "hook"
  | "skill"
  | "plugin"
  | "marketplace"
  | "agent"
  | "mcp"
  | "delegateType"
  | "memory"
  | "memoryDoc"
  | "connection"
  | "harnessConfig";

/**
 * Why the hub keeps a send queued instead of handing it to its session now
 * (sends.ts `deliverSend`): its machine is installing an update, so the
 * session's start waits for it (`update`); its machine runs a build older
 * than its hub's, which cannot start sessions for it, so the session's start
 * waits until that machine installs the hub's build (`build`); its machine's
 * agent is restarting
 * (`agent`); the hub has just started and the machine has not reconnected
 * (`hub`); sends before it to the same session are still queued
 * (`behind`); the session has no process and this sender may not wake it
 * (`resting`: a stopped session is woken only by a person or its parent); or
 * its account is at its limit, where a turn would only be refused, and it
 * waits for the reset, a move, or its continuation from a summary (`limit`);
 * or Claude Code refused its account's credential and no other account can
 * take it, so it waits for a sign-in or a free account (`signin`); or it
 * moved accounts at its limit and files its open items and is compacted
 * there first, so it waits for that to end, or for a stop of its turn
 * (`compacting`); or its context reached its compaction policy's threshold
 * and it takes one turn of its own to file its open items, so it waits for
 * that turn to end, or for a stop of it (`filing`); or the
 * owner paused its machine until a time (`paused`, machine-pause.ts); or its
 * work item is finishing (`finishing`: its landing runs, or the turn
 * that called `finish_item` is still ending, work-items.ts `finishingFor`),
 * so the send goes as its next turn and reopens the item if it landed; or an
 * interrupt holds its work item and only its parent, its conversation or the person
 * wakes it (`held`); or its workspace retired once its work was over and the
 * hub is cutting its clone again at the same path (`recut`, workspaces.ts
 * `recut`); or its start waits its turn among the hub's own launches on its
 * machine, which go one at a time (`starting`, start-holds.ts `paceSpawn`); or
 * its work item is blocked, its delegate type, machine or
 * account missing, and it goes once that is back (`blocked`, work-items.ts
 * `blockIfMissing`); or its project's folder is moving and it was paused for
 * that, so it goes once the move has started the session again or ended
 * (`moving`, folder-moves.ts). A send that waits for its session's stop is
 * stored as `behind` (sends.ts `SendWait`).
 */
export type SendHold =
  | "agent"
  | "behind"
  | "blocked"
  | "build"
  | "compacting"
  | "filing"
  | "finishing"
  | "held"
  | "hub"
  | "limit"
  | "moving"
  | "paused"
  | "recut"
  | "resting"
  | "signin"
  | "starting"
  | "update";

/**
 * What a work item may spend before the hub stops it: dollars (the usage its
 * machine reports for its session), turns its session ends, and minutes of
 * wall time since it started. Each is optional; one reached fails the item.
 */
export interface WorkBudget {
  minutes?: number;
  turns?: number;
  usd?: number;
}

/**
 * What a `delegate` call asks of the work it starts, as its route takes it
 * (routes/work-items.ts `POST /api/work-items`) less the task it may name:
 * its brief, its name, where and how it runs, and its limits. The hub's own
 * fields of a start (work-items.ts `WorkItemRequest`) are set by the hub
 * alone and never kept with a call.
 */
export interface DelegateCall {
  /** The account its session must run on (an id or label); placement chooses when absent. */
  account?: string;
  /** What it may spend before the hub stops it; the project's default fills what this leaves out. */
  budget?: WorkBudget;
  /**
   * Its session starts clean (core `SpawnPayload.clean`): no instruction
   * context, and none of its type's skills. Not with skills, fork or
   * workspace, which would bring context back (work-items.ts `cleanProblem`).
   */
  clean?: boolean;
  /** The repository a new workspace is cut from; the parent's directory by default. */
  cwd?: string;
  /**
   * The item's session forks its parent's conversation as it stands now, on
   * the parent's harness and model so the parent's prompt cache still holds.
   * Always a new workspace.
   */
  fork?: boolean;
  /**
   * A workspace of the caller's, with no live item: the new workspace's
   * branch is cut at that workspace's head, its commits carried in a
   * bundle, on its machine and from its repository.
   */
  from?: string;
  /** Its group under its parent: one combined report once every item of it has ended. */
  group?: string;
  harness?: HarnessKind;
  /**
   * Host scope: its session runs on the machine itself (`machineId`, the
   * parent's by default) in `cwd` (the agent user's home when left out),
   * with no clone and no boundary (work-items.ts `startHost`). It lands nothing, and
   * takes nothing that needs a clone (work-items.ts `hostProblem`).
   */
  host?: boolean;
  /**
   * What its parent hands it (hub handed-input.ts), written into its
   * workspace's `$TMPDIR/inputs/` before the brief that names them: files
   * on the parent's machine by absolute path (agent inputs.ts), and what
   * the hub holds by name, resolved by the hub (handed-inputs.ts). Checked as
   * they come: the route takes any list.
   */
  inputs?: unknown[];
  /** Where its commits go once it finishes; `main` when left out. */
  lands?: LandsMode;
  /** The machine a new workspace is cut on; the parent's by default. */
  machineId?: string;
  /**
   * The delegate types it may start (core `MayStart`); its type's list when
   * absent. Never past what its parent may start itself (work-items.ts `Settings`).
   */
  mayStart?: MayStart;
  model?: string;
  /**
   * Files in its workspace, as paths from the clone's root, that the hub
   * copies into its project's folder when it finishes. Needs a project.
   */
  outputs?: string[];
  /** Globs of the repository's files it owns: it waits while a live item's overlap them. */
  owns?: string[];
  parentInstanceId: string;
  prompt: string;
  skills?: string[];
  /** What the caller named the work: the item's title and its session's. */
  title: string;
  type?: string;
  /**
   * An existing workspace's id or unique prefix: the item is its follow-up,
   * on the session its last item ran, so type, model, harness, skills and
   * fork are the session's own and not the request's to set.
   */
  workspace?: string;
}

/**
 * A `delegate` call waiting for files a live item owns, as
 * `queued_work_items.request` keeps it: the call whole but its globs, which
 * are rows of `queued_work_item_globs`. The task it starts and the ids it
 * stands under are the row's own columns.
 */
export type QueuedRequest = Omit<DelegateCall, "owns">;

/**
 * What a `delegate` call that names its task asks of the attempt over the
 * task file (dispatch.ts), as `queued_task_starts.asked` keeps it while the
 * attempt waits for owned files: its brief, which the attempt's brief
 * carries above the task file, its name, and how it runs. Where the attempt
 * runs is the task's (`runs_on`, the project's place for its work), so it
 * names no machine, folder or workspace.
 */
export type AttemptAsk = Pick<
  DelegateCall,
  | "prompt"
  | "title"
  | "account"
  | "budget"
  | "fork"
  | "from"
  | "group"
  | "harness"
  | "inputs"
  | "lands"
  | "mayStart"
  | "model"
  | "outputs"
  | "owns"
  | "skills"
  | "type"
>;

/**
 * What a live work item's session cannot be started again without, found
 * missing as the hub would start it (a wake, a restart's resume): its
 * delegate type, its machine, or the account it runs on ({@link workItems}
 * `blocked`). The item is blocked, never failed for it, and goes on once
 * the missing thing is back (work-items.ts `blockIfMissing`).
 */
export interface ItemBlock {
  kind: "type" | "machine" | "account";
  /** The missing thing as a person names it: the type's name, the machine's, the account's. */
  name: string;
  /** When the hub found it missing, epoch ms. */
  since: number;
}

/**
 * What a work item's landing put where: written to its `landed_*` columns
 * (project-work.ts `updateWorkItem`).
 */
export interface WorkLanding {
  /**
   * When it was pushed (ms), for a push to a branch of its own: the newest
   * is the commit the hub's next push there leases on (landing-run.ts
   * `lastBranchPush`). Unset on landings on the base, and on branch pushes
   * before 2026-10-19.
   */
  at?: number;
  /** The base commit its commits were rebased onto; null for a push to a branch of its own. */
  onto: string | null;
  sha: string;
}

/**
 * Whether an acceptance criterion is met: yes, no, or "not shown yet" when
 * only the work once it lands can show it (a release, a deploy).
 */
export type AcceptanceMet = boolean | "not shown yet";

/**
 * One acceptance line of an attempt's task, as the attempt stated it at
 * `finish_item`: met, not, or not shown yet, and what shows it (for not
 * shown yet, what will show it once the work lands).
 */
export interface AcceptanceStatement {
  /** What shows it: a command's output, a file, a commit; for not shown yet, what will show it. */
  evidence: string;
  /** The line, as its task's acceptance writes it (task-file.ts `criteriaOf`). */
  line: string;
  met: AcceptanceMet;
}

/** Every acceptance line of an attempt's task, as it stated them (work_items.acceptance). */
export type AcceptanceStated = AcceptanceStatement[];

/** What a delegate hands in with `finish_item`. */
export interface WorkItemSubmission {
  /** Its task's acceptance lines, each met or not with its evidence; required while its task has any. */
  acceptance?: AcceptanceStatement[];
  /** The artifacts it made, as it named them (handles, ids or links): drawn in place in its report. */
  artifacts?: string[];
  blocked?: { command: string; error: string };
  findings?: { title: string; detail: string }[];
  /** The outcome in one or two sentences, shown whole wherever a report is glanced at. */
  headline: string;
  /** What it made outside CawCo, each where it lives (core linked.ts): drawn as its chip in its report. */
  links?: NamedLink[];
  /** Of a folder's landing: the paths where its version takes the folder's place, though the folder changed there too. */
  replace?: string[];
  /** The full report: what was done, and the real output of every command that proves it. */
  summary: string;
}

/** Every distinct `finish_item` of an item its parent has not heard yet, oldest first (work_item_texts.handed_in). */
export type WorkItemSubmissions = WorkItemSubmission[];

/**
 * One record per message sent to a session (`SendRecord`, @cawco/core): what
 * was sent, when the hub took it, and where it stands. The hub is the only
 * writer of `state`; every change is stored here before any screen hears of
 * it, so a reload and a hub restart read the same record the live stream
 * carried.
 */
/**
 * What refused a send, as its row keeps it: a `SendRefusal`, or no
 * permission mode to wake its session on (`mode-ask`), which goes out as the
 * record's `modeAsk` and never as its refusal: the apps read `SendRefusal`
 * closed (server.ts `toSendRecord`).
 */
export type StoredSendRefusal = SendRefusal | ({ kind: "mode-ask" } & ModeAsk);

/** One table's rows, as the driver reads them: every column, sealed ones still sealed. */
export interface TrashedRows {
  rows: Record<string, string | number | null>[];
  table: string;
}

/**
 * Who asked for a continuation: a person (the dashboard's or the app's
 * "Continue in new session", or the API with no session named), a session's
 * `continue_session`, a comment on a task whose ended attempt's session
 * is cold (jev-tasks.ts, Attach or spawn), or a move that goes on from a
 * summary.
 */
export type ContinuationAsker =
  | { kind: "person" }
  | { kind: "session"; id: string }
  | { kind: "task"; id: string }
  | ({ kind: "move" } & MoveAsker)
  /**
   * A move of its project's folder to another machine, whose harness or
   * account there can't take the conversation as it is (folder-moves.ts):
   * it goes on there, from a summary, as the same session. `id`: the
   * folder move's.
   */
  | { id: string; kind: "folder" }
  /**
   * A trigger on a thing its owner hears, the owner over its token cap
   * (triggers.ts `continued`): it goes on from a summary, as the same
   * session, the trigger riding its opening. `id`: the thing's.
   */
  | { id: string; kind: "event" }
  /**
   * The person's words to a project's Caw whose conversation is cold or
   * over its token cap (caw-ask.ts): it goes on from a summary, as the same
   * session, their words riding its opening. `id`: the project's.
   */
  | { id: string; kind: "caw" };

/**
 * A move that goes on from a summary, as its continuation keeps it
 * (`continuations.asked_by_move`): its provider's compaction policy, as its
 * move to account `to` (core `Compaction` `summary`, limit-moves.ts
 * `continueAsMove`). `stopped` says what stopped it there (its limit, its
 * refused sign-in), or false ahead of a limit; `move` is the line the move
 * would have written whole, under the id `line`, which a summary that fails
 * writes as the native compaction it falls back to.
 */
export interface MoveAsker {
  line: string;
  move: AccountMove;
  stopped: false | "limit" | "signin";
  to: string;
}

/**
 * A limit line as the hub keeps it (`limit_events.body`): an
 * {@link AccountMove} without its `kind`, which is a column of its own
 * (`kind`) the row mapper puts back (db at-limit.ts).
 */
export type AccountMoveBody = AccountMove extends infer Line
  ? Line extends AccountMove
    ? Omit<Line, "kind">
    : never
  : never;

/**
 * A compaction plan's move line as `limit_compactions.move` keeps it: a
 * `moved` line ({@link AccountMove}) without what the plan's own columns
 * hold, which the hub decides by and the row mapper puts back (db
 * at-limit.ts): its kind (the plan's `kind`, `move`), the account it moves
 * to (`move_to_account_id`, beside the name and hue the line says),
 * `compactFirst` (`move_compact_first`), `asked` (`move_asked`) and a
 * `because` that is `refused` (`move_refused`).
 */
export type CompactionMoveBody = Omit<
  Extract<AccountMove, { kind: "moved" }>,
  "asked" | "because" | "compactFirst" | "kind" | "to"
> & {
  because?: Exclude<MoveBecause, { kind: "refused" }>;
  to: Omit<NamedAccount, "id">;
};

/** One must-fix finding of a design check, tied to an element (design-verify.ts). */
export interface DesignFinding {
  file: string;
  line: number;
  problem: string;
  selector: string;
}

/**
 * One acceptance criterion as an acceptance check's reviewer judged it
 * (acceptance-check.ts): met, not met, or not shown yet (only the landed
 * work can show it), and its note: for not met, what is wrong and where.
 */
export interface AcceptanceJudged {
  line: string;
  met: AcceptanceMet;
  note: string;
}

/** An acceptance check's verdict on one round: each criterion judged, and the reviewer's summary. */
export interface AcceptanceVerdict {
  criteria: AcceptanceJudged[];
  summary: string;
}

/** The variant a design check judged to hold to the system best, and why. */
export interface DesignPick {
  variant: string;
  why: string;
}

/** One file of a design proposal as its card draws it: before and after, text. */
export interface DesignProposalFile {
  after: string;
  before: string;
  path: string;
}

/* -------------------------------------------- closed sets of text columns */

/** Whether a machine's agent is connected (schema `agents.status`). */
export type AgentStatus = "online" | "offline";

/** Why a task's attempt waits in `queued_task_starts`: the project's attempt cap, or a live item that owns its paths. */
export type QueuedStartWhy = "cap" | "owns" | "place";

/** How long a session's prompt cache lives, as its last write said (schema `instances.cache_ttl`). */
export type CacheTtl = "5m" | "1h";

/** Who named a session (schema `instances.title_source`): its owner's rename stands over its agent's. */
export type InstanceTitleSource = "owner" | "agent";

/** What a session row is (schema `instances.kind`): a mainline session, a scratch spin-off, or a summariser. */
export type InstanceKind = "mainline" | "scratch" | "summariser";

/** How the hub reaches an MCP server (schema `mcp_servers.auth_mode`): directly, or through its OAuth sign-in. */
export type McpAuthMode = "direct" | "oauth";

/** Where a compaction at an account's limit stands (schema `limit_compactions.stage`). */
export type LimitCompactionStage = "carrying" | "filing" | "compacting";

/** A repeating rule's state on a session (schema `rule_state.status`). */
export type RuleStateStatus = "armed" | "pending";

/** The person's answer to a design offer (schema `design_offers.answer`). */
export type DesignOfferAnswer = "built" | "dismissed";

/**
 * Where an acceptance check's round stands (schema
 * `acceptance_checks.state`): its reviewer judging, every criterion passed
 * (or left to show once landed), one or more not met, or ended with no
 * verdict (it could not start, or its reviewer ended first).
 */
export type AcceptanceCheckState = "checking" | "passed" | "unmet" | "failed";

/** Where a design check stands (schema `design_checks.state`). */
export type DesignCheckState = "checking" | "passed" | "findings" | "failed";

/** How previews are served (schema `preview_settings.mode`): each on its own port, or by host name. */
export type PreviewSettingsMode = "port" | "host";

/** Where a relay's secret came from (schema `relays.secret_from`): minted by the hub, or given by its owner. */
export type RelaySecretFrom = "minted" | "owner";

/** Whose word a presence row keeps (schema `presence_clients.kind`): a client's, a machine's, or the last send's. */
export type PresenceKind = PresenceClient | "machine" | "send";

/**
 * Who began a piece of work, or a turn of Caw's: `you`, the person's own
 * words; `event`, anything else (Caw on / Caw off).
 */
export type Origin = "you" | "event";

/**
 * A work item's origin: an {@link Origin}, or `kept`, Caw's own work (an
 * event's) you chose to let finish when you turned him off. Kept work runs
 * to its end, past an account's limit, and its report is noted in the
 * project's conversation without a turn while events are off.
 */
export type WorkOrigin = Origin | "kept";

/**
 * Where a work item's landing stands (schema `work_items.landing_phase`), kept
 * so a hub that starts mid-landing goes on from there:
 * - `completing`: its `finish_item` stored while work it delegated is still
 *   live; it lands once every item it delegated, queued ones included, has
 *   ended (work-items.ts `completeIfDrained`).
 * - `turn`: landing on its base: rebased onto it, waiting its turn, then
 *   rebased again and pushed. A restart runs it again from the first step.
 */
export type LandingPhase = "completing" | "turn";

/**
 * What a landing is about to push to its base, written down before the push
 * goes (schema `work_items.landing_push`): `onto..sha`, and whether its turn
 * rebased it again. A landing cut off before the push was heard of finds
 * nothing left to land when it runs again, and by this knows its own work.
 */
export interface LandingPush {
  onto: string;
  rebased: boolean;
  sha: string;
}

/**
 * A workspace's life, which is its work items' (workspaces.ts `settle`):
 * `active` while an item there is live, or ended a moment ago and the hub
 * has not settled it, or while something holds it (a session attached, an
 * artifact showing what it serves); `held` once its item ended with work
 * that is nowhere else, which the session that started its work ends, told
 * so, by continuing it or discarding it (workspaces.ts `heldNotice`), or a
 * workspace cut from it ends by landing that work (`vouchLanded`);
 * `archived` once its boundary and clone are gone.
 */
export type WorkspaceState = "active" | "held" | "archived";

/**
 * What kind of line the hub keeps in a session's transcript:
 * - `limit`: a limit its keeper held it to (core `LIMIT_REACHED`), the line
 *   its machine said;
 * - `outdated`: its process runs a Claude Code other than its machine's
 *   (core `CLI_OUTDATED`), the line its machine said;
 * - `refused`: a call its harness refused with nobody asked (core
 *   `CALL_REFUSED`), the line its machine said;
 * - `watch`: what fleet watch did about it, or for it as the project's conversation (core
 *   `FLEET_WATCH`), the line with the triage's reason under it;
 * - `moved`: it started on a machine its project was moved to for it (core
 *   `MOVED_HERE`), the move's ready line: what moved and what stayed. Its
 *   transcript opens on it; one per session.
 * - `room`: its start waits for its machine's memory (core `ROOM_HELD`),
 *   the line its machine said, with the machine's readings.
 * - `unheard`: its turn ended while nobody listened and its keeper had let
 *   the lines go (core `END_UNHEARD`), the line its machine said.
 * - `context`: what the hub did as its context filled (core `CONTEXT_LINE`,
 *   context-filing.ts `ContextLine` as JSON): a filing at the threshold,
 *   said again in its place as it ends, or its harness's compaction.
 * - `unsent`: the notices owed to it that one look ended undelivered (core
 *   `NOTICES_ENDED`, hub owed-ends.ts), the line: how many, and why.
 */
export type SessionLineKind =
  | "limit"
  | "outdated"
  | "refused"
  | "watch"
  | "moved"
  | "room"
  | "unheard"
  | "context"
  | "unsent"
  | "concluded";

/**
 * Whose item a mirror row is (schema `external_items.provider`): a
 * provider's, or `connection` for a connector poll's record.
 */
export type ItemProvider = ProviderId | "connection";

/**
 * An item's state as the mirror keeps it (schema `external_items.state`):
 * an issue's, pull request's or discussion's (core `ExternalState`), or an
 * Actions run's: `running`, then `green` or `red` once it completes.
 */
export type ItemState = ExternalState | "running" | "green" | "red";

/**
 * Whether a watch's container is synced with the project's tasks (schema
 * `watches.sync`): `off` only reads it; `inbound` and `both` are the
 * tracker's directions (core `TrackerDirection`).
 */
export type WatchSync = WatchSyncMode;

/**
 * A watch's own settings (schema `watches.settings`), each provider's part
 * of it. GitHub: the Project its stages show on, and what the hub made sure
 * of there. A connector poll (provider `connection`): the tool it calls,
 * with what, how often, and where its answer's items, ids and versions are.
 * GitHub, on a watch that syncs: its board as last read, and the sync's
 * own problem (`syncProblem`); the one poll's state is the row's columns.
 */
export interface WatchSettings {
  args?: Record<string, unknown>;
  /**
   * GitHub, on a watch that syncs: the binding's Project's items as its
   * board stream last read them, each issue's Status by its number, and
   * whether the read reached every item; the sync's own Status writes keep
   * it current between reads (hub sync.ts).
   */
  githubBoard?: GithubBoard | null;
  githubProject?: GithubProject | null;
  /** GitHub's words for why stages do not show on the Project; set, that part of the sync does not run. */
  githubProjectReason?: string | null;
  githubStatusesAdded?: GithubStatusesAdded | null;
  githubStatusesRefused?: string | null;
  githubStatusStages?: GithubStatusStages | null;
  /** A dot path to each item's id; a relay's watch: to its event's id, null for none. */
  idPath?: string | null;
  /** Seconds between calls, 60 or more. */
  intervalS?: number;
  /** A dot path to the array of items in the answer; empty: the answer is the array. */
  itemsPath?: string;
  /**
   * GitHub, while a tracker binding's connection reads the watch: the
   * connection the project's GitHub poller followed it by, which it reads
   * with again once the binding goes; null or absent when they were one.
   */
  pollerConnection?: string | null;
  /**
   * A relay's watch of provider `connection` (providers connection/webhook.ts):
   * how its sender signs. A connector poll holds none.
   */
  scheme?: HookScheme;
  /** A relay's watch, `hmac-header`: the header its hex HMAC-SHA256 comes in, lower case. */
  signatureHeader?: string | null;
  /** Why the tracker sync's last run stopped short, in words (its own refusal, or a task's problem); null when it all went through. */
  syncProblem?: string | null;
  /** A relay's watch, `hmac-header`: a header with the Unix time its signature covers, lower case. */
  timestampHeader?: string | null;
  tool?: string;
  /** A dot path to each item's version (`updated_at`). */
  versionPath?: string;
}

/** A GitHub Project's issues as a board read found them (providers github/board.ts), kept on its watch. */
export interface GithubBoard {
  /** Every item was read: an issue missing from `items` is not on the Project. */
  complete: boolean;
  /** Each of the repository's issues on it, by number: its item and Status option. */
  items: Record<string, { itemId: string; optionId: string | null }>;
  /** The Project read. */
  projectId: string;
}

/**
 * Where one stream of a watch stands (schema `watch_cursors.cursor`): the
 * newest change it took in, ms, and the service's ETag for its list as it
 * last asked it. A connector poll's one stream keeps none: its row says the
 * poll has looked, and its items are what it saw. `refusedAt`: a board's
 * stream, when the connection was last refused it, ms.
 */
export interface WatchCursor {
  etag?: string | null;
  refusedAt?: number;
  since?: number;
}

/** What a machine's agent says of its Claude sign-in (schema `agents.auth`): a word it may claim, or `unknown` until it said one. */
export type AgentAuth = AuthState | "unknown";

/** Why a session stopped by itself (schema `instances.keep_alive_stopped`): its keep-alive pings reached their cap. */
export type KeepAliveStopped = "stopped-cap";

/** What a delegate asked its parent (schema `delegate_events.request_kind`): a question, or a tool's permission. */
export type DelegateRequestKind = "question" | "tool";

/** Why an account was removed (schema `removed_accounts.why`): taken out, or joined into another. */
export type RemovedAccountWhy = "removed" | "joined";

/**
 * Why a session was left without its account (schema `stranded_sessions.why`):
 * the account was removed, signed out on its machine, or signed out for
 * Codex alone there (hub limit-moves.ts `signOutCodex`), its own sign-in
 * kept.
 */
export type StrandedWhy = "removed" | "signed-out" | "codex-signed-out";

/**
 * The person's words or act sent straight to one session (not through its
 * project's conversation): their words, the whole of the message, with
 * CawCo's `note` to the agent beside them in its reminder; or their act,
 * CawCo's notice of it on the `act` origin (core `ACT_ORIGIN`) with the
 * `line` the person reads of it. `personSaid`: what they wrote of a message
 * CawCo composed (core `NeutralUserMessage.personSaid`): left out, all of
 * `words` and none of `text`. `onTask`: the task comments their words are
 * (core `NeutralUserMessage.onTask`).
 */
export type PersonsSend =
  | {
      by: "you";
      note?: string;
      onTask?: { comments: number[]; projectId: string; taskId: string };
      personSaid?: string[];
      words: string;
    }
  | { by: "act"; line: string; personSaid?: string[]; text: string };

/** One piece of what the person wrote on a task: a comment, a to-do they added, the task itself, by its title; and when, ms: a comment's own time there. */
export interface TaskPiece {
  at: number;
  kind: "comment" | "task" | "todo";
  text: string;
}

/**
 * How the session a thing is its own hears a trigger on it (hub
 * trigger-event.ts `TriggerEvent.own`; schema `held_triggers.own`): the
 * person's marks on an artifact, folded with what is still unread there
 * (`marks`); their answers on a page, which `to`, the session that asked,
 * reads from `since` (`answers`); their words or act as `to` is told them
 * (`said`).
 */
export type OwnSaid =
  | { kind: "answers"; since: number; to: string }
  | { kind: "marks" }
  | { kind: "said"; said: PersonsSend; to: string };

/** Where a tool call stands (schema `tool_call_keys.state`). */
export type ToolCallKeyState = "running" | "answered" | "interrupted";

/** The person's answer to a project offer (schema `project_offers.answer`). */
export type ProjectOfferAnswer = "accepted" | "dismissed";

/** The person's answer to a trim offer (schema `trim_offers.answer`). */
export type TrimOfferAnswer = "on" | "dismissed";

/** Who changed an artifact (schema `artifact_changes.by`). */
export type ArtifactChangeBy = "person" | "agent";

/** Where the stream relay's name step stands (schema `stream_relay_journey.name_state`). */
export type RelayNameState = "open" | "pointed" | "skipped";

/** How the stream relay's journey was closed (schema `stream_relay_journey.closed`). */
export type RelayJourneyClosed = "later" | "done-for-now";

/**
 * What a write CawCo made to an outside service did (schema
 * `external_writes.kind`, writes.ts): made an issue or a pull request,
 * posted a comment, changed an issue, or made a repository.
 */
export type ExternalWriteKind = "issue" | "pr" | "comment" | "update" | "repo";

/** A task file's blocking edge: what it waits on (`waits_on`). */
export type TaskEdgeKind = "waits_on";

/** What a starting set names: a skill, as a session's listing names it, or an MCP server, by its fleet name (core `StartingSet`). */
export type StartingSetKind = "skill" | "server";

/** How an inbound event reached the hub. */
export type InboundVia = "poll" | "webhook" | "connector";

/**
 * Who caused an inbound event (schema `inbound_events.origin`): someone
 * outside, or one of CawCo's own writes, which the write door records
 * (provider spec §2.8); null on an event stored before the door read it.
 */
export type InboundOrigin = "outside" | "ours";

/**
 * What a workspace held as it was last put away (schema.ts
 * `workspaces.putAway`), kept while it goes on and until it is put away
 * again.
 */
export interface PutAway {
  /** When, ISO. */
  at: string;
  /** The carry that holds it. Absent when it is `lost`, and while its machine has not answered yet. */
  carry?: string;
  /** Its counts, without the files by name. Absent when it is `lost` and was never read since its session worked: not known, never nothing. */
  holding?: WorkspaceHolding;
  /** Its machine found neither it nor a whole carry of it. */
  lost?: true;
  /** Why it was cleared knowing that not all of it was there (core `WorkspaceHolding.notBack`). */
  notBack?: string;
  /** With `lost` or `short`, the other carries that may have some of it. */
  others?: string[];
  /** What is left of it, in words, when that is less: in `carry`, or, with none, where it stands. */
  short?: string;
}
