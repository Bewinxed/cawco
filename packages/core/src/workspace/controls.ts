/** The control verbs that cut, move and retire a workspace and what crosses its boundary, with their answers. */

import type { FolderWork } from "../folder-work";
import type { HarnessKind } from "../harness/kinds";
import type { HubRepoKey } from "../hub-repo";
import { WIRE_MESSAGE_LIMIT_BYTES } from "../wire";

/**
 * Makes a delegation workspace of any folder `cwd` (agent layer.ts): its
 * private copy of the folder (a view of it with private writes at its
 * real path on Linux, read again at each message, an APFS clone at `~/.worktrees/<name>-<id8>` on macOS),
 * and the workspace's boundary, which every shell command of its work items
 * runs inside. A repository's root ({@link WorkspaceKind} `repo`) starts on a
 * new branch `ws/<id8>` at its default branch as `origin` has it now
 * (fetched into the copy, never into the person's checkout), and its
 * `origin` is the repository's own remote; a repository with no `origin`
 * gets the hub's remote of `projectId` in the copy, with its default branch
 * pushed there (Projects spec §5.1: "A project with no outside remote gets
 * the hub as its remote"). Any other folder (`folder`) starts as it is, and
 * lands by its change set ({@link CONTROL_WORKSPACE_LAND}). The boundary starts reading the user layer
 * of `account`, the Claude account the workspace's first session launches
 * on, and that session's spill folder, `first` ({@link WorkspaceFirstSession}),
 * so that session's spawn hands it over to no new generation: the boundary
 * starts once. `at`, when given, cuts the branch at that commit instead
 * ({@link WorkspaceCut}): a retired workspace cut again at the same path for
 * its delegate to go on; a folder's is made again with its carry
 * ({@link FolderRemake}). `begins` is true for a workspace no work was ever
 * done in, or none that anyone is left to go on with (hub workspaces.ts
 * `hasNoneToGoOn`): what a folder has now is then what its work began with.
 * The hub
 * alone knows that; an agent of 0.1.17 or before put one away that held
 * nothing and left no word of it. Without it, as from a hub of before it was
 * said, nothing tells what the folder had, and its landing asks about each
 * path it changed.
 * Args `[cwd, workspaceId, projectId | null, account | null, at | null, first | null, begins]`;
 * answers {@link WorkspaceCheckout}. Machine-scoped; a git worktree (its
 * repository outside it) is refused, so is a repository with no `origin` and
 * no project, and so is a machine that cannot hold the boundary.
 */
export const CONTROL_WORKSPACE_CREATE = "workspaceCreate";

/**
 * The session a workspace is cut for ({@link CONTROL_WORKSPACE_CREATE}'s
 * `first`): the work item's session the hub spawns there next, on a first
 * cut and a cut again alike. Its machine places that session's spill folder
 * before the boundary starts. A Claude session that resumes its conversation
 * `resume` saves under that conversation's id; a new one under an id the
 * machine mints at the cut and keeps for that session's first launch alone.
 */
export interface WorkspaceFirstSession {
  readonly harness: HarnessKind;
  readonly instanceId: string;
  /** The conversation the session resumes there; null for a new one. */
  readonly resume: string | null;
}

/**
 * Where a workspace cut again is cut ({@link CONTROL_WORKSPACE_CREATE}'s
 * `at`): `commit`, the one its clone's HEAD was on when it retired, read by
 * its machine's archive ({@link WorkspaceArchived} `head`), and `branch`,
 * `origin`'s that held it then, its base when that did or when none did.
 * Never the base's tip: a landing stopped while queued leaves commits no
 * landing recorded, and a cut at the tip left them behind (2026-10-17).
 *
 * `carry`, the folder on its machine with what the workspace needs to come
 * back that `origin`'s base alone would not bring (agent carry.ts): its
 * commits, since any other branch may be deleted or pushed over while it is
 * away, and, for one whose unlanded work went to a carry as it retired (hub
 * workspaces.ts `settle`), that work. A carry of a build before 2026-12-25
 * names in `commit` where its HEAD built on `branch`; the HEAD it had is in
 * the carry.
 */
export interface WorkspaceCut {
  branch: string;
  carry?: string;
  commit: string;
}

/**
 * What a folder workspace is made again with ({@link CONTROL_WORKSPACE_CREATE}'s
 * `at`): `carry`, the folder on its machine with the files it had changed. It
 * has no commit to be cut at: it is made of the folder as it is now.
 */
export interface FolderRemake {
  carry: string;
}

/**
 * THE ONE MARK OF A CUT REFUSED FOR GOOD: waiting changes nothing of why, only
 * whoever asked can, by asking for something else or by putting it right and
 * asking again. The agent says so typed (core frames.ts `ControlRefusal`
 * `final`), and the hub asks for the cut no more (hub workspaces.ts `cutStop`):
 * what waited for it fails, in these words. Any other error of a cut is taken
 * for one that passes.
 */
export class CutNever extends Error {}

/**
 * A cut again ({@link WorkspaceCut}) refused because the commit its clone was
 * on when it retired is neither in its carry nor on its machine nor on
 * `origin`: one that retired before its commits were kept, whose branch is
 * gone from `origin` (a pull request's, deleted as it merged) or no longer
 * reaches it. Nothing brings that version back, so the agent's refusal says
 * so typed (core frames.ts `ControlRefusal` `commit-gone`), and the hub
 * tells the person why a design served from it can't come back (hub
 * workspaces.ts `revive`).
 */
export class CutCommitGone extends CutNever {}

/**
 * Makes a project's place a git repository on its machine when it is not one
 * yet, so a workspace can be cut from it: `git init -b main`, a `.gitignore`
 * naming everything left out, and one local commit as CawCo of every file
 * that is safe to keep in history (agent place-repo.ts says what is not).
 * Nothing is pushed and no remote is added. A place already in a git
 * repository is left as it is. Args `[path]`. Answers {@link PlaceRepo}.
 * Refused, with the reason, when the place is no folder, when what it would commit passes {@link PLACE_REPO_LIMIT_BYTES},
 * or when git fails. Machine-scoped.
 */
export const CONTROL_PLACE_REPO = "placeRepo";

/**
 * The top of the git checkout a folder is in, or null when it is in no
 * repository: the one reading a workspace's kind is chosen by (agent
 * repo-top.ts), asked by the hub before it reads what a place's work has
 * landed as (hub landed.ts). Reads only. Args `[path]`. Answers
 * `string | null`. Refused, naming the cause, when the folder is not there,
 * when it is in a repository git does not read as a checkout (its config
 * says bare, its `.git` unreadable), or when git can't tell. Machine-scoped.
 */
export const CONTROL_REPO_ROOT = "repoRoot";

/**
 * A folder of a project deleted for good removed from its machine (hub
 * project-delete.ts), the hub having held it to the project's own recorded
 * places first: a checkout CawCo made (`place`), or a carry one of its
 * workspaces left (`carry`, which must stand in the machine's carries dir).
 * The machine refuses a path that is not absolute, its root, its home or a
 * folder holding it, or anything in CawCo's own dirs, and a `place` unless
 * the folder there is still the one it made (agent made-folders.ts); a link
 * goes as the link. Args `[RemoveFolder]`; answers {@link FolderRemoved}.
 * Machine-scoped; only the hub sends it, once
 * {@link CONTROL_REMOVE_FOLDER_REFUSAL} let every removal of the delete go,
 * or for a carry that nothing can go on from ({@link WorkspaceFolders}
 * `begun`).
 */
