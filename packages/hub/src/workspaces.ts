import { AGENT_RESTARTED_MID_REQUEST } from "@cawco/core/binary-updates";
import type { CommandResult } from "@cawco/core/commands/controls";
import type { ControlReply } from "@cawco/core/control-replies";
import type { ControlArgs, ControlName } from "@cawco/core/control-table";
import { startsAny } from "@cawco/core/delegate-types";
import { makeJoin } from "@cawco/core/effect/join";
import { machinePlatform } from "@cawco/core/fleet";
import type { NoticeWords, SetAside } from "@cawco/core/fleet-watch";
import type { CheckoutMove } from "@cawco/core/injected";
import { makeKeyedLock } from "@cawco/core/keyed-lock";
import { type MachinePath, MachinePathRefused } from "@cawco/core/machine-path";
import { ownCommitsShell } from "@cawco/core/own-commits";
import type { InstanceRow, InstanceStatus } from "@cawco/core/protocol";
import { artifactLink, sessionLink } from "@cawco/core/references";
import { SAFE_GIT_SHELL } from "@cawco/core/safe-git";
import {
  CONTROL_FOLDER_WORK,
  knowsNotControl,
  refusesArguments,
} from "@cawco/core/session/controls";
import type { NeutralOrigin } from "@cawco/core/session-messages";
import { shellQuote } from "@cawco/core/shell-quote";
import { shortId, shortSha } from "@cawco/core/short-id";
import {
  STAGE_CLONE_MS,
  STAGE_READY_MS,
  type StageCloneFrame,
} from "@cawco/core/stage";
import { WorkspaceCheckoutSchema } from "@cawco/core/stored-shapes";
import { MINUTE_MS } from "@cawco/core/time";
import { UI_MOCKS_DIR } from "@cawco/core/ui-mocks";
import type { MockChange } from "@cawco/core/ui-mocks-record";
import { carryWords, type FolderCopy } from "@cawco/core/words/carry";
import { folderConflictWords } from "@cawco/core/words/folder-conflict";
import { foundWords } from "@cawco/core/words/found-folder";
import { uiMocksWords } from "@cawco/core/words/ui-mocks";
import {
  type OutputsSaved,
  type Reopened,
  type Reopening,
  workWords,
} from "@cawco/core/words/work";
import { holdingWords, sizeWords } from "@cawco/core/words/workspace-holding";
import { isWorkspaceNeedsRefusal } from "@cawco/core/words/workspace-needs";
import {
  type CarryLeft,
  CONTROL_FOLDERS_STAND,
  CONTROL_HOST_OUTPUTS,
  CONTROL_HOST_SCRATCH_REMOVE,
  CONTROL_OUTPUT_READ,
  CONTROL_OUTPUTS_CARRY,
  CONTROL_REMOVE_FOLDER,
  CONTROL_WORKSPACE_ARCHIVE,
  CONTROL_WORKSPACE_AT,
  CONTROL_WORKSPACE_BOUNDARY,
  CONTROL_WORKSPACE_BUNDLE,
  CONTROL_WORKSPACE_CHANGES,
  CONTROL_WORKSPACE_CLONES,
  CONTROL_WORKSPACE_CREATE,
  CONTROL_WORKSPACE_DISCARD,
  CONTROL_WORKSPACE_FOLDERS,
  CONTROL_WORKSPACE_ORIGIN,
  CONTROL_WORKSPACE_OUTPUTS,
  CONTROL_WORKSPACE_WORK_END,
  CutNever,
  type FolderRemake,
  type FoundFolder,
  holdsNothing,
  type IgnoredSaved,
  OUTPUTS_DIR,
  type OutputListed,
  type OutputsListed,
  type RemoveFolder,
  type WorkspaceArchive,
  type WorkspaceArchived,
  type WorkspaceBundleAsk,
  type WorkspaceCheckout,
  type WorkspaceCut,
  type WorkspaceCutFrame,
  type WorkspaceFirstSession,
  type WorkspaceHolding,
  type WorkspaceRef,
  type WorkspaceUnlanded,
  type WorkspaceWorkEnd,
} from "@cawco/core/workspace/controls";
import { workspaceIdKindOf } from "@cawco/core/workspace-id";
import { namedAndMore } from "@cawco/providers/names";
import { Deferred, Effect } from "effect";
import { ElysiaStatus, problem } from "elysia";
import { z } from "zod";
import type { CommitMakers } from "./commit-makers";
import type { DbShape } from "./db";
import type { ArtifactRow } from "./db/artifacts";
import {
  headColumns,
  headOf,
  remakeOf,
  type WorkItemRow,
  type WorkspaceRow,
} from "./db/project-work";
import type { PutAway } from "./db/stored-types";
import { handleId } from "./handles";
import type { ReportingSession } from "./hub-shapes";
import { boardTitle } from "./labels";
import type { HubLifetimeShape } from "./lifetime";
import type { MachineCall } from "./machine-answers";
import {
  COMMIT_UNCARRIED,
  CUT_COMMIT_GONE,
  CUT_REFUSED,
  cutOffBy,
  MACHINE_DISCONNECTED,
  MALFORMED_REPLY,
  MachineProblem,
  PLACE_AWAY,
  SOURCE_UNREAD,
  thrownAgain,
} from "./machine-answers";
import { machineName } from "./machine-name";
import type { CommandOptions } from "./machine-pause";
import { createOwnFolderSettle, type FolderSettled } from "./own-folder-settle";
import {
  folderLacks,
  folderRefuses,
  makeProjectFolder,
  sha256Of,
  takeFolderFiles,
} from "./project-folder";
import {
  carriesSince,
  countsOf,
  holdsLess,
  type KnownHeld,
  lookCommand,
  type PutAwayLook,
  readLook,
} from "./put-away";
import { isProblem } from "./refusal";
import { createSettleTries } from "./settle-tries";
import { soon } from "./soon";
import type { MocksTree, UiMocks } from "./ui-mocks";
import { LIVE } from "./work-item-state";

/** A workspace whose work is over that another session alone keeps ({@link createWorkspaces} `guestOf`): `session` its link. */
export interface GuestKept {
  machine: string;
  session: string;
  workspaceId: string;
}

/**
 * What a held workspace holds that is nowhere else, as its machine read it
 * once its boundary was closed (schema.ts `workspaces.holding`), and where
 * it is.
 */
export interface HeldWork extends WorkspaceHolding {
  /** A folder workspace's view or copy ({@link folderCopyOf}): the folder itself is the person's, and is none of what it holds. */
  copy?: FolderCopy;
  /** When its machine read it, ISO. */
  heldAt: string;
  /** What it holds, in words: "2 commits on no remote, 3 changed files, 1 stash". */
  holds: string;
  machine: string;
  machineId: string;
  path: string;
  /** For the folder a deleted session left behind (schema.ts `workspaces.sessionName`): that session's name, and its starter's id, or its own when the person started it. */
  session?: { name: string; startedBy: string };
  /** The size on disk of the clone, or of a folder workspace's own files, in words. */
  size: string;
  workspaceId: string;
}

/**
 * What a session's workspace holds that is on no remote, for a message about
 * to wake that session cold (delegation-actions.ts `checkCold`): `changed`,
 * its uncommitted changes and stashes, which only that clone can reach;
 * `ahead`, its commits on no remote, which a fresh delegate cut from its
 * branch reaches too (`delegate` with `from`). `live`: its item still runs.
 */
export interface Unlanded {
  ahead: number;
  changed: number;
  /**
   * Read only while something holds the workspace up (its boundary runs):
   * the subjects of its newest commits on no remote, at most
   * {@link SUBJECTS_READ}, newest first, and the files of its
   * `$TMPDIR/outputs/` by their path under it. Absent for one closed and
   * held, whose clone is read only by its machine's host.
   */
  clone?: { outputs: string[]; subjects: string[] };
  /** A folder workspace's view or copy ({@link folderCopyOf}); absent for a repository's clone. */
  copy?: FolderCopy;
  /** Its uncommitted changed files alone, stashes apart. */
  dirty: number;
  live: boolean;
  workspaceId: string;
}

/** How many of a workspace's commit subjects {@link Unlanded} reads. */
const SUBJECTS_READ = 5;

/**
 * A workspace closed on its machine: its row, archived, and the carry its
 * machine wrote first when it held work and was cleared; or, its clone holding
 * work that is nowhere else, its row held and `held` naming the work.
 */
export interface ArchivedWorkspace {
  /** What else its starter is told of the files in `carry` (core `WorkspaceArchived`). */
  also?: readonly string[] | undefined;
  carry: string | null;
  /** A folder workspace's view or copy, and what has to happen before it is made again ({@link createWorkspaces} `folderCopyNow`); absent for any other. */
  copy?: FolderCopy | undefined;
  /** What stood at its path and nobody can account for, set aside (core `WorkspaceArchived.found`). */
  found?: FoundFolder | undefined;
  held?: HeldWork;
  /** What of its clone git ignored that went into its carry (core `IgnoredSaved`). */
  ignored?: IgnoredSaved | undefined;
  /** What it was known to hold and there is not all of, in words (core words/work.ts `missing`). */
  missing?: string;
  /** Where what it had in `$TMPDIR/outputs/` was kept first; absent when nothing there was still to be kept. */
  outputs?: OutputsSaved | undefined;
  /** Its starter was told already where what it held is. */
  told?: true;
  workspace: WorkspaceRow;
}

/** A held workspace's excluded paths in words ("a, b and 3 more"), or "" when it has none. */
export const excludedNamed = (excluded: readonly string[] = []): string =>
  namedAndMore(excluded);

/** Where held work is and how much of the disk it takes: "1.4 GB at <clone>"; for a view of a folder, whose path is the person's own folder, "3 MB of its own files, kept apart from <folder>". */
const heldPlace = ({ copy, path, size }: HeldWork): string =>
  copy?.form === "overlay"
    ? workWords.ownFiles(size, copy.folder)
    : `${size} at ${path}`;

/**
 * What an archive says when the workspace holds work that is nowhere else:
 * it names what, the workspace is held, and nothing is deleted. Asked to
 * clear it (`clears`), it stayed all the same: why, and that the same ask
 * again clears it, when it would not come back as it is (`notBack`).
 */
const holdsWorkWords = (held: HeldWork, clears = false): string => {
  if (clears && !held.refused) {
    return workWords.notCleared({
      holds: held.holds,
      machine: held.machine,
      name: held.session
        ? workWords.leftFolder(held.session.name)
        : `Workspace ${shortId(held.workspaceId)}`,
      place: heldPlace(held),
      why: held.notBack,
    });
  }
  const named = excludedNamed(held.excluded);
  if (held.session) {
    const files = excludedNamed([
      ...(held.excluded ?? []),
      ...(held.ignored ?? []),
    ]);
    return workWords.leftHeld(
      held.session.name,
      held.machine,
      files ? `${held.holds}: ${files}` : held.holds,
      held.size,
      held.path
    );
  }
  return held.refused
    ? workWords.refusedHeld(
        shortId(held.workspaceId),
        held.machine,
        held.refused,
        held.size,
        held.path
      )
    : `Workspace ${shortId(held.workspaceId)} on ${held.machine} holds ${held.holds} (${heldPlace(held)}), so it was not archived and nothing was deleted: it is held.${named ? ` Kept out of git by an ignore rule: ${named}.` : ""} Continue its work, or pass discard: true, which saves what it holds to a carry in ~/.cawco/carries on ${held.machine} and ${workWords.removes(held.copy)}.`;
};

/** Whether a machine answered a call by refusing it, so it did nothing: not away or silent, nor cut off (machine-answers.ts `cutOffBy`), nor a reply that does not read. */
const machineRefused = (error: unknown): boolean =>
  error instanceof MachineProblem &&
  error.problem.status === 502 &&
  error.problem.response.code !== MALFORMED_REPLY &&
  cutOffBy(error) === undefined;

/**
 * What a cut that was not made leads to ({@link cutStop}):
 *
 * - `never`: waiting changes nothing of why (core workspace/controls.ts
 *   `CutNever`, thrown here or by its machine): what it needs to come back is
 *   nowhere, or what it was asked of is refused. What was kept for it fails;
 * - `cut-off`: its machine is away, silent, paused or restarting, which every
 *   surface says already: asked again once it is back;
 * - `away`: a folder it needs is not there now, as when its disk is away;
 * - `waits`: anything else, which somebody or time puts right: a full disk, a
 *   remote that doesn't answer, something in its place, a boundary that
 *   didn't start.
 */
export type CutStop = "away" | "cut-off" | "never" | "waits";

/**
 * THE ONE JUDGEMENT OF A CUT THAT WAS NOT MADE, asked by whoever asked for the
 * cut (a message kept for it, a retry, a queued delegate, a design opened):
 * only what is marked final is.
 */
export const cutStop = (error: unknown): CutStop => {
  if (error instanceof CutNever) {
    return "never";
  }
  if (!(error instanceof MachineProblem)) {
    return "waits";
  }
  const off = cutOffBy(error);
  // One that ended its agent by itself may again: it waits longer each time.
  if ((off && off !== "itself") || error.problem.status === 504) {
    return "cut-off";
  }
  switch (error.problem.response.code) {
    case CUT_COMMIT_GONE:
    case CUT_REFUSED:
      return "never";
    case PLACE_AWAY:
      return "away";
    default:
      return "waits";
  }
};

/** A landing of a workspace that stopped part way (core `WorkspaceHolding`). */
type LandingCut = NonNullable<WorkspaceHolding["landingCut"]>;

/** How {@link createWorkspaces}'s close asks a machine: `asked`, whether the person or a session ordered it; `ifBack`, to clear only what can be made again; `skip`, paths that are no work. */
interface CloseHow {
  asked: boolean;
  ifBack: boolean;
  skip: string[];
}

/** The refusal of work going on in a workspace whose folder is no copy of its own any more. */
type CopyBroken = ReturnType<
  typeof problem<409, { code: "workspace-copy-broken"; detail: string }>
>;

/** How long a workspace seen to stand is taken to: while a message kept for that look goes on to its session. */
const SEEN_STANDING_MS = 10_000;

/** The stop of a sentence said inside another. */
const FULL_STOP = /\.$/u;

/** How long the look at what a machine has of a workspace may take. */
const PUT_AWAY_LOOK_MS = 30_000;

/** The record of a workspace put away with what it was `known` to hold in `carry`: why it was known not to come back whole, as its row was `held` for, and what is missing of it (`short`). */
const putAwayIn = (
  carry: string,
  { at, holding }: KnownHeld,
  held: WorkspaceHolding | null,
  short: Pick<PutAway, "others" | "short"> | undefined
): PutAway => ({
  at,
  carry,
  holding,
  ...(held?.notBack ? { notBack: held.notBack } : {}),
  ...short,
});

/** `left` with each thing in one place named once. */
const distinct = (left: readonly CarryLeft[]): CarryLeft[] =>
  left.filter(
    (one, at) =>
      left.findIndex((each) => each.at === one.at && each.what === one.what) ===
      at
  );

/** What `move`, which no session was told of yet, says did not come back. */
const untoldLeft = (move: CheckoutMove | null): CarryLeft[] => {
  if (move === null || move.kind === "landing") {
    return [];
  }
  const refused =
    move.kind === "recut" && move.restored && "refused" in move.restored
      ? [
          {
            at: move.restored.refused,
            what: carryWords.changes,
            why: move.restored.why,
          },
        ]
      : [];
  return [...(move.left ?? []), ...refused];
};

/** What of its carry an older build that makes it again leaves there, as the machine that wrote it answered: `leftBehind` drops what is settled. */
const notedLeft = ({ forOlder = [] }: WorkspaceArchived): CarryLeft[] =>
  forOlder;

/** What of a workspace put away is missing, as its session is told once it goes on. */
const missingLeft = (putAway: PutAway | null): CarryLeft[] => {
  if (putAway === null) {
    return [];
  }
  const { carry, holding, lost, notBack, others, short } = putAway;
  const holds = holding ? holdingWords(holding) : carryWords.itsWork;
  const at = others?.join(" and ") || "~/.cawco/carries";
  if (lost) {
    const why = others?.length ? carryWords.lostSince : carryWords.lost;
    return [{ at, what: holds, why }];
  }
  if (short !== undefined) {
    return [
      {
        at,
        what: carryWords.rest(holds),
        why: notBack ?? carryWords.restWhy(short),
      },
    ];
  }
  return notBack
    ? [{ at: carry ?? at, what: carryWords.cutShortMissing, why: notBack }]
    : [];
};

/** Failures in a row after which a settle's failure is lasting, and its session is told once. */
const SETTLE_FAILS_LASTING = 3;

/**
 * Whether the workspace works in a copy of its own (a clone on macOS, and
 * every workspace made before layers): not a Linux view of the folder itself
 * (agent layer.ts), whose path is the person's folder, written by nothing of
 * CawCo's until its change set lands.
 */
export const ownCopy = (workspace: WorkspaceRow): boolean =>
  workspace.path !== workspace.repoRoot;

/**
 * A folder workspace's view or copy of the folder it was made from, read
 * from its row: a view at the folder's own path (Linux), or a copy at a path
 * of its own ({@link ownCopy}, macOS). None for a repository's clone.
 */
const folderCopyOf = (workspace: WorkspaceRow): FolderCopy | undefined =>
  workspace.kind === "folder"
    ? {
        form: ownCopy(workspace) ? "copy" : "overlay",
        folder: workspace.repoRoot,
        path: workspace.path,
      }
    : undefined;

/**
 * What a workspace is, one member per lifecycle, read from its row:
 * - `clone`: a delegate's clone of a repository, landed by git.
 * - `folderOverlay`: a delegate's view of any other folder, landed by its
 *   change set (agent layer.ts).
 * - `hostFolder`: a host-scope delegate's own folder on the host
 *   (schema.ts `workspaces.host`): no clone, no boundary, nothing landed or
 *   held; settled, its scratch dir goes and its row is archived
 *   ({@link settleHost}), its folder untouched. A run the hub started works
 *   in a folder of its own cut from it (launches.ts `ownFolderOf`).
 * - `stageClone`: the clone a place's stage runs in (core
 *   `StageCloneFrame`): no work item, settled once that stage sleeps.
 * - `sessionFolder`: the folder of its own a deleted session left behind
 *   (db instances.ts `leaveOwnFolder`): a worktree with no work item and no
 *   boundary, closed by own-folder-settle.ts `close`, held while it holds
 *   work and cleared as any held one is.
 *
 * The columns never name two of these at once: each is filed by its own
 * path ({@link openWorkspace}, `startHost`, {@link fileStage}).
 */
export type Workspace =
  | { kind: "clone"; row: WorkspaceRow }
  | { kind: "folderOverlay"; row: WorkspaceRow }
  | { kind: "hostFolder"; row: WorkspaceRow }
  | { kind: "sessionFolder"; row: WorkspaceRow; session: string }
  | { kind: "stageClone"; row: WorkspaceRow; place: string };

/** The member of {@link Workspace} `row` is. */
export const workspaceOf = (row: WorkspaceRow): Workspace => {
  if (row.host) {
    return { kind: "hostFolder", row };
  }
  if (row.sessionName !== null) {
    return { kind: "sessionFolder", row, session: row.sessionName };
  }
  if (row.stageFor) {
    return { kind: "stageClone", row, place: row.stageFor };
  }
  return row.kind === "folder"
    ? { kind: "folderOverlay", row }
    : { kind: "clone", row };
};

/** Whether `row` is a host-scope delegate's folder: no clone and no boundary. */
export const isHostFolder = (row: WorkspaceRow): boolean =>
  workspaceOf(row).kind === "hostFolder";

/** Whether `row` is the folder of its own a deleted session left behind: no work item and no boundary. */
export const isSessionFolder = (row: WorkspaceRow): boolean =>
  workspaceOf(row).kind === "sessionFolder";

/** Whether `row` is a delegate's view of a folder, landed by its change set. */
export const isFolderOverlay = (row: WorkspaceRow): boolean =>
  workspaceOf(row).kind === "folderOverlay";

/**
 * A workspace as its machine is told about it: a clone and its boundary. A
 * host-scope row (schema.ts `workspaces.host`) is the host's own folder,
 * which no machine call may treat as a clone (an archive deletes one), so
 * naming one throws.
 */
export const refOf = (workspace: WorkspaceRow): WorkspaceRef => {
  if (isSessionFolder(workspace)) {
    throw new Error(
      `workspace ${shortId(workspace.id)} is the folder ${workspace.path} a deleted session left behind: no clone and no boundary to act on`
    );
  }
  if (isHostFolder(workspace)) {
    throw new Error(
      `workspace ${shortId(workspace.id)} is a host-scope delegate's folder ${workspace.path}: no clone and no boundary to act on`
    );
  }
  return { id: workspace.id, path: workspace.path };
};

/** Runs of whitespace between the counts a git read prints. */
export const SPACES = /\s+/u;

/** The branch an item that lands `branch` or `pr` is pushed to: `cawco/tsk-12`. */
export const landingBranch = (item: Pick<WorkItemRow, "id" | "taskId">) =>
  `cawco/${landingKey(item)}`;

/** What an item's branch and its assets folder are named by: its task, else its own short id. */
const landingKey = (item: Pick<WorkItemRow, "id" | "taskId">): string =>
  item.taskId ?? shortId(item.id);

/**
 * Where an item's outputs land in its project's folder: `assets/tsk-12/`
 * for an attempt at a task, `assets/<item>/` for a work item of none.
 */
export const outputsFolder = (item: Pick<WorkItemRow, "id" | "taskId">) =>
  `assets/${landingKey(item)}`;

/** `$TMPDIR/outputs/` as a delegate is told of it (core `OUTPUTS_DIR`). */
export const SCRATCH_OUTPUTS = `$TMPDIR/${OUTPUTS_DIR}/`;

/** The files and links `find` looks for, those with a line break in their path apart: a listing is a line a file. */
export const FIND_LISTED = "\\( -type l -o -type f \\) ! -path '*\n*'";
const FIND_BROKEN = "\\( -type l -o -type f \\) -path '*\n*'";

/**
 * The shell that prints a line of `kind` for the folder `dir` (a shell word)
 * when a path in it holds a line break. Its name ends in a control
 * character, so the project's folder refuses it as it would the file.
 */
export const brokenNames = (kind: string, dir: string): string =>
  `[ -z "$(find ${dir} ${FIND_BROKEN} | head -n 1)" ] || printf '${kind} 0 %s/a name with a line break\\001\\n' ${dir}`;

/**
 * The shell that lists the workspace's `$TMPDIR/outputs/`, a line a file:
 * `file <bytes> <path under outputs/>`, or `link 0 <path>` for a link (which
 * could lead anywhere, so it is never read). Nothing when there is no such
 * folder.
 */
export const SCRATCH_OUTPUTS_LIST = `if [ -n "$TMPDIR" ] && [ -d "$TMPDIR/${OUTPUTS_DIR}" ]; then cd "$TMPDIR/${OUTPUTS_DIR}" && find . -mindepth 1 ${FIND_LISTED} | LC_ALL=C sort | while IFS= read -r f; do f="\${f#./}"; if [ -L "$f" ]; then echo "link 0 $f"; else echo "file $(wc -c < "$f" | tr -d ' ') $f"; fi; done; ${brokenNames("file", ".")}; fi`;

/** The line between the parts of one read of a workspace ({@link unlandedOf}). */
const READ_PART = "--cawco-part--";

/** Outputs that stay where they are until their machine's agent updates ({@link workWords.outputsWaitForUpdate}). */
export class OutputsWait extends Error {}

/** {@link SCRATCH_OUTPUTS_LIST}'s answer, read. */
export const scratchOutputsOf = (stdout: string): OutputListed[] =>
  stdout
    .split("\n")
    .filter(Boolean)
    .flatMap((line) => {
      const [kind, size, ...rest] = line.split(" ");
      const path = rest.join(" ");
      return (kind === "file" || kind === "link") && path
        ? [{ link: kind === "link", path, size: Number(size) }]
        : [];
    });

/** Why an archive on purpose is refused, in the words its caller reads (`workspace`'s handle, each waiting artifact by its link). */
type WaitingWords = (ws: string, links: readonly string[]) => string;

/**
 * One thing that holds a workspace whose items have all ended ({@link
 * createWorkspaces} `holdsOf`), and its words: a place's stage that runs
 * (a stage clone's only hold), an item's landing that still runs, a
 * session attached there, a message on its way to one, a continuation
 * under way, a stage running in it or an artifact it serves still owed, a
 * session of other work in it, a project's folder inside it.
 */
interface WorkspaceHold {
  kind:
    | "attached"
    | "continuation"
    | "guest"
    | "landing"
    | "place"
    | "send"
    | "served"
    | "stage";
  words: string;
}

/** What one {@link settle} came to. */
export type Settled =
  | { kind: "retired"; carry: string | null }
  | { kind: "held"; held: HeldWork }
  | { kind: "deferred"; hold: string }
  | { kind: "failed"; reason: string }
  | { kind: "none" };

/** What one look at a machine's settling came to: each workspace's outcome, and each session's own folder's. */
export interface SettledOn {
  folders: { outcome: FolderSettled; path: string }[];
  workspaces: { outcome: Settled; workspace: WorkspaceRow }[];
}

/**
 * What workspaces read of the hub that work items read nothing of: the hub
 * hands it to createWorkItems as one `forWorkspaces`, passed on whole.
 */
/**
 * Why a design whose workspace went never comes back: `origin` no longer
 * holds the commit it retired on (`commit`, the branch that held it); it was
 * discarded; it retired with no head the hub can place (`unrecorded`); or
 * what it was put away with is missing (`failed`, `why` in words).
 */
export type LostWhy =
  | { kind: "commit"; branch: string }
  | { kind: "discarded" }
  | { kind: "unrecorded" }
  | { kind: "failed"; why: string };

/**
 * Why a design whose workspace went can't come back as it is opened
 * (workspaces.ts `revive`): never ({@link LostWhy}), or not now, and asked
 * again it may: its machine is away (`offline`), or cutting it again was
 * refused (`refused`, `why` in its machine's words).
 */
export type GoneWhy =
  LostWhy | { kind: "offline" } | { kind: "refused"; why: string };

/**
 * What opening a design whose workspace went did (workspaces.ts `revive`):
 * the workspace it opens in is on its machine now (cut again, or there all
 * along), `moved` when that is a later workspace its work went on in; or
 * why it can't come back.
 */
export type Revived =
  | { kind: "here"; workspace: WorkspaceRow; moved?: true }
  | { kind: "gone"; why: GoneWhy };