export const CONTROL_REMOVE_FOLDER = "removeFolder";
export interface RemoveFolder {
  kind: "place" | "carry";
  path: string;
}
/** What {@link CONTROL_REMOVE_FOLDER} answers: false when nothing stood there. */
export interface FolderRemoved {
  removed: boolean;
}

/**
 * {@link CONTROL_REMOVE_FOLDER} asked, nothing removed: why the machine
 * would refuse it, by the one rule the removal itself runs (agent
 * remove-folder.ts), or null when it would go (nothing standing there goes
 * too). The hub asks it of every removal of a delete before the first runs.
 * A control of its own, so an agent that predates it answers it unknown
 * and removes nothing. Args `[RemoveFolder]`; answers `string | null`.
 * Reads only. Machine-scoped; only the hub sends it.
 */
export const CONTROL_REMOVE_FOLDER_REFUSAL = "removeFolderRefusal";

/**
 * Whether a folder stands at each of `paths` (a link to one counts), in
 * their order: what the hub reads of a checkout at each register, so a place
 * whose folder has gone is seen as missing (hub machine-commands.ts
 * `learnCheckout`). Reads only. Args `[paths]`; answers `boolean[]`.
 * Machine-scoped.
 */
export const CONTROL_FOLDERS_STAND = "foldersStand";

/**
 * What a machine says of the folder a new session is to start in: it lists
 * (`listed`), nothing stands there (`missing`: the start makes it, unless a
 * checkout's folder stood there), or it can't be read (`unreadable`). What
 * the hub reads of it before a dashboard start, at the press and in its
 * check (hub start-checks). Reads only. Args `[path]`; answers
 * {@link FolderState}. Machine-scoped.
 */
export const CONTROL_FOLDER_STATE = "folderState";
export type FolderState = "listed" | "missing" | "unreadable";

/**
 * What a machine can tell of a folder a project's checkout is to point at
 * (hub project-locate.ts, Locate folder): whether a folder stands at `path`,
 * whether it is the folder this machine last saw at the checkout's folder
 * `was` (by its identity on disk, kept each time {@link CONTROL_FOLDERS_STAND}
 * finds that folder standing: agent seen-folders.ts), and whether it holds
 * the copies CawCo placed for checkout `placeId` as they were placed (agent
 * fleet.ts). Reads only. Args `[FolderLookAsk]`; answers {@link FolderLook}.
 * Machine-scoped.
 */
export const CONTROL_FOLDER_LOOK = "folderLook";
export interface FolderLookAsk {
  path: string;
  placeId: string;
  was: string;
}
export interface FolderLook {
  /** It holds a copy CawCo placed for the checkout, as placed. */
  placed: boolean;
  /** It is the folder last seen at `was`; null: no folder was recorded there. */
  sameFolder: boolean | null;
  /** A folder stands at `path` (a link to one counts); false: nothing, or a file. */
  stands: boolean;
}

/**
 * The delegation workspace whose session made a folder (it is in the
 * workspace's clone or its scratch folder), by the machine's own
 * workspace records (agent workspace-records.ts `workspaceHolding`), or null
 * when none did. What a host-scope delegate's folder is refused for (hub
 * work-items.ts `startHost`). Reads only. Args `[path]`. Answers
 * `WorkspaceRef | null`. Machine-scoped.
 */
export const CONTROL_CLONE_HOLDING = "cloneHolding";

/** The most a place's first commit may weigh; a place past it stays a folder. */
// @limit measured: the largest place the fleet works in tracks 7,116 files of 238 MiB (cockpit, 2026-11-26)
export const PLACE_REPO_LIMIT_BYTES = 500 * 1024 * 1024;

/** One path a place's first commit leaves out, from the place's root, and why. */
export interface PlaceLeftOut {
  /** From the place's root; a folder ends with `/`. */
  path: string;
  why: string;
}

/** A file a place's first commit left out for its size alone, from the place's root. */
export interface PlaceLargeFile {
  bytes: number;
  path: string;
}

/** What {@link CONTROL_PLACE_REPO} found or did. */
export type PlaceRepo =
  /** Already in a git repository, whose root is `root`: nothing was done. */
  | { state: "checkout"; root: string }
  /** The repository was made and its first commit is `commit`. */
  | {
      state: "made";
      root: string;
      /** The first commit's id. */
      commit: string;
      /** Files the commit takes, its `.gitignore` among them. */
      files: number;
      bytes: number;
      /** Every path it takes, from the place's root. */
      staged: string[];
      leftOut: PlaceLeftOut[];
      /**
       * What of `leftOut` was left out for its size alone, core
       * `LARGE_FILE_BYTES` (move.ts) or more, nothing else keeping it out
       * (the folder's own ignore rules), biggest first: the session that
       * asked for the repository is told of each (hub repo-publish.ts).
       */
      large: PlaceLargeFile[];
    };

/**
 * Pushes a project's place, a git repository, to the hub's own remote of
 * the project, with this machine's credential: what `create_repo`
 * publishes from (hub project-settings.ts), so an outside service's token
 * never leaves the hub. A place with no origin gets the hub's remote as
 * its origin, as a workspace's cut gives it; one whose origin is anywhere
 * else is refused. Args `[path, projectId, dryRun?]`: a dry run reads what
 * would go (its branch, its commit, the files and bytes its tree holds)
 * and pushes nothing. Answers {@link PlacePush}. Machine-scoped.
 */
export const CONTROL_PLACE_PUSH = "placePush";

/**
 * What {@link CONTROL_PLACE_PUSH} read, or pushed. Refused, naming them,
 * when any commit the branch reaches holds text that reads as a credential
 * (agent secret-text.ts).
 */
export interface PlacePush {
  branch: string;
  bytes: number;
  commit: string;
  files: number;
  /**
   * The hub repository it went to (hub-repo.ts); on a dry run, which pushes
   * nothing, the one its origin names, absent for a place with no origin.
   */
  hub?: HubRepoKey;
  /** What stays out: every uncommitted path in the place the first commit's rules keep out, with why. */
  leftOut: PlaceLeftOut[];
  pushed: boolean;
  root: string;
}

/** Where {@link CONTROL_WORKSPACE_CREATE} put a workspace. */
export interface WorkspaceCheckout {
  /** The repository's default branch, which the copy starts from and lands on; empty for a folder. */
  base: string;
  /** The boundary's anchor: the process its commands join. */
  boundaryPid: number;
  /** `ws/<id8>` in a repository; empty for a folder. */
  branch: string;
  /**
   * A folder workspace made again with its carry: each file put back that the
   * folder has otherwise since, both versions. Absent when there is none, and
   * from an agent from before it was read.
   */
  conflicts?: WorkspaceConflict[];
  /** A cut again whose carry says what git ignored of the clone: all of that is back but for what `left` names. */
  ignoredBack?: true;
  kind: WorkspaceKind;
  /** A cut again: what of its carry could not be put back. Absent when all of it is. */
  left?: CarryLeft[];
  /** Where every work item of the workspace runs: the folder itself (Linux), or its clone (macOS). */
  path: string;
  /** The folder the workspace was made from: a repository's root, or any folder. */
  repoRoot: string;
  /** A cut again from a carry holding an uncommitted diff: whether it was laid on top ({@link CarryRestored}). */
  restored?: CarryRestored;
  /** Made again: the notes for an older build ({@link WorkspaceArchived} `forOlder`) that no longer hold, word for word, as `left` names all that did not come back. Absent when there is none, and from an agent of 0.1.23 or before. */
  settled?: CarryLeft[];
  /**
   * The workspace's scratch dir on its machine, its commands' `TMPDIR`
   * (`workspaceScratchDir`): where inputs for the delegate are copied.
   */
  tmp: string;
}