export interface WorkspacesHub {
  /** Who made the commits a workspace holds, worked out where they were made before another is cut from it (commit-makers.ts). */
  readonly commitMakers: Pick<CommitMakers, "handedIn">;
  /** Whether session `from` hears session `instanceId`, or is above the one that does in its line (reach.ts `above`): whom the hub's notices about that session's workspace go to, and whose `delegate_list` names it. */
  readonly directs: (from: string, instanceId: string) => boolean;
  /** Whether that word about workspace `workspaceId` still reaches someone: a session that hears `delegate`'s reports takes input, or its notice stands in Needs you. */
  readonly housekeepingHeard: (
    delegate: ReportingSession,
    workspaceId: string
  ) => boolean;
  /**
   * The Claude account session `instanceId`'s next launch on `machineId`
   * runs on, as the hub's launch grant will name it (`ItemPlacement`'s
   * `launchesOn`); none for a session that is not Claude's, or whose launch
   * would be refused. What a workspace cut again for it names, so its
   * boundary starts reading that account's user layer.
   */
  readonly launchesOn: (
    machineId: string,
    instanceId: string
  ) => string | undefined;
  /**
   * Whether a create is making a preview from workspace `id` now, its
   * server started and its row not yet written (artifacts service
   * `makingFrom`): its retirement waits for it ({@link servedHold}).
   */
  readonly makingFrom?: (id: string) => boolean;
  /** Whether the person has the session open in front (notifications.ts `reading`): it holds the session's own folder ({@link createOwnFolderSettle} `holdOf`). */
  readonly reading: (instanceId: string) => boolean;
  /**
   * Whether a send pending for the session may start a turn in it (server.ts
   * `startsTurnIn`): it wakes the session in its workspace, which holds the
   * workspace ({@link holdsOf}). One kept for a stopped session no such send
   * has woken holds nothing.
   */
  readonly sendWakes: (instanceId: string) => boolean;
  /**
   * Why the stages of `key` on machine `machineId` hold the clone they run
   * in, in words (machine-stages.ts `hold`): `key` a workspace's id for its
   * preview servers and sheets, a place's for its stage clone. One starts,
   * wakes or serves as its machine last said (core `StageFrame`), or its
   * machine registered a moment ago and has not said them again. Nothing
   * once every one sleeps (agent stage.ts: half an hour unused), failed or
   * was never heard.
   */
  readonly stageRuns: (key: string, machineId: string) => string | undefined;
  /**
   * Whether the session that started an item's work, its `parentInstanceId`,
   * will never decide held work: a routine's or a design check's run, which
   * no session started, a session the hub holds no row of, or one over for
   * good (server.ts `overForGood`). Its unique work goes to a carry and the
   * workspace with it ({@link closeSettled}), nobody asked.
   */
  readonly starterGone: (parentInstanceId: string) => boolean;
  /** A workspace's close on `machineId` is answered: each start that waited for it goes ({@link createWorkspaces} `closingAt`). */
  readonly startsFreed: (machineId: string) => void;
  /**
   * Files that stood at an archived workspace's path and nobody can account
   * for, moved whole to `folder`: told as {@link
   * tellOfHousekeeping} tells, and in Needs you until the person has read it.
   */
  readonly tellOfFound: (
    delegate: ReportingSession,
    workspaceId: string,
    words: {
      folder: SetAside;
      headline: string;
      toPerson: string;
      toSession: string;
    }
  ) => void;
  /**
   * The hub's own word about a workspace's housekeeping that keeps failing
   * ({@link settleFailed}), `delegate` its latest item's session (server.ts):
   * a notice to each session that hears its reports and takes input now,
   * straight to it; when none does, to the person in Needs you, standing
   * while workspace `workspaceId` does. Never a trigger, so no session is
   * started for a fault only its machine can mend: told again at each hub
   * start through one, five stuck workspaces started nine sessions in a
   * week, five of them on one finished delegate (2026-12-07).
   */
  readonly tellOfHousekeeping: (
    delegate: ReportingSession,
    workspaceId: string,
    words: {
      headline: string;
      toPerson: NoticeWords;
      toSession: string;
    }
  ) => void;
  /** That word's notice in Needs you gone, its workspace settled: `instanceId` the session it was told on. `said`, what it may have said, goes alone from a notice that says more (fleet-watch.ts `untell`). */
  readonly untellOfHousekeeping: (
    instanceId: string,
    said?: readonly NoticeWords[]
  ) => void;
  /**
   * Of the artifacts a workspace serves, those waiting on the person (what
   * Needs you lists), with the decision pages waiting on him that show one
   * of them (artifacts service `waitingOnPerson`): its archive or discard on
   * purpose refuses while any is ({@link servedFrom}).
   */
  readonly waitingOnPerson?: (served: readonly ArtifactRow[]) => ArtifactRow[];
  /** A workspace was settled on its machine, archived or held: the dashboards draw it so. */
  readonly workspaceChanged?: (workspace: WorkspaceRow) => void;
}

export interface WorkspacesDeps extends WorkspacesHub {
  /** Runs a machine-scoped daemon function; throws the machine's own words. */
  readonly call: MachineCall;
  /**
   * Runs a command on a machine, in a directory — inside `workspace`'s
   * boundary when one is named; throws when the machine cannot. Its limit
   * stands while it waits for a shared machine slot; on a paused machine it
   * waits for the pause's end, and one a pause cancels runs again after it
   * (or answers `cancelled`, `how.movable`); `how.onWait` hears each wait.
   */
  readonly command: (
    machineId: string,
    cwd: string,
    cmd: string,
    timeoutMs?: number,
    workspace?: WorkspaceRef,
    how?: CommandOptions
  ) => Promise<CommandResult>;
  readonly db: DbShape;
  /**
   * Store stop intent and wait for the machine's positive end confirmation,
   * while its machine holds the stop. Returns at once for a session already
   * ended or with no process on its machine.
   */
  readonly end: (instanceId: string) => Promise<void>;
  /** Whether this hub process runs item `itemId`'s landing now (landing-run.ts `landingRuns`). */
  readonly landingRuns: (itemId: string) => boolean;
  readonly leadFor: (item: WorkItemRow) => InstanceRow | undefined;
  /** The hub's lifetime: every Effect here runs on it, and work let go is its fork. */
  readonly lifetime: HubLifetimeShape;
  readonly mayReopen: (item: WorkItemRow, origin: NeutralOrigin) => boolean;
  /** The problem of a start on a machine the owner paused (work-items.ts `notPaused`), or nothing. */
  readonly notPaused: (
    machineId: string
  ) =>
    | ReturnType<
        typeof problem<
          409,
          { code: "work-item-machine-paused"; detail: string }
        >
      >
    | undefined;
  /** Whether `machineId`'s agent is connected now. */
  readonly online: (machineId: string) => boolean;
  readonly report: (
    row: ReportingSession,
    body: string,
    failed: boolean,
    notice?: boolean,
    headline?: string,
    outputs?: string[]
  ) => void;
  /** An item's session as its words name it once it is deleted, from the item (work-items.ts `standIn`). */
  readonly standIn: (item: WorkItemRow) => ReportingSession;
  /** Story files between a project's folder and the trees they are worked on in (ui-mocks.ts). */
  readonly uiMocks: UiMocks;
}