/**
 * What a repository's workspace cut again from its carry ({@link
 * WorkspaceCut} `carry`) made of the carry's uncommitted diff: `applied`, the patch, laid on its
 * HEAD (with `staged`, what of it was staged is again; without, its changes
 * are unstaged and its new files untracked); or `refused`, the patch,
 * left in the carry, and `why` in git's words, which name each file.
 */
export type CarryRestored =
  { applied: string; staged?: true } | { refused: string; why: string };

/** Something a carry holds that its workspace cut again did not get back: `what` it is, `why`, and `at`, where it is on the machine. */
export interface CarryLeft {
  at: string;
  what: string;
  why: string;
}

/**
 * What a workspace was made from: a repository's root, which lands by git
 * (rebase onto its base, push), or any other folder, which
 * lands by its change set ({@link CONTROL_WORKSPACE_LAND}).
 */
export type WorkspaceKind = "repo" | "folder";

/** One path of a folder workspace's change set, relative to its folder. */
export interface ChangedPath {
  change: "write" | "delete";
  path: string;
}

/** One version of a file a conflict shows: its text, or what it is when it is no text. */
export type ChangeVersion =
  | { kind: "text"; text: string }
  | { kind: "binary" | "large"; bytes: number }
  | { kind: "link"; target: string }
  | { kind: "folder" | "gone" };

/**
 * A path the delegate changed that its folder changed too since the
 * delegate's start: both versions, the person's (`yours`, the folder as it
 * is now) and the delegate's, with no base to merge from.
 */
export interface WorkspaceConflict {
  /** Whether the folder's version is another than the delegate was shown before. Absent when it is not, and from an agent of before it was told. */
  again?: true;
  delegate: ChangeVersion;
  /** The permissions of each version, a file in both, where they differ. Absent where they don't, and from an agent of before it was told. */
  modes?: { delegate: number; yours: number };
  path: string;
  /** Whether nothing changed there, but the folder's disk has no way to put a file there, or take one away, that is sure to replace nothing: handing in again comes to the same. Absent when it has, and from an agent of before it was told apart. */
  stuck?: true;
  /** Whether the folder changed there at all since the delegate's start isn't known, or whether it had the file: nothing on its machine says how the folder was then. Absent when it is known, and from an agent of before it was told apart. */
  unsure?: true;
  yours: ChangeVersion;
}

/** A folder workspace's change set against its folder as it is now ({@link CONTROL_WORKSPACE_CHANGES}). */
export interface WorkspaceChanges {
  changed: ChangedPath[];
  conflicts: WorkspaceConflict[];
  folder: string;
  /** What the delegate changed that no landing carries: each reaches, by another name (a link, another case), a place its sandbox refuses it, a login among them. */
  refused?: string[];
}

/**
 * A folder workspace's change set and its conflicts with the folder as it
 * is now, read on its machine (agent folder-landing.ts `readChanges`). Args
 * `[WorkspaceRef]`; answers {@link WorkspaceChanges}.
 */
export const CONTROL_WORKSPACE_CHANGES = "workspaceChanges";

/**
 * Lands a folder workspace's change set in its folder, by its machine's
 * agent outside every wall (agent folder-landing.ts): any path its folder
 * changed too refuses the whole set until its delegate settles it, by what it
 * writes there or by `replace`, the paths where its own version takes the
 * folder's place; what is replaced is saved in a carry first. A control of
 * its own, so an agent from before it, which kept nothing of what it
 * replaced, lands nothing. Args `[WorkspaceRef, replace, heard]`, `heard` the
 * last answer to it the hub has stored what it says of, null for none:
 * whatever landed since is said again, so an answer lost with the hub or the
 * agent is not lost. A fourth, `sends`, is true of a hub that sends its
 * delegate the words of `unread`. Answers {@link WorkspaceLanded}.
 */
export const CONTROL_WORKSPACE_LAND = "workspaceLand";

/** Machine → hub: a workspace's cut ({@link CONTROL_WORKSPACE_CREATE}) waits for one step alone: `stores`, its clones of the machine's package stores. */
export interface WorkspaceCutFrame {
  kind: "workspace_cut";
  step: "stores";
  workspaceId: string;
}

/** The folder's own files a landing replaced, by their paths there, in the carry `carry` on its machine. */
export interface ReplacedKept {
  carry: string;
  paths: string[];
}

/** Of `total` paths a workspace is to land, those that are `there`. */
export interface LandedPart {
  there: number;
  total: number;
}

/** What {@link CONTROL_WORKSPACE_LAND} answers. */
export interface WorkspaceLanded {
  /** This answer's id: what the hub says it has, at the next landing. None from an agent before it was asked. */
  answer?: string;
  /** The files that landed though someone had deleted them there since the delegate began, as the delegate settled it: with a finished landing alone. Absent when there is none, and from an agent of before a deletion was told. */
  back?: string[];
  /** What landed: with a finished landing, all since the last finished one the hub has; with a conflict, since the last answer it has. */
  changed: ChangedPath[];
  /** What holds the rest off: every open conflict, or the one met on the way. */
  conflicts: WorkspaceConflict[];
  folder: string;
  /** What the landings since the last finished one the hub has replaced, this one among them. */
  kept?: ReplacedKept[];
  /** What stays of the folders the delegate deleted: someone put or changed it there since the delegate began. */
  left?: string[];
  /** Where other versions of the workspace's files lie on its machine, in words, which its delegate was not shown: with a finished landing alone. Absent when there is none, and from an agent of before it was said here. */
  news?: string[];
  /** How far landings have come that are not whole yet: the paths in the folder, of all they are to put there. Absent when nothing is, with a finished landing, and from an agent of before it was counted. */
  part?: LandedPart;
  /** What it left ({@link WorkspaceChanges} `refused`). */
  refused?: string[];
  /** What the delegate reads before anything lands, in words: files were put back in its workspace, and it was not told of them yet. Nothing landed, and the next landing goes on. Only to a hub that asked for it. */
  unread?: string[];
  /** The folders whose permissions stay as they are there, though the delegate's has others: nothing tells who changed them. Absent when there is none, and from an agent of before it was read. */
  unsure?: string[];
}

/** The route of a workspace's tool door that reads its view of its folder again (agent tool-door.ts, `cawco refresh`). */
export const REFRESH_ROUTE = "/refresh";

/** The route of a workspace's tool door that brings its story files up to its code, which moved (agent ui-mocks.ts `storiesFollow`): what its session is to hear, or nothing. */
export const STORIES_ROUTE = "/story-files";

/** A workspace as the machine that holds it is told about it. */
export interface WorkspaceRef {
  id: string;
  path: string;
}

/**
 * The workspace's boundary, running: started again when it is not (after a
 * reboot, or a sessiond restart). Args `[WorkspaceRef]`; answers the anchor's
 * pid. Refused — with the reason — when the machine cannot hold one.
 */
export const CONTROL_WORKSPACE_BOUNDARY = "workspaceBoundary";

/**
 * Archives a workspace on its machine: its boundary is killed first, with
 * every process in it (never started: one that is down, or cannot start,
 * stays down), then what its clone holds that is nowhere else is read on
 * the host ({@link WorkspaceHolding}), and the clone is deleted with
 * everything else of its own on that machine (its state and scratch dirs,
 * its Apple build root, its DerivedData and SwiftPM build dirs). The files
 * a committed `.gitignore` covers go with it; a file kept out of git only
 * by the clone's own excludes is work, and keeps it
 * ({@link WorkspaceHolding} `excluded`). Args `[WorkspaceArchive]`; answers
 * {@link WorkspaceArchived}. Only the hub sends it: a dashboard's control
 * naming it is refused at the relay.
 */