export const createWorkspaces = ({
  call,
  command,
  db,
  commitMakers,
  directs,
  end,
  housekeepingHeard,
  landingRuns,
  launchesOn,
  leadFor,
  lifetime,
  makingFrom,
  mayReopen,
  notPaused,
  online,
  reading,
  report,
  sendWakes,
  stageRuns,
  standIn,
  starterGone,
  startsFreed,
  tellOfFound,
  tellOfHousekeeping,
  uiMocks,
  untellOfHousekeeping,
  waitingOnPerson,
  workspaceChanged,
}: WorkspacesDeps) => {
  /** The sessions' own folders, settled by the rule workspaces are (own-folder-settle.ts). */
  const ownFolders = createOwnFolderSettle({
    call,
    db,
    lifetime,
    placesUnder: (machineId, paths) => placesUnder(machineId, paths),
    reading,
    sessionHold: (sessions) => sessionHolds(sessions)[0]?.words,
    treeHold: (key, machineId) => treeHold(key, machineId),
  });
  /** Creates this hub is still waiting for; register recovery leaves those to their caller. */
  const opening = new Set<string>();
  /** Each create's discard on its machine in flight: a second ask while one runs joins it. */
  const discarding = makeJoin<string, FoundFolder | undefined, unknown>();
  /** The filed and unfiled cases use the same machine archive, acknowledged before forgetting it. Answers what it set aside. */
  const discardCreate = (
    id: string,
    machineId: string
  ): Effect.Effect<FoundFolder | undefined, unknown> => {
    const unmade: WorkspaceArchive = { id, unlanded: "unmade" };
    return discarding.run(
      id,
      Effect.tryPromise({
        try: () => call(machineId, CONTROL_WORKSPACE_ARCHIVE, [unmade]),
        catch: (error) => error,
      }).pipe(
        Effect.andThen(({ found }) =>
          Effect.sync(() => {
            if (found) {
              console.warn(
                `[workspaces] ${id} on ${machineName(db, machineId)}: never filed, and ${found.holds} stood where its clone was cut: moved whole to ${found.at}`
              );
            }
            db.finishWorkspaceCreate(id);
            return found;
          })
        )
      )
    );
  };
  /** Replays durable discards, including creates whose reply a previous hub never received. */
  const discardUnfiled = (machineId: string): void => {
    for (const { id } of db.workspaceCreatesOn(machineId)) {
      if (opening.has(id)) {
        continue;
      }
      lifetime.fork(
        `discard ${id}`,
        discardCreate(id, machineId).pipe(
          Effect.catch((error) =>
            Effect.sync(() => {
              console.warn(
                `[workspaces] discard ${id} on ${machineId} is still pending: ${error instanceof Error ? error.message : String(error)}`
              );
            })
          )
        )
      );
    }
  };
  /** The one workspace `needle` names; refused when it names none or several. */
  const namedWorkspace = (needle: string) => {
    const named = db.workspacesNamed(handleId(needle));
    if (named.length > 1) {
      return problem(404, {
        code: "workspace-ambiguous",
        detail: `"${needle}" names ${named.length} workspaces. Pass the full workspace id.`,
      });
    }
    const [found] = named;
    if (!found) {
      return problem(404, {
        code: "workspace-unknown",
        detail: `No workspace "${needle}".`,
      });
    }
    return found;
  };
  /** The paths a workspace's done items handed over as outputs, each in the project's folder already: `git status` passes over them. One an item declared and never handed over is work like any other, and holds the workspace. */
  const handedOver = (workspace: WorkspaceRow): string[] =>
    db.workspaceOutputs(workspace.id).handedOver;
  /** A held workspace's work as its row keeps it (schema.ts `workspaces.holding`). */
  const heldWork = (
    workspace: WorkspaceRow & { holding: WorkspaceHolding },
    copy = folderCopyOf(workspace)
  ): HeldWork => ({
    ...workspace.holding,
    heldAt: (workspace.heldAt ?? workspace.createdAt).toISOString(),
    holds: holdingWords(workspace.holding),
    size: sizeWords(workspace.holding.bytes),
    machine: machineName(db, workspace.machineId),
    machineId: workspace.machineId,
    path: workspace.holding.at ?? workspace.path,
    ...(copy ? { copy } : {}),
    ...(workspace.sessionName === null
      ? {}
      : {
          session: {
            name: workspace.sessionName,
            startedBy: workspace.createdByInstanceId,
          },
        }),
    workspaceId: workspace.id,
  });
  /**
   * {@link folderCopyOf}, with the machine named that has to be updated
   * before `workspace` can be made again with the files it changed: its agent
   * is from before {@link FolderRemake}, and refuses that carry
   * ({@link recutOn}). What everyone is told of a clearing before it is
   * chosen, and after. Asked by {@link CONTROL_FOLDER_WORK} of no folder at
   * all: a read that came to main seven minutes after that carry did
   * (d20c5e7958, f69ab4329a), so whoever knows it takes both, and it does
   * nothing. A machine that doesn't answer is said nothing of.
   */
  const folderCopyNow = async (
    workspace: WorkspaceRow
  ): Promise<FolderCopy | undefined> => {
    const copy = folderCopyOf(workspace);
    if (!copy) {
      return;
    }
    try {
      await call(workspace.machineId, CONTROL_FOLDER_WORK, [[], []]);
      return copy;
    } catch (error) {
      return knowsNotControl(error, CONTROL_FOLDER_WORK)
        ? { ...copy, updateFirst: machineName(db, workspace.machineId) }
        : copy;
    }
  };
  /** Whether a workspace's row is held with what it holds on record. */
  const isHeld = (
    workspace: WorkspaceRow
  ): workspace is WorkspaceRow & { holding: WorkspaceHolding } =>
    workspace.state === "held" && workspace.holding !== null;
  /**
   * The commits of workspace `id` whose work is on its base branch through a
   * workspace cut `from` it that landed them (landing-run.ts `vouchLanded`): what its
   * archive does not count as its own (core `WorkspaceArchive.landed`).
   */
  const landedFrom = (id: string): string[] =>
    db
      .workspacesCutFrom(id)
      .flatMap((cut) =>
        cut.cutFromLanded && cut.cutFromCommit !== null
          ? [cut.cutFromCommit]
          : []
      );
  /** The session of `item` as a word about its workspace names it: from the item, where the session is deleted ({@link WorkspacesDeps.standIn}). */
  const workerOf = (item: WorkItemRow): ReportingSession =>
    db.getInstancesByIds([item.instanceId])[0] ?? standIn(item);
  /** A notice about `workspace` to the session its latest item reports to, as `words` writes it of that item. */
  const workspaceNotice = (
    workspace: WorkspaceRow,
    words: (latest: WorkItemRow) => { headline: string; text: string }
  ): void => {
    const [latest] = db.workItemsIn(workspace.id);
    if (!latest) {
      return;
    }
    const { text, headline } = words(latest);
    report(workerOf(latest), text, false, true, headline);
  };
  /**
   * Tells the session that started a workspace's work, its latest item's
   * parent, that the workspace was just held, through its report path as a
   * notice: what it holds, and the two ways on; a clone CawCo did not read
   * (`refused`), why, and how it goes. Only that session decides
   * held work; nobody else is asked (2026-10-18: 38 held workspaces sat in
   * the owner's list, every one his to sort).
   */
  const heldNotice = (workspace: WorkspaceRow, work: HeldWork): void => {
    workspaceNotice(workspace, (latest) => {
      if (work.refused) {
        return {
          text: workWords.refusedNotice(
            shortId(workspace.id),
            latest.title,
            work.machine,
            work.refused,
            work.size,
            workspace.path
          ),
          headline: workWords.refusedHeadline(shortId(workspace.id)),
        };
      }
      const named = work.excluded?.length
        ? ` Kept out of git by an ignore rule: ${work.excluded.join(", ")}.`
        : "";
      // A view or copy of a folder has no commits a fresh delegate could start on.
      const fresh = work.copy
        ? ""
        : `, or with from: "${shortId(workspace.id)}" for a fresh delegate on its commits`;
      return {
        text: `Workspace ${shortId(workspace.id)} of “${latest.title}” on ${work.machine} holds ${work.holds} (${heldPlace(work)}) that is nowhere else, so it was kept, not retired.${named} It is yours to decide: continue it (delegate with workspace: "${shortId(workspace.id)}"${fresh}), or clear it (discard_workspace with workspace: "${shortId(workspace.id)}"), which ${work.notBack ? `saves its files to a carry, and it would not come back whole, because ${work.notBack}` : `saves that work to a carry in ~/.cawco/carries on ${work.machine} and ${workWords.removes(work.copy)}`}.`,
        headline: `Workspace ${shortId(workspace.id)} holds ${work.holds}: continue it or clear it.`,
      };
    });
  };
  /**
   * Where an archived workspace is made again, as its row keeps it: where its
   * machine said its HEAD was, with the carry of what it held, whoever
   * cleared it and whatever its machine was asked ({@link recut}; for a
   * deleted session's folder, launches.ts `leftFolderOf`). A hub that ended
   * before it heard hears the carry of a clearing as it asks for something
   * else. A folder workspace has no commit to be cut at. One whose machine
   * named no commit with its carry is made again nowhere: git could not read
   * it. A stage clone is cut afresh from its checkout by its place's next
   * sheet. Of a deleted session's folder the machine's own word stands: its
   * `carry` may hold commits only its reflog named, which it is not laid from.
   */
  const cutAgainAt = (
    workspace: WorkspaceRow,
    head: WorkspaceCut | undefined,
    carry: string | null
  ): WorkspaceCut | FolderRemake | null => {
    const { kind } = workspaceOf(workspace);
    if (kind === "stageClone") {
      return null;
    }
    if (kind === "sessionFolder") {
      return head ?? null;
    }
    if (kind === "folderOverlay") {
      return carry ? { carry } : null;
    }
    return head ? { ...head, ...(carry ? { carry } : {}) } : null;
  };
  /**
   * Whether a settled workspace's work goes to a carry rather than holding
   * it: every item of it lands none (what it hands in are its outputs,
   * copied out as it finished; its commits feed nothing), and its latest
   * ended on its own, done or failed. One its parent, the person or the hub
   * stopped is the stopper's to decide, and is held. On 2026-10-23 drawings,
   * decision pages and research reads sat held with 1 to 4 commits each,
   * their deliverables long since handed in.
   */
  const carriesOff = (items: readonly WorkItemRow[]): boolean => {
    const [latest] = items;
    return (
      latest !== undefined &&
      latest.state !== "cancelled" &&
      latest.stoppedBy === null &&
      items.every((item) => item.lands === "none")
    );
  };
  /**
   * Whether the session that started a workspace's work, its latest item's
   * parent, will never decide what its clone holds (`starterGone`): a
   * routine's run, or a parent that ended. Its unique work is saved to a
   * carry and the workspace removed, nobody asked (the owner's rule that
   * unlanded work is never deleted, kept by the carry, commit dbe1d52294;
   * tsk-327, 2026-11-15). A place's stage clone has no item and so nobody
   * who was ever told: three stood held for weeks on 2026-12-25.
   */
  const startedByNoOne = (
    workspace: WorkspaceRow,
    items: readonly WorkItemRow[]
  ): boolean => {
    if (workspaceOf(workspace).kind === "stageClone") {
      return true;
    }
    const [latest] = items;
    return !!latest?.parentInstanceId && starterGone(latest.parentInstanceId);
  };
  /**
   * Tells the session that started a workspace's work, its latest item's
   * parent, as a notice, that the workspace retired with its commits in a
   * carry ({@link carriesOff}): where that carry is, and whether a handoff
   * or follow-up makes it again with them ({@link recuttable}).
   */
  const carryNotice = (
    workspace: WorkspaceRow,
    {
      also,
      carry,
      copy,
      ignored,
    }: Pick<ArchivedWorkspace, "also" | "copy" | "ignored"> & { carry: string }
  ): void => {
    const machine = machineName(db, workspace.machineId);
    workspaceNotice(workspace, (latest) =>
      copy
        ? {
            text: carryWords.folderNotice(
              shortId(workspace.id),
              latest.title,
              carry,
              machine,
              copy,
              also
            ),
            headline: carryWords.folderHeadline(
              shortId(workspace.id),
              carry,
              machine
            ),
          }
        : {
            text: [
              workWords.carriedNotice(
                shortId(workspace.id),
                latest.title,
                carry,
                machine,
                workspace.path,
                recuttable(workspace)
              ),
              ...(ignored ? [carryWords.ignoredSaved(ignored)] : []),
            ].join(" "),
            headline: workWords.carriedHeadline(
              shortId(workspace.id),
              carry,
              machine
            ),
          }
    );
  };
  /**
   * What a workspace's `$TMPDIR/outputs/` holds, kept before the workspace
   * closes, `$TMPDIR` with it ({@link closeWorkspace}): an item that ended
   * without finishing (cancelled, failed, reopened and left) collected
   * nothing at finish_item, and on 2026-10-25 a delegate's report there went
   * with its workspace.
   *
   * Every file has a place, so no file keeps another from its own: the
   * project's folder takes what it can, under the latest item's assets
   * folder, and what it can't take goes to a carry on the machine
   * ({@link CONTROL_OUTPUTS_CARRY}), as every file does of work of no project,
   * which has no such folder. The session that started the work is
   * told of each one no report named, and so is whoever cleared it, by the
   * answer ({@link ArchivedWorkspace} `outputs`).
   *
   * Listed first, then read one file a call ({@link CONTROL_OUTPUT_READ}),
   * passing over those the folder already holds. A clone's boundary is
   * killed before its listing ({@link CONTROL_WORKSPACE_OUTPUTS}), as for the
   * archive after it: a workspace whose boundary cannot start closes all the
   * same. A host-scope one's are read as they stand before its scratch dir
   * goes ({@link closeHost}). When the machine or the folder's git fails,
   * the workspace stays with why, and the next settle tries again. A deleted
   * session's own folder has no scratch dir.
   */
  const keepScratchOutputs = async (workspace: WorkspaceRow) => {
    if (isSessionFolder(workspace)) {
      return;
    }
    const items = db.workItemsIn(workspace.id);
    const item = items.find((one) => one.projectId);
    const folder = item ? outputsFolder(item) : null;
    try {
      const { listed, remade = [] } = isHostFolder(workspace)
        ? await hostOutputs(workspace)
        : await cloneOutputs(workspace);
      const files = listed.filter((one) => !one.link);
      const placed = item?.projectId
        ? await outputsPlaced(
            workspace,
            { ...item, projectId: item.projectId },
            files
          )
        : {
            ...(await outputsCarried(
              workspace,
              files.map(({ path }) => ({ path }))
            )),
            kept: [],
          };
      if (isProblem(placed)) {
        return problem(placed.status, {
          code: "workspace-outputs-not-kept",
          detail: workWords.outputsNotKept(folder, placed.response.detail),
        });
      }
      const saved: OutputsSaved = {
        ...placed,
        folder,
        links: listed
          .filter((one) => one.link)
          .map((one) => one.path.toWellFormed()),
        machine: machineName(db, workspace.machineId),
        remade: remade.map((path) => path.toWellFormed()),
      };
      const { carried, kept, links } = saved;
      if ([carried, kept, links, remade].every((some) => some.length === 0)) {
        return;
      }
      outputsNotice(workspace, items, saved);
      return saved;
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw thrownAgain(error, workWords.outputsNotKept(folder, reason));
    }
  };
  /** `files` of a closing workspace's `$TMPDIR/outputs/`, which no project's folder takes, in a carry on its machine ({@link CONTROL_OUTPUTS_CARRY}). */
  const outputsCarried = async (
    workspace: WorkspaceRow,
    files: readonly { path: string; why?: string }[]
  ): Promise<Pick<OutputsSaved, "carried" | "carries">> => {
    if (files.length === 0) {
      return { carried: [], carries: [] };
    }
    const { carries } = await call(workspace.machineId, CONTROL_OUTPUTS_CARRY, [
      { id: workspace.id, paths: files.map((one) => one.path) },
    ]).catch((error: unknown) => {
      throw waitsForUpdate(error, CONTROL_OUTPUTS_CARRY, workspace);
    });
    // None holds any: each was gone since it was listed.
    const held = carries.length > 0 ? files : [];
    return {
      carried: held.map((one) => ({ ...one, path: one.path.toWellFormed() })),
      carries,
    };
  };
  /**
   * Each of `listed`, files of a closing workspace's `$TMPDIR/outputs/`, put
   * in its place ({@link keepScratchOutputs}): `kept`, new in the project's
   * folder, and `carried`, those it does not take, in the `carries`.
   */
  const outputsPlaced = async (
    workspace: WorkspaceRow,
    item: WorkItemRow & { projectId: string },
    listed: readonly OutputListed[]
  ) => {
    const folder = outputsFolder(item);
    /** A path in the project's folder as it is under `outputs/`. */
    const under = (path: string): string => path.slice(folder.length + 1);
    const lacks = await folderLacks(
      item.projectId,
      listed.map((one) => ({ ...one, path: `${folder}/${one.path}` }))
    );
    if (isProblem(lacks)) {
      return lacks;
    }
    const unfit = await folderRefuses(item.projectId, lacks);
    if (isProblem(unfit)) {
      return unfit;
    }
    const passed = new Set(unfit.map((one) => one.path));
    const files: { path: string; content: Uint8Array }[] = [];
    for (const { path } of lacks.filter((one) => !passed.has(one.path))) {
      const content = await outputRead(workspace, under(path));
      if (content) {
        files.push({ path, content });
      }
    }
    const taken = await takeFolderFiles(item.projectId, files, {
      author: { name: item.title },
      message: `assets: ${SCRATCH_OUTPUTS} of work item ${shortId(item.id)}, kept from its workspace`,
    });
    if (isProblem(taken)) {
      return taken;
    }
    const refused = [...unfit, ...taken.refused].map(({ path, why }) => ({
      path: under(path),
      why,
    }));
    return {
      ...(await outputsCarried(workspace, refused)),
      kept: taken.commits?.changed ? taken.commits.paths.map(under) : [],
    };
  };
  /**
   * Tells the session that started a workspace's work where the outputs no
   * report named are ({@link keepScratchOutputs}); nothing when there are
   * none, or when that session never reads ({@link startedByNoOne}). Told
   * once, by the workspace's row (schema.ts `outputsTold`), and again only
   * once what is there changed: a held one is looked at for as long as it
   * stands, each look finding the same files in the same carry. Told from
   * the hub's memory, each start told it anew (2026-12-27, d5a7909c, twice).
   */
  const outputsNotice = (
    workspace: WorkspaceRow,
    items: readonly WorkItemRow[],
    found: OutputsSaved
  ): void => {
    const { carried, carries, folder, kept, links, remade } = found;
    const [latest] = items;
    const starter = startedByNoOne(workspace, items)
      ? null
      : (latest?.parentInstanceId ?? null);
    const told = sha256Of(
      Buffer.from(JSON.stringify([starter, carried, carries, links, remade]))
    );
    // Those its project's folder took are new each time: it holds them after.
    if (kept.length === 0 && workspace.outputsTold === told) {
      return;
    }
    db.updateWorkspace(workspace.id, { outputsTold: told });
    console.log(
      `[workspaces] ${workspace.id}: of ${SCRATCH_OUTPUTS}: ${folder === null ? "" : `${kept.length} copied into ${folder}/, `}${carried.length} in ${carries.join(", ") || "no carry"}, ${links.length} link(s) and ${remade.length} folder(s) a tool makes again left`
    );
    if (starter === null) {
      return;
    }
    workspaceNotice(workspace, ({ title }) => ({
      text: workWords.outputsKeptNotice({
        ...found,
        title,
        workspace: shortId(workspace.id),
      }),
      headline: workWords.outputsKeptHeadline(
        title,
        kept.length + carried.length
      ),
    }));
  };
  /**
   * A control on a host-scope workspace's scratch dir (agent
   * host-scratch.ts), answered `none` by an agent from before it
   * ({@link knowsNotControl}): that agent gave the session no scratch dir,
   * so it holds nothing to read or remove.
   */
  const onHostScratch = async <K extends ControlName>(
    workspace: WorkspaceRow,
    method: K,
    args: ControlArgs<K>,
    none: ControlReply<K>
  ): Promise<ControlReply<K>> => {
    try {
      return await call(workspace.machineId, method, args);
    } catch (error) {
      if (knowsNotControl(error, method)) {
        return none;
      }
      throw error;
    }
  };
  /** What a host-scope workspace's `$TMPDIR/outputs/` holds, as it stands ({@link CONTROL_HOST_OUTPUTS}). */
  const hostOutputs = (workspace: WorkspaceRow): Promise<OutputsListed> =>
    onHostScratch(workspace, CONTROL_HOST_OUTPUTS, [{ id: workspace.id }], {
      listed: [],
    });
  /**
   * What a clone's `$TMPDIR/outputs/` holds, its boundary killed first
   * ({@link CONTROL_WORKSPACE_OUTPUTS}). An older agent answers with the files
   * whole; they are read as a listing, so a workspace that left none, or
   * whose every file the project's folder holds already, closes on that
   * machine too.
   */
  const cloneOutputs = async (
    workspace: WorkspaceRow
  ): Promise<OutputsListed> => {
    const answer = await call(workspace.machineId, CONTROL_WORKSPACE_OUTPUTS, [
      refOf(workspace),
    ]).catch((error: unknown) => {
      throw waitsForUpdate(error, CONTROL_WORKSPACE_OUTPUTS, workspace);
    });
    if ("listed" in answer) {
      return answer;
    }
    return {
      listed: answer.files.map(({ content, path }) => {
        const bytes = Buffer.from(content, "base64");
        return {
          link: false,
          path,
          sha256: sha256Of(bytes),
          size: bytes.length,
        };
      }),
    };
  };
  /** `error` as {@link OutputsWait} where the machine's agent is from before `control`, which hands over its outputs; else itself. */
  const waitsForUpdate = (
    error: unknown,
    control: string,
    workspace: WorkspaceRow
  ): unknown =>
    knowsNotControl(error, control)
      ? new OutputsWait(
          workWords.outputsWaitForUpdate(machineName(db, workspace.machineId))
        )
      : error;
  /**
   * The bytes of the listed file `path` of a workspace's
   * `$TMPDIR/outputs/`; nothing when it is gone since. An agent from before
   * {@link CONTROL_OUTPUT_READ} still has the file, so this throws
   * {@link OutputsWait}, and whoever asked waits for its update.
   */
  const outputRead = async (
    workspace: WorkspaceRow,
    path: string
  ): Promise<Uint8Array | undefined> => {
    try {
      const { content } = await call(workspace.machineId, CONTROL_OUTPUT_READ, [
        { id: workspace.id, path },
      ]);
      return content === null ? undefined : Buffer.from(content, "base64");
    } catch (error) {
      throw waitsForUpdate(error, CONTROL_OUTPUT_READ, workspace);
    }
  };
  /**
   * Workspace `workspace` as its story files are read (ui-mocks.ts), for the
   * project its work is for, its latest item's; undefined for one with no
   * clone of its own that work lands from, or whose project keeps none and
   * gave it none.
   */
  const mocksTree = (
    workspace: WorkspaceRow,
    projectId: string | null = db.workItemsIn(workspace.id)[0]?.projectId ??
      null
  ): MocksTree | undefined =>
    workspaceOf(workspace).kind === "clone" &&
    (uiMocks.kept(projectId) || workspace.mocksCommit !== null)
      ? {
          machineId: workspace.machineId,
          path: workspace.path,
          place: refOf(workspace),
          projectId,
        }
      : undefined;
  /** The story files workspace `workspace` changed. */
  const mocksChanged = async (
    workspace: WorkspaceRow,
    projectId?: string | null
  ): Promise<MockChange[]> => {
    const tree = mocksTree(workspace, projectId);
    return tree ? await uiMocks.changed(tree) : [];
  };
  /**
   * Workspace `workspace` given its project's story files: the newest, or
   * those of `commit`; one that changed some, once its code moved (ui-mocks.ts
   * `offer`). One that could not be goes on without. Answers the words its
   * session is to hear; it is asked again as its session starts and as a
   * design is opened in it (checkout-mocks.ts).
   */
  const giveMocks = async (
    workspace: WorkspaceRow,
    projectId?: string | null,
    commit?: string | null
  ): Promise<string | undefined> => {
    const tree = mocksTree(workspace, projectId);
    return tree && (await uiMocks.offer(tree, commit || undefined));
  };
  /** Workspace `to` given the story files `source`, open in its turn, holds as they stand there; the newest when that has none. */
  const copyMocks = async (
    to: WorkspaceRow,
    source: WorkspaceRow,
    projectId: string | null
  ): Promise<void> => {
    const tree = mocksTree(to, projectId);
    const from = mocksTree(source, projectId);
    if (tree && !(from && (await uiMocks.copy(tree, from)))) {
      await uiMocks.give(tree);
    }
  };
  /** Whether the pull request of `item`'s branch was heard merged since the hub last pushed it. */
  const merged = (item: WorkItemRow): boolean =>
    item.projectId !== null &&
    (item.lands === "pr" || item.lands === "branch") &&
    item.landedAt !== null &&
    db.intake.merged(item.projectId, {
      branch: landingBranch(item),
      since: item.landedAt,
      url: item.prUrl,
    });
  /**
   * The story files of a workspace whose latest item's work is over: taken
   * once its pull request is merged, else only where its project's folder
   * has every one already, a take a stopped hub cut short. Where one
   * overlaps another's the workspace holds both, and whoever its session reports to is
   * told. Whether its clone holds them no more. A failure is said in the
   * log: what the clone holds keeps it.
   */
  const takeMocks = async (workspace: WorkspaceRow): Promise<boolean> => {
    const [item] = db.workItemsIn(workspace.id);
    const tree = mocksTree(workspace);
    if (!(item && tree)) {
      return false;
    }
    try {
      const taken = await uiMocks.take(tree, item, !merged(item));
      const [row] = db.getInstancesByIds([item.instanceId]);
      if (taken && "both" in taken && taken.fresh && row) {
        report(
          row,
          uiMocksWords.overlapMerged(
            item.prUrl ?? landingBranch(item),
            taken.both
          ),
          false,
          true
        );
      }
      return taken !== undefined && "changed" in taken;
    } catch (error) {
      console.warn(
        `[workspaces] ${workspace.id}: ${error instanceof Error ? error.message : String(error)}`
      );
      return false;
    }
  };
  /** The pull request at `url`, from `branch`, merged in project `projectId`: the story files that waited in its work's workspace are taken, and the workspace is settled again. */
  const pullMerged = (
    projectId: string,
    { branch, url }: { branch: string | null; url: string }
  ): void => {
    if (!uiMocks.kept(projectId)) {
      return;
    }
    const waiting = db
      .projectWorkItems(projectId)
      .filter((item) => item.prUrl === url || landingBranch(item) === branch)
      .map((item) => item.workspaceId);
    for (const id of new Set(waiting)) {
      lifetime.fork(
        `story files of ${url}`,
        Effect.promise(() =>
          inWorkspaceTurn(id, async () => {
            const [now] = db.workspacesNamed(id);
            return (
              now !== undefined &&
              now.state !== "archived" &&
              (await takeMocks(now))
            );
          })
        ).pipe(
          Effect.tap((taken) =>
            Effect.sync(() => {
              if (taken) {
                resettleSoon(id);
              }
            })
          )
        )
      );
    }
  };
  /**
   * Why clone `workspace`, which holds `held`, could not be made again from a
   * carry; nothing when it could. One whose `.git` git can't read names no
   * commit; a view of a repository, made before d5e176a0ea, is not made any
   * more ({@link requireRemade}).
   */
  const notBackOf = (
    workspace: WorkspaceRow,
    held: WorkspaceHolding
  ): string | undefined => {
    if (!ownCopy(workspace)) {
      return carryWords.notBack.viewOfRepository;
    }
    return held.strays ? carryWords.notBack.noGit : undefined;
  };
  /**
   * `workspace` read as it is now, before a clearing of it that goes only if
   * it can be made again: what its row says it held may be weeks old. Answers
   * what became of it: gone, holding nothing, or kept, `held` saying why; or,
   * when its work is to be saved and cleared, what that is, on its row by
   * then: a machine that ends before it answers the clearing leaves the hub
   * knowing what to look for ({@link knownHeld}). That is `more`, when it is
   * known to have held more than may be left of it. One whose landing was cut
   * off is kept too, unless its clearing was `asked` for.
   */
  const staysOrWent = async (
    workspace: WorkspaceRow,
    request: WorkspaceArchive,
    { asked, more }: Pick<CloseHow, "asked"> & { more: KnownHeld | undefined }
  ): Promise<WorkspaceArchived | KnownHeld> => {
    const read = await call(workspace.machineId, CONTROL_WORKSPACE_ARCHIVE, [
      request,
    ]);
    if (!read.held || read.held.refused || (read.held.landingCut && !asked)) {
      return read;
    }
    const notBack =
      read.held.notBack ??
      (workspaceOf(workspace).kind === "clone"
        ? notBackOf(workspace, read.held)
        : undefined);
    if (notBack) {
      return { ...read, held: { ...read.held, notBack } };
    }
    const known: KnownHeld = more ?? {
      at: new Date().toISOString(),
      holding: countsOf(read.held),
    };
    db.updateWorkspace(workspace.id, { putAway: known });
    return known;
  };
  /** What `workspace`'s machine is asked to close it by, whatever becomes of what it holds. */
  const archiveOf = (
    workspace: WorkspaceRow,
    skip: string[]
  ): Omit<WorkspaceArchive, "knowing" | "unlanded"> => {
    const landed = landedFrom(workspace.id);
    const { left: declared } = db.workspaceOutputs(workspace.id);
    return {
      ...refOf(workspace),
      base: workspace.base,
      skip,
      ...(landed.length > 0 ? { landed } : {}),
      ...(declared.length > 0 ? { declared } : {}),
      ...(mocksTree(workspace) ? { mocks: true } : {}),
    };
  };
  /**
   * {@link closeWorkspace}'s ask of its machine: a clone's or a folder's
   * archive, or its clearing (`carry`); or a deleted session's folder's
   * (own-folder-settle.ts `close`). A clone asked to be cleared only if it
   * can be made again (`ifBack`) is read first, and one that can't
   * ({@link notBackOf}), or whose landing was cut off when nobody `asked`, is
   * kept, `held` saying why.
   */
  const closedOn = async (
    workspace: WorkspaceRow,
    unlanded: WorkspaceUnlanded | "carry",
    { asked, ifBack, more, skip }: CloseHow & { more: KnownHeld | undefined }
  ): Promise<{ answer: WorkspaceArchived; known?: KnownHeld }> => {
    const clears = unlanded === "carry";
    if (isSessionFolder(workspace)) {
      return { answer: await ownFolders.close(workspace, { clears, ifBack }) };
    }
    const request: WorkspaceArchive = {
      ...archiveOf(workspace, skip),
      unlanded: clears ? "keep" : unlanded,
      ...(clears && !ifBack ? { knowing: true } : {}),
    };
    const first =
      clears && ifBack
        ? await staysOrWent(workspace, request, { asked, more })
        : undefined;
    if (first && !("holding" in first)) {
      return { answer: first };
    }
    const answer = await call(
      workspace.machineId,
      clears ? CONTROL_WORKSPACE_DISCARD : CONTROL_WORKSPACE_ARCHIVE,
      [request]
    );
    return first ? { answer, known: first } : { answer };
  };
  /** What `workspace` held as it was last put away, when no session has had a turn in it since; none when that was lost. */
  const untouchedSince = (
    workspace: WorkspaceRow
  ): (KnownHeld & PutAway) | undefined => {
    const { putAway } = workspace;
    const holding = putAway?.holding;
    return holding && !putAway.lost && !workedSince(workspace, putAway.at)
      ? { ...putAway, holding }
      : undefined;
  };
  /** Whether a session of `workspace`'s items has had a turn since `at`, ISO. */
  const workedSince = (workspace: WorkspaceRow, at: string): boolean => {
    const since = Date.parse(at);
    return db
      .getInstancesByIds(
        db.workItemsIn(workspace.id).map((item) => item.instanceId)
      )
      .some(({ turnEndedAt }) => (turnEndedAt?.getTime() ?? 0) > since);
  };
  /**
   * What the hub knows `workspace` to hold before its machine is asked to
   * put it away: what its row is held for, or what it held as it was last put
   * away, or was about to be, when no session has had a turn in it since (a
   * clearing whose answer never came; one made again for a design alone).
   */
  const knownHeld = (workspace: WorkspaceRow): KnownHeld | undefined => {
    const last = untouchedSince(workspace);
    // What is left of it is less than it was known to hold.
    if (last?.short !== undefined || !isHeld(workspace)) {
      return last;
    }
    const holding = countsOf(workspace.holding);
    const same = last && holdingWords(last.holding) === holdingWords(holding);
    return {
      at: (workspace.heldAt ?? workspace.createdAt).toISOString(),
      holding,
      ...(same && last.carry ? { carry: last.carry } : {}),
    };
  };
  /** What `workspace`'s machine has of it now ({@link PutAwayLook}). */
  const lookAt = async (workspace: WorkspaceRow): Promise<PutAwayLook> =>
    readLook(
      await command(
        workspace.machineId,
        "/",
        lookCommand(workspace, {
          folder: isFolderOverlay(workspace),
          session: isSessionFolder(workspace),
        }),
        PUT_AWAY_LOOK_MS
      )
    );
  /**
   * What became of the work `known` of `workspace`, whose machine answered
   * its close with nothing saved and no commit to come back to: undefined
   * when that is as it should be, `carry` where a copy of it all is, else
   * it is `lost`, `lost` naming the carries that may have some. `before`, what the machine had of it before it was asked:
   *
   * - its copy stood, and no close of it had begun: the machine read it, and
   *   what it held landed or was undone;
   * - its copy was gone, and it held only commits a workspace cut from it
   *   landed ({@link landedFrom}).
   *
   * Any other lost it past the machine's answer: a close cut short after it
   * emptied the copy, or a copy deleted by something else.
   */
  const workLeft = async (
    workspace: WorkspaceRow,
    known: KnownHeld,
    before: PutAwayLook | undefined
  ): Promise<
    | { carry: string; head: WorkspaceCut | undefined }
    | { lost: string[] }
    | undefined
  > => {
    if (before?.stands && !before.closedBefore) {
      return;
    }
    if (
      landedFrom(workspace.id).length > 0 &&
      holdsNothing({ ...known.holding, ahead: 0 })
    ) {
      return;
    }
    const since = carriesSince(
      workspace,
      before ?? (await lookAt(workspace)),
      known
    );
    const copy = since.find(({ holds }) => !holdsLess(holds, known, false));
    if (copy) {
      const { branch, commit, folder } = copy;
      return {
        carry: folder,
        head: commit
          ? {
              // A clone's is origin's branch, a deleted session's folder's its own.
              branch: isSessionFolder(workspace) ? branch : workspace.base,
              commit,
            }
          : undefined,
      };
    }
    return known.carry
      ? { carry: known.carry, head: headOf(workspace) ?? undefined }
      : { lost: since.map(({ folder }) => folder) };
  };
  /**
   * {@link workLeft} of a workspace nobody read since its session worked: when
   * its copy was gone before its machine was asked (`before`), what it held is
   * `lost`, and not known, never nothing. As it should be when no close of it
   * had begun to take it, yet its work is somewhere: landed or pushed as its
   * last item ended, or landed by a workspace cut from it.
   */
  const unreadLeft = (
    workspace: WorkspaceRow,
    before: PutAwayLook | undefined
  ): { lost: string[] } | undefined => {
    const { kind } = workspaceOf(workspace);
    const [latest] = db.workItemsIn(workspace.id);
    if (
      !before ||
      before.stands ||
      !(kind === "clone" || kind === "folderOverlay") ||
      (latest?.state === "done" && latest.lands !== "none") ||
      landedFrom(workspace.id).length > 0
    ) {
      return;
    }
    const at = workspace.putAway?.at ?? workspace.createdAt.toISOString();
    const since = carriesSince(workspace, before, { at });
    // A close that began read it first: with nothing saved, it held nothing.
    return before.closedBefore && since.length === 0
      ? undefined
      : { lost: since.map(({ folder }) => folder) };
  };
  /**
   * What is missing of `known` in what `answer` says of `workspace`, a close
   * of which had begun before (`before`): the copy a carry was made of, or
   * that is kept, may be what that close had left. Nothing when it is all
   * there.
   */
  const shortOf = async (
    workspace: WorkspaceRow,
    known: KnownHeld,
    before: PutAwayLook,
    { carry, held }: WorkspaceArchived
  ): Promise<Pick<PutAway, "others" | "short"> | undefined> => {
    if (!(carry || held)) {
      return;
    }
    const { carries } = carry ? await lookAt(workspace) : before;
    const short = held
      ? holdingWords(held)
      : carries.find(({ folder }) => folder === carry)?.holds;
    if (
      short === undefined ||
      !holdsLess(short, known, landedFrom(workspace.id).length > 0)
    ) {
      return;
    }
    const others = carriesSince(
      workspace,
      { ...before, carries },
      known
    ).flatMap(({ folder }) => (folder === carry ? [] : [folder]));
    return { others, short };
  };
  /** Whether `workspace`'s copy is on its machine to go on in; thrown while the folder it is in is not there itself, which says nothing of it. */
  const standsThere = async (workspace: WorkspaceRow): Promise<boolean> => {
    if ((await lookAt(workspace)).stands) {
      return true;
    }
    const { machineId, path } = workspace;
    if (isFolderOverlay(workspace)) {
      const [there] = await call(machineId, CONTROL_FOLDERS_STAND, [[path]]);
      if (!there) {
        throw new Error(workWords.folderMissing(path));
      }
    } else if (ownCopy(workspace)) {
      // Refused while what holds the copies is away (agent workspace.ts `worktreeFolders`).
      await call(machineId, CONTROL_WORKSPACE_CLONES, []);
    }
    return false;
  };
  /** When each workspace was last seen to stand ({@link asItStands}). */
  const seenStanding = new Map<string, number>();
  /**
   * Whether what the hub believes of `workspace` is to be checked against
   * what stands on its machine before work goes on there: its last close had
   * no answer, or nothing runs in it, so nothing there would have said that
   * its copy is gone. Not while its machine is away: what goes on waits for
   * that machine, and is checked then.
   */
  const unseen = (workspace: WorkspaceRow): boolean => {
    const { id, machineId, state } = workspace;
    const { kind } = workspaceOf(workspace);
    if (
      state === "archived" ||
      !(kind === "clone" || kind === "folderOverlay") ||
      !online(machineId)
    ) {
      return false;
    }
    const items = db.workItemsIn(id);
    if (items.some((item) => LIVE.has(item.state))) {
      return false;
    }
    if (workspace.closingAt !== null) {
      return true;
    }
    return (
      Date.now() - (seenStanding.get(id) ?? 0) > SEEN_STANDING_MS &&
      !db
        .getInstancesByIds(items.map((item) => item.instanceId))
        .some((row) => ATTACHED.has(row.status))
    );
  };
  /**
   * Workspace `id` as it stands, in its turn, before work goes on there. One
   * that is {@link unseen} is looked at first. When its copy is not there, or
   * its machine was asked to put it away and never answered, so that it may
   * be half gone, the machine is asked what became of it, and what it says is
   * filed: the workspace is made again from that where it can be, and what is
   * missing is told. Refused when what stands there is no workspace any more
   * and still holds something. A machine that answers by refusing leaves it
   * as its row has it; one that does not answer is thrown, and nothing goes
   * on. Looked at rather than started and refused: nothing runs in it, so its
   * boundary is started next, which takes many times as long.
   */
  const asItStands = async (
    id: string
  ): Promise<WorkspaceRow | CopyBroken | undefined> => {
    const [now] = db.workspacesNamed(id);
    if (!(now && unseen(now))) {
      return now;
    }
    const { stands } = await lookAt(now);
    if (stands && now.closingAt === null) {
      seenStanding.set(id, Date.now());
      return now;
    }
    console.log(
      `[workspaces] ${id} on ${machineName(db, now.machineId)}: ${stands ? "its last close had no answer" : `its copy at ${now.path} is not there`}, so its machine is asked what became of it before work goes on there`
    );
    return await whatBecameOf(now, stands);
  };
  /** {@link asItStands} past its look: what `now`'s machine says became of it, filed. */
  const whatBecameOf = async (
    now: WorkspaceRow,
    stands: boolean
  ): Promise<WorkspaceRow | CopyBroken | undefined> => {
    const { id } = now;
    try {
      // A close that got no answer had kept its outputs before it asked.
      const kept =
        now.closingAt === null ? await keepScratchOutputs(now) : undefined;
      if (kept instanceof ElysiaStatus) {
        return problem(409, {
          code: "workspace-copy-broken",
          detail: kept.response.detail,
        });
      }
      const { held, workspace } = await filedAway(now, "keep", {
        goesOn: true,
        ifBack: true,
        skip: handedOver(now),
      });
      if (held && !stands) {
        return problem(409, {
          code: "workspace-copy-broken",
          detail: workWords.copyBroken(shortId(id), now.path, held.holds),
        });
      }
      seenStanding.set(id, Date.now());
      return workspace;
    } catch (error) {
      // Its copy may stand where its disk is: what goes on there waits for it.
      if (cutStop(error) === "away") {
        throw error;
      }
      if (machineRefused(error)) {
        seenStanding.set(id, Date.now());
        return db.updateWorkspace(id, { closingAt: null });
      }
      throw error;
    }
  };
  /** Whether the starter of `workspace` is to be told what became of its work: not one that never decides, nor `by`, who asked and is answered. */
  const tellsStarter = (
    workspace: WorkspaceRow,
    by: string | undefined
  ): boolean => {
    const items = db.workItemsIn(workspace.id);
    return (
      (by === undefined || by !== items[0]?.parentInstanceId) &&
      !startedByNoOne(workspace, items)
    );
  };
  /** Tells the starter of `workspace` that what it held is in `carry`, which a close the hub never heard of wrote. */
  const savedNotice = (
    workspace: WorkspaceRow,
    {
      by,
      carry,
      copy,
      holding,
    }: {
      by: string | undefined;
      carry: string;
      copy: FolderCopy | undefined;
      holding: WorkspaceHolding;
    }
  ): void => {
    if (!tellsStarter(workspace, by)) {
      return;
    }
    const holds = holdingWords(holding);
    const machine = machineName(db, workspace.machineId);
    const ws = shortId(workspace.id);
    workspaceNotice(workspace, (latest) => ({
      text: workWords.savedNotice({
        again: recuttable(workspace),
        carry,
        copy,
        holds,
        machine,
        title: latest.title,
        ws,
      }),
      headline: workWords.carriedHeadline(ws, carry, machine),
    }));
  };
  /** The record of `workspace` whose copy is gone, with what it was known to hold (`holding`), if anything: the carries that may have some of it are `since`, and those its row knows. */
  const lostNow = (
    { carry, putAway }: WorkspaceRow,
    holding: WorkspaceHolding | undefined,
    since: readonly string[] = []
  ): PutAway => {
    const others = [
      ...new Set([
        ...since,
        ...[carry, putAway?.carry].filter((one) => typeof one === "string"),
        ...(putAway?.others ?? []),
      ]),
    ];
    return {
      at: new Date().toISOString(),
      ...(holding ? { holding } : {}),
      lost: true,
      ...(others.length > 0 ? { others } : {}),
    };
  };
  /**
   * What `workspace` was last seen to hold, in words, now that its machine
   * says its copy is gone as a session was to start there, and the carries
   * that have some of it. Its row says from then on that it is lost, so a
   * close that finds no copy files it so, and tells nobody again.
   */
  const copyLost = (workspace: WorkspaceRow): string => {
    const { holding, id, machineId, putAway } = workspace;
    const lost = lostNow(workspace, holding ? countsOf(holding) : undefined);
    db.updateWorkspace(id, { putAway: lost });
    const last = holding ?? putAway?.holding;
    return workWords.copyLost(
      shortId(id),
      last && holdingWords(last),
      lost.others ?? [],
      machineName(db, machineId)
    );
  };
  /** What `putAway` of `workspace` says is missing, in words; undefined when nothing is. */
  const missingOf = (
    workspace: WorkspaceRow,
    { carry, holding, lost, others, short }: PutAway
  ): string | undefined =>
    lost || short !== undefined
      ? workWords.missing({
          carry,
          copy: folderCopyOf(workspace),
          holds: holding && holdingWords(holding),
          machine: machineName(db, workspace.machineId),
          others,
          short,
        })
      : undefined;
  /**
   * Logs that some or all of what `workspace` held is missing, `missing` in
   * words, and tells its starter, unless it is `by`, who asked and is
   * answered, or it heard already (`tells` false). `copy`, a folder's whose
   * carry is put back as it is made again ({@link folderCopyNow}).
   */
  const missingNotice = (
    workspace: WorkspaceRow,
    missing: string,
    by: string | undefined,
    {
      copy,
      tells = true,
    }: { copy?: FolderCopy | undefined; tells?: boolean } = {}
  ): void => {
    console.warn(
      `[workspaces] ${workspace.id} on ${machineName(db, workspace.machineId)}: ${workspace.state}, and some of its work is missing: ${missing}`
    );
    if (tells && tellsStarter(workspace, by)) {
      const ws = shortId(workspace.id);
      workspaceNotice(workspace, (latest) => ({
        text: workWords.missingNotice(
          ws,
          latest.title,
          missing,
          workspace.state === "archived" ? recuttable(workspace) : undefined,
          copy
        ),
        headline: workWords.missingHeadline(ws),
      }));
    }
  };
  /**
   * `workspace` put away with what it held, `known`, found nowhere: its row
   * says so, and whoever goes on with it is told ({@link leftBehind}). A
   * carry of before that, or a poorer one, is named among `others` and never
   * put back by itself: what was done since may have thrown it out. So a
   * clone with one of before is not made again.
   */
  const putAwayLost = (
    workspace: WorkspaceRow,
    known: KnownHeld | undefined,
    since: string[],
    by: string | undefined
  ): ArchivedWorkspace => {
    const { putAway } = workspace;
    // Said already, as its session could not be started there (copyLost).
    const said = putAway?.lost && !workedSince(workspace, putAway.at);
    const lost = lostNow(workspace, known?.holding, since);
    const archived =
      db.updateWorkspace(workspace.id, {
        state: "archived",
        boundaryPid: null,
        holding: null,
        heldAt: null,
        closingAt: null,
        putAway: lost,
        ...(workspace.carry ? { ...headColumns(null), carry: null } : {}),
        movedUntold: untoldAfter(workspace, missingLeft(lost)),
      }) ?? workspace;
    workspaceChanged?.(archived);
    const missing = missingOf(archived, lost) ?? "";
    missingNotice(archived, missing, by, { tells: !said });
    return {
      workspace: archived,
      carry: null,
      copy: folderCopyOf(archived),
      missing,
    };
  };
  /**
   * What the next session of `workspace` is to be told did not come back,
   * with `left` found as it is put away, or as it stands: written on its row
   * then, where a build an update is rolled back to reads it too. As it was
   * when nothing was found.
   */
  const untoldAfter = (
    { movedUntold, path }: WorkspaceRow,
    left: readonly CarryLeft[]
  ): CheckoutMove | null =>
    left.length === 0
      ? movedUntold
      : {
          kind: "remade",
          folder: path,
          left: distinct([...left, ...untoldLeft(movedUntold)]),
        };
  /**
   * `workspace` closed on its machine ({@link closedOn}), its answer read
   * against what it was known to hold: `known`, that, and what became of it
   * when the answer names none of it ({@link workLeft}).
   */
  const putAwayOn = async (
    workspace: WorkspaceRow,
    unlanded: WorkspaceUnlanded | "carry",
    how: CloseHow
  ) => {
    // Never worked in, or its project deleted for good: nothing to look for.
    const worked = unlanded === "keep" || unlanded === "carry";
    const knew = worked ? knownHeld(workspace) : undefined;
    // Read before it is asked: its close takes away what this reads.
    const before = worked ? await lookAt(workspace) : undefined;
    // A close had begun there: what the machine reads now may be its rest.
    const more = before?.closedBefore ? knew : undefined;
    db.updateWorkspace(workspace.id, { closingAt: new Date() });
    const { answer, known } = await closedOn(workspace, unlanded, {
      ...how,
      more,
    }).catch((error: unknown) => {
      // Refused, it did nothing: its row says what it said before. With no
      // answer it may have, and is asked again ({@link asItStands}).
      if (machineRefused(error)) {
        const { closingAt, putAway } = workspace;
        db.updateWorkspace(workspace.id, { closingAt, putAway });
      }
      throw error;
    });
    const holds = known ?? knew;
    const named = answer.carry || answer.head || answer.held;
    const look = known && !more ? undefined : before;
    return {
      ...answer,
      known: holds,
      left: named
        ? undefined
        : await (holds
            ? workLeft(workspace, holds, look)
            : unreadLeft(workspace, before)),
      short: more && before && (await shortOf(workspace, more, before, answer)),
    };
  };
  /** `workspace` filed held with what its machine read there, `held`, and its starter told when it was not held before. */
  const heldNow = async (
    workspace: WorkspaceRow,
    held: WorkspaceHolding,
    {
      by,
      goesOn,
      less,
    }: {
      by: string | undefined;
      goesOn: boolean;
      /** What it was known to hold, when that is more. */
      less: PutAway | undefined;
    }
  ): Promise<ArchivedWorkspace> => {
    const last = workspace.putAway;
    const holding =
      db.updateWorkspace(workspace.id, {
        state: "held",
        holding: held,
        // Read again, it is held since it first was.
        heldAt:
          (workspace.state === "held" ? workspace.heldAt : null) ?? new Date(),
        boundaryPid: null,
        closingAt: null,
        // Asked to be cleared, it stayed.
        putAway: less ?? last,
        ...(less
          ? { movedUntold: untoldAfter(workspace, missingLeft(less)) }
          : {}),
      }) ?? workspace;
    workspaceChanged?.(holding);
    const missing = less && missingOf(holding, less);
    if (missing && less.short !== last?.short) {
      missingNotice(holding, missing, by);
    }
    const work = heldWork(
      { ...holding, holding: held },
      await folderCopyNow(holding)
    );
    // Gone on with now: nothing to say.
    if (!goesOn) {
      heldTold(workspace, work);
    }
    return { workspace: holding, carry: null, held: work };
  };
  /** Says that `workspace` is held with `work`: in the log and to its starter, once, and that its landing was cut off for as long as nobody has heard it ({@link tellLandingCut}). */
  const heldTold = (workspace: WorkspaceRow, work: HeldWork): void => {
    if (work.landingCut) {
      tellLandingCut(workspace, work.landingCut);
    }
    // Held already, and read again: nothing new.
    if (workspace.state === "held") {
      return;
    }
    console.log(
      `[workspaces] ${workspace.id} on ${work.machine}: held, ${work.holds} (${heldPlace(work)}); ${work.session ? `its session “${work.session.name}” is deleted, and it is listed until it is cleared` : "the session that started its work continues it or clears it"}${work.notBack ? `; it is not cleared by itself, because ${work.notBack}` : ""}`
    );
    if (!work.landingCut) {
      heldNotice(workspace, work);
    }
  };
  /** What the person reads of held `workspace`'s landing that stopped part way, about its latest item `title`: `gone`, that its session is deleted. */
  const landingCutYours = (
    workspace: WorkspaceRow,
    { folder, kept }: LandingCut,
    { gone, title }: { gone: boolean; title: string }
  ): NoticeWords => ({
    title: workWords.landingCutTitle(title),
    body: workWords.landingCutYours({
      folder,
      gone: gone ? shortId(workspace.id) : null,
      kept: kept ? folderConflictWords.keptOfStopped(kept, folder) : "",
      machine: machineName(db, workspace.machineId),
    }),
  });
  /**
   * The word that a landing of held `workspace` stopped part way, which going
   * on with it finishes, about its latest item
   * ({@link tellOfHousekeeping}), a deleted session's among them: once for as
   * long as someone hears it, and again when whoever did is gone.
   */
  const tellLandingCut = (workspace: WorkspaceRow, cut: LandingCut): void => {
    const [latest] = db.workItemsIn(workspace.id);
    if (!latest) {
      return;
    }
    const worker = workerOf(latest);
    if (
      workspace.holding?.landingCut &&
      housekeepingHeard(worker, workspace.id)
    ) {
      return;
    }
    const { folder } = cut;
    const ws = shortId(workspace.id);
    tellOfHousekeeping(worker, workspace.id, {
      headline: workWords.landingCutHeadline(ws, folder),
      toSession: workWords.landingCutNotice({
        folder,
        kept: cut.kept
          ? folderConflictWords.keptOfStopped(cut.kept, folder)
          : "",
        machine: machineName(db, workspace.machineId),
        title: latest.title,
        ws,
      }),
      toPerson: landingCutYours(workspace, cut, {
        gone: db.getInstancesByIds([latest.instanceId]).length === 0,
        title: latest.title,
      }),
    });
  };
  /** That word is over: `workspace` is gone on with, or cleared. */
  const landingCutOver = (workspace: WorkspaceRow): void => {
    const [latest] = db.workItemsIn(workspace.id);
    const cut = workspace.holding?.landingCut;
    if (latest && cut) {
      const { title } = latest;
      untellOfHousekeeping(
        latest.instanceId,
        [false, true].map((gone) =>
          landingCutYours(workspace, cut, { gone, title })
        )
      );
    }
  };
  /** {@link putAwayOn}, a take of its story files a stopped hub cut short finished where the clone is held by it ({@link takeMocks}). */
  const putAwayWithMocks = async (
    ...asked: Parameters<typeof putAwayOn>
  ): ReturnType<typeof putAwayOn> => {
    const [workspace] = asked;
    const put = await putAwayOn(...asked);
    return put.held?.excluded?.some((path) => path.includes(UI_MOCKS_DIR)) &&
      (await takeMocks(workspace))
      ? await putAwayOn(...asked)
      : put;
  };
  /**
   * A workspace closed on its machine ({@link CONTROL_WORKSPACE_ARCHIVE}):
   * its boundary killed first and never started, then what it holds that is
   * nowhere else read on the host, and done with as `unlanded` says
   * ({@link WorkspaceUnlanded}). THE ONE ACT THAT CLEARS ONE THAT HOLDS WORK
   * is `carry`, whoever asks for it (its items land none,
   * {@link carriesOff}; its starter never decides, {@link
   * startedByNoOne}; the person, or a session that decides it, asked, {@link
   * archiveNow}): what it holds is saved to a carry first
   * ({@link CONTROL_WORKSPACE_DISCARD}, which an agent that cannot write
   * one refuses), and it is cut again with that. One that could not be stays
   * held, saying why (core `WorkspaceHolding.notBack`), unless `ifBack` is
   * false: whoever asked was told so and asked again. `skip`, its
   * items' handed-over outputs. The commits its `from` cuts landed are not its own ({@link landedFrom}). Archived, its
   * places go with it and its row says so, with the carry and where its
   * clone's HEAD was ({@link recut} cuts it again there); holding work and
   * kept, its row is held with what it holds, its clone and
   * places standing, and the session that started its work is told
   * ({@link heldNotice}) as it becomes held. A session of other work that came
   * to it since it was looked at keeps it ({@link guestOf}), read in the step
   * its machine is asked in; one that comes after waits for the answer
   * ({@link closingAt}).
   */
  const closeWorkspace = async (
    workspace: WorkspaceRow,
    unlanded: WorkspaceUnlanded | "carry",
    skip: string[] = [],
    { by, ifBack = true }: { by?: string; ifBack?: boolean } = {}
  ) => {
    const kept = await keepScratchOutputs(workspace);
    if (kept instanceof ElysiaStatus) {
      return kept;
    }
    const [latest] = db.workItemsIn(workspace.id);
    if (
      unlanded !== "unmade" &&
      latest &&
      mocksTree(workspace) &&
      merged(latest)
    ) {
      // Merged work's story files go before anything else becomes of them.
      await takeMocks(workspace);
    }
    const guest =
      unlanded === "keep" || unlanded === "carry"
        ? guestStops(workspace)
        : undefined;
    if (guest) {
      return guest;
    }
    closingNow.add(workspace.id);
    try {
      const closed = await filedAway(workspace, unlanded, {
        by,
        ifBack,
        skip,
      });
      return { ...closed, outputs: kept };
    } finally {
      closingNow.delete(workspace.id);
      startsFreed(workspace.machineId);
    }
  };
  /** The workspaces their machines are closing now ({@link closeWorkspace}). */
  const closingNow = new Set<string>();
  /** Whether `path` on `machineId` is in a folder of a workspace its machine is closing now: a session's start there waits for the answer, then goes in it, or is refused as it is gone (start-holds.ts `sendSpawn`). */
  const closingAt = (machineId: string, path: string): boolean =>
    [...closingNow]
      .flatMap((id) => db.workspacesNamed(id))
      .some(
        (one) =>
          one.machineId === machineId &&
          rootsOf(one).some(
            (root) => path === root || path.startsWith(`${root}/`)
          )
      );
  /** `closed` with its starter told what `putAway` says its machine did not: what is missing, or, when an `earlier` close saved it, where it is. */
  const toldOf = (
    closed: ArchivedWorkspace,
    putAway: PutAway,
    { by, earlier }: { by: string | undefined; earlier: boolean }
  ): ArchivedWorkspace => {
    const { copy, workspace } = closed;
    const missing = missingOf(workspace, putAway);
    if (missing) {
      missingNotice(workspace, missing, by, { copy });
      return { ...closed, missing, told: true };
    }
    const { carry, holding } = putAway;
    if (!(earlier && carry && holding)) {
      return closed;
    }
    savedNotice(workspace, { by, carry, copy, holding });
    return { ...closed, told: true };
  };
  /**
   * {@link closeWorkspace} past what is taken from the workspace first: its
   * machine asked, and its row filed by the answer. `goesOn`: its work goes
   * on now, so its starter has nothing to decide or find.
   */
  const filedAway = async (
    workspace: WorkspaceRow,
    unlanded: WorkspaceUnlanded | "carry",
    {
      by,
      goesOn = false,
      ifBack,
      skip,
    }: { by?: string; goesOn?: boolean; ifBack: boolean; skip: string[] }
  ): Promise<ArchivedWorkspace> => {
    const { known, left, short, ...answer } = await putAwayWithMocks(
      workspace,
      unlanded,
      { asked: by !== undefined, ifBack, skip }
    );
    const at = new Date().toISOString();
    if (answer.held) {
      const less =
        known && short ? { at, holding: known.holding, ...short } : undefined;
      return await heldNow(workspace, answer.held, { by, goesOn, less });
    }
    if (left && "lost" in left) {
      return putAwayLost(workspace, known, left.lost, by);
    }
    const { carry, head } = left && "carry" in left ? left : answer;
    const putAway =
      known && carry
        ? putAwayIn(carry, { ...known, at }, workspace.holding, short)
        : null;
    const again = cutAgainAt(workspace, head, carry);
    const archived =
      db.updateWorkspace(workspace.id, {
        state: "archived",
        boundaryPid: null,
        holding: null,
        heldAt: null,
        closingAt: null,
        ...headColumns(again),
        carry,
        putAway,
        movedUntold: untoldAfter(workspace, [
          ...missingLeft(putAway),
          ...notedLeft(answer),
        ]),
      }) ?? workspace;
    landingCutOver(workspace);
    workspaceChanged?.(archived);
    const closed: ArchivedWorkspace = {
      also: answer.also,
      workspace: archived,
      carry,
      copy: await folderCopyNow(archived),
      found: answer.found,
      ignored: answer.ignored,
    };
    // A close that keeps work saves none: the carry is an earlier one's.
    const earlier = !goesOn && (left !== undefined || unlanded === "keep");
    return putAway ? toldOf(closed, putAway, { by, earlier }) : closed;
  };
  /**
   * THE ONE RULE OF WHO DECIDES WHAT A WORKSPACE HOLDS, and so of who may let
   * go of it: whoever CawCo tells of it. That is the session that had it cut
   * or an item of it started; the one that hears a session of it now, or any
   * above that one in its line, whose `delegate_list` names it
   * ({@link WorkspacesHub.directs}); its project's conversation; and, once
   * the session that started its work will never decide (`starterGone`),
   * any orchestrator of its project. Letting go saves what it holds to a
   * carry first, so the rule guards whose decision it is, not the work: a
   * starter who can still decide keeps it from the rest of the project.
   */
  const decides = (from: string, workspace: WorkspaceRow): boolean => {
    const items = db.workItemsIn(workspace.id);
    if (
      workspace.createdByInstanceId === from ||
      items.some(
        (item) =>
          item.parentInstanceId === from ||
          leadFor(item)?.id === from ||
          directs(from, item.instanceId)
      )
    ) {
      return true;
    }
    const [latest] = items;
    const [caller] = db.getInstancesByIds([from]);
    return (
      latest !== undefined &&
      caller !== undefined &&
      startsAny(caller.mayStart) &&
      (caller.projectId ?? null) === latest.projectId &&
      startedByNoOne(workspace, items)
    );
  };
  /**
   * Refuses session `from` the discard of workspace `needle` when it is
   * not its to decide ({@link decides}), naming whose it is; the workspace
   * when it is. What a discard asked of the person checks before it is
   * recorded.
   */
  const discardable = (from: string, needle: string) => {
    const workspace = namedWorkspace(needle);
    if (workspace instanceof ElysiaStatus) {
      return workspace;
    }
    if (!decides(from, workspace)) {
      const [latest] = db.workItemsIn(workspace.id);
      const [starter] = db.getInstancesByIds([
        latest?.parentInstanceId ?? workspace.createdByInstanceId,
      ]);
      return problem(403, {
        code: "workspace-discard-not-yours",
        detail: workWords.discardNotYours(
          shortId(workspace.id),
          starter &&
            !startedByNoOne(workspace, db.workItemsIn(workspace.id)) &&
            sessionLink(starter.id, boardTitle(starter))
        ),
      });
    }
    return workspace;
  };
  /** Session statuses whose process may still run a command in its workspace. */
  const ATTACHED: ReadonlySet<InstanceStatus> = new Set([
    "running",
    "starting",
    "unknown",
    "stopping",
  ]);
  /** Sessions whose kept sends wait for their workspace's turn and cut (work-items.ts `recutFor`): one wait each. */
  const recutWaits = new Set<string>();
  /** Items whose session's continuation is being prepared, by count: their workspace is held ({@link holdsOf}). */
  const continuing = new Map<string, number>();
  /** A continuation's stages before it settles: its job still reads or starts in the clone. */
  const CONTINUING = new Set(["filing", "summarising", "starting"]);
  /**
   * A workspace's own folders, which go with it: its copy ({@link ownCopy})
   * and its scratch dir (its commands' `TMPDIR`). A Linux view's path is the
   * person's folder, which its retirement never touches, so nothing there
   * (a project's place) is the workspace's.
   */
  const rootsOf = (workspace: WorkspaceRow): string[] => [
    ...(ownCopy(workspace) ? [workspace.path] : []),
    ...(workspace.tmp ? [workspace.tmp] : []),
  ];
  /**
   * THE ONE READ OF WHAT A WORKSPACE SERVES: the artifacts, any session's,
   * whose row names it (db artifacts.ts `previewing`: a port preview or a
   * sheet naming it), a held next version among them. A folder preview is
   * none: the hub keeps its files (artifacts/preview-folder.ts). None of
   * them holds it: once its work is over and no stage runs in it, it goes,
   * and opening one of them brings it back ({@link revive}). Its archive or
   * discard, on purpose, refuses while any of them, or a decision page
   * showing one, waits on the person ({@link waitingFrom}).
   */
  const servedFrom = (workspace: WorkspaceRow): ArtifactRow[] =>
    db.artifacts.previewing(workspace.id);
  /**
   * How long a clone cut for a stage is held for that stage to start and be
   * heard: a workspace cut again for a design being opened ({@link revive}),
   * and a place's stage clone as its machine says it is cut or brought in
   * step ({@link fileStage}), which it does ahead of every start. A place's
   * clone and install, then the start (core `STAGE_CLONE_MS`,
   * `STAGE_READY_MS`), what the panel's cover waits for at most. Once its
   * machine says the stage runs, the stage holds it (`stageRuns`). A place's
   * clone held by nothing meanwhile was retired by the sweep's next look, as
   * its install ran, and the fetch of that first design killed with it.
   */
  const STAGE_START_MS = STAGE_CLONE_MS + STAGE_READY_MS;
  /** Each clone a stage is to start in, by when it was cut or in step: held {@link STAGE_START_MS} for it. */
  const stageDueAt = new Map<string, number>();
  /** Whether clone `id` is held for a stage still to start in it ({@link STAGE_START_MS}). */
  const stageDue = (id: string): boolean => {
    const at = stageDueAt.get(id);
    if (at === undefined || Date.now() - at < STAGE_START_MS) {
      return at !== undefined;
    }
    stageDueAt.delete(id);
    return false;
  };
  /** The workspaces designs are being built in, by how many ({@link whileBuilt}). */
  const builtIn = new Map<string, number>();
  /**
   * THE ONE READ OF WHAT A WORKSPACE SERVES THAT HOLDS IT, in words, or
   * nothing: a stage running in it (`stageRuns`: a preview's server or a
   * sheet in use, which sleeps half an hour after its last use), an open
   * that just cut it again starting its stage ({@link stageDue}), a design
   * of it being built ({@link whileBuilt}), or a preview being made from it. No artifact holds it (the owner's pick on
   * 2026-11-22, "Comes back when you open it"): four rules that guessed
   * when the person was done with a design (a look, a seen mark, an act
   * since its put, its row standing) each closed one he was using, or kept
   * 0.7 GB per design on a disk 96% full. Opening one whose workspace went
   * cuts it again at its last version ({@link revive}). The hub keeps awake
   * only what waits on the person, its maker awake (artifacts service
   * `keepWaitingUp`).
   */
  const servedHold = (workspace: WorkspaceRow): string | undefined => {
    if (stageDue(workspace.id)) {
      return "it was cut again for a design being opened, and that design's stage is starting";
    }
    if (builtIn.has(workspace.id)) {
      return "a design of it is being built";
    }
    return treeHold(workspace.id, workspace.machineId);
  };
  /**
   * `work`, a design's build in workspace `id`, which stays for as long as it
   * runs: a build nobody waits on may stand an hour in its machine's line
   * (agent stage.ts `inTurn`). Settled again as the last one ends, so one cut
   * again for its build alone goes at once.
   */
  const whileBuilt = async <T>(
    id: string,
    work: () => Promise<T>
  ): Promise<T> => {
    builtIn.set(id, (builtIn.get(id) ?? 0) + 1);
    try {
      return await work();
    } finally {
      const left = (builtIn.get(id) ?? 1) - 1;
      if (left > 0) {
        builtIn.set(id, left);
      } else {
        builtIn.delete(id);
        // A place and a design folder are no workspace of the hub's to settle.
        if (workspaceIdKindOf(id) === "clone") {
          settleSoon(id);
        }
      }
    }
  };
  /** What tree `key` (a workspace, or a place over a folder) on `machineId` serves that holds it, in words, or nothing ({@link servedHold}). */
  const treeHold = (key: string, machineId: string): string | undefined => {
    const stage = stageRuns(key, machineId);
    if (stage) {
      return stage;
    }
    // A create's server started there before its row names it: on
    // 2026-11-04 a hand-up's workspace retired between the two, its server
    // ended under the hand-up's check (probe preview-rehand).
    if (makingFrom?.(key)) {
      return "a preview is being made from it";
    }
  };
  /**
   * What an archive or discard of a workspace on purpose waits on: what it
   * serves ({@link servedFrom}) that waits on the person, with every
   * decision page waiting on the person that shows one of those (artifacts
   * service `waitingOnPerson`). Nothing of them is lost while it waits:
   * the session hands each up again from another workspace (its source
   * moves through its one write, db artifacts.ts `resource`, and this one
   * is free), the person settles or deletes it, or the person decides the
   * archive goes anyway (the dashboard's confirm, or his approval of the
   * session's ask, server.ts `discard_workspace`).
   */
  const waitingFrom = (workspace: WorkspaceRow): ArtifactRow[] =>
    waitingOnPerson?.(servedFrom(workspace)) ?? [];
  /** Why an archive of `workspace` stops, in `refused`'s words, while what it serves waits on the person ({@link waitingFrom}); nothing without words (he decided it goes). */
  const stoppedWhileWaiting = (
    workspace: WorkspaceRow,
    refused: WaitingWords | undefined
  ) => {
    const waiting = refused ? waitingFrom(workspace) : [];
    return refused && waiting.length > 0
      ? problem(409, {
          code: "workspace-serves-waiting",
          detail: refused(
            shortId(workspace.id),
            waiting.map((row) => artifactLink(row.id, row.title))
          ),
        })
      : undefined;
  };
  /**
   * The projects' places inside a workspace's clone or its scratch dir, other
   * than the workspace's own, in words, or nothing. On 2026-10-17 one was
   * retired with two live test projects' folders in its scratch dir, and they
   * went with it.
   */
  const placesIn = (workspace: WorkspaceRow): string | undefined =>
    placesUnder(workspace.machineId, rootsOf(workspace));
  /** The projects' places inside the folders `roots` on `machineId`, in words, or nothing ({@link placesIn}). */
  const placesUnder = (
    machineId: string,
    roots: readonly string[]
  ): string | undefined => {
    const inside = (path: string): boolean =>
      roots.some((root) => path === root || path.startsWith(`${root}/`));
    const places = db
      .listProjects()
      .flatMap((project) =>
        project.places
          .filter(
            (place) => place.machineId === machineId && inside(place.path)
          )
          .map((place) => `${project.name} at ${place.path}`)
      );
    if (places.length > 0) {
      return `${places.length === 1 ? "a project's folder is" : "projects' folders are"} inside it: ${places.join(", ")}`;
    }
  };
  /**
   * The session of other work than `workspace`'s that keeps its folders, its
   * copy and its scratch dir ({@link rootsOf}), until it is deleted (db
   * `guestsIn`): its own is all that ties it to the workspace, nothing makes
   * them again for it, and the close ends what runs in them (agent
   * boundary/stop.ts `endUsers`).
   */
  const guestOf = (workspace: WorkspaceRow) =>
    db.guestsIn(workspace.machineId, {
      folders: rootsOf(workspace),
      workspace: workspace.id,
    })[0];
  /** Why `workspace` is not cleared, as the problem, while a session of other work is in it ({@link guestOf}). */
  const guestStops = (workspace: WorkspaceRow) => {
    const guest = guestOf(workspace);
    return guest
      ? problem(409, {
          code: "workspace-archive-live",
          detail: workWords.guestStops(
            shortId(workspace.id),
            sessionLink(guest.id, boardTitle(guest))
          ),
        })
      : undefined;
  };
  /** What a session of other work in `workspace` holds it by ({@link guestOf}), if one is. */
  const guestHolds = (workspace: WorkspaceRow): WorkspaceHold[] => {
    const guest = guestOf(workspace);
    return guest
      ? [
          {
            kind: "guest",
            words: workWords.guestHold(
              sessionLink(guest.id, boardTitle(guest))
            ),
          },
        ]
      : [];
  };
  /** Tells the session that started `workspace`'s work, once for each, that another session keeps it ({@link guestOf}); with no such session ({@link startedByNoOne}: a routine's run), the hub's log alone. */
  const tellOfGuest = (
    workspace: WorkspaceRow,
    items: readonly WorkItemRow[]
  ): void => {
    const guest = guestOf(workspace);
    if (!guest || workspace.guestTold === guest.id) {
      return;
    }
    db.updateWorkspace(workspace.id, { guestTold: guest.id });
    const machine = machineName(db, workspace.machineId);
    if (startedByNoOne(workspace, items)) {
      console.info(
        `[workspaces] ${workspace.id} on ${machine}: its work is over, and it is kept while session ${guest.id} works in it`
      );
      return;
    }
    const ws = shortId(workspace.id);
    workspaceNotice(workspace, ({ title }) => ({
      headline: workWords.guestHeadline(ws),
      text: workWords.guestNotice(
        ws,
        title,
        machine,
        sessionLink(guest.id, boardTitle(guest))
      ),
    }));
  };
  /**
   * EVERYTHING THAT HOLDS A WORKSPACE WHOSE ITEMS HAVE ALL ENDED, in the
   * order its words are told; none when nothing does. A hold defers its
   * retirement until it goes, never cancels it. What holds depends on what
   * the workspace is ({@link Workspace}):
   * - a stage clone: its place's stage while it runs or is to start
   *   ({@link stageDue}), or a session that works in it;
   * - a deleted session's folder: what holds any session's own folder,
   *   another session in it among that (own-folder-settle.ts `holdOf`);
   * - any other: the landing of one of its items still running (its run
   *   settles the workspace again as it ends, landing-run.ts `settleLanding`), a
   *   session of its items whose process may still run there (one asleep,
   *   stopped or failed has none), a message on its way that wakes one of
   *   those sessions there, a continuation of one of them being prepared or
   *   under way (it reads the clone and its new session starts there,
   *   taking the item on);
   * - a session of other work in its clone, asleep or awake, until it is
   *   deleted ({@link guestOf});
   * - and what it serves that holds it ({@link servedHold}), or a
   *   project's folder inside it ({@link placesIn}): inside its clone or
   *   its scratch dir, a host-scope folder's being its scratch dir, which
   *   its settle removes ({@link settleHost}); neither for one whose copy
   *   its machine just said is gone (`clones`, {@link copyGone}): nothing
   *   can be served from it, and nothing unique is in it.
   *
   * On 2026-11-20 a preview a host-scope delegate made in its
   * `$TMPDIR/outputs/` and handed up unopened lost its folder as the
   * delegate's item ended: a host-scope folder was held by its items alone.
   * On 2026-10-17 one was retired between the check that its clone was
   * there and a continuation's read of it (attach-continue, "could not read
   * git … ENOENT").
   */
  const holdsOf = (
    workspace: WorkspaceRow,
    items: readonly WorkItemRow[],
    clones?: ReadonlySet<string>
  ): WorkspaceHold[] => {
    const member = workspaceOf(workspace);
    if (member.kind === "stageClone") {
      const stage =
        stageRuns(member.place, workspace.machineId) ??
        (stageDue(workspace.id)
          ? "it was cut for a stage that is starting"
          : undefined);
      return stage ? [{ kind: "stage", words: stage }] : guestHolds(workspace);
    }
    if (member.kind === "sessionFolder") {
      const hold = ownFolders.holdOf(workspace.machineId, workspace.path);
      return hold ? [{ kind: "served", words: hold }] : [];
    }
    const holds = heldByItems(items);
    if (copyGone(workspace, clones)) {
      return holds;
    }
    holds.push(...guestHolds(workspace));
    const served = servedHold(workspace);
    if (served) {
      holds.push({ kind: "served", words: served });
    }
    const place = placesIn(workspace);
    if (place) {
      holds.push({ kind: "place", words: place });
    }
    return holds;
  };
  /**
   * Whether `workspace`'s own copy, a clone at `~/.worktrees/<name>-<id8>`
   * (agent workspace.ts), is not among the folders its machine listed there
   * this sweep (`clones`, {@link clonesOn}); false with no list. On
   * 2026-11-15, 92 active rows on one machine named a folder gone long ago.
   */
  const copyGone = (
    workspace: WorkspaceRow,
    clones: ReadonlySet<string> | undefined
  ): boolean =>
    clones !== undefined &&
    ownCopy(workspace) &&
    workspace.path.endsWith(`-${shortId(workspace.id)}`) &&
    !clones.has(workspace.path);
  /** What a workspace's ended items hold it by ({@link holdsOf}): an item's landing, then its sessions'. */
  const heldByItems = (items: readonly WorkItemRow[]): WorkspaceHold[] => {
    const holds: WorkspaceHold[] = [];
    // A stopped item's landing runs on in the clone until its next turn or
    // push ends it (landing.ts `stopped`): closing the clone under it would
    // cut its commands off mid-rebase.
    const landing = items.find((item) => landingRuns(item.id));
    if (landing) {
      holds.push({
        kind: "landing",
        words: `the landing of its item ${landing.id} still runs`,
      });
    }
    const prepared = items.find((item) => continuing.has(item.id));
    return [
      ...holds,
      ...sessionHolds(
        new Set(items.map((item) => item.instanceId)),
        prepared?.instanceId
      ),
    ];
  };
  /**
   * What sessions `sessions` hold the folder they work in by: one whose
   * process may still run there, a message on its way that wakes one, or a
   * continuation of one under way (`prepared`, one being prepared).
   */
  const sessionHolds = (
    sessions: ReadonlySet<string>,
    prepared?: string
  ): WorkspaceHold[] => {
    const holds: WorkspaceHold[] = [];
    const rows = db.getInstancesByIds([...sessions]);
    const attached = rows.find((row) => ATTACHED.has(row.status));
    if (attached) {
      holds.push({
        kind: "attached",
        words: `its session ${attached.id} is ${attached.status === "stopping" ? "stopping" : "attached"}`,
      });
    }
    const awaited = rows.find((row) => sendWakes(row.id));
    if (awaited) {
      holds.push({
        kind: "send",
        words: `a message to its session ${awaited.id} is on its way`,
      });
    }
    const job = db
      .continuationSlips()
      .find(
        (row) => CONTINUING.has(row.stage) && sessions.has(row.sourceInstanceId)
      );
    if (prepared || job) {
      holds.push({
        kind: "continuation",
        words: `a continuation of its session ${job?.sourceInstanceId ?? prepared} is under way`,
      });
    }
    return holds;
  };
  /**
   * A place's stage clone filed as its machine says it is cut and in step
   * (core `StageCloneFrame`): a new row of the stage kind, or one archived or
   * held made active again (a sheet after it retired cut it again, or it is
   * in use again). `createdBy` is a session working in the place.
   */
  const fileStage = (
    machineId: string,
    frame: StageCloneFrame,
    createdBy: string
  ): void => {
    // Cut from a session's own folder, which was made to stand for it.
    db.ownFolders.stands(machineId, frame.repoRoot);
    // Said ahead of the stage's start, its project's install still to run.
    stageDueAt.set(frame.id, Date.now());
    const [row] = db.workspacesNamed(frame.id);
    if (!row) {
      const path = cutPath(machineId, frame.path);
      const filed = db.createWorkspace({
        id: frame.id,
        machineId,
        repoRoot: cutPath(machineId, frame.repoRoot),
        path,
        // Detached at the checkout's HEAD: no branch of its own, nothing it lands.
        branch: "",
        base: "",
        tmp: frame.tmp,
        state: "active",
        createdByInstanceId: createdBy,
        stageFor: frame.place,
      });
      console.log(
        `[workspaces] ${filed.id} on ${machineName(db, machineId)}: filed, the stage clone of place ${frame.place} at ${path}`
      );
      workspaceChanged?.(filed);
      return;
    }
    if (row.state === "active") {
      return;
    }
    const active =
      db.updateWorkspace(row.id, {
        state: "active",
        cutAt: new Date(),
        holding: null,
        heldAt: null,
        ...headColumns(null),
        tmp: frame.tmp,
      }) ?? row;
    console.log(
      `[workspaces] ${row.id} on ${machineName(db, machineId)}: active again, the stage clone of place ${frame.place} at ${row.path}`
    );
    workspaceChanged?.(active);
  };
  /**
   * Whether an active workspace is one to settle now: its items have all
   * ended, or it is one that has none: a stage clone (its place's sheet
   * stage is what holds it), or a deleted session's folder.
   */
  const settlable = (
    workspace: WorkspaceRow,
    items: readonly WorkItemRow[]
  ): boolean =>
    (items.length > 0 ||
      workspaceOf(workspace).kind === "stageClone" ||
      isSessionFolder(workspace)) &&
    !items.some((item) => LIVE.has(item.state));
  /**
   * Each workspace's settle failures in a row ({@link settle}) in this hub's
   * run: how many, and when the sweep may try it again (settle-tries.ts). Whether it was told is on its row
   * (`settleToldAt`), so a hub start never tells it again. On 2026-10-29
   * five workspaces failed every minute, each failure a log line of its own
   * (its carry's path, stamped with the time, made each reason new), and
   * nobody was told.
   */
  const settleFailures = createSettleTries();
  /** Each deleted session's folder found held in a row ({@link settleLeft}), and when the sweep reads it again. */
  const heldLooks = createSettleTries();
  /**
   * A settle that failed: its first failure logged, the next try put off
   * (settle-tries.ts, up to an hour apart, for as long as it fails),
   * and once it has failed {@link SETTLE_FAILS_LASTING} times in a row and
   * was never told, told once in the workspace's life
   * ({@link tellStuck}), the log saying so once.
   */
  const settleFailed = (workspace: WorkspaceRow, reason: string): void => {
    const machine = machineName(db, workspace.machineId);
    const { count, waitMs } = settleFailures.stayed(workspace.id);
    if (count === 1) {
      console.warn(
        `[workspaces] ${workspace.id} on ${machine}: ${workWords.notRetired(reason)} ${workWords.retriedIn(Math.round(waitMs / MINUTE_MS))}`
      );
    }
    if (count < SETTLE_FAILS_LASTING) {
      return;
    }
    const [now] = db.workspacesNamed(workspace.id);
    if (now?.id !== workspace.id || now.settleToldAt !== null) {
      return;
    }
    db.updateWorkspace(workspace.id, { settleToldAt: new Date() });
    console.warn(
      `[workspaces] ${workspace.id} on ${machine}: ${workWords.stillNotRetired(count, reason)}`
    );
    tellStuck(now, machine, count, reason);
  };
  /**
   * The word that workspace `workspace`'s retirement keeps failing, about
   * its latest item ({@link tellOfHousekeeping}): its session's parent hears
   * it while it takes input, else the person does. A workspace with no item
   * (a stage clone) has no one to tell, and its log line stands alone.
   */
  const tellStuck = (
    workspace: WorkspaceRow,
    machine: string,
    count: number,
    reason: string
  ): void => {
    const [latest] = db.workItemsIn(workspace.id);
    if (!latest) {
      return;
    }
    const words = [
      shortId(workspace.id),
      latest.title,
      machine,
      count,
      reason,
    ] as const;
    tellOfHousekeeping(workerOf(latest), workspace.id, {
      headline: workWords.notRetiredHeadline(shortId(workspace.id)),
      toSession: workWords.notRetiredNotice(...words),
      toPerson: {
        title: workWords.notRetiredHeadline(shortId(workspace.id)),
        body: workWords.notRetiredYours(...words),
      },
    });
  };
  /**
   * A workspace whose settle went through: its failures in a row forgotten,
   * and its stuck word, when it was told one, over: told again should it
   * ever stick again, and its notice in Needs you gone.
   */
  const settleWent = (workspace: WorkspaceRow): void => {
    settleFailures.went(workspace.id);
    const [now] = db.workspacesNamed(workspace.id);
    if (now?.id !== workspace.id || now.settleToldAt === null) {
      return;
    }
    db.updateWorkspace(workspace.id, { settleToldAt: null });
    const [latest] = db.workItemsIn(workspace.id);
    if (latest) {
      untellOfHousekeeping(latest.instanceId);
    }
  };
  /**
   * The closer of the landing gate's clones (2026-11-17: the hub runs no
   * check of a project's, so none is cut any more): every workspace on
   * `machineId` cut to run a gate step for another (`checks_for` set) and
   * not archived yet is let go of there, its clone deleted unread (`drop`:
   * its commits were its source's, and the rest a build's). Run as the
   * machine registers, so a clone on a machine away at the hub's start goes
   * once it is back. One whose close fails stays, and the next register
   * tries it again. Goes in the release after this one, with the column.
   */
  const closeGateClones = async (machineId: string): Promise<void> => {
    for (const clone of db.gateClonesOn(machineId)) {
      const closed = await closeWorkspace(clone, "drop").catch(
        (error: unknown) =>
          error instanceof Error ? error.message : String(error)
      );
      let failed: string | undefined;
      if (typeof closed === "string") {
        failed = closed;
      } else if (closed instanceof ElysiaStatus) {
        failed = closed.response.detail;
      }
      console.log(
        failed === undefined
          ? `[workspaces] ${clone.id}: the landing gate's clone on ${machineName(db, machineId)} is closed`
          : `[workspaces] ${clone.id}: the landing gate's clone on ${machineName(db, machineId)} was not closed: ${failed}`
      );
    }
  };
  /**
   * Whether the session that started a workspace's work already heard of
   * the commits its retirement just carried off ({@link carryNotice}):
   * `before`, its row as it was cut again, kept the carry of the retirement
   * it was told of (`carry`, which a cut again leaves standing), and
   * `after`, its row as it retired now, stands at that same commit. A
   * design opened or read after its workspace went cuts it again for its
   * stage alone ({@link revive}), and it retires again once that stage
   * sleeps: on 2026-12-18 workspace 19bc80c7 told its parent the same
   * carry three times (14:55, 15:14, 15:26 UTC), and each notice drew the
   * parent's read of the design, which cut the clone again. What the
   * person saved there since is in the new carry all the same, and a cut
   * again restores it.
   */
  const toldCarried = (before: WorkspaceRow, after: WorkspaceRow): boolean =>
    before.carry !== null &&
    // A folder workspace stands at no commit: what it carries is told each time.
    !isFolderOverlay(after) &&
    before.headCommit !== null &&
    before.headCommit === after.headCommit;
  /**
   * A settled workspace closed on its machine ({@link closeWorkspace}): a
   * `keep`, or a `carry` when its items land none ({@link carriesOff}),
   * whose parent is told where the carry is ({@link carryNotice}), or when
   * its starter never decides ({@link startedByNoOne}), told to no one.
   */
  const closeSettled = async (
    workspace: WorkspaceRow,
    items: readonly WorkItemRow[]
  ) => {
    const noOne = startedByNoOne(workspace, items);
    const closed = await closeWorkspace(
      workspace,
      carriesOff(items) || noOne ? "carry" : "keep",
      handedOver(workspace)
    );
    if (closed instanceof ElysiaStatus) {
      return closed;
    }
    settleWent(workspace);
    workEndedFor.delete(workspace.id);
    workEndFailures.delete(workspace.id);
    if (closed.held) {
      const held: Settled = { kind: "held", held: closed.held };
      return held;
    }
    // A starter that never decides is told nothing: it reads nothing. One
    // already told is told only of commits it hasn't heard of ({@link
    // toldCarried}).
    if (
      closed.carry &&
      !(noOne || closed.told || toldCarried(workspace, closed.workspace))
    ) {
      carryNotice(closed.workspace, { ...closed, carry: closed.carry });
    }
    const retired: Settled = { kind: "retired", carry: closed.carry };
    if (closed.missing) {
      return retired;
    }
    const copy = folderCopyOf(workspace);
    console.log(
      `[workspaces] ${workspace.id} on ${machineName(db, workspace.machineId)}: retired, its work over and nothing of it anywhere but ${copy ? "where it landed" : "on its remote"}${closed.carry ? ` or in its carry ${closed.carry}` : ""}; ${copy ? carryWords.folderGone(copy) : `${workspace.path} and what it owned there are gone`}`
    );
    return retired;
  };
  /** {@link closeSettled}, its failure counted ({@link settleFailed}) and answered as `failed`. */
  const closeOrFail = async (
    workspace: WorkspaceRow,
    items: readonly WorkItemRow[]
  ): Promise<Settled> => {
    const failed = (reason: string): Settled => {
      settleFailed(workspace, reason);
      return { kind: "failed", reason };
    };
    try {
      const closed = await closeSettled(workspace, items);
      return closed instanceof ElysiaStatus
        ? failed(closed.response.detail)
        : closed;
    } catch (error) {
      return failed(error instanceof Error ? error.message : String(error));
    }
  };
  /** Each archived workspace whose folder is being cleared ({@link closeLeftClones}), from its turn's start, done as the clearing ends however it ends: a cut again of it waits for that ({@link recut}). */
  const reclosing = new Map<string, Deferred.Deferred<void>>();
  /** When each archived workspace whose folder could not be cleared is next looked at ({@link closeLeftClones}). */
  const leftLooks = createSettleTries();
  /** Why each of those stays, as last logged: one line per change, not per look. */
  const leftStays = new Map<string, string>();
  /** The last reason each machine's folders could not be listed ({@link clonesOn}): one line per change, not per sweep. */
  const listFailures = new Map<string, string>();
  /**
   * The folders directly under machine `machineId`'s `~/.worktrees`, as its
   * machine lists them now ({@link CONTROL_WORKSPACE_CLONES}), read once per
   * sweep: what tells an archived workspace's clone left standing
   * ({@link closeLeftClones}) and an active one's copy gone
   * ({@link copyGone}). Undefined, logged once, when it could not list them.
   */
  const clonesOn = async (
    machineId: string
  ): Promise<ReadonlySet<MachinePath> | undefined> => {
    try {
      const folders = await call(machineId, CONTROL_WORKSPACE_CLONES, []);
      listFailures.delete(machineId);
      return new Set(
        folders.flatMap((folder) => {
          const path = db.machinePathOn(machineId, folder);
          return path instanceof MachinePathRefused ? [] : [path];
        })
      );
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      if (listFailures.get(machineId) !== reason) {
        listFailures.set(machineId, reason);
        console.warn(
          `[workspaces] ${machineName(db, machineId)} did not list its ~/.worktrees, so no archived workspace's clone there was looked for, and no active one's was found gone: ${reason}`
        );
      }
      return undefined;
    }
  };
  /**
   * What stands at archived `workspace`'s path out of the way (`left`). Its
   * own work went before the row said archived, but the row says nothing of
   * who wrote there since: a cut again that was cut short, a program, or a
   * session of the person's. So its machine judges it, clears what is its
   * own cut's and moves anything else whole to a folder of its own, which is
   * told here ({@link WorkspacesDeps.tellOfFound}). What it can't move, or
   * something works in, and a folder a session comes back to, stay, and this
   * throws why. Nothing is cut over it. False when its machine's agent is from
   * before this word: it refuses it, so nothing there was touched.
   */
  const clearLeft = async (workspace: WorkspaceRow): Promise<boolean> => {
    const { machineId, path } = workspace;
    const [held] = guestHolds(workspace);
    if (held) {
      throw new Error(workWords.stillStands(path, held.words));
    }
    const answer = await call(machineId, CONTROL_WORKSPACE_ARCHIVE, [
      {
        ...refOf(workspace),
        base: workspace.base,
        unlanded: "left",
        skip: [],
      } satisfies WorkspaceArchive,
    ]).catch((error: unknown) => {
      if (refusesArguments(error, CONTROL_WORKSPACE_ARCHIVE)) {
        return;
      }
      throw error instanceof MachineProblem && machineRefused(error)
        ? error.saying(workWords.stillStands(path, error.message))
        : error;
    });
    if (!answer) {
      return false;
    }
    const { found } = answer;
    console.log(
      `[workspaces] ${workspace.id} on ${machineName(db, workspace.machineId)}: archived, and a folder stood at ${workspace.path} again; ${found ? `it held ${found.holds} and was moved whole to ${found.at}` : "it is gone"}`
    );
    const [latest] = db.workItemsIn(workspace.id);
    if (found && latest) {
      const told = {
        ...found,
        from: path,
        machine: machineName(db, machineId),
        title: latest.title,
        ws: shortId(workspace.id),
      };
      tellOfFound(workerOf(latest), workspace.id, {
        folder: { machineId, path: found.at },
        headline: foundWords.headline(told.ws),
        toPerson: foundWords.yours(told),
        toSession: foundWords.notice(told),
      });
    }
    return true;
  };
  /** Whether a folder stands at archived `workspace`'s path now, by a listing asked for once its row said archived: one from before that names the clone its own archive was still to delete. */
  const standsAgain = async (workspace: WorkspaceRow): Promise<boolean> =>
    ownCopy(workspace) &&
    (await clonesOn(workspace.machineId))?.has(workspace.path) === true;
  /** {@link clearLeft}, when a folder stands there now ({@link standsAgain}). An older agent that cleared nothing judges its own cut as it cuts again, and refuses over anything else. */
  const clearStanding = async (workspace: WorkspaceRow): Promise<void> => {
    if (await standsAgain(workspace)) {
      await clearLeft(workspace);
    }
  };
  /**
   * Each archived workspace on `machineId` whose folder its machine still has
   * ({@link CONTROL_WORKSPACE_CLONES}) cleared in its turn ({@link
   * clearLeft}), its row as it is. `clones`, which the sweep read before it
   * retired others, says only which to look at: whether a folder stands there
   * is asked in that turn ({@link standsAgain}). By the sweep's own list, on
   * 2026-12-27, each workspace it had just retired was logged as having a
   * folder at its path still. An archive deletes the clone whole, so
   * whatever does stand there was written since, and would stand in the way
   * of a cut again. One being cut again is left to that cut; one a stage runs
   * in, cut again for an open by a hub that ended before it heard so, until
   * that stage sleeps; one that stays, for a while, less and less often
   * (settle-tries.ts), its reason logged once.
   */
  const closeLeftClones = async (
    machineId: string,
    clones: ReadonlySet<MachinePath>
  ): Promise<{ outcome: Settled; workspace: WorkspaceRow }[]> => {
    const done: { outcome: Settled; workspace: WorkspaceRow }[] = [];
    const archived = db.archivedWorkspacesAt(machineId, [...clones]);
    for (const left of archived.filter(ownCopy)) {
      if (
        workspaceTurns.isBusy(left.id) ||
        recutting.has(left.id) ||
        stageRuns(left.id, machineId) ||
        leftLooks.waits(left.id)
      ) {
        continue;
      }
      const reclose = Effect.gen(function* () {
        const [now] = db.workspacesNamed(left.id);
        if (now?.state !== "archived" || recutting.has(now.id)) {
          return { kind: "none" } satisfies Settled;
        }
        const cleared = Deferred.makeUnsafe<void>();
        reclosing.set(now.id, cleared);
        const stood = yield* Effect.tryPromise({
          try: async () => {
            if (!(await standsAgain(now))) {
              return false;
            }
            if (!(await clearLeft(now))) {
              const machine = machineName(db, now.machineId);
              throw new Error(
                workWords.stillStands(now.path, workWords.olderLeaves(machine))
              );
            }
            return true;
          },
          catch: (error) => error,
        }).pipe(
          Effect.ensuring(
            Effect.suspend(() => {
              reclosing.delete(now.id);
              return Deferred.succeed(cleared, undefined);
            })
          )
        );
        leftLooks.went(now.id);
        leftStays.delete(now.id);
        return (
          stood ? { kind: "retired", carry: null } : { kind: "none" }
        ) satisfies Settled;
      });
      const outcome = await lifetime.run(
        workspaceTurns.withLock(left.id, reclose).pipe(
          Effect.catch((error) =>
            Effect.sync((): Settled => {
              const reason =
                error instanceof Error ? error.message : String(error);
              leftLooks.stayed(left.id);
              if (leftStays.get(left.id) !== reason) {
                leftStays.set(left.id, reason);
                console.warn(
                  `[workspaces] ${left.id}: archived, and a folder at its path stays: ${reason}`
                );
              }
              return { kind: "failed", reason };
            })
          )
        )
      );
      done.push({ workspace: left, outcome });
    }
    return done;
  };
  /** The machines whose left folders are being cleared ({@link clearLeftFolders}), and when each is looked at again. */
  const clearing = new Set<string>();
  const clearedLooks = createSettleTries();
  /** The folders on each machine of no workspace the hub has a row of, as last said: one line per change. */
  const unknownFolders = new Map<string, string>();
  /**
   * What archived workspaces on `machineId` still have there by their ids,
   * their state and scratch dirs ({@link CONTROL_WORKSPACE_FOLDERS}), and
   * what those went on from that no session can any more ({@link hasNoneToGoOn}),
   * cleared off the sweep's step, one after another: its machine's archive
   * again, a `keep`, which reads first and deletes nothing that holds work.
   * An archive takes them all since 8f06420d84; on 2026-12-01 1,374 that
   * older ones had left took 3.8 GB. What a workspace needs to come back is in
   * its carry, never there. A folder of no workspace the hub has a row of is
   * left, and said in the log: a folder workspace's written files are in its
   * state dir. Looked at less and less often, up to once an hour, unless
   * someone `asked`.
   */
  const clearLeftFolders = async (
    machineId: string,
    asked: boolean
  ): Promise<void> => {
    if (clearing.has(machineId) || !(asked || !clearedLooks.waits(machineId))) {
      return;
    }
    const machine = machineName(db, machineId);
    const read = await call(machineId, CONTROL_WORKSPACE_FOLDERS, []).catch(
      (error: unknown) => {
        // An agent from before it is asked again once it is updated.
        if (!knowsNotControl(error, CONTROL_WORKSPACE_FOLDERS)) {
          console.warn(
            `[workspaces] ${machine} did not say which workspaces' state and scratch dirs it holds: ${error instanceof Error ? error.message : String(error)}`
          );
        }
      }
    );
    clearedLooks.stayed(machineId);
    if (!read) {
      return;
    }
    const rowsOf = (name: string): WorkspaceRow[] =>
      db.workspacesNamed(name).filter((row) => row.machineId === machineId);
    const making = db.workspaceCreatesOn(machineId).map(({ id }) => id);
    const names = [...read.states, ...read.scratch].filter(
      (name) => !making.some((id) => id.startsWith(name))
    );
    const unknown = names.filter((name) => rowsOf(name).length === 0).sort();
    const said = unknown.join(", ");
    if (said && unknownFolders.get(machineId) !== said) {
      console.log(
        `[workspaces] ${machine} holds the state or scratch dir of ${unknown.length} workspace(s) the hub has no row of, left as they are: ${namedAndMore(unknown)}`
      );
    }
    unknownFolders.set(machineId, said);
    const over = (read.begun ?? []).filter(({ id }) =>
      rowsOf(id).some(hasNoneToGoOn)
    );
    const left = names.flatMap((name) => {
      const rows = rowsOf(name);
      return rows.every((row) => row.state === "archived") ? rows : [];
    });
    if (left.length + over.length === 0) {
      return;
    }
    clearing.add(machineId);
    lifetime.fork(
      `clear left folders on ${machineId}`,
      Effect.forEach(left, (row) => clearFoldersOf(row.id), {
        discard: true,
      }).pipe(
        Effect.andThen(
          Effect.forEach(over, ({ id, path }) => clearBegunOf(id, path), {
            discard: true,
          })
        ),
        Effect.ensuring(Effect.sync(() => clearing.delete(machineId)))
      )
    );
  };
  /**
   * Whether put away `workspace` held nothing, and every session that worked
   * in it is deleted. What a folder had as such work began is read for its
   * session's sake alone, which goes on from what it had read there. Whoever
   * is sent there next, a retry of its item, has read nothing yet, so their
   * work begins with the folder as it is then ({@link recut}).
   */
  const hasNoneToGoOn = (workspace: WorkspaceRow): boolean =>
    workspace.state === "archived" &&
    workspaceOf(workspace).kind === "folderOverlay" &&
    workspace.carry === null &&
    cutOf(workspace) === null &&
    db.getInstancesByIds(
      db.workItemsIn(workspace.id).map(({ instanceId }) => instanceId)
    ).length === 0;
  /** What folder workspace `id` went on from, kept at `path` on its machine, gone in its turn, once nobody can go on from it then ({@link hasNoneToGoOn}). */
  const clearBegunOf = (id: string, path: string): Effect.Effect<void> =>
    workspaceTurns
      .withLock(
        id,
        Effect.tryPromise({
          try: async () => {
            const [now] = db.workspacesNamed(id);
            if (now?.id !== id || recutting.has(id) || !hasNoneToGoOn(now)) {
              return;
            }
            await call(now.machineId, CONTROL_REMOVE_FOLDER, [
              { kind: "carry", path } satisfies RemoveFolder,
            ]);
            console.log(
              `[workspaces] ${id} on ${machineName(db, now.machineId)}: what its folder had as its work began is gone from ${path}, as its sessions are deleted`
            );
          },
          catch: (error) => error,
        })
      )
      .pipe(
        Effect.catch((error) =>
          Effect.sync(() => {
            console.warn(
              `[workspaces] ${id}: what its folder had as its work began stays at ${path}, though its sessions are deleted: ${error instanceof Error ? error.message : String(error)}`
            );
          })
        )
      );
  /** Archived workspace `id`'s folders by its id gone from its machine, in its turn, once it is still archived then ({@link clearLeftFolders}). */
  const clearFoldersOf = (id: string): Effect.Effect<void> =>
    workspaceTurns
      .withLock(
        id,
        Effect.tryPromise({
          try: async () => {
            const [now] = db.workspacesNamed(id);
            if (
              now?.id !== id ||
              now.state !== "archived" ||
              recutting.has(id) ||
              isSessionFolder(now) ||
              // Its close takes its scratch dir too, a view's as a clone's, and ends what runs there.
              guestOf(now)
            ) {
              return;
            }
            // What a delegate left to hand in, had an older close not taken it.
            const kept = await keepScratchOutputs(now);
            if (kept instanceof ElysiaStatus) {
              console.warn(
                `[workspaces] ${id}: archived, and its state and scratch dirs stay: ${kept.response.detail}`
              );
              return;
            }
            if (isHostFolder(now)) {
              await onHostScratch(
                now,
                CONTROL_HOST_SCRATCH_REMOVE,
                [{ id }],
                undefined
              );
              return;
            }
            const { held } = await call(
              now.machineId,
              CONTROL_WORKSPACE_ARCHIVE,
              [
                {
                  ...refOf(now),
                  base: now.base,
                  unlanded: "keep",
                } satisfies WorkspaceArchive,
              ]
            );
            console.log(
              held
                ? `[workspaces] ${id} on ${machineName(db, now.machineId)}: archived, and what is there of it is left: it holds ${holdingWords(held)}`
                : `[workspaces] ${id} on ${machineName(db, now.machineId)}: archived, and its state and scratch dirs, left there, are gone`
            );
          },
          catch: (error) => error,
        })
      )
      .pipe(
        Effect.catch((error) =>
          Effect.sync(() => {
            console.warn(
              `[workspaces] ${id}: archived, and its state and scratch dirs could not be cleared: ${error instanceof Error ? error.message : String(error)}`
            );
          })
        )
      );
  /** The ended items, each with its end, whose sessions' work each workspace's settle last ended ({@link endLeftWork}): once per set, not per sweep. */
  const workEndedFor = new Map<string, string>();
  /** The last failure each workspace's {@link endLeftWork} logged: one line per change, not per sweep. */
  const workEndFailures = new Map<string, string>();
  /**
   * A WORKSPACE WHOSE ITEMS HAVE ALL ENDED RUNS NOTHING BUT WHAT A LANDING
   * RUNS OR AN ARTIFACT SHOWS. Settled while an awake session of its items is
   * all that holds it (`holds`, {@link holdsOf}), or, on
   * Linux, a session of other work beside them there, whose own goes on, its machine ends what
   * those sessions left running in its boundary (core
   * {@link CONTROL_WORKSPACE_WORK_END}: agent boundary/work.ts `endSessionWork`,
   * as an interrupt and a stop do), once per set of ended items; the
   * boundary and the sessions run on, so a handoff resumes one there. Not
   * while its landing runs ({@link WorkspacesDeps.landingRuns}), an artifact shows what it serves
   * ({@link servedHold}: once it holds no more, the next settle ends it),
   * a project's folder is inside it ({@link placesIn}), or a message or
   * continuation is on its way to one of its sessions (its new turn's work
   * is not left work). Why: a done delegate stays awake until it is at rest
   * (login-moves.ts `sleepFinished` then puts it to sleep), or for its idle half
   * hour while its session is kept warm, and until it slept what its
   * commands left ran on; on 2026-10-24 its parent was told to end three
   * pids it left, already gone by the time it looked.
   */
  const endLeftWork = (
    workspace: WorkspaceRow,
    items: readonly WorkItemRow[],
    holds: readonly WorkspaceHold[]
  ): void => {
    const [first] = holds;
    const machineFacts = db.machineFactsOf(workspace.machineId);
    // Told apart there by the session's name in each process's environment,
    // which Linux shows whole (agent boundary/work.ts `sessionWork`). macOS
    // withholds it for Apple's own programs, so what another session runs
    // beside the delegate could be taken for the delegate's.
    const apart =
      machineFacts !== undefined && machinePlatform(machineFacts) === "linux";
    if (
      !first ||
      holds.some(
        ({ kind }) => !(kind === "attached" || (kind === "guest" && apart))
      )
    ) {
      return;
    }
    const hold = first.words;
    const sessions = new Set(items.map((item) => item.instanceId));
    const awake = db
      .getInstancesByIds([...sessions])
      .filter((row) => row.status === "running")
      .map((row) => row.id);
    const ended = items
      .map((item) => `${item.id}@${item.endedAt?.getTime() ?? 0}`)
      .sort()
      .join(" ");
    if (awake.length === 0 || workEndedFor.get(workspace.id) === ended) {
      return;
    }
    workEndedFor.set(workspace.id, ended);
    const machine = machineName(db, workspace.machineId);
    console.log(
      `[workspaces] ${workspace.id} on ${machine}: ${workWords.workEnding(awake, hold)}`
    );
    const asked: WorkspaceWorkEnd = { id: workspace.id, instanceIds: awake };
    lifetime.fork(
      `end left work ${workspace.id}`,
      Effect.tryPromise({
        try: () =>
          call(workspace.machineId, CONTROL_WORKSPACE_WORK_END, [asked]),
        catch: (error) => error,
      }).pipe(
        Effect.match({
          onSuccess: () => {
            workEndFailures.delete(workspace.id);
          },
          onFailure: (error) => {
            // Asked again at the next settle.
            if (workEndedFor.get(workspace.id) === ended) {
              workEndedFor.delete(workspace.id);
            }
            const reason =
              error instanceof Error ? error.message : String(error);
            if (workEndFailures.get(workspace.id) !== reason) {
              console.warn(
                `[workspaces] ${workspace.id} on ${machine}: ${workWords.workNotEnded(reason)}`
              );
            }
            workEndFailures.set(workspace.id, reason);
          },
        })
      )
    );
  };
  /**
   * THE end of a workspace's life (schema.ts `WorkspaceState`). An active
   * delegate's workspace whose items have all ended is closed on its machine
   * ({@link closeWorkspace}, a `keep`) once nothing holds it ({@link holdsOf}):
   * archived when its clone holds nothing that is nowhere else, held with
   * what it holds otherwise. A hold defers it to the event that ends the hold
   * (its session asleep or ended, the artifact gone), or the sweep's next
   * look (workspace-retire.ts); held only by its awake sessions, what they
   * left running there ends meanwhile ({@link endLeftWork}). Its sessions are
   * not ended: each is asleep or gone already, and a handoff to one goes on
   * in a clone cut again ({@link recut}). `clones`, the folders its machine listed this sweep, tells a
   * copy gone ({@link copyGone}).
   */
  const settle = async (
    id: string,
    clones?: ReadonlySet<string>
  ): Promise<Settled> => {
    const [workspace] = db.workspacesNamed(id);
    if (workspace?.state !== "active") {
      return { kind: "none" };
    }
    const member = workspaceOf(workspace);
    const items = db.workItemsIn(workspace.id);
    if (member.kind === "hostFolder") {
      return await settleHost(workspace, items);
    }
    if (!settlable(workspace, items)) {
      return { kind: "none" };
    }
    const holds = holdsOf(workspace, items, clones);
    const [hold] = holds;
    if (hold) {
      endLeftWork(workspace, items, holds);
      if (hold.kind === "guest") {
        tellOfGuest(workspace, items);
      }
      return { kind: "deferred", hold: hold.words };
    }
    return await closeOrFail(workspace, items);
  };
  /**
   * A host-scope workspace settled ({@link settle}): it has no clone, so
   * nothing of it closes on its machine but its scratch dir (agent
   * host-scratch.ts). Once its items have all ended and nothing holds it (a
   * landing that still runs, a session attached or about to be woken, a
   * continuation under way, an artifact it serves still owed:
   * {@link holdsOf}; the sweep settles it again while one does), what is in
   * its `$TMPDIR/outputs/` is kept in its project's folder
   * ({@link keepScratchOutputs}), its machine removes the scratch dir, and
   * its row is archived, as a repository's is once its work is over. The
   * folder it ran in is the machine's own and stays; the one a run the hub
   * started was cut retires as any session's does (own-folder-settle.ts). A handoff, a follow-up
   * or a continuation to its session files it active again ({@link recut});
   * that session's next spawn makes its scratch dir again. On 2026-11-22,
   * 666 host-scope rows on one machine were still active, their 722 items
   * long ended: a settled one stayed active, and the sweep read one only
   * while a hold kept it.
   */
  const settleHost = async (
    workspace: WorkspaceRow,
    items: readonly WorkItemRow[]
  ): Promise<Settled> => {
    if (!settlable(workspace, items)) {
      return { kind: "none" };
    }
    const holds = holdsOf(workspace, items);
    const [hold] = holds;
    if (hold) {
      // Held only by its awake sessions, what they left running on the host
      // ends meanwhile, as a clone's left work does: no boundary holds a
      // host-scope delegate's leftovers, which stayed up past its item and
      // had it sweep for them by hand.
      endLeftWork(workspace, items, holds);
      return { kind: "deferred", hold: hold.words };
    }
    const stays = (reason: string): Settled => {
      settleFailed(workspace, reason);
      return { kind: "failed", reason };
    };
    try {
      const closed = await closeHost(workspace);
      return closed instanceof ElysiaStatus
        ? stays(closed.response.detail)
        : { kind: "retired", carry: null };
    } catch (error) {
      return stays(error instanceof Error ? error.message : String(error));
    }
  };
  /**
   * A host-scope workspace closed, its work over ({@link settleHost}) or
   * cleared by hand ({@link archiveNow}): what is in its
   * `$TMPDIR/outputs/` kept first ({@link keepScratchOutputs}), which says
   * where, then its scratch dir gone from its machine and its row archived.
   * While a file there can't be kept it stays, and the answer says why.
   */
  const closeHost = async (workspace: WorkspaceRow) => {
    const kept = await keepScratchOutputs(workspace);
    if (kept instanceof ElysiaStatus) {
      return kept;
    }
    await onHostScratch(
      workspace,
      CONTROL_HOST_SCRATCH_REMOVE,
      [{ id: workspace.id }],
      undefined
    );
    settleWent(workspace);
    const archived =
      db.updateWorkspace(workspace.id, {
        state: "archived",
        boundaryPid: null,
      }) ?? workspace;
    workspaceChanged?.(archived);
    console.log(
      `[workspaces] ${workspace.id} on ${machineName(db, workspace.machineId)}: a host-scope delegate's folder ${workspace.path}, archived: its items have ended, its scratch dir removed, its outputs kept`
    );
    const closed: ArchivedWorkspace = {
      workspace: archived,
      carry: null,
      outputs: kept,
    };
    return closed;
  };
  /**
   * Each workspace's turn: a step runs after every step queued before it,
   * before any queued after. A step is anything that closes the workspace's
   * boundary on its machine or reads its clone through it: its settle, its
   * archive, the bundle a `from` cut takes of it, a read of what it holds
   * on no remote ({@link unlandedOf}). On 2026-10-17 a read ran git through
   * a boundary that the workspace's settle was closing, and failed. A step
   * never takes its own workspace's turn again.
   */
  const workspaceTurns = makeKeyedLock();
  const inWorkspaceTurn = <T>(id: string, work: () => Promise<T>): Promise<T> =>
    workspaceTurns.run(id, work);
  /** Workspaces whose turn now runs work going on in them ({@link goOnIn}): its own send waits on no settle. */
  const goingOn = new Set<string>();
  /**
   * Whether workspace `id`'s turn may be retiring it: a step runs or waits
   * there (its settle among them), and the step running is not work going
   * on in it ({@link goOnIn}), which retires nothing. A send to its session
   * meanwhile waits for that turn ({@link retiredFor}).
   */
  const turnMayRetire = (id: string): boolean =>
    workspaceTurns.isBusy(id) && !goingOn.has(id);
  /** Workspace `id` made ready for work to go on in it, in its turn: as it stands ({@link asItStands}), or made again when it is retired ({@link recut}), and whether it was; undefined when there is no such row. */
  const readyIn = async (id: string) => {
    const now = await asItStands(id);
    if (now instanceof ElysiaStatus) {
      return now;
    }
    const cut = now !== undefined && recuttable(now);
    const workspace = now && cut ? await recut(now) : now;
    return workspace instanceof ElysiaStatus ? workspace : { cut, workspace };
  };
  /**
   * Session `instanceId`'s workspace `workspaceId` cut again in its turn,
   * after whatever runs there, if it is retired by then ({@link recut}):
   * one wait per session ({@link recutWaits}), so nothing when one already
   * waits for it.
   */
  const recutInTurn = (instanceId: string, workspaceId: string) => {
    if (recutWaits.has(instanceId)) {
      return;
    }
    recutWaits.add(instanceId);
    return inWorkspaceTurn(workspaceId, async () => {
      const ready = await readyIn(workspaceId);
      return ready instanceof ElysiaStatus ? ready : undefined;
    }).finally(() => recutWaits.delete(instanceId));
  };
  /**
   * Item `itemId`'s workspace `workspaceId` held for a continuation of its
   * session ({@link continuing}, {@link holdsOf}) until the answered
   * release, which only its first call ends; released, the workspace
   * settles as it stands.
   */
  const holdForContinuation = (
    itemId: string,
    workspaceId: string
  ): (() => void) => {
    continuing.set(itemId, (continuing.get(itemId) ?? 0) + 1);
    let released = false;
    return () => {
      if (released) {
        return;
      }
      released = true;
      const left = (continuing.get(itemId) ?? 1) - 1;
      if (left > 0) {
        continuing.set(itemId, left);
      } else {
        continuing.delete(itemId);
      }
      // Held no longer by this, it settles as it stands.
      settleSoon(workspaceId);
    };
  };
  /**
   * A settle queued in its workspace's turn and not yet begun: every caller
   * meanwhile shares its outcome. Not a cache, and not a join: the entry
   * goes as the settle begins, so one asked while it runs is one more after
   * it.
   */
  const settleQueued = new Map<string, Deferred.Deferred<Settled>>();
  /**
   * THE way a workspace is settled ({@link settle}), in its turn: asked while
   * one runs, one more runs after it, shared by every caller asking before
   * it begins. The events, the sweep and a read of what the workspace holds
   * all come here. Never rejects. `clones`: the sweep's list of its
   * machine's folders ({@link clonesOn}).
   */
  const settling = (
    id: string,
    clones?: ReadonlySet<string>
  ): Effect.Effect<Settled> =>
    Effect.suspend(() => {
      const queued = settleQueued.get(id);
      if (queued !== undefined) {
        return Deferred.await(queued);
      }
      // Queued before its turn is asked for: a turn nothing runs in begins
      // at once, in this step, and takes the entry out as it begins.
      const shared = Deferred.makeUnsafe<Settled>();
      settleQueued.set(id, shared);
      return workspaceTurns
        .withLock(
          id,
          Effect.suspend(() => {
            settleQueued.delete(id);
            return Effect.tryPromise({
              try: () => settle(id, clones),
              catch: (error) => error,
            });
          })
        )
        .pipe(
          Effect.catch((error) =>
            Effect.sync((): Settled => {
              const reason =
                error instanceof Error ? error.message : String(error);
              console.warn(`[workspaces] ${id}: its settle failed: ${reason}`);
              return { kind: "failed", reason };
            })
          ),
          Effect.onExit((exit) => Deferred.done(shared, exit))
        );
    });
  /** The promise edge of {@link settling}. */
  const settleNow = (
    id: string,
    clones?: ReadonlySet<string>
  ): Promise<Settled> => lifetime.run(settling(id, clones));
  /** {@link settling}, off the caller's step. */
  const settleSoon = (id: string): void => {
    soon(() => {
      lifetime.fork(`settle ${id}`, settling(id));
    });
  };
  /** A session with a process whose folder is in `workspace`'s own copy, whatever started it: reading the copy on its machine ends what CawCo runs there, and one may have been started in a clone that stood held for weeks. */
  const workingIn = (workspace: WorkspaceRow) => {
    const roots = rootsOf(workspace);
    return db
      .listInstancesOn(workspace.machineId)
      .find(
        ({ cwd, status }) =>
          ATTACHED.has(status) &&
          roots.some((root) => cwd === root || cwd.startsWith(`${root}/`))
      );
  };
  /** Whether a timed look reads `workspace` again now: not one that could not be made again, whose starter was told so once, and which only a person, or a session it is to decide, lets go. */
  const looksAgain = (workspace: WorkspaceRow): boolean =>
    !(workspace.holding?.notBack || heldLooks.waits(workspace.id));
  /**
   * A held workspace whose items have all ended looked at again, once
   * nothing holds it ({@link holdsOf}), less and less often
   * (settle-tries.ts). One whose starter will never decide it
   * ({@link startedByNoOne}) is closed with its unique work in a carry
   * ({@link closeSettled}): on 2026-11-15, 19 such sat held on one machine,
   * 16 of them a routine's runs, each told to no one. Any other stays held
   * for its starter, and retires by itself once nothing in it is unique any
   * more, its work landed from elsewhere or none of the delegate's left on
   * the machine. Three rows made before d5e176a0ea stood held for six weeks
   * on what their first reading said (2026-12-25). A reading that fails
   * (the person's own shell stands in the clone) leaves it held, told to no
   * one: nothing was asked of it.
   */
  const lookAtHeld = async (
    id: string,
    asked: boolean,
    clones?: ReadonlySet<string>
  ): Promise<Settled> => {
    const [workspace] = db.workspacesNamed(id);
    if (workspace?.state !== "held") {
      return { kind: "none" };
    }
    const items = db.workItemsIn(workspace.id);
    if (!(settlable(workspace, items) && (asked || looksAgain(workspace)))) {
      return { kind: "none" };
    }
    const [hold] = holdsOf(workspace, items, clones);
    if (hold) {
      return { kind: "deferred", hold: hold.words };
    }
    const working = workingIn(workspace);
    if (working) {
      return { kind: "deferred", hold: `session ${working.id} works in it` };
    }
    const noOne = startedByNoOne(workspace, items);
    const looked = noOne
      ? await closeOrFail(workspace, items)
      : await readAgain(workspace, items);
    if (looked.kind === "retired") {
      heldLooks.went(id);
      return looked;
    }
    if (
      heldLooks.stayed(id).count === 1 &&
      looked.kind === "failed" &&
      !noOne
    ) {
      console.warn(
        `[workspaces] ${id} on ${machineName(db, workspace.machineId)}: held, and not read again: ${looked.reason}`
      );
    }
    return looked;
  };
  /** Held `workspace` closed if nothing in it is unique any more ({@link closeSettled}), its failure answered and counted against nothing. */
  const readAgain = async (
    workspace: WorkspaceRow,
    items: readonly WorkItemRow[]
  ): Promise<Settled> => {
    try {
      const closed = await closeSettled(workspace, items);
      return closed instanceof ElysiaStatus
        ? { kind: "failed", reason: closed.response.detail }
        : closed;
    } catch (error) {
      return {
        kind: "failed",
        reason: error instanceof Error ? error.message : String(error),
      };
    }
  };
  /**
   * The folder a deleted session left behind settled in its turn: closed
   * once nothing holds it ({@link settle}), and read again while it is held,
   * less and less often (settle-tries.ts), as no session is left to say its
   * work went elsewhere.
   */
  const settleLeft = async (id: string): Promise<Settled> => {
    const outcome = await inWorkspaceTurn(id, async (): Promise<Settled> => {
      const [now] = db.workspacesNamed(id);
      if (now?.state !== "held") {
        return await settle(id);
      }
      const [hold] = holdsOf(now, []);
      return hold
        ? { kind: "deferred", hold: hold.words }
        : await closeOrFail(now, []);
    });
    if (outcome.kind === "held") {
      heldLooks.stayed(id);
    }
    return outcome;
  };
  /**
   * {@link settle} for each active workspace on `machineId`, one after
   * another, host-scope ones last ({@link settleHost}), then each held one
   * looked at again ({@link lookAtHeld}), then each archived one whose clone
   * is still there closed again ({@link closeLeftClones}), and what else
   * archived ones left there cleared ({@link clearLeftFolders}): the sweep's look
   * (workspace-retire.ts), its machine's folders listed once for all of
   * them ({@link clonesOn}); and each session's own folder
   * (own-folder-settle.ts), those deleted sessions left behind among the
   * workspaces ({@link settleLeft}). A timed look passes over a workspace whose last
   * settle failed until its wait is over ({@link settleFailed}); a look
   * someone `asked` for tries it now. Answers each one's outcome.
   */
  const settleOn = async (
    machineId: string,
    asked: boolean
  ): Promise<SettledOn> => {
    const done: SettledOn["workspaces"] = [];
    const clones = await clonesOn(machineId);
    // Something runs in its turn now, or its last settle failed and its
    // wait is not over: a later look settles it.
    const passedOver = (workspace: WorkspaceRow): boolean =>
      workspaceTurns.isBusy(workspace.id) ||
      recutting.has(workspace.id) ||
      (!asked && settleFailures.waits(workspace.id));
    const look = async (
      rows: readonly WorkspaceRow[],
      settled: (id: string) => Promise<Settled>
    ): Promise<void> => {
      for (const workspace of rows) {
        if (!passedOver(workspace)) {
          done.push({ workspace, outcome: await settled(workspace.id) });
        }
      }
    };
    await look(db.activeWorkspacesOn(machineId), (id) => settleNow(id, clones));
    await look(db.hostWorkspacesOn(machineId), (id) => settleNow(id, clones));
    await look(
      db.ownFolders.left(machineId).filter((one) => asked || looksAgain(one)),
      settleLeft
    );
    await look(
      db
        .heldWorkspaces()
        .filter((one) => one.machineId === machineId && !isSessionFolder(one)),
      (id) => inWorkspaceTurn(id, () => lookAtHeld(id, asked, clones))
    );
    if (clones) {
      done.push(...(await closeLeftClones(machineId, clones)));
      await clearLeftFolders(machineId, asked);
    }
    return {
      folders: await ownFolders.settleOn(machineId, asked, clones),
      workspaces: done,
    };
  };
  /**
   * Workspace `id` read again, off the caller's step and in its turn, now
   * that commits it held are on its base branch, through a workspace cut from
   * it (landing-run.ts `vouchLanded`) or its pull request ({@link pullMerged}): held, it is closed again with those left out
   * ({@link landedFrom}), and retires when they were all it held; active, its
   * settle reads it the same way. A held one that something still holds
   * ({@link holdsOf}: an artifact showing what it serves among them) is not
   * closed again: it stays held, as every retirement waits for that hold,
   * until it is cleared.
   */
  const resettleSoon = (id: string): void => {
    const [workspace] = db.workspacesNamed(id);
    if (workspace?.state === "active") {
      settleSoon(id);
      return;
    }
    if (workspace?.state !== "held") {
      return;
    }
    const again = async (): Promise<void> => {
      const [now] = db.workspacesNamed(id);
      if (now?.state !== "held") {
        return;
      }
      const [held] = holdsOf(now, db.workItemsIn(now.id));
      const hold = held?.words;
      if (hold) {
        console.log(
          `[workspaces] ${now.id} on ${machineName(db, now.machineId)}: its work is on its base now, and it stays held: ${hold}`
        );
        return;
      }
      const closed = await closeWorkspace(now, "keep", handedOver(now));
      if (closed instanceof ElysiaStatus) {
        console.warn(
          `[workspaces] ${now.id} on ${machineName(db, now.machineId)}: its work is on its base now, and it was not closed: ${closed.response.detail}`
        );
        return;
      }
      if (closed.held || closed.missing) {
        return;
      }
      console.log(
        `[workspaces] ${now.id} on ${machineName(db, now.machineId)}: retired, its work on its base now and nothing else of it anywhere but on its remote`
      );
    };
    lifetime.fork(
      `resettle ${id}`,
      workspaceTurns.withLock(
        id,
        Effect.tryPromise({ try: again, catch: (error) => error })
      )
    );
  };
  /** A folder workspace's view or copy ({@link folderCopyNow}), as a field; none for any other. */
  const copyIn = async (
    workspace: WorkspaceRow
  ): Promise<Pick<Unlanded, "copy">> => {
    const copy = await folderCopyNow(workspace);
    return copy ? { copy } : {};
  };
  /**
   * What workspace `id` holds on no remote, in its turn
   * ({@link inWorkspaceTurn}), so no close of its boundary runs meanwhile.
   * Its settle comes first ({@link settle}): a workspace nothing holds any
   * more is closed there and read as the settle recorded it, held with what
   * it holds, or archived, holding nothing anywhere but its remote. Only one
   * something still holds (a live item, an attached session, a preview) is
   * read now, by git inside its boundary, which that hold keeps up; never
   * waiting (a paused machine or a busy folder throws machine-pause.ts `WouldWait`).
   * Undefined for one archived or gone. Throws the
   * machine's words when git cannot say.
   */
  const unlandedOf = (
    id: string
  ): Promise<Omit<Unlanded, "live"> | undefined> =>
    inWorkspaceTurn(id, async () => {
      await settle(id);
      const [workspace] = db.workspacesNamed(id);
      if (
        !workspace ||
        workspace.state === "archived" ||
        isHostFolder(workspace) ||
        isSessionFolder(workspace)
      ) {
        return;
      }
      const ofFolder = await copyIn(workspace);
      if (isHeld(workspace)) {
        const { dirty, stashes, ahead } = workspace.holding;
        return {
          workspaceId: id,
          changed: dirty + stashes,
          dirty,
          ahead,
          ...ofFolder,
        };
      }
      // A folder's unlanded work is its change set (agent layer.ts).
      if (workspaceOf(workspace).kind === "folderOverlay") {
        const changes = await call(
          workspace.machineId,
          CONTROL_WORKSPACE_CHANGES,
          [refOf(workspace)]
        );
        const changed = changes.changed.length;
        return {
          workspaceId: id,
          changed,
          dirty: changed,
          ahead: 0,
          ...ofFolder,
        };
      }
      const skip = handedOver(workspace).map(
        (path) => ` ${shellQuote(`:(exclude,literal)${path}`)}`
      );
      const lines = (name: string): string =>
        `{ [ -z "$${name}" ] || printf '%s\\n' "$${name}"; } | wc -l`;
      // Every branch of origin taken first, as its machine reaches it (core
      // own-commits.ts): a commit another workspace pushed to a branch this
      // clone never fetched is on a remote. One that can't be is said in the
      // log, and the refs the clone has are read, which only ever counts more.
      await call(workspace.machineId, CONTROL_WORKSPACE_ORIGIN, [
        refOf(workspace),
      ]).catch((error: unknown) =>
        console.warn(
          `[workspaces] ${id}: origin's branches were not fetched before its unlanded commits were read, so some counted may have landed: ${error instanceof Error ? error.message : String(error)}`
        )
      );
      // Then the counts on the first three lines;
      // then, each after a line of its own, the newest commit subjects on no
      // remote and the outputs folder.
      const read = await command(
        workspace.machineId,
        workspace.path,
        `${SAFE_GIT_SHELL}a=$( ${ownCommitsShell(workspace.base || undefined, landedFrom(id))} ) && s=$(git status --porcelain${skip.length > 0 ? ` -- .${skip.join("")}` : ""}) && t=$(git stash list) && echo "$a" && ${lines("s")} && ${lines("t")} && echo ${READ_PART} && git log -${SUBJECTS_READ} --format=%s HEAD --not --remotes && echo ${READ_PART} && { ${SCRATCH_OUTPUTS_LIST}; }`,
        undefined,
        refOf(workspace),
        { noWait: true }
      );
      const [counts = "", subjects = "", outputs = ""] = read.stdout.split(
        `${READ_PART}\n`
      );
      const [ahead, dirty, stashes] = counts.trim().split(SPACES).map(Number);
      if (
        read.exitCode !== 0 ||
        [ahead, dirty, stashes].some((count) => !Number.isInteger(count))
      ) {
        throw new Error(
          `git in workspace ${id} on ${machineName(db, workspace.machineId)} said: ${(read.stderr || read.stdout).trim() || `exit ${read.exitCode}`}`
        );
      }
      return {
        workspaceId: id,
        changed: dirty + stashes,
        dirty,
        ahead,
        clone: {
          subjects: subjects.split("\n").filter(Boolean),
          outputs: scratchOutputsOf(outputs).map((one) => one.path),
        },
      };
    });
  /**
   * What keeps a clone from being archived, as the problem: a live item
   * there, a session of other work in it ({@link guestOf}), a project's folder inside it (even with `discard`: a discard lets
   * go of the clone's own work, never a project's folder there), or what it
   * serves that waits on the person, unless he decided it goes anyway; the
   * archive ends anything else it serves ({@link waitingFrom}).
   */
  const archiveBlocked = (
    workspace: WorkspaceRow,
    refused: WaitingWords | undefined
  ) => {
    const live = db
      .workItemsIn(workspace.id)
      .find((item) => LIVE.has(item.state));
    if (live) {
      return problem(409, {
        code: "workspace-archive-live",
        detail: `Workspace ${shortId(workspace.id)} has a live work item: ${live.title} (${shortId(live.id)}) is ${live.state}. Stop it before archiving the workspace.`,
      });
    }
    const stopped = guestStops(workspace);
    if (stopped) {
      return stopped;
    }
    const places = placesIn(workspace);
    if (places) {
      return problem(409, {
        code: "workspace-archive-holds-places",
        detail: `Workspace ${shortId(workspace.id)} was not archived and nothing was deleted: ${places}. Delete or move that, then archive it again.`,
      });
    }
    return stoppedWhileWaiting(workspace, refused);
  };
  /**
   * Who was told that a workspace would not come back as it is once it is cleared, and
   * what it held then: the same ask again clears it all the same, as a second
   * call to a cold session is delivered (delegation-actions.ts
   * `repeatOfRefused`). Bounded, oldest gone first: one told and forgotten is
   * told once more.
   */
  const toldForGood = new Set<string>();
  const forGoodKey = (by: string, workspace: WorkspaceRow): string =>
    `${by}:${workspace.id}:${workspace.holding ? holdingWords(workspace.holding) : ""}`;
  /** Keeps that `by` was told so of `workspace`, as its row holds it now. */
  const tellForGood = (by: string, workspace: WorkspaceRow): void => {
    const [oldest] = toldForGood;
    if (oldest !== undefined && toldForGood.size >= 256) {
      toldForGood.delete(oldest);
    }
    toldForGood.add(forGoodKey(by, workspace));
  };
  /** The sessions of `workspace`'s items ended, waited on while each machine holds its stop: a machine that never confirms leaves the workspace active, and the answer says so. */
  const endSessionsOf = async (workspace: WorkspaceRow) => {
    const stops = await Promise.allSettled(
      [
        ...new Set(db.workItemsIn(workspace.id).map((item) => item.instanceId)),
      ].map((instanceId) => end(instanceId))
    );
    const unconfirmed = stops.flatMap((stop) =>
      stop.status === "rejected"
        ? [
            stop.reason instanceof Error
              ? stop.reason.message
              : String(stop.reason),
          ]
        : []
    );
    return unconfirmed.length > 0
      ? problem(409, {
          code: "workspace-archive-unconfirmed",
          detail: `Workspace ${shortId(workspace.id)} stays ${workspace.state}: ${unconfirmed.join(" ")} Retry once its machine has ended it.`,
        })
      : undefined;
  };
  /**
   * The `archive` method's work, in the workspace's turn: the workspace read
   * as it stands then. `clears`, with what it holds saved to a carry
   * ({@link closeWorkspace}), asked by `by` (a session's id, or the person).
   */
  const archiveNow = async (
    needle: string,
    { by, clears }: { by: string; clears: boolean },
    /** Its refusal while what it serves waits on the person ({@link waitingFrom}); none when the person decided it goes anyway. */
    refused: WaitingWords | undefined
  ) => {
    const workspace = namedWorkspace(needle);
    if (workspace instanceof ElysiaStatus) {
      return workspace;
    }
    if (workspace.state === "archived") {
      return problem(409, {
        code: "workspace-archived-already",
        detail: `Workspace ${shortId(workspace.id)} is already archived.`,
      });
    }
    /** Why it did not go: `held`, what it holds, and once that it could not be made again ({@link tellForGood}). */
    const stayed = (row: WorkspaceRow, held: HeldWork) => {
      if (clears && held.notBack) {
        tellForGood(by, row);
      }
      return problem(409, {
        code: "workspace-holds-work",
        detail: holdsWorkWords(held, clears),
      });
    };
    const blocked = archiveBlocked(workspace, refused);
    if (blocked) {
      return blocked;
    }
    const skip = handedOver(workspace);
    const unconfirmed = await endSessionsOf(workspace);
    if (unconfirmed) {
      return unconfirmed;
    }
    if (isHostFolder(workspace)) {
      return await closeHost(workspace);
    }
    const closed = await closeWorkspace(
      workspace,
      clears ? "carry" : "keep",
      skip,
      {
        by,
        ifBack: !(clears && toldForGood.delete(forGoodKey(by, workspace))),
      }
    );
    if (closed instanceof ElysiaStatus) {
      return closed;
    }
    return closed.held ? stayed(closed.workspace, closed.held) : closed;
  };
  /**
   * Whether a workspace is retired and may be cut again: archived, and a
   * host-scope delegate's (nothing is cut: its row is filed active again,
   * {@link reopenHost}), a folder's (made again of the folder as it is,
   * with the files it had changed when they went to a carry), or one whose
   * machine said where its clone's HEAD was as it
   * deleted it ({@link closeWorkspace}): on a branch of its remote, or in
   * its carry (`head.carry`). One with no such word (a clone already
   * gone, a folder that was no clone, a retirement before the hub kept it,
   * one cleared before 2026-12-26 by hand)
   * is not: any other commit could leave its commits behind.
   */
  const recuttable = (workspace: WorkspaceRow): boolean => {
    const member = workspaceOf(workspace);
    if (workspace.state !== "archived") {
      return false;
    }
    if (member.kind === "hostFolder") {
      return true;
    }
    // No delegate goes on in it; a session resumed there cuts it again itself (launches.ts `ownFolderOf`).
    if (member.kind === "sessionFolder") {
      return false;
    }
    const head = cutOf(workspace);
    return member.kind === "folderOverlay"
      ? workspace.carry === null || head !== null
      : head !== null && (workspace.carry === null || head.carry !== undefined);
  };
  /**
   * Where a retired workspace is made again ({@link cutAgainAt}), read from
   * its row. A folder workspace that retired before 2026-12-25 kept its carry
   * alone, as one discarded before 2026-12-26 did: told apart by its items,
   * which a retirement carries off ({@link carriesOff}, {@link startedByNoOne}).
   */
  const cutOf = (
    workspace: WorkspaceRow
  ): WorkspaceCut | FolderRemake | null => {
    if (workspaceOf(workspace).kind !== "folderOverlay") {
      return headOf(workspace);
    }
    const kept = remakeOf(workspace);
    if (kept) {
      return kept;
    }
    const items = db.workItemsIn(workspace.id);
    return workspace.carry &&
      (carriesOff(items) || startedByNoOne(workspace, items))
      ? { carry: workspace.carry }
      : null;
  };
  /** What retired `workspace` is made again as ({@link recut}), or was just now. */
  const reopenedAs = (workspace: WorkspaceRow): Reopened => {
    if (isHostFolder(workspace)) {
      return { kind: "host", folder: workspace.path };
    }
    const copy = folderCopyOf(workspace);
    return copy
      ? { kind: "folder", copy, hasFiles: !!cutOf(workspace)?.carry }
      : { kind: "clone" };
  };
  /**
   * How work that goes on in `workspace` finds it, as whoever sends it on is
   * told ({@link retiredFor}): with the machine named that has to be updated
   * before it has its files again ({@link folderCopyNow}), which is asked of
   * one that is there to answer.
   */
  const reopening = async (workspace: WorkspaceRow): Promise<Reopening> => {
    if (workspace.state !== "archived") {
      return { kind: "stands" };
    }
    const as = reopenedAs(workspace);
    if (as.kind !== "folder" || !as.hasFiles || !online(workspace.machineId)) {
      return as;
    }
    return { ...as, copy: (await folderCopyNow(workspace)) ?? as.copy };
  };
  /** Why an archived workspace is not cut again ({@link recuttable}), in words. */
  const archivedWords = (workspace: WorkspaceRow): string => {
    const missing =
      workspace.putAway?.lost && missingOf(workspace, workspace.putAway);
    if (missing) {
      return `its workspace ${shortId(workspace.id)} can't be made again. ${missing}`;
    }
    if (workspace.carry) {
      return workWords.discarded(
        shortId(workspace.id),
        workspace.carry,
        machineName(db, workspace.machineId),
        folderCopyOf(workspace)
      );
    }
    const taker = db
      .workspacesCutFrom(workspace.id)
      .find((cut) => cut.cutFromLanded === true);
    if (taker) {
      return `its workspace ${shortId(workspace.id)} retired: its work went on in workspace ${shortId(taker.id)}, cut from it, which landed it, so it is not cut again; workspace ${shortId(taker.id)} is where that work goes on.`;
    }
    if (workspace.headUnread !== null) {
      return workWords.headUnread(shortId(workspace.id));
    }
    return `its workspace ${shortId(workspace.id)} retired with no word of the commit its clone was on, so it is not cut again: a cut anywhere else could leave its commits behind.`;
  };
  /**
   * Cuts a workspace on `machineId` ({@link CONTROL_WORKSPACE_CREATE}, its
   * `[cwd, id, projectId, account, at, first, begins]`). The project's folder is made
   * first (project-folder.ts `makeProjectFolder`), so the boundary has it from
   * its first start, and the folder's first use does not hand the boundary
   * over to a second one. Every cut, new ({@link openWorkspace}) or again
   * ({@link recut}), goes through here.
   */
  const cutOn = async (
    machineId: string,
    args: [
      cwd: string,
      id: string,
      projectId: string | null,
      account: string | null,
      at: WorkspaceCut | FolderRemake | null,
      first: WorkspaceFirstSession | null,
      begins: boolean,
    ]
  ) => {
    const [, , projectId] = args;
    if (projectId) {
      const made = await makeProjectFolder(projectId);
      if (made instanceof ElysiaStatus) {
        return made;
      }
    }
    // The machine's answer read as a checkout before anything is filed: a
    // kind of workspace this build does not know (a newer agent's) is none
    // it can land, so the cut is refused, its words saying so.
    const read = WorkspaceCheckoutSchema.safeParse(
      await call(machineId, CONTROL_WORKSPACE_CREATE, args)
    );
    return read.success
      ? read.data
      : {
          unread: `${machineName(db, machineId)} cut a workspace this hub cannot read, so nothing was filed: ${z.prettifyError(read.error)}`,
        };
  };
  /** What a cut that did not go says: its machine is paused, or the project's folder could not be made. */
  /** A cut whose answer did not read as a checkout ({@link cutOn}): refused, nothing filed. */
  const cutUnread = (detail: string) =>
    problem(502, { code: "workspace-cut-unread", detail });
  /**
   * {@link cutOn} for a cut again: an answer that does not read is refused
   * ({@link cutUnread}). A machine whose agent is from before 2026-12-26
   * refuses a folder workspace's carry before it runs anything, and so is
   * the cut, until it is updated: a view without the files the delegate had
   * changed is not the workspace. A cut its agent's own end cut short is
   * asked once more: the agent that answers for it is back, and clears what
   * that one left before it cuts (agent workspace.ts `clearUnfinished`).
   */
  const recutOn = async (
    machineId: string,
    args: Parameters<typeof cutOn>[1]
  ) => {
    const [, , , , at] = args;
    const cut = () => cutOn(machineId, args);
    const again = (error: unknown) => {
      if (
        error instanceof MachineProblem &&
        error.message === AGENT_RESTARTED_MID_REQUEST
      ) {
        return cut();
      }
      throw error;
    };
    const checkout = await cut()
      .catch(again)
      .catch((error: unknown) => {
        if (
          at &&
          !("commit" in at) &&
          refusesArguments(error, CONTROL_WORKSPACE_CREATE)
        ) {
          throw new Error(
            workWords.olderAgentKeeps(machineName(db, machineId), at.carry)
          );
        }
        throw error;
      });
    return "unread" in checkout ? cutUnread(checkout.unread) : checkout;
  };
  type NotCut =
    | Exclude<
        Awaited<ReturnType<typeof cutOn>>,
        WorkspaceCheckout | { unread: string }
      >
    | ReturnType<typeof cutUnread>
    | NonNullable<ReturnType<typeof notPaused>>;
  /** Each workspace's cut under way ({@link recut}): one at a time, every caller sharing it. */
  const recuts = makeJoin<string, WorkspaceRow | NotCut, unknown>();
  /** The workspaces a cut again is under way for ({@link recuts}), from its start to its end. */
  const recutting = new Set<string>();
  /**
   * A retired workspace ({@link recuttable}) cut again on its machine, at the
   * same path (a function of its id) with the same id and branch, at the
   * commit its clone's HEAD was on when it retired
   * ({@link CONTROL_WORKSPACE_CREATE}'s `at`), never its default branch's
   * tip: on 2026-10-17 a clone whose landing was stopped while queued came
   * back at main, without its own commit. Its machine has that commit in the
   * workspace's carry, whatever became of the branch it was on, with
   * everything else the clone held; it refuses one it finds nowhere. Its boundary is started on the account
   * its latest item's session's next launch runs on ({@link
   * WorkspacesHub.launchesOn}): its delegate goes on in the same
   * session, on its transcript, in the same folder. Filed active again, one
   * of its project's places. Of the files a `.gitignore` covers, those a
   * tool makes again stay gone (installed dependencies, build outputs), and
   * so does its scratch dir. CawCo installs
   * nothing (the owner, 2026-10-18); the next message handed to its session
   * opens with the hub's line saying the folder is new and what could not be
   * put back (its row's `movedUntold`, work-items.ts `movedTold`), whichever path goes on there (a handoff, a
   * follow-up, a retry or a continuation), so it sets up what it needs. One
   * cut at a time per workspace; every caller shares it.
   * `onCut` runs in the step that files it active, before anything else
   * can settle it: what wakes its session there.
   */
  /**
   * What a workspace made again could not get back, for its delegate to be
   * told: what its machine names, with what an earlier cut again left that
   * nobody was told of yet (a design opened from it cuts it with no message),
   * each where it still is.
   */
  const leftBehind = (
    workspace: WorkspaceRow,
    checkout: WorkspaceCheckout
  ): CarryLeft[] => {
    // Word for word: an older hub, between an update rolled back and the
    // next, keeps of an entry what it knows, and these it knows.
    const settled = new Set(
      (checkout.settled ?? []).map(({ at, what, why }) =>
        JSON.stringify([at, what, why])
      )
    );
    const untold = untoldLeft(workspace.movedUntold).filter(
      ({ at, what, why }) => !settled.has(JSON.stringify([at, what, why]))
    );
    return distinct([...untold, ...(checkout.left ?? [])]);
  };
  /**
   * What a workspace made again records: active, its new boundary, and how
   * it was made again, for its delegate to be told. Its carry stays on the
   * row: what its starter was told of ({@link toldCarried}), and still on
   * its machine.
   */
  const recutRecord = (
    workspace: WorkspaceRow,
    checkout: WorkspaceCheckout,
    head: WorkspaceCut | FolderRemake | null
  ): Partial<WorkspaceRow> => {
    const left = leftBehind(workspace, checkout);
    const told = {
      ...(head?.carry ? { carry: head.carry } : {}),
      ...(left.length > 0 ? { left } : {}),
    };
    return {
      state: "active",
      cutAt: new Date(),
      boundaryPid: checkout.boundaryPid,
      base: checkout.base,
      tmp: checkout.tmp,
      movedUntold:
        head && "commit" in head
          ? {
              kind: "recut",
              branch: head.branch,
              commit: head.commit,
              ...told,
              ...(checkout.restored ? { restored: checkout.restored } : {}),
              ...(checkout.ignoredBack ? { ignoredBack: true as const } : {}),
            }
          : {
              kind: "remade",
              folder: workspace.repoRoot,
              ...told,
              ...(checkout.conflicts?.length
                ? { conflicts: checkout.conflicts }
                : {}),
            },
    };
  };
  /** The log line of a workspace made again. */
  const recutLine = (
    workspace: WorkspaceRow,
    head: WorkspaceCut | FolderRemake | null
  ): string =>
    head && "commit" in head
      ? `[workspaces] ${workspace.id} on ${machineName(db, workspace.machineId)}: cut again at ${workspace.path}, at ${shortSha(head.commit)} on ${head.branch}, where its clone was when it retired, for its delegate to go on`
      : `[workspaces] ${workspace.id} on ${machineName(db, workspace.machineId)}: made again of ${workspace.repoRoot} as it is now${head?.carry ? ` with the files in its carry ${head.carry}` : ""}, for its delegate to go on`;
  /**
   * A settled host-scope workspace ({@link settleHost}) filed active again
   * for its session to go on: nothing is cut, its folder is the machine's
   * own and still there, and the session's next spawn makes its scratch dir
   * again (agent host-scratch.ts).
   */
  const reopenHost = (
    workspace: WorkspaceRow,
    onCut?: () => void
  ): WorkspaceRow => {
    const again =
      db.updateWorkspace(workspace.id, { state: "active" }) ?? workspace;
    onCut?.();
    workspaceChanged?.(again);
    console.log(
      `[workspaces] ${workspace.id} on ${machineName(db, workspace.machineId)}: a host-scope delegate's folder ${workspace.path}, active again for its delegate to go on`
    );
    return again;
  };
  /**
   * Refuses `checkout`, what a workspace cut again came to, when it is not
   * the workspace: a folder workspace whose folder is a repository (made one
   * since, or a workspace of before d5e176a0ea) gets a clone of that, never a
   * view again. The one just made holds nothing yet, and goes.
   */
  const requireRemade = async (
    workspace: WorkspaceRow,
    checkout: WorkspaceCheckout,
    head: WorkspaceCut | FolderRemake | null
  ): Promise<void> => {
    const path = cutPath(workspace.machineId, checkout.path);
    if (
      path === workspace.path &&
      !(isFolderOverlay(workspace) && checkout.kind === "repo")
    ) {
      return;
    }
    await call(workspace.machineId, CONTROL_WORKSPACE_ARCHIVE, [
      { id: workspace.id, path, unlanded: "unmade" } satisfies WorkspaceArchive,
    ]);
    throw new Error(
      workWords.notMadeAgain(
        shortId(workspace.id),
        workspace.repoRoot,
        head?.carry
      )
    );
  };
  const recut = (
    workspace: WorkspaceRow,
    onCut?: () => void
  ): Promise<WorkspaceRow | NotCut> => {
    // One under way is joined, whatever the row read now says.
    const underWay = recutting.has(workspace.id);
    if (isHostFolder(workspace) && !underWay) {
      return Promise.resolve(reopenHost(workspace, onCut));
    }
    const head = cutOf(workspace);
    if (
      !(head || underWay) &&
      workspaceOf(workspace).kind !== "folderOverlay"
    ) {
      return Promise.reject(
        new CutNever(
          `workspace ${shortId(workspace.id)}: ${archivedWords(workspace)}`
        )
      );
    }
    const cut = async (): Promise<WorkspaceRow | NotCut> => {
      const paused = notPaused(workspace.machineId);
      if (paused) {
        return paused;
      }
      await clearStanding(workspace);
      const [latest] = db.workItemsIn(workspace.id);
      const [session] = latest ? db.getInstancesByIds([latest.instanceId]) : [];
      const projectId = latest?.projectId ?? null;
      // Its delegate goes on in that session: its conversation resumed there,
      // or a new one when it had none yet.
      const first: WorkspaceFirstSession | null = session
        ? {
            instanceId: session.id,
            harness: session.harness,
            resume: session.sessionId ?? null,
          }
        : null;
      const checkout = await recutOn(workspace.machineId, [
        workspace.repoRoot,
        workspace.id,
        projectId,
        // The account its launch runs on, as the grant will name it, not
        // the row's: a resumed session whose launch moves it (a move owed
        // at its account's limit, the machine's own login moving in) found
        // its new boundary without that account and handed it over within
        // its first second (workspace 9eb7bb73, 2026-10-27 17:52:15).
        (session && launchesOn(workspace.machineId, session.id)) ?? null,
        head,
        first,
        hasNoneToGoOn(workspace),
      ]);
      if (checkout instanceof ElysiaStatus) {
        return checkout;
      }
      await requireRemade(workspace, checkout, head);
      // Those its record named, before the row says it is back: what it
      // serves may be one of them. One its carry brought back has them.
      const without = await giveMocks(
        workspace,
        projectId,
        workspace.mocksCommit
      );
      const again =
        db.updateWorkspace(workspace.id, {
          ...recutRecord(workspace, checkout, head),
          // Given none this time: its session's start asks again, and says so.
          ...(without ? { mocksCommit: null } : {}),
        }) ?? workspace;
      onCut?.();
      workspaceChanged?.(again);
      console.log(recutLine(workspace, head));
      return again;
    };
    /** Whether this call's start is the run: one that joins a cut under way hears it after. */
    let mine = false;
    const start = Effect.gen(function* () {
      mine = true;
      recutting.add(workspace.id);
      // A folder at its path being cleared: cut once that is done.
      const cleared = reclosing.get(workspace.id);
      if (cleared !== undefined) {
        yield* Deferred.await(cleared);
      }
      return yield* Effect.tryPromise({ try: cut, catch: (error) => error });
    }).pipe(Effect.ensuring(Effect.sync(() => recutting.delete(workspace.id))));
    return lifetime.run(
      recuts.run(workspace.id, start).pipe(
        Effect.tap((row) =>
          Effect.sync(() => {
            if (!mine && onCut && !(row instanceof ElysiaStatus)) {
              onCut();
            }
          })
        )
      )
    );
  };
  /**
   * THE ONE WAY WORK GOES ON IN A FINISHED ITEM'S WORKSPACE from outside
   * it (a handoff's inputs and its message, work-items.ts `handOff`; a
   * follow-up's inputs and its item, work-items.ts `startFollowUp`): in the
   * workspace's turn ({@link inWorkspaceTurn}), after any settle queued
   * before it; cut again first when it retired ({@link recut}); then `work`
   * on it as it stands then (undefined when there is no such row), in the
   * same step. So no settle retires it between the cut, what is written into
   * its scratch dir, and what holds it after: a send on its way to its
   * session ({@link holdsOf}), or an item filed live. A send `work`
   * makes waits on no settle ({@link turnMayRetire}). `cut` says whether it
   * was cut again here. Why: on 2026-11-05 a handoff's input was written
   * into a clone cut again outside its turn, with nothing holding it until
   * the handoff's message went as a second step; the message found the
   * workspace retired again and cut it again, and its session read the
   * message with no `$TMPDIR/inputs/`.
   */
  const goOnIn = <T>(
    id: string,
    work: (workspace: WorkspaceRow | undefined, cut: boolean) => Promise<T>
  ) =>
    inWorkspaceTurn(id, async () => {
      const ready = await readyIn(id);
      if (ready instanceof ElysiaStatus) {
        return ready;
      }
      const { cut, workspace } = ready;
      goingOn.add(id);
      try {
        return await work(workspace, cut);
      } finally {
        goingOn.delete(id);
      }
    });
  /**
   * Why an archived workspace that is not cut again ({@link recuttable})
   * can't come back for what it served, read as {@link archivedWords}
   * reads it: cleared with no word of where it is made again (its carry
   * alone is on its row), or retired with no head the hub can place (one before heads were
   * kept, or one kept unread).
   */
  const goneWhyOf = (workspace: WorkspaceRow): LostWhy => {
    const missing =
      workspace.putAway?.lost && missingOf(workspace, workspace.putAway);
    if (missing) {
      return { kind: "failed", why: missing.replace(FULL_STOP, "") };
    }
    return workspace.carry ? { kind: "discarded" } : { kind: "unrecorded" };
  };
  /**
   * The workspace what `workspace` served is opened in now: itself, or, when
   * it retired with no head because its work went on in a workspace cut
   * from it that landed it (its `cutFromLanded`), that one, followed on
   * while each is the same ({@link archivedWords}). None when the chain
   * ends nowhere (a loop, or a row gone).
   */
  const openedIn = (workspace: WorkspaceRow): WorkspaceRow => {
    const seen = new Set<string>([workspace.id]);
    let at = workspace;
    while (at.state === "archived" && !recuttable(at)) {
      const taker = db
        .workspacesCutFrom(at.id)
        .find((cut) => cut.cutFromLanded === true);
      if (!taker || seen.has(taker.id)) {
        return at;
      }
      seen.add(taker.id);
      at = taker;
    }
    return at;
  };
  /**
   * Why what workspace `id` served can't come back as it is opened, read
   * from the hub's records alone, before any open asks ({@link revive}'s
   * rule: the workspace it opens in, {@link openedIn}, stands, or is
   * archived and {@link recuttable}); null when it can. A cut again that
   * then fails is the open's to say. Read by every surface before it frames
   * such a preview (hub preview-unavailable.ts).
   */
  const wontComeBack = (id: string): LostWhy | null => {
    const [named] = db.workspacesNamed(id);
    if (!named) {
      return { kind: "unrecorded" };
    }
    const target = openedIn(named);
    return target.state !== "archived" || recuttable(target)
      ? null
      : goneWhyOf(target);
  };
  /**
   * Why cutting `workspace` again failed, for the person: its machine
   * away (it comes back once the machine answers), `origin` no longer
   * holding its commit (core `CutCommitGone`, server.ts `callMachine`), or
   * any other refusal in its machine's words.
   */
  const cutFailed = (workspace: WorkspaceRow, error: unknown): GoneWhy => {
    if (error instanceof MachineProblem) {
      const { problem: said } = error;
      if (said.status === 503 || error.message === MACHINE_DISCONNECTED) {
        return { kind: "offline" };
      }
      const head = headOf(workspace);
      if (said.response.code === CUT_COMMIT_GONE && head) {
        return { kind: "commit", branch: head.branch };
      }
      return { kind: "refused", why: said.response.detail };
    }
    return {
      kind: "refused",
      why: error instanceof Error ? error.message : String(error),
    };
  };
  /** Retired `now` cut again for a design being opened from it, in its turn ({@link revive}). */
  const cutForDesign = async (
    now: WorkspaceRow,
    moved: { moved?: true }
  ): Promise<Revived> => {
    goingOn.add(now.id);
    try {
      const cut = await recut(now);
      if (cut instanceof ElysiaStatus) {
        return {
          kind: "gone",
          why: { kind: "refused", why: cut.response.detail },
        };
      }
      console.log(
        `[workspaces] ${cut.id}: cut again for a design being opened from it`
      );
      return { kind: "here", workspace: cut, ...moved };
    } catch (error) {
      return { kind: "gone", why: cutFailed(now, error) };
    } finally {
      goingOn.delete(now.id);
    }
  };
  /**
   * THE ONE WAY A DESIGN WHOSE WORKSPACE WENT COMES BACK: the person opened
   * something workspace `id` serves (a design graph's stage, a served
   * preview's server) and its machine answered that the workspace is not
   * there (agent preview.ts `staged`, `gone`), or the hub used the stage of
   * an artifact it serves (an agent's artifact_read, a render, a write, a
   * warm-up: artifact-events.ts `stageRevived`). In the workspace's turn, after
   * any settle or cut queued before it, it is cut again at the version the
   * hub recorded as it retired ({@link recut}: same id, same path, its
   * carry's commits and uncommitted changes), the cut a handoff or follow-up
   * to a finished delegate makes; then held {@link STAGE_START_MS} while
   * the open starts its stage, which holds it from then until it sleeps
   * (`stageRuns`), and it retires again by the same rule as any workspace.
   * `toBuild`: for a design's build alone, which holds it itself
   * ({@link whileBuilt}).
   * A workspace whose work landed through a later one cut from it, with no
   * head of its own, is opened in that later one ({@link openedIn}, `moved`:
   * its caller moves the artifact's source there). The owner's pick on
   * 2026-11-22, "Comes back when you open it". Answers `here` when the
   * workspace is on its machine (active, held, or cut again now), or why it
   * can't come back ({@link GoneWhy}).
   */
  const revive = async (id: string, toBuild = false): Promise<Revived> => {
    const [named] = db.workspacesNamed(id);
    if (!named) {
      return { kind: "gone", why: { kind: "unrecorded" } };
    }
    const target = openedIn(named);
    const moved = target.id === named.id ? {} : { moved: true as const };
    const back = async (): Promise<Revived> => {
      let now: Awaited<ReturnType<typeof asItStands>>;
      try {
        now = await asItStands(target.id);
      } catch (error) {
        return { kind: "gone", why: cutFailed(target, error) };
      }
      if (now instanceof ElysiaStatus) {
        return {
          kind: "gone",
          why: { kind: "refused", why: now.response.detail },
        };
      }
      if (!now) {
        return { kind: "gone", why: { kind: "unrecorded" } };
      }
      if (now.state !== "archived") {
        return { kind: "here", workspace: now, ...moved };
      }
      if (!recuttable(now)) {
        return { kind: "gone", why: goneWhyOf(now) };
      }
      return await cutForDesign(now, moved);
    };
    return await inWorkspaceTurn(target.id, async (): Promise<Revived> => {
      const came = await back();
      // Whoever's cut it was: this open's stage has yet to start too.
      if (came.kind === "here" && !toBuild) {
        stageDueAt.set(came.workspace.id, Date.now());
      }
      return came;
    });
  };
  /** Whether `workspace` is made again before a send reaches its session: it is retired, a turn may be retiring it, or what stands of it is checked first ({@link unseen}). */
  const goneOrGoing = (workspace: WorkspaceRow): boolean =>
    recuttable(workspace) || turnMayRetire(workspace.id) || unseen(workspace);
  /**
   * Whether a send from `origin` to session `instanceId` reopens a finished
   * item whose workspace retired ({@link recuttable}), or is in a turn that
   * may be retiring it (its settle, run as its session fell asleep): from
   * one who may reopen it ({@link mayReopen}), to its workspace's latest
   * item. Such a send waits at the hub for that turn, and while the
   * workspace is cut again (work-items.ts `recutFor`).
   */
  const retiredFor = (instanceId: string, origin: NeutralOrigin): boolean => {
    const [row] = db.getInstancesByIds([instanceId]);
    const item = row?.workItemId ? db.workItem(row.workItemId) : undefined;
    if (!item || LIVE.has(item.state) || !mayReopen(item, origin)) {
      return false;
    }
    const [workspace] = db.workspacesNamed(item.workspaceId);
    return (
      workspace !== undefined &&
      goneOrGoing(workspace) &&
      db.workItemsIn(workspace.id)[0]?.id === item.id
    );
  };
  /** A held workspace filed active again: a follow-up, a retry or a handoff continues its work. */
  const continued = (workspace: WorkspaceRow): WorkspaceRow => {
    if (workspace.state !== "held") {
      return workspace;
    }
    const active =
      db.updateWorkspace(workspace.id, {
        state: "active",
        holding: null,
        heldAt: null,
      }) ?? workspace;
    landingCutOver(workspace);
    workspaceChanged?.(active);
    return active;
  };
  /**
   * The workspace a follow-up names, and the item before it there. Refused
   * while that workspace has a live item: one writer per checkout. Nothing
   * here awaits, so the check and the item work-items.ts `start` files after it are
   * one step — two follow-ups can never both pass it.
   */
  const claim = (needle: string) => {
    const workspace = namedWorkspace(needle);
    if (workspace instanceof ElysiaStatus) {
      return workspace;
    }
    // A retired one was cut again before this (work-items.ts `startFollowUp`).
    if (workspace.state === "archived") {
      return problem(409, {
        code: "workspace-continue-archived",
        detail: `Not continued: ${archivedWords(workspace)} Delegate without workspace to start a new one.`,
      });
    }
    const member = workspaceOf(workspace);
    if (member.kind === "hostFolder" || member.kind === "sessionFolder") {
      return problem(409, {
        code: "workspace-continue-host-folder",
        detail:
          member.kind === "sessionFolder"
            ? workWords.leftNotContinued(member.session, workspace.path)
            : `Workspace ${shortId(workspace.id)} is a host-scope delegate's folder ${workspace.path}, not a clone: continue its session with handoff, or delegate with host again.`,
      });
    }
    const items = db.workItemsIn(workspace.id);
    const live = items.find((item) => LIVE.has(item.state));
    if (live) {
      return problem(409, {
        code: "workspace-continue-live",
        detail: `Workspace ${shortId(workspace.id)} already has a live work item: ${live.title} (${shortId(live.id)}) is ${live.state}. A workspace runs one work item at a time; wait for its report, or delegate without workspace to start a new one.`,
      });
    }
    const claimed: {
      workspace: WorkspaceRow;
      previous: WorkItemRow | undefined;
    } = { workspace, previous: items[0] };
    return claimed;
  };
  /**
   * A follow-up's boundary, running before its item is filed: the machine
   * starts it again when it has gone (a reboot, a sessiond restart, a held
   * workspace's settle), or says why it cannot and the follow-up is
   * refused. A workspace that is missing or archived is left to
   * {@link claim}, which refuses it in its own words.
   */
  const boundaryUp = async (needle: string): Promise<void> => {
    const [workspace] = db.workspacesNamed(needle.trim());
    if (
      !workspace ||
      workspace.state === "archived" ||
      isHostFolder(workspace) ||
      isSessionFolder(workspace)
    ) {
      return;
    }
    const boundaryPid = await call(
      workspace.machineId,
      CONTROL_WORKSPACE_BOUNDARY,
      [refOf(workspace)]
    );
    db.updateWorkspace(workspace.id, { boundaryPid });
  };
  /**
   * The folder a delegate names (`cwd`), or its parent's, as a path on the
   * machine its workspace is cut on (db `machinePathOn`): refused with that
   * gate's sentence, a 400, before anything is cut.
   */
  const cwdOn = (machineId: string, raw: string) => {
    const path = db.machinePathOn(machineId, raw);
    return path instanceof MachinePathRefused
      ? problem(400, { code: "workspace-cwd-unfit", detail: path.message })
      : path;
  };
  /**
   * The folder a repository workspace's delegation was asked from (`raw`, on
   * its machine), when it is one inside the repository the workspace cloned:
   * its brief names it ({@link withWorkspaceLine}, core injected.ts
   * `WorkspacePlace.asked`), since the clone is cut at the repository's top
   * level and its session starts there.
   */
  const askedIn = (
    workspace: WorkspaceRow,
    raw: string
  ): { asked: string } | Record<string, never> => {
    if (workspace.kind !== "repo") {
      return {};
    }
    const path = db.machinePathOn(workspace.machineId, raw);
    return !(path instanceof MachinePathRefused) &&
      path.startsWith(`${workspace.repoRoot}/`)
      ? { asked: path }
      : {};
  };
  /** A path the machine reported about a clone it cut: absolute, or its refusal thrown. */
  const cutPath = (machineId: string, raw: string): MachinePath => {
    const path = db.machinePathOn(machineId, raw);
    if (path instanceof MachinePathRefused) {
      throw path;
    }
    return path;
  };
  /** Where what stood at a workspace's path that came to nothing was set aside on `machineId`, to follow why; "" when nothing was. */
  const foundIn = (
    found: FoundFolder | undefined,
    machineId: string
  ): string =>
    found
      ? ` ${foundWords.setAside({ ...found, machine: machineName(db, machineId) })}`
      : "";
  /** `workspace`, which came to nothing before anyone worked in it, archived: what is to be said of that, to follow why. */
  const archivedUnmade = async (workspace: WorkspaceRow): Promise<string> => {
    const closed = await closeWorkspace(workspace, "unmade");
    return closed instanceof ElysiaStatus
      ? ` It stays, its outputs not kept: ${closed.response.detail}`
      : foundIn(closed.found, workspace.machineId);
  };
  /**
   * What a refused workspace create says: the machine's words, `pending`
   * the discard's own failure when it did not go, `found` what it set aside. A machine that lacks what
   * a workspace needs (core workspace-needs.ts) refused before anything was
   * cut, and its words end in the install command alone, so they go on
   * whole, nothing after it; its discard, if it waits, is retried as every
   * other's is.
   */
  const createFailed = (
    machineId: string,
    id: string,
    reason: string,
    waited: string,
    { found, pending }: { found?: FoundFolder; pending?: string }
  ): string => {
    if (isWorkspaceNeedsRefusal(reason)) {
      if (pending) {
        console.warn(
          `[work-items] workspace ${id}, refused on ${machineName(db, machineId)} for what it lacks, is discarded when the machine next registers: ${pending}`
        );
      }
      return reason;
    }
    const failed = `Workspace create on ${machineName(db, machineId)} failed after ${waited}s: ${reason.replace(FULL_STOP, "")}.`;
    return pending
      ? `${failed} Discard of workspace ${id} is pending (${pending}); it will be retried when the machine next registers.`
      : `${failed} Workspace ${shortId(id)} was discarded; no clone or boundary was left.${foundIn(found, machineId)}`;
  };
  /**
   * A new workspace: the project's folder made ({@link cutOn}), then its
   * machine makes its private copy of the folder `cwd` is in, any folder
   * (agent layer.ts), and starts its boundary, and the hub files it.
   * `account` is the Claude account its first session launches on
   * (work-items.ts `ItemPlacement`), whose user layer the boundary reads from its
   * first start; `first` is that session ({@link WorkspaceFirstSession}),
   * whose spill folder it reads from then too, so its spawn hands the
   * boundary over to no second one.
   */
  const openWorkspace = async (
    createdBy: string,
    cwd: MachinePath,
    machineId: string,
    projectId: string | null,
    {
      account,
      first,
    }: {
      account?: string;
      first?: WorkspaceFirstSession;
    } = {}
  ) => {
    const id = crypto.randomUUID();
    db.beginWorkspaceCreate(id, machineId);
    opening.add(id);
    cutsAsked.set(id, { createdBy, gettingStores: false, machineId });
    if (projectId) {
      cuttingFor.set(id, { machineId, projectId });
    }
    const started = Date.now();
    /** The create let go of, and what it says of `reason`. */
    const letGo = async (reason: string): Promise<string> => {
      opening.delete(id);
      const waited = ((Date.now() - started) / 1000).toFixed(1);
      const gone = await lifetime.run(discardCreate(id, machineId)).then(
        (found) => (found ? { found } : {}),
        (discardError: unknown) => ({
          pending:
            discardError instanceof Error
              ? discardError.message
              : String(discardError),
        })
      );
      return createFailed(machineId, id, reason, waited, gone);
    };
    try {
      const checkout = await cutOn(machineId, [
        cwd,
        id,
        projectId,
        account ?? null,
        null,
        first ?? null,
        true,
      ]);
      if (checkout instanceof ElysiaStatus) {
        return problem(checkout.status, {
          code: "workspace-folder-unmade",
          detail: await letGo(checkout.response.detail),
        });
      }
      if ("unread" in checkout) {
        // The clone it cut is let go of on the machine, as any create that
        // did not file is ({@link discardCreate}).
        return cutUnread(await letGo(checkout.unread));
      }
      return db.createWorkspace({
        id,
        machineId,
        // Absolute as the machine cut them; the gate says so or refuses.
        repoRoot: cutPath(machineId, checkout.repoRoot),
        path: cutPath(machineId, checkout.path),
        branch: checkout.branch,
        base: checkout.base,
        kind: checkout.kind,
        boundaryPid: checkout.boundaryPid,
        tmp: checkout.tmp,
        state: "active",
        createdByInstanceId: createdBy,
      });
    } catch (error) {
      throw thrownAgain(
        error,
        await letGo(error instanceof Error ? error.message : String(error))
      );
    } finally {
      opening.delete(id);
      cutsAsked.delete(id);
      cuttingFor.delete(id);
    }
  };
  /** Each new workspace being cut ({@link openWorkspace}), by id: who waits for it, and whether its package stores are all it lacks. */
  const cutsAsked = new Map<
    string,
    { createdBy: string; gettingStores: boolean; machineId: string }
  >();
  /** A machine says how far a cut is. */
  const cutting = (
    machineId: string,
    { workspaceId }: WorkspaceCutFrame
  ): void => {
    const cut = cutsAsked.get(workspaceId);
    if (cut?.machineId === machineId) {
      cut.gettingStores = true;
    }
  };
  /** Whether every workspace being cut for session `instanceId` lacks its package stores alone. */
  const gettingStores = (instanceId: string): boolean => {
    const own = [...cutsAsked.values()].filter(
      (cut) => cut.createdBy === instanceId
    );
    return own.length > 0 && own.every((cut) => cut.gettingStores);
  };
  /**
   * Each workspace being cut for a project ({@link openWorkspace}), by id:
   * its machine and project, until it is filed or let go. Its machine asks
   * where the project's large files live as it cuts (agent host-lfs.ts),
   * before any item of it is filed ({@link holdsProjectOn}).
   */
  const cuttingFor = new Map<
    string,
    { machineId: string; projectId: string }
  >();
  /**
   * Whether `machineId` holds a delegate workspace of project `projectId`,
   * one of a project's places (Projects spec §5.1: "places[] (checkouts on
   * any machine, delegate workspaces)"): one being cut for it
   * ({@link cuttingFor}), or one active or held there whose items are the
   * project's. A host-scope row is the
   * machine's own folder, none of the project's.
   */
  const holdsProjectOn = (machineId: string, projectId: string): boolean => {
    if (
      [...cuttingFor.values()].some(
        (cut) => cut.machineId === machineId && cut.projectId === projectId
      )
    ) {
      return true;
    }
    const projectOf = (workspace: WorkspaceRow): boolean =>
      db.workItemsIn(workspace.id).some((item) => item.projectId === projectId);
    return [
      ...db.activeWorkspacesOn(machineId),
      ...db.heldWorkspaces().filter((one) => one.machineId === machineId),
    ].some((workspace) => !isHostFolder(workspace) && projectOf(workspace));
  };
  /**
   * The workspace a `delegate` call's `from` names, read and reached first
   * (work-item-calls.ts `workspaceNamed`, reach.ts `copy`): one with no
   * live item, whose clone is on its machine or can be cut again there
   * ({@link recuttable}). Refused in a sentence
   * naming what to do otherwise.
   */
  const fromSource = (needle: string) => {
    const named = db.workspacesNamed(handleId(needle));
    if (named.length > 1) {
      return problem(404, {
        code: "workspace-from-ambiguous",
        detail: `"${needle}" names ${named.length} workspaces. Pass the full workspace id as from.`,
      });
    }
    const [source] = named;
    if (!source) {
      return problem(404, {
        code: "workspace-from-unknown",
        detail: `No workspace "${needle}". Pass as from a workspace id from one of your delegates' results or reports.`,
      });
    }
    const items = db.workItemsIn(source.id);
    const member = workspaceOf(source);
    if (member.kind === "sessionFolder") {
      return problem(409, {
        code: "workspace-from-no-branch",
        detail: workWords.leftNotContinued(member.session, source.path),
      });
    }
    if (member.kind === "hostFolder" || member.kind === "folderOverlay") {
      return problem(409, {
        code: "workspace-from-no-branch",
        detail: `Workspace ${shortId(source.id)} has no branch to cut from: ${member.kind === "hostFolder" ? "it is a host-scope delegate's folder, not a clone" : `it worked on the folder ${source.repoRoot}, which is no git repository`}. Delegate without from.`,
      });
    }
    // A retired one comes back for its branch to be read ({@link opened}).
    if (source.state === "archived" && !recuttable(source)) {
      return problem(409, {
        code: "workspace-from-no-branch",
        detail: `Not started: ${archivedWords(source)} Delegate without from.`,
      });
    }
    const live = items.find((item) => LIVE.has(item.state));
    if (live) {
      return problem(409, {
        code: "workspace-from-live",
        detail: `Workspace ${shortId(source.id)} has a live work item, ${live.title} (${shortId(live.id)}), so its branch is still moving. Wait for its report, or stop it with stop_delegate, then delegate with from.`,
      });
    }
    return source;
  };
  /**
   * Held workspace `id` closed again after its branch was read, once nothing
   * holds it ({@link holdsOf}), as every other close of one waits: a design
   * graph's stage serving from it runs in the boundary the read joined, and
   * a close now would end that stage with it. The boundary closes by itself
   * once nothing runs in it (agent looks.ts `sweepQuiet`).
   */
  const closeRead = async (id: string): Promise<void> => {
    const [now] = db.workspacesNamed(id);
    if (now?.state !== "held") {
      return;
    }
    const [hold] = holdsOf(now, db.workItemsIn(now.id));
    if (hold) {
      console.log(
        `[workspaces] ${id}: its branch was read, and it stays open while held: ${hold.words}`
      );
      return;
    }
    const closed = await closeWorkspace(now, "keep", handedOver(now));
    if (closed instanceof ElysiaStatus) {
      console.warn(
        `[workspaces] ${id}: held again after its branch was read, and not closed: ${closed.response.detail}`
      );
    }
  };
  /**
   * Workspace `id` read by `work` in its turn. A held one's boundary,
   * started for that, is closed again however the read went, and the
   * workspace stays held. A retired one is cut again for it ({@link recut}),
   * and retires again by itself.
   */
  const opened = <T>(id: string, work: (source: WorkspaceRow) => Promise<T>) =>
    inWorkspaceTurn(id, async () => {
      // As it stands in its turn: a settle before it may have closed it.
      const ready = await readyIn(id);
      if (ready instanceof ElysiaStatus) {
        return ready;
      }
      const { cut, workspace: source } = ready;
      if (!source || source.state === "archived") {
        return problem(409, {
          code: "workspace-from-archived",
          detail: source
            ? `Its branch could not be read: ${archivedWords(source)}`
            : `The hub has no workspace ${id}.`,
        });
      }
      try {
        return await work(source);
      } finally {
        await closeRead(id);
        if (cut) {
          settleSoon(id);
        }
      }
    });
  /** The story files of workspace `sourceId` as they stand, given to `to`, whose session judges that work again. */
  const handMocks = async (
    to: WorkspaceRow,
    sourceId: string,
    projectId: string | null
  ) =>
    uiMocks.kept(projectId)
      ? await opened(sourceId, (source) => copyMocks(to, source, projectId))
      : undefined;
  /**
   * THE ONE WAY A COMMIT GOES FROM ONE CLONE TO ANOTHER: workspace
   * `sourceId`'s HEAD, or `commit` of it wherever its HEAD is by now, checked
   * out detached in the new `workspace`, on origin or not. What the new
   * clone lacks of it is bundled inside the source's boundary
   * ({@link CONTROL_WORKSPACE_BUNDLE}) and taken inside the new workspace's
   * own ({@link CONTROL_WORKSPACE_AT}); a commit its own cut brought is read
   * from no source. Every git step runs inside a boundary but the checkout
   * of the commit's tracked files, which the agent runs on its host with the
   * new workspace's boundary closed (agent workspace.ts `workspaceAt`), so a
   * commit that changes a path the boundary keeps has it written there and
   * none is dropped. The source's story files, which git ignores and no
   * commit has, come in the same opening of it ({@link copyMocks}); and who
   * made its commits is kept, which its own reflogs alone can say
   * (commit-makers.ts `handedIn`). Answers the commit, or why the source
   * could not be read.
   */
  const carryInto = async (
    workspace: WorkspaceRow,
    sourceId: string,
    projectId: string | null,
    commit?: string
  ) => {
    const asked = commit ? shellQuote(commit) : undefined;
    const read = await command(
      workspace.machineId,
      workspace.path,
      `${SAFE_GIT_SHELL}git rev-parse --verify HEAD${asked ? ` && { ! git merge-base --is-ancestor ${asked} HEAD 2>/dev/null || echo held; }` : ""}`,
      undefined,
      refOf(workspace)
    );
    if (read.exitCode !== 0) {
      throw new Error(
        (read.stderr || read.stdout).trim() || `exit ${read.exitCode}`
      );
    }
    const [has = "", held] = read.stdout.trim().split("\n");
    const ask: WorkspaceBundleAsk = { has, ...(commit ? { commit } : {}) };
    const made =
      commit && held && !uiMocks.kept(projectId)
        ? { head: commit, bundle: null }
        : await opened(sourceId, async (source) => {
            const bundled =
              commit && held
                ? { head: commit, bundle: null }
                : await call(source.machineId, CONTROL_WORKSPACE_BUNDLE, [
                    refOf(source),
                    source.base,
                    ask,
                  ]);
            await copyMocks(workspace, source, projectId);
            await commitMakers.handedIn(
              source,
              projectId,
              `origin/${source.base}`,
              (cmd) =>
                command(
                  source.machineId,
                  source.path,
                  `${SAFE_GIT_SHELL}${cmd}`,
                  undefined,
                  refOf(source)
                )
            );
            return bundled;
          });
    if (made instanceof ElysiaStatus) {
      return made;
    }
    const head = commit ?? made.head;
    await call(workspace.machineId, CONTROL_WORKSPACE_AT, [
      refOf(workspace),
      workspace.base,
      { head, bundle: made.bundle },
      sourceId,
    ]);
    return head;
  };
  /**
   * A new workspace's branch moved to `source`'s head ({@link carryInto})
   * and set there, still tracking the default branch. A move that fails
   * archives the new workspace, unworked, and throws why.
   */
  const cutFrom = async (
    workspace: WorkspaceRow,
    source: WorkspaceRow,
    projectId: string | null
  ) => {
    /** The workspace archived, unworked, and why it was not cut from `source`. */
    const unmade = async (why: string) => {
      const left = await archivedUnmade(workspace);
      return `Workspace ${shortId(workspace.id)} could not be cut from workspace ${shortId(source.id)}, so it was archived: ${why.replace(FULL_STOP, "")}.${left}`;
    };
    try {
      const head = await carryInto(workspace, source.id, projectId);
      if (head instanceof ElysiaStatus) {
        return problem(head.status, {
          code: SOURCE_UNREAD,
          detail: await unmade(
            `${head.response.detail} Delegate without from.`
          ),
        });
      }
      const branch = shellQuote(workspace.branch);
      const set = await command(
        workspace.machineId,
        workspace.path,
        `${SAFE_GIT_SHELL}git checkout --quiet -B ${branch} && git branch --quiet --set-upstream-to=${shellQuote(`origin/${workspace.base}`)} ${branch}`,
        undefined,
        refOf(workspace),
        // A checkout: one that left a path the boundary keeps other than
        // the commit has it fails, never passes with it dropped.
        { moves: head }
      );
      if (set.exitCode !== 0) {
        throw new Error(
          (set.stderr || set.stdout).trim() || `exit ${set.exitCode}`
        );
      }
      db.updateWorkspace(workspace.id, {
        cutFromWorkspace: source.id,
        cutFromCommit: head,
        cutFromLanded: false,
      });
    } catch (error) {
      throw thrownAgain(
        error,
        await unmade(error instanceof Error ? error.message : String(error))
      );
    }
  };
  /**
   * A new workspace's worktree moved to commit `at.commit` of workspace
   * `at.workspace`, detached, before its session starts ({@link carryInto}).
   * That workspace may be at work: the commit named is what comes, wherever
   * its branch goes meanwhile. One that fails archives the new workspace,
   * unworked: answered when the source is gone ({@link SOURCE_UNREAD}),
   * else thrown, as its machine's own cause when that is away
   * or silent, which asking again may find back, else as
   * {@link COMMIT_UNCARRIED}.
   */
  const detachNew = async (
    workspace: WorkspaceRow,
    at: { commit: string; workspace: string },
    projectId: string | null
  ) => {
    const unmoved = async (why: string) => {
      const left = await archivedUnmade(workspace);
      return `Workspace ${shortId(workspace.id)} could not be moved to ${shortSha(at.commit)} of workspace ${shortId(at.workspace)}, so it was archived: ${why.replace(FULL_STOP, "")}.${left}`;
    };
    try {
      const moved = await carryInto(
        workspace,
        at.workspace,
        projectId,
        at.commit
      );
      if (moved instanceof ElysiaStatus) {
        return problem(moved.status, {
          code: SOURCE_UNREAD,
          detail: await unmoved(moved.response.detail),
        });
      }
    } catch (error) {
      const words = await unmoved(
        error instanceof Error ? error.message : String(error)
      );
      throw error instanceof MachineProblem && error.problem.status !== 502
        ? thrownAgain(error, words)
        : new MachineProblem(
            problem(502, { code: COMMIT_UNCARRIED, detail: words })
          );
    }
  };

  return {
    claim,
    continued,
    recut,
    reopenedAs,
    reopening,
    recuttable,
    cwdOn,
    cutFrom,
    fromSource,
    cutting,
    gettingStores,
    openWorkspace,
    detachNew,
    handMocks,
    giveMocks,
    merged,
    mocksChanged,
    mocksTree,
    pullMerged,
    closeGateClones,
    goOnIn,
    namedWorkspace,
    boundaryUp,
    askedIn,
    settleSoon,
    settleFolderOf: ownFolders.settleFor,
    isHeld,
    onHostScratch,
    hostOutputs,
    outputRead,
    resettleSoon,
    retiredFor,
    goneOrGoing,
    asItStands,
    copyLost,
    standsThere,
    recutInTurn,
    holdForContinuation,
    inWorkspaceTurn,
    archivedWords,
    holdsProjectOn,
    heldWork,
    unlandedOf,
    revive,
    whileBuilt,
    openedIn,
    wontComeBack,
    settleOn,
    discardUnfiled,
    fileStage,
    archiveNow,
    folderCopyNow,
    closingAt,
    guestOf,
    waitingFrom,
    discardable,
  };
};

export type Workspaces = ReturnType<typeof createWorkspaces>;