export const CONTROL_WORKSPACE_ARCHIVE = "workspaceArchive";

/**
 * {@link CONTROL_WORKSPACE_ARCHIVE} for a workspace cleared with the
 * unlanded work it holds: the machine first writes that work to a carry
 * (`~/.cawco/carries/<id>-<time>`: a bundle and patch series of the
 * commits, the uncommitted diff, each stash as a patch, the excluded files
 * as they are; agent carry.ts),
 * which must be whole before anything is deleted, and which a cut again puts
 * back ({@link WorkspaceCut} `carry`). A control of its own, so
 * an agent that cannot write a carry refuses it as a method it does not
 * know, and deletes nothing. Args `[WorkspaceArchive]` (`unlanded` not
 * read); answers {@link WorkspaceArchived}. Only the hub sends it.
 */
export const CONTROL_WORKSPACE_DISCARD = "workspaceDiscard";

/**
 * {@link CONTROL_WORKSPACE_DISCARD} of a workspace nobody chose to let go of,
 * as one that lay quiet for days: its copy goes only if it can be made again
 * from what its machine wrote, a clone at its commit
 * ({@link WorkspaceArchived} `head`) or a folder's view with its changes. When
 * nothing would bring it back, for whatever reason, or its carry can't be
 * written, nothing is deleted and it answers `held`, the reason among its
 * `also`; and so it does for one whose landing was cut off
 * ({@link WorkspaceHolding} `landingCut`). A control of its own, so an agent
 * from before it refuses it as a method it does not know, and deletes
 * nothing. Args `[WorkspaceArchive]` (`unlanded` not read); answers
 * {@link WorkspaceArchived}. Only the hub sends it.
 */
export const CONTROL_WORKSPACE_PUT_AWAY = "workspacePutAway";

/**
 * What a closing workspace's `$TMPDIR/outputs/` ({@link OUTPUTS_DIR}) holds,
 * listed on its machine's host as {@link CONTROL_WORKSPACE_ARCHIVE} reads its
 * copy: its boundary killed first with every process in it, never started
 * (one that is down, or cannot start, stays down), so nothing writes the
 * folder from here on, and no link in it is followed. The hub sends it as a
 * workspace closes, before the archive, then reads each file it keeps on its
 * own ({@link CONTROL_OUTPUT_READ}; hub workspaces.ts `keepScratchOutputs`).
 * Args `[WorkspaceRef]`; answers {@link OutputsListed}, or {@link OutputsWhole}
 * from an older agent. Only the hub sends it.
 */
export const CONTROL_WORKSPACE_OUTPUTS = "workspaceOutputs";

/**
 * How many of the shell commands a session runs now are servers (agent
 * session-servers.ts): what the hub leaves out of the background work a
 * finished turn waits on (hub push.ts `turnEnded`). Args `[instanceId]`;
 * answers a count. Only the hub sends it.
 */
export const CONTROL_SESSION_SERVERS = "sessionServers";

/**
 * The folders directly under the machine's `~/.worktrees`, by absolute path:
 * the hub's settling sweep closes again each archived workspace whose clone
 * one of them still is (hub workspaces.ts `closeLeftClones`), since an
 * archived workspace has no clone. Args `[]`; answers `string[]`. Only the
 * hub sends it.
 */
export const CONTROL_WORKSPACE_CLONES = "workspaceClones";

/**
 * What the machine keeps by workspace id outside the workspaces' copies:
 * their state and scratch dirs, and what a folder's that held nothing goes on
 * from. The hub closes again each archived workspace
 * that still has one (hub workspaces.ts `clearLeftFolders`), left by a
 * build before 8f06420d84 or written since; one of a workspace the hub has
 * no row of is never touched, as a folder workspace's written files are in
 * its state dir. What one goes on from is removed once no session of its is
 * left to go on ({@link CONTROL_REMOVE_FOLDER}). Args `[]`; answers
 * {@link WorkspaceFolders}. Only the hub sends it.
 */
export const CONTROL_WORKSPACE_FOLDERS = "workspaceFolders";

/** What {@link CONTROL_WORKSPACE_FOLDERS} answers. */
export interface WorkspaceFolders {
  /** Each folder workspace put away with nothing of its own that has kept what its folder had as its work began (agent workspace.ts `keepStart`), 88.5 MB for a folder of a million files: its id, and the carry that has it. None from an agent of before it was asked. */
  begun?: { id: string; path: string }[];
  /** The scratch dirs with no state dir beside them, by name: the first 8 characters of a workspace's id. */
  scratch: string[];
  /** The workspaces with a state dir, by id. */
  states: string[];
}

/**
 * What a host-scope delegate's `$TMPDIR/outputs/` ({@link OUTPUTS_DIR})
 * holds: its host workspace's scratch dir, which its session's commands get
 * as `TMPDIR` though they run on the host (`SpawnPayload.hostScratch`).
 * Listed as it stands, no link followed and nothing stopped: the folder is
 * the delegate's alone, and its session is the machine's own. The hub sends
 * it as the item finishes and as its host workspace settles (hub
 * workspaces.ts `hostOutputs`), then reads each file on its own
 * ({@link CONTROL_OUTPUT_READ}). Args `[{ id }]`, the host workspace's id;
 * answers {@link OutputsListed}. Only the hub sends it.
 */
export const CONTROL_HOST_OUTPUTS = "hostOutputs";

/**
 * The bytes of one file of a workspace's `$TMPDIR/outputs/`, by the path its
 * listing gave it, no link followed: one file a call, so a folder of any
 * size is read by calls that each answer soon. Asked of a clone only once
 * {@link CONTROL_WORKSPACE_OUTPUTS} ended its boundary. An agent that does
 * not know it leaves the files where they are, and the close waits for its
 * update. Args `[OutputNamed]`; answers {@link OutputRead}. Only the hub
 * sends it.
 */
export const CONTROL_OUTPUT_READ = "outputRead";

/**
 * Files of a closing workspace's `$TMPDIR/outputs/` that its project's
 * folder does not take (over its size limit, a name it refuses), copied into
 * a carry on their machine (`~/.cawco/carries`) before the scratch dir goes.
 * A file an earlier carry of the workspace already holds as it is now is not
 * copied again, so a close tried again makes no second copy. Args
 * `[OutputsCarryAsk]`; answers {@link OutputsCarried}. Only the hub sends it.
 */
export const CONTROL_OUTPUTS_CARRY = "outputsCarry";

/**
 * One entry of a `$TMPDIR/outputs/` as its machine lists it. A name that is
 * no UTF-8 has each byte past ASCII as a lone surrogate (agent
 * text-names.ts `textName`), so the machine finds the file by it again.
 */
export interface OutputListed {
  link: boolean;
  path: string;
  /** Of a file no larger than {@link FOLDER_FILE_LIMIT}: its bytes' sha256, which tells one the project's folder holds already. */
  sha256?: string;
  /** Its bytes; a link's 0. */
  size: number;
}

/** What {@link CONTROL_WORKSPACE_OUTPUTS} and {@link CONTROL_HOST_OUTPUTS} answer: every file and link, by its path under `outputs/`. */
export interface OutputsListed {
  listed: OutputListed[];
  /** The folders a tool makes again (`node_modules`, a cache; agent folder-inventory.ts `isRemade`), not gone into. */
  remade?: string[];
}

/**
 * What an agent from before {@link CONTROL_OUTPUT_READ} answers
 * {@link CONTROL_WORKSPACE_OUTPUTS}: each regular file with its bytes as
 * base64, no link named. A machine updates after its hub, and by default
 * only when it is told to, so the hub reads both (hub workspaces.ts
 * `cloneOutputs`).
 */
export interface OutputsWhole {
  files: { content: string; path: string }[];
}

/** One file of workspace `id`'s `$TMPDIR/outputs/`, by its path there. */
export interface OutputNamed {
  id: string;
  path: string;
}

/** What {@link CONTROL_OUTPUT_READ} answers: the file's bytes as base64, or null for one gone since it was listed. */
export interface OutputRead {
  content: string | null;
}

/** What {@link CONTROL_OUTPUTS_CARRY} is asked: the files of workspace `id`'s `$TMPDIR/outputs/`, by their paths there. */
export interface OutputsCarryAsk {
  id: string;
  paths: string[];
}

/** What {@link CONTROL_OUTPUTS_CARRY} answers: the carries that hold the files, each file at its path under `outputs/` in one of them. */
export interface OutputsCarried {
  carries: string[];
}

/**
 * The largest file a project's folder takes: the folder is a git repository
 * whose every version the hub keeps, read whole. A design system's fonts
 * (woff2, tens of KiB) and images fit; heavier media are not the folder's.
 */
export const FOLDER_FILE_LIMIT = 1024 * 1024;

/**
 * A host-scope delegate's scratch dir removed, `outputs/` with it, once its
 * outputs are in the project's folder and no session of it is attached (hub
 * workspaces.ts `settleHost`): a later spawn of its session makes it again.
 * Args `[{ id }]`; answers nothing. Only the hub sends it.
 */
export const CONTROL_HOST_SCRATCH_REMOVE = "hostScratchRemove";

/** What {@link CONTROL_HOST_OUTPUTS} and {@link CONTROL_HOST_SCRATCH_REMOVE} are asked: the host workspace's id. */
export interface HostScratchAsk {
  id: string;
}

/**
 * A session's own folder retired (agent own-folders.ts `retire`): removed
 * when every entry in it is accounted for, its record keeping where it
 * stood, so the session's next launch cuts it again there. Never while a session runs
 * in it. The hub sends it to let go of one its session left behind
 * (`over`), with `carry` to save its work to a carry first. Args
 * `[OwnFolderRetire]`; answers {@link OwnFolderRetired}. Only the hub sends
 * it.
 */
export const CONTROL_OWN_FOLDER_RETIRE = "ownFolderRetire";

/**
 * {@link CONTROL_OWN_FOLDER_RETIRE} of an idle session's folder, which
 * nobody asked for: the hub sends it once nothing holds the folder (hub
 * own-folder-settle.ts). A control of its own, so that only an agent that
 * finds every program using a folder, on Linux and macOS, and puts back all
 * it takes there, is asked: one from before that knows no such control, and
 * its folders stay. Args `[OwnFolderRest]`; answers {@link OwnFolderRetired}.
 * Only the hub sends it.
 */
export const CONTROL_OWN_FOLDER_REST = "ownFolderRest";

/** Where a session's own folder stood as it retired (agent own-folders.ts `retire`). */
export interface FolderStood {
  /** The branch it was on; absent for one on none, as a folder is cut. */
  branch?: string;
  /** The carry on its machine that holds what it held past `commit`, for one cleared while it held work: laid in the folder as it is cut again (agent worktree-carry.ts). */
  carry?: string;
  /** The commit its HEAD was on. */
  commit: string;
  /** The checkout's secret files its session had deleted there: the next cut places none of them. */
  deleted?: string[];
  /** The folders git ignores that a tool makes again (`node_modules`, a cache): they went with it. */
  ignored?: string[];
  /** Every other file and folder git ignores (a folder ends in `/`), by its path in it: kept beside its record (core `ownFolderKeptDir`) and put back as it is cut again. */
  kept?: string[];
}

/**
 * Each of these folders' repository is at `root` now, its project's folder
 * having moved on this machine: the machine's records of them say so, a
 * retired one's too, so what is opened from it cuts it again there. The hub
 * sends it in the step that writes the same on its rows (hub folder-moves.ts,
 * project-locate.ts). Args `[OwnFolderPointed[]]`; answers nothing. Only the
 * hub sends it.
 */
export const CONTROL_OWN_FOLDERS_POINT = "ownFoldersPoint";

/** One folder of {@link CONTROL_OWN_FOLDERS_POINT}, by its path: what core `ScratchWorktree` says of where it was cut from. */
export interface OwnFolderPointed {
  from?: string;
  path: string;
  root: string;
}

/** What {@link CONTROL_OWN_FOLDER_REST} is asked: an idle session's own folder (core `ScratchWorktree`). */
export interface OwnFolderRest {
  path: string;
  root: string;
}

/** What {@link CONTROL_OWN_FOLDER_RETIRE} is asked: a session's own folder (core `ScratchWorktree`). */
export interface OwnFolderRetire {
  /** It goes with what it holds, saved to a carry named by this id first. */
  carry?: string;
  /** With `carry`: only when it can be made again with all of it. Else it stays, and `held` says why ({@link WorkspaceHolding} `notBack`). */
  ifBack?: true;
  /** Its session is deleted: no launch of its own comes back to it, so its records go with it, and what it holds is measured. */
  over?: true;
  path: string;
  root: string;
}

/**
 * What {@link CONTROL_OWN_FOLDER_RETIRE} and {@link CONTROL_OWN_FOLDER_REST} answer: `inUse`, a session here
 * runs in it, and `held`, it holds what is nowhere else, each with nothing
 * removed; else it is gone, `stood` where it is cut again (absent for one
 * already gone that no record here says of, or that can't be made again),
 * with the `carry` it was saved to.
 */
export interface OwnFolderRetired {
  carry: string | null;
  held?: WorkspaceHolding;
  inUse?: true;
  /** The programs working in it, by name, when they alone keep it: it is asked again once they may have ended. */
  programs?: string[];
  stood?: FolderStood;
}

/**
 * Origin's branches fetched for a workspace whose boundary runs, so what its
 * clone holds on no remote is read against them as they are now (agent
 * workspace.ts `workspaceOrigin`, hub workspaces.ts `unlandedOf`). Args
 * `[WorkspaceRef]`; answers nothing. Only the hub sends it.
 */
export const CONTROL_WORKSPACE_ORIGIN = "workspaceOrigin";

/**
 * Ends what the sessions of a workspace's ended items left running in its
 * boundary (agent boundary/work.ts `endSessionWork`, as an interrupt and a stop
 * of a session do), in each session's lane: the boundary runs on, and each
 * session keeps its transcript, clone and files, so a handoff resumes it
 * there. The hub sends it as it settles a workspace whose items have all
 * ended and that nothing but an awake session holds (hub workspaces.ts
 * `settle`). Args `[WorkspaceWorkEnd]`; answers nothing. Only the hub sends
 * it.
 */
export const CONTROL_WORKSPACE_WORK_END = "workspaceWorkEnd";

/** What {@link CONTROL_WORKSPACE_WORK_END} is asked: the workspace, and the sessions whose work in it ends. */
export interface WorkspaceWorkEnd {
  id: string;
  instanceIds: string[];
}

/**
 * What {@link CONTROL_WORKSPACE_ARCHIVE} does with work in the clone that
 * is nowhere else ({@link WorkspaceHolding}, read by the machine once the
 * boundary is closed, right before it deletes anything):
 * - `keep`: any keeps the clone, and the answer names it
 *   ({@link WorkspaceArchived} `held`); nothing is removed. What every
 *   archive is unless one of the others is named.
 * - `unmade`: a create that never finished, whose clone nobody worked in.
 *   `path` may be absent, and the machine's create record names it.
 * - `left`: what stands at the path of a workspace put away already, which
 *   whoever wrote it may have nowhere else. An agent from before this word
 *   refuses it and deletes nothing.
 *   Of either, the machine clears only what it can tell for its own cut's or
 *   for nothing; the rest it moves whole out of the way
 *   ({@link WorkspaceArchived} `found`), or refuses where that can't be done
 *   or something works in it (agent asked-archive.ts).
 * - `drop`: its project was deleted for good (hub project-delete.ts): not
 *   read, nothing carried, the clone and its records gone. An agent from
 *   before it reads it as a `keep`, and deletes nothing that holds work.
 * Letting it go is {@link CONTROL_WORKSPACE_DISCARD}.
 */
export type WorkspaceUnlanded = (typeof WORKSPACE_UNLANDED)[number];

/** Every {@link WorkspaceUnlanded}, for a reader of the wire to check against. */
export const WORKSPACE_UNLANDED = ["keep", "unmade", "left", "drop"] as const;

/** What {@link CONTROL_WORKSPACE_ARCHIVE}, {@link CONTROL_WORKSPACE_DISCARD} and {@link CONTROL_WORKSPACE_PUT_AWAY} are asked. `skip`, its items' handed-over outputs, `git status` passes over; `base`, the branch it lands on, named first as the branch its `head` is on when that branch holds it. */
export interface WorkspaceArchive {
  base?: string;
  /**
   * The outputs its items declared and never handed over, by path in the
   * clone: a file of theirs that git ignores, by whatever rule, is work
   * ({@link WorkspaceHolding} `excluded`), since its parent asked for it.
   */
  declared?: string[];
  id: string;
  /** With {@link CONTROL_WORKSPACE_DISCARD}: whoever asks was told why it would not come back as it is ({@link WorkspaceHolding} `notBack`), and asked again. */
  knowing?: true;
  /**
   * Commits of the clone whose work is on `base` though no ref of its
   * `origin` holds them: each the commit a workspace was cut `from` this one
   * at, once that workspace landed them, rebased onto the branch with every
   * patch there (hub landing-run.ts `vouchLanded`). What they reach is no
   * work of this clone's own, and a HEAD they reach is cut again nowhere.
   */
  landed?: string[];
  /** Its project's folder on the hub keeps story files (hub ui-mocks.ts `kept`): those the clone changed hold it. Left out, none are read, and what stands in `.cawco/ui-mocks` is the project's own (agent ignored-files.ts). */
  mocks?: boolean;
  path?: string;
  skip?: string[];
  unlanded: WorkspaceUnlanded;
}

/**
 * What {@link CONTROL_WORKSPACE_ARCHIVE}, {@link CONTROL_WORKSPACE_DISCARD} and
 * {@link CONTROL_WORKSPACE_PUT_AWAY} answer: the carry's folder on the machine,
 * when one was written; or, for a `keep` whose clone holds work that is
 * nowhere else and for one put away that nothing would bring back, `held`,
 * what it holds, with nothing deleted and its boundary closed. `head`, for a git clone it
 * read and deleted: its HEAD and the `origin` branch that holds it, where a
 * cut again starts ({@link WorkspaceCut}).
 */
export interface WorkspaceArchived {
  /** Of a folder workspace's changed files now in `carry`, what else its starter is told, in words ({@link WorkspaceHolding} `also`): those the person has deleted there. Absent when there is nothing, and from an agent of before it was read. */
  also?: string[];
  carry: string | null;
  /** What of its carry an agent of 0.1.23 or before does not put back, and says nothing of, as the session is told that goes on there after an update is rolled back; absent when there is none. */
  forOlder?: CarryLeft[];
  /** What stood at the path and isn't known to be CawCo's, where it was moved whole; absent when nothing did. */
  found?: FoundFolder;
  head?: WorkspaceCut;
  held?: WorkspaceHolding;
  /** What of a clone git ignores, and no tool makes again, went into its carry; absent when nothing did, and from an agent of before it was kept. */
  ignored?: IgnoredSaved;
}

/** Files nobody can account for, moved whole out of a workspace's path (agent found-folder.ts): `at` the folder they and their README are in, `holds` what stood there, in words. */
export interface FoundFolder {
  at: string;
  holds: string;
}

/** The files git ignored of a clone that its carry has (agent ignored-files.ts): how many entries, a folder kept whole as one, and the largest by name. */
export interface IgnoredSaved {
  bytes: number;
  count: number;
  largest: { bytes: number; path: string }[];
}

/**
 * What a workspace holds that is nowhere else, read with git on its machine's
 * host once its boundary is closed (agent workspace.ts `closeClone`): commits
 * on HEAD or any local branch that no remote-tracking branch has, every
 * branch of `origin` fetched first (core own-commits.ts;
 * `git rev-list --count HEAD --branches --not --remotes`: landed work
 * was pushed, whether onto the base or to a branch of its own, and a cut
 * again fetches it from `origin`), entries of `git status
 * --porcelain` (untracked files included; the paths `skip` names, the outputs
 * its items handed over, left out), stash entries, and the files kept out of
 * git only by the clone's own excludes (`excluded`). Files a committed
 * `.gitignore` covers are none of it: those no tool makes again go into the
 * carry with the clone ({@link WorkspaceArchived} `ignored`), and the rest
 * (dependencies, builds, caches) go. What else git's status does not show is `also`. `bytes` is the clone's size on disk.
 */
export interface WorkspaceHolding {
  ahead: number;
  /**
   * Whatever else keeps it, each in words (core words/workspace-holding.ts
   * `heldWords`): work `git status` does not show (a stopped rebase, a file
   * git is told to pass over, a submodule's or another repository of its
   * own), and for a session's own folder every entry its machine could not
   * account for, a program running in it among them. Absent when nothing.
   */
  also?: string[];
  /** Where it is, when that is not the workspace's own path: the files kept of a deleted session's folder that is gone itself ({@link FolderStood} `kept`). */
  at?: string;
  bytes: number;
  dirty: number;
  /**
   * The untracked paths git ignores through no `.gitignore` the repository
   * tracks: by a line of the clone's `.git/info/exclude`, or a `.gitignore`
   * that is itself untracked, each as `git status --ignored=matching` names
   * it, relative to the clone (a folder ends in `/`). The paths `skip`
   * names, and what CawCo writes into a clone and lists there itself (its
   * deny paths' stand-ins, the placed skills and memory, its stage), are not
   * among them. On 2026-10-17 a delegate kept a design page's source out of
   * its landing this way, and retirement deleted it. With them, what any
   * ignore rule covers of the outputs its items declared and never handed
   * over ({@link WorkspaceArchive} `declared`). Absent when none.
   */
  excluded?: string[];
  /** For a deleted session's own folder, the files and folders git ignores that no tool makes again (a folder ends in `/`): no launch will put them back. */
  ignored?: string[];
  /**
   * A landing of it that stopped part way, and the person's `folder` it is in:
   * part of it may stand there, and going on with the workspace is what
   * finishes it. So nothing clears it but an order of the person's or a
   * session's, and its starter, or the person, is told. `kept`, the folder's
   * own versions of what it was replacing, where there are any. Absent when
   * there is none, and from an agent of before it was read.
   */
  landingCut?: { folder: string; kept?: ReplacedKept[] };
  /**
   * Why it would not come back as it is once it is cleared: it could not be
   * made again from what a carry would hold (its repository is gone, git
   * can't read it), or files are missing from it already, and the carry that
   * has them is gone. It is cleared only by one who asks again once told
   * ({@link WorkspaceArchive} `knowing`, {@link OwnFolderRetire} `ifBack`).
   */
  notBack?: string;
  /**
   * Set when CawCo does not run git in the clone, so nothing of it was read
   * and `ahead`, `dirty` and `stashes` are 0: why, as agent workspace.ts
   * `gitRefusal` says it (its `.git` no folder of its own, or a key its own
   * config sets past core safe-git.ts's allowlist). Only the person, or a
   * session continuing it, can change that, so the workspace is held until
   * one does, not tried again each sweep: on 2026-10-25 a clone whose config
   * held git-lfs's `lfs.<url>.access` was archived and refused every minute.
   */
  refused?: string;
  stashes: number;
  /**
   * Set when the clone's folder is there and its `.git` is no repository
   * git can read: how many entries down its tree are not CawCo's (agent
   * stand-ins.ts `straysIn`, which names each by its path relative to the
   * folder). CawCo's are a deny path's stand-in exactly as made, a mount
   * point a sandbox left on a deny path, a `.git/config` holding only
   * git-lfs's `[lfs] repositoryformatversion = 0` marker, a project skill
   * exactly as CawCo placed it (agent fleet.ts `placedAsMade`), and a
   * dir (`.git`, `.claude`) holding only those. None is a husk, a deleted
   * clone a sandbox refilled, which holds nothing; any keeps the folder.
   */
  strays?: number;
  /** A repository's clone: its commits and uncommitted changes by file, for a session about to change one of them. Absent for a folder's, a clone git was not run in, and one held by a machine from before this was read. */
  work?: FolderWork;
}

/** Whether a workspace holds nothing that is nowhere else. */
export const holdsNothing = (holding: WorkspaceHolding): boolean =>
  holding.ahead === 0 &&
  holding.dirty === 0 &&
  holding.stashes === 0 &&
  !holding.refused &&
  !holding.landingCut &&
  !holding.strays &&
  !holding.also?.length &&
  !holding.excluded?.length &&
  !holding.ignored?.length;

/**
 * A workspace's commit as another machine takes it: `head`, the clone's
 * HEAD, and `bundle`, a git bundle (base64) of every commit HEAD has that
 * `origin/<base>` does not, or null when it has none. With `ask`
 * ({@link WorkspaceBundleAsk}), of the commit it names in place of HEAD, and
 * without what the taker has. Git runs inside the workspace's boundary. Args
 * `[WorkspaceRef, base, WorkspaceBundleAsk?]`; answers
 * {@link WorkspaceCommit}. Machine-scoped.
 */
export const CONTROL_WORKSPACE_BUNDLE = "workspaceBundle";

/** What {@link CONTROL_WORKSPACE_BUNDLE} is asked for past the workspace itself. */
export interface WorkspaceBundleAsk {
  /** The commit bundled, wherever the clone's HEAD is by now; its HEAD when left out. */
  commit?: string;
  /** A commit the taker has, left out of the bundle with its history when this clone has it too. */
  has: string;
  /** The workspace that takes it, on the same machine: the large files its commits name go into that one's clone. */
  taker?: WorkspaceRef;
}

/** What {@link CONTROL_WORKSPACE_BUNDLE} answers. */
export interface WorkspaceCommit {
  /** Base64 of a git bundle of the commits past `origin/<base>`; null when HEAD has none. */
  bundle: string | null;
  head: string;
}

/**
 * A workspace at another workspace's commit: a new one cut `from` another,
 * whose hub then sets its branch there, or a check's, which stays at the
 * commit. Inside its boundary, it fetches `origin/<base>` when it lacks what
 * the bundle builds on, then the bundle, and checks out `head` detached,
 * its tracked files as the commit has them and every untracked file gone
 * (ignored ones, a dependency install or a build, stay). Args
 * `[WorkspaceRef, base, WorkspaceCommit, sourceWorkspaceId]`. Machine-scoped.
 */
export const CONTROL_WORKSPACE_AT = "workspaceAt";

/**
 * A delegate's inputs admitted on its parent's machine, before anything is
 * cut for it: each an absolute path to a file, refused in words when one may
 * not leave it (workspace-policy.ts `inputDenial`), lies outside the parent's
 * own clone, scratch dir and project folder when the parent runs in a
 * workspace (`bound`), or two would land under one name. A file
 * in the folder of the parent's project (`project`), which its delegates'
 * boundaries read, may go. Any size, any count. Args `[paths, bound:
 * WorkspaceRef | null, project: string | null]`; answers {@link
 * InputsAdmitted}, no bytes. Machine-scoped.
 */
export const CONTROL_INPUTS_ADMIT = "inputsAdmit";

/**
 * Ranges of a delegate's inputs read on its parent's machine for a workspace
 * on another ({@link InputWant}), at most {@link INPUTS_PIECE_BYTES} of them
 * together: each file admitted again alone as {@link CONTROL_INPUTS_ADMIT}
 * admits a file, and refused when its size is no longer the size it was
 * admitted at. Args `[bound: WorkspaceRef | null, project: string | null,
 * InputWant[]]`; answers {@link InputsRead}. Machine-scoped.
 */
export const CONTROL_INPUTS_READ = "inputsRead";

/**
 * The files a session's inputs folder ({@link InputsPlace}) holds, each by
 * the name it has under it: what a session that goes on in a new conversation
 * on another machine takes with it (hub work-items.ts `filesGoOn`). None for
 * a folder that is not there. Args `[InputsPlace]`; answers {@link
 * InputsAdmitted}, with the folder as its session names it, no bytes.
 * Machine-scoped.
 */
export const CONTROL_INPUTS_LIST = "inputsList";

/**
 * A session's inputs folder ({@link InputsPlace}) made, and the free space on
 * its disk: asked before the first of a set is written, which the hub
 * refuses when they need more. Args `[InputsPlace]`; answers {@link
 * InputsRoom}. Machine-scoped.
 */
export const CONTROL_INPUTS_ROOM = "inputsRoom";

/**
 * Pieces of a session's inputs written into its inputs folder ({@link
 * InputsPlace}), under {@link INPUTS_DIR}: each appended to its file's part
 * in turn, and the part renamed over one of its name once its last piece is
 * in, so no file stands at its name half written. The bytes {@link
 * CONTROL_INPUTS_READ} read on another machine, or the hub holds. Args
 * `[InputsPlace, InputPiece[]]`; answers {@link InputsLanded}.
 * Machine-scoped.
 */
export const CONTROL_INPUTS_WRITE = "inputsWrite";

/**
 * A set of inputs that did not land whole taken out of a session's inputs
 * folder ({@link InputsPlace}): each name, and its part, removed, so nothing
 * of it is taken for delivered. Args `[InputsPlace, names: string[]]`.
 * Machine-scoped.
 */
export const CONTROL_INPUTS_CLEAR = "inputsClear";

/**
 * A session's inputs copied on the machine that holds both its sender and
 * its inputs folder ({@link InputsPlace}), from where they are, one file at
 * a time in pieces as {@link CONTROL_INPUTS_WRITE} writes them, admitted
 * again first as {@link CONTROL_INPUTS_ADMIT} admits them. No byte of them
 * crosses the link to the hub: read and written back down to the same
 * machine, each input crossed it twice, and a conductor's lanes queued it
 * ahead of every heartbeat (2026-10-19). Args `[paths, bound: WorkspaceRef |
 * null, InputsPlace, project: string | null]`; answers
 * {@link InputsAdmitted}, with the folder they landed in. Machine-scoped.
 */
export const CONTROL_INPUTS_COPY = "inputsCopy";

/**
 * The most bytes of inputs one {@link CONTROL_INPUTS_READ} answers and one
 * {@link CONTROL_INPUTS_WRITE} carries: a set crosses in batches of this
 * many, a larger file in pieces of it appended in turn. The wire assembles
 * every message whole in memory on both ends, up to {@link
 * WIRE_MESSAGE_LIMIT_BYTES}; base64 costs 4/3, so this is a sixteenth of
 * that ceiling once encoded (24 MiB of bytes, 32 MiB on the wire): no
 * message nears it, and no process holds more than a batch of the set.
 */
export const INPUTS_PIECE_BYTES = (WIRE_MESSAGE_LIMIT_BYTES * 3) / 4 / 16;

/** One range of a file in a batch ({@link inputBatches}): where it starts, how long it is, and whether it ends the file. */
export interface InputRange<File> {
  at: number;
  file: File;
  last: boolean;
  length: number;
}

/**
 * THE ONE PLAN of how a set of inputs crosses: `files` in turn, in batches
 * of at most {@link INPUTS_PIECE_BYTES} together, a file that does not fit
 * what is left of a batch split across the next ones, an empty file one
 * empty range. Read, carried and written one batch at a time.
 */
export const inputBatches = <File extends { size: number }>(
  files: readonly File[]
): InputRange<File>[][] => {
  const batches: InputRange<File>[][] = [];
  let batch: InputRange<File>[] = [];
  let room = INPUTS_PIECE_BYTES;
  for (const file of files) {
    let at = 0;
    do {
      if (room === 0) {
        batches.push(batch);
        batch = [];
        room = INPUTS_PIECE_BYTES;
      }
      const length = Math.min(file.size - at, room);
      batch.push({ file, at, length, last: at + length === file.size });
      at += length;
      room -= length;
    } while (at < file.size);
  }
  if (batch.length > 0) {
    batches.push(batch);
  }
  return batches;
};

/**
 * The workspace a session with no work item works in, for its whole life:
 * the one whose clone it was started inside, or none (null), said as clearly.
 * Only its machine can read it (links followed, in the folder it cut), once,
 * as the session first starts there; the hub keeps it on the session's row
 * and says it from then on, whatever comes to stand at the folder since.
 */
export interface SessionWorkplace {
  workspace: WorkspaceRef | null;
}

/**
 * Where a session's inputs land on its machine: a work item's workspace,
 * in its scratch dir (`$TMPDIR/inputs/`, a host-scope one's too); or a
 * session with no work item, by its id and the folder it works in, in its
 * own inputs folder (core paths/workspace.ts `sessionScratchDir`), or, working in a
 * workspace's clone, which bounds it, that workspace's (agent inputs.ts
 * `inputsHome`): the hub's word of which ({@link SessionWorkplace}), or, where
 * it has none yet, its folder's.
 */
export type InputsPlace =
  WorkspaceRef | { cwd: string; session: string; workplace?: SessionWorkplace };

/** What {@link CONTROL_INPUTS_WRITE} answers: the folder the inputs landed in, as the session names it (`$TMPDIR/inputs/`, or an absolute path). */
export interface InputsLanded {
  folder: string;
}

/** What {@link CONTROL_INPUTS_ROOM} answers: the folder inputs land in, as {@link InputsLanded} names it, and the bytes free on its disk. */
export interface InputsRoom extends InputsLanded {
  free: number;
}

/**
 * A picture `artifact_read` drew, kept where its session asked (`save`), in
 * its workspace on its machine, by the inputs' writer (agent inputs.ts
 * `savePicture`): a .png path relative from the clone, `$TMPDIR/…`, or
 * absolute inside the clone or the scratch dir. Args `[WorkspaceRef, path,
 * base64 PNG]`; answers {@link WorkspaceSaved}. Only the hub sends it.
 */
export const CONTROL_WORKSPACE_SAVE = "workspaceSave";

/**
 * A project's story files put in place in a checkout that no workspace
 * holds (agent mocks-place.ts): args `[the checkout's top, {@link
 * MocksGiven}]`. In a workspace a command in its boundary does it (hub
 * ui-mocks.ts `placing`). Only the hub sends it.
 */
export const CONTROL_MOCKS_PLACE = "mocksPlace";

/**
 * What one {@link CONTROL_MOCKS_PLACE} puts in place, some of a tree's files:
 * contents in base64, paths from the checkout's top, each with git's name for
 * what stood there as the hub read it (null for nothing), so that one a
 * session wrote meanwhile stops it. All of a tree's come in several, the
 * record with the last (hub ui-mocks.ts `inCalls`).
 */
export interface MocksGiven {
  /** Each file that is written there; the record alone is written whatever was there. */
  files: { content: string; path: string; was?: string | null }[];
  /** What was given of files the checkout has otherwise: kept in its repository's store, by git's name for each. */
  given: string[];
  /** The files that go. */
  gone: { path: string; was: string }[];
}

/** What {@link CONTROL_WORKSPACE_SAVE} answers: the path written, in the session's own terms (`$TMPDIR/…` in its scratch dir); or why not, in words. */
export type WorkspaceSaved = { path: string } | { refused: string };

/** The folder in a workspace's scratch dir (its `$TMPDIR`) a delegate's inputs land in. */
export const INPUTS_DIR = "inputs";

/**
 * The folder in a workspace's scratch dir (its `$TMPDIR`) whose files the hub
 * copies into the item's project's folder, under its assets folder, when the
 * item finishes and again before the workspace closes (hub landing-run.ts
 * `outputsNow`): `$TMPDIR` goes with the workspace, and on 2026-10-25 a
 * delegate's report there went with it.
 */
export const OUTPUTS_DIR = "outputs";

/** One input, admitted: its name in `inputs/`, where it is read, its permission bits. */
export interface InputNamed {
  /** The absolute path it is read from on the parent's machine. */
  from: string;
  /** Its permission bits. */
  mode: number;
  /** Where it lands under `$TMPDIR/inputs/`: its file name, or a relative path when it keeps its folders (an item's assets). */
  name: string;
  /** Its bytes as it was admitted. */
  size: number;
}

/** A range of one admitted input, as {@link CONTROL_INPUTS_READ} is asked for it. */
export interface InputWant {
  /** Where the range starts. */
  at: number;
  /** The absolute path it is read from on the parent's machine. */
  from: string;
  /** How many bytes from `at`. */
  length: number;
  /** Its size as it was admitted: one of another size now is refused. */
  size: number;
}

/** One piece of an input as it crosses the wire to another machine ({@link CONTROL_INPUTS_WRITE}). */
export interface InputPiece {
  /** Where the piece goes in its file: the length of what was written of it before. */
  at: number;
  /** Base64 of its bytes. */
  content: string;
  /** Whether it ends its file: its part is then put at its name. */
  last: boolean;
  /** Its permission bits. */
  mode: number;
  /** Where it lands under `$TMPDIR/inputs/`, as {@link InputNamed} names it. */
  name: string;
}

/** What {@link CONTROL_INPUTS_ADMIT}, {@link CONTROL_INPUTS_COPY} and {@link CONTROL_INPUTS_LIST} answer: the inputs (a copy's with the folder they landed in, a list's with the one they are in), or why they may not go. */
export type InputsAdmitted =
  { files: InputNamed[]; folder?: string } | { refused: string };

/** What {@link CONTROL_INPUTS_READ} answers: base64 of each range asked for, in turn, or why one may not go. */
export type InputsRead = { contents: string[] } | { refused: string };
