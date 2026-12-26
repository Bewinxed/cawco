/** A workspace's folders on its machine: state, scratch, sockets and what its policy reads. */

import { readlinkSync, unlinkSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { shortId } from "../short-id";
import { shortLink } from "../socket-root";
import {
  CREDENTIALS_DIR_NAME,
  darwinSocketRoot,
  READ_ONLY_DIR_NAME,
  workspaceScratchRoot,
} from "./roots";

/**
 * The machine's heavy-work slots and their queue (heavy-slots.ts): the one
 * folder every workspace's boundary and the host's own shells write, as
 * every heavy run on the machine takes a slot there. It holds only lock
 * files and who holds each, which no host process runs.
 */
export const heavySlotsDir = (): string =>
  join(homedir(), ".cawco", "heavy-slots");

/**
 * macOS: the root of every iOS Simulator build a workspace on this Mac makes,
 * one folder per workspace (apps/apple/scripts/build-both.sh `APPLE_ROOT`),
 * and the Mac's one build slot and two simulator slots in its `.locks`
 * (build-both.sh, mac-slot.sh), which every caller shares: every workspace
 * on the Mac writes it, and the person's own shell reads the app a probe
 * finds there. Its name ends in `.noindex`, so Spotlight indexes nothing a
 * build writes.
 */
export const appleBuildsDir = (): string =>
  join(homedir(), ".cawco", "apple-builds.noindex");

/**
 * A workspace's record of the host's package stores it reaches
 * (workspace-stores.ts `WorkspaceStores`): in its state dir, written by the
 * agent alone.
 */
export const workspaceStoresFile = (id: string): string =>
  join(workspaceStateDir(id), "stores.json");

/**
 * A workspace's own cache dir, in its scratch dir, so made with it and gone
 * with it: Go's build cache on every OS (it touches each entry it uses,
 * which over an overlay would copy every entry up), Gradle's own home, and
 * on macOS its `XDG_CACHE_HOME` and Xcode's and SwiftPM's caches and build
 * dirs (agent boundary-env.ts `workspaceStoreEnv`, boundary/shims.ts).
 */
export const workspaceCacheHome = (id: string): string =>
  join(workspaceScratchDir(id), "cache");

/**
 * A workspace's `XDG_RUNTIME_DIR`, in its scratch dir, mode 0700 (agent
 * boundary/exec.ts `makeRuntimeDir`): pnpm 12 keeps the locks of the
 * processes sharing a store there, and every process sharing a workspace's
 * store is that workspace's own (agent boundary-env.ts `workspaceStoreEnv`).
 */
export const workspaceRuntimeDir = (id: string): string =>
  join(workspaceScratchDir(id), "run");

/**
 * Where a workspace's unlanded work is saved when a person archives it
 * anyway (core `WorkspaceUnlanded` `carry`), one folder per archive: outside
 * every workspace's reach, so no workspace writes or deletes one.
 */
export const workspaceCarriesDir = (): string =>
  join(homedir(), ".cawco", "carries");

/** Where a workspace's boundary notes each closed name it made on the host because it wasn't there, until it is taken away again (agent closed-names.ts). */
export const closedNotesDir = (): string =>
  join(homedir(), ".cawco", "closed-names");

/** Where every workspace's boundary keeps its state, one dir per workspace; read-only inside the boundary. */
export const workspacesDir = (): string => workspacesDirUnder(homedir());

/** {@link workspacesDir} on a machine whose home folder is `home`: how the hub names a path there (hub artifacts/folder-move.ts). */
export const workspacesDirUnder = (home: string): string =>
  join(home, ".cawco", "workspaces");

/** One workspace's state dir: its executor, hook, policy and boundary record. */
export const workspaceStateDir = (id: string): string =>
  join(workspacesDir(), id);

/**
 * Where workspace `id`'s executors and the agent meet: the marks of the
 * commands running in each boundary generation, a folder per generation
 * (agent boundary/exec.ts `commandsOf`), and the notice its next session
 * command shows (boundary/state.ts `noticeOf`). Nothing inside the boundary
 * writes it. Of the state dir outside the part a command reads
 * ({@link workspaceReadOnlyDir}), it is the only folder an executor writes.
 */
export const workspaceCommandsDir = (id: string): string =>
  join(workspaceStateDir(id), "commands");

/**
 * The longest name a tool puts a unix socket at under `$TMPDIR` that a
 * workspace runs: Chromium's process singleton,
 * `org.chromium.Chromium.XXXXXX/SingletonSocket` (45 bytes with its `/`),
 * which aborts the browser at launch when the whole path passes
 * {@link UNIX_SOCKET_PATH_MAX} ("Socket path too long",
 * process_singleton_posix.cc).
 */
const SCRATCH_SOCKET_SUFFIX = "org.chromium.Chromium.XXXXXX/SingletonSocket";

/**
 * A workspace's scratch dir, its `TMPDIR`: in {@link workspaceScratchRoot},
 * named by the id's first 8 characters, as its clone (`<repo>-<id8>`),
 * branch (`ws/<id8>`) and door dir are. `~/.cawco/tmp/<id8>` is 34 bytes
 * under `/home/you`, so a socket at {@link SCRATCH_SOCKET_SUFFIX} in it
 * fits {@link UNIX_SOCKET_PATH_MAX} with room for a HOME 28 bytes longer.
 * Never inside the state dir: under it the path took 71 bytes and every
 * Chromium launch in a workspace aborted.
 */
export const workspaceScratchDir = (id: string): string =>
  join(workspaceScratchRoot(), shortId(id));

/**
 * A session with no work item's own scratch dir, where what another session
 * hands it lands (`inputs/`, agent inputs.ts `inputsHome`): in
 * {@link workspaceScratchRoot} beside the workspaces', `s-` and its id's
 * first 8 characters, so it is never a workspace's. It stays where it is as
 * the session goes on in a new conversation, whose words name the files
 * there, and goes once the hub has no session that was or is this one
 * (agent session.ts `#stop`, inputs.ts `sweepInputs`).
 */
export const sessionScratchDir = (instanceId: string): string =>
  join(workspaceScratchRoot(), `s-${shortId(instanceId)}`);

/**
 * The name a workspace's commands are given for its scratch dir, their
 * `TMPDIR`: on macOS its short name, `t-<id8>` in the socket root
 * ({@link shortLink}, made by {@link linkWorkspaceTmp} before the boundary
 * starts), so a socket a tool binds there (Chromium's process singleton,
 * {@link SCRATCH_SOCKET_SUFFIX}) fits whatever the username, while its files
 * stay on disk in {@link workspaceScratchDir}; elsewhere the scratch dir.
 */
export const workspaceTmpDir = (id: string): string =>
  process.platform === "darwin"
    ? join(darwinSocketRoot(), scratchLinkName(id))
    : workspaceScratchDir(id);

/** {@link workspaceTmpDir}, its short name made or made again first on macOS. */
export const linkWorkspaceTmp = (id: string): string =>
  process.platform === "darwin"
    ? shortLink(scratchLinkName(id), workspaceScratchDir(id))
    : workspaceScratchDir(id);

/**
 * macOS: removes workspace `id`'s short name ({@link workspaceTmpDir}) as
 * the workspace goes, when it names that workspace's scratch dir and nothing
 * else; a name pointed elsewhere is not this workspace's to take. Nothing
 * elsewhere.
 */
export const forgetWorkspaceTmp = (id: string): void => {
  if (process.platform !== "darwin") {
    return;
  }
  const link = workspaceTmpDir(id);
  try {
    if (readlinkSync(link) === workspaceScratchDir(id)) {
      unlinkSync(link);
    }
  } catch {
    // Not there, or not a link: nothing of this workspace's to remove.
  }
};

/** Why a socket in workspace `id`'s `TMPDIR` would not fit, or nothing ({@link socketPathProblem}). */
export const scratchSocketProblem = (id: string): string | undefined =>
  socketPathProblem(
    join(workspaceTmpDir(id), SCRATCH_SOCKET_SUFFIX),
    `A socket in workspace ${id}'s TMPDIR, as Chromium makes one,`,
    "run the agent with a shorter HOME"
  );

/**
 * The part of a workspace's state dir a command inside its boundary reads:
 * the runner's FIFO, the empty git template, on Linux without a runtime dir
 * the doors' sockets ({@link workspaceDoorDir}) and, on macOS, the shims. Read-only inside, and never a parent of the scratch dir:
 * srt binds a writable dir nested in a read carve-out back read-only (srt
 * #446).
 */
export const workspaceReadOnlyDir = (id: string): string =>
  join(workspaceStateDir(id), READ_ONLY_DIR_NAME);

/**
 * The temp root of every Claude Code CLI a workspace's sessions run
 * (`CLAUDE_CODE_TMPDIR`), in {@link workspaceReadOnlyDir}: the CLI writes it
 * on the host, and a command inside the boundary reads it, so a background
 * task's output (`<root>/claude-<uid>/<project>/<session>/tasks/*.output`)
 * is there for the session's shell as for its Read. Never the scratch dir:
 * the CLI also runs git and loads plugins from that root on the host, which
 * no workspace may write.
 */
export const workspaceClaudeTmpDir = (id: string): string =>
  join(workspaceReadOnlyDir(id), "claude-tmp");

/** A credential file's name in its own folder. */
export const CREDENTIAL_FILE_NAME = "credential";

/**
 * Where the credential files of workspace `id`'s sessions are: in
 * {@link workspaceReadOnlyDir}, written on the host alone, and never listed
 * (folders.ts `folderMode`). Made with it before a boundary starts (agent
 * boundary/package-managers.ts `makeDirs`). Neither folder is removed, renamed
 * or made anew while anything of the workspace runs: both go with its state
 * dir, as the workspace ends for good.
 */
export const workspaceCredentialsDir = (id: string): string =>
  join(workspaceReadOnlyDir(id), CREDENTIALS_DIR_NAME);

/** The short name of workspace `id`'s scratch dir on macOS ({@link shortLink}). */
const scratchLinkName = (id: string): string => `t-${shortId(id)}`;

/**
 * Where a workspace's unix sockets are: its tool door, its git door and its
 * judges'. A socket's path holds at most {@link UNIX_SOCKET_PATH_MAX} bytes,
 * and one in the state dir passes that under a HOME longer than 17 bytes
 * (`~/.cawco/workspaces/<id>/ro/judge-<16 hex>.sock` is HOME + 86), so never
 * under home:
 *  - on Linux, a dir of its own under `$XDG_RUNTIME_DIR`, as srt keeps its
 *    own sockets there, named by the id's first 8 characters, as its clone
 *    (`<repo>-<id8>`) and branch (`ws/<id8>`) are;
 *  - on macOS, the id's own dir under {@link darwinSocketRoot}: the whole
 *    id, so no two workspaces share one. The longest socket there is a design's
 *    judge (`<uuid>-design/judge-<16 hex>.sock`), 72 bytes after the root:
 *    94 in the account's own root for uid 501, 101 for the longest uid, and
 *    99 in any other agent's;
 *  - on Linux without a runtime dir, the read-only dir.
 * Each is read-only inside the boundary, as the read-only dir is (a
 * workspace never binds a socket in its own door's place), and goes when the
 * boundary closes. The doors are read inside the boundary; the judges are
 * asked from the host.
 */
export const workspaceDoorDir = (id: string): string => {
  const runtime = process.env.XDG_RUNTIME_DIR;
  if (process.platform === "linux" && runtime) {
    return join(runtime, "cawco-ws", shortId(id));
  }
  if (process.platform === "darwin") {
    return join(darwinSocketRoot(), id);
  }
  return workspaceReadOnlyDir(id);
};

/**
 * The most bytes a unix socket's path holds: `sun_path` is 108 bytes on
 * Linux and 104 on macOS, its NUL included. A longer one is cut short by
 * whoever packs it (perl's `pack_sockaddr_un` among them), so a listener
 * and a caller never meet.
 */
// @limit external: sun_path is 108 bytes on Linux (unix(7)) and 104 on macOS (xnu bsd/sys/un.h, https://github.com/apple-oss-distributions/xnu/blob/main/bsd/sys/un.h)
const UNIX_SOCKET_PATH_MAX = process.platform === "darwin" ? 103 : 107;

/**
 * Why `path` cannot be a unix socket's, or nothing: refused up front, in
 * words that say what to change.
 */
export const socketPathProblem = (
  path: string,
  what: string,
  fix = process.platform === "linux"
    ? "give the agent a short XDG_RUNTIME_DIR"
    : "run the agent with a shorter HOME"
): string | undefined => {
  const bytes = Buffer.byteLength(path);
  if (bytes <= UNIX_SOCKET_PATH_MAX) {
    return;
  }
  return `${what} ${path} is ${bytes} bytes, past the ${UNIX_SOCKET_PATH_MAX} a unix socket's path holds: ${fix}`;
};

/** The name of a workspace's policy file in its state dir. */
export const WORKSPACE_POLICY_NAME = "policy.json";

/** Where a workspace's policy is written (`workspace-policy.ts`), for every harness to judge its file tools by. */
export const workspacePolicyFile = (id: string): string =>
  join(workspaceStateDir(id), WORKSPACE_POLICY_NAME);

/**
 * The Claude accounts a workspace's sessions have run on, a JSON list of
 * account ids the agent adds to as each session spawns there
 * (`boundaryFor`), so the workspace reads each one's user layer by the path
 * its session is given (`workspacePolicy`). In the state dir, which nothing
 * inside the boundary writes.
 */
export const workspaceAccountsFile = (id: string): string =>
  join(workspaceStateDir(id), "accounts.json");

/**
 * The folders a workspace's sessions' harnesses save a tool result too large
 * to hand the model in, a JSON list of absolute paths the agent adds to as
 * each session spawns there (`boundaryFor`), one per session, so the
 * workspace reads each (`workspacePolicy`). In the state dir, which nothing
 * inside the boundary writes.
 */
export const workspaceSpillsFile = (id: string): string =>
  join(workspaceStateDir(id), "spills.json");

/**
 * The harnesses whose instruction files a workspace holds read-only, a JSON
 * list of harness kinds the agent adds to as a session of one whose files
 * are held spawns there (`boundaryFor`; core workspace-judge.ts
 * `heldInstructions`), so the workspace's denies hold them
 * (`workspaceDenies`) for the rest of its life. In the state dir, which
 * nothing inside the boundary writes.
 */
export const workspaceInstructionHoldsFile = (id: string): string =>
  join(workspaceStateDir(id), "instruction-holds.json");

/** The dir in a workspace's state dir that holds each {@link workspaceSpillDir}. */
export const SPILLS_DIR_NAME = "spills";

/**
 * Where workspace `id`'s pi or OpenCode session `instanceId` keeps its
 * harness's saved tool results ({@link workspaceSpillsFile}): in the state
 * dir, which nothing inside the boundary writes, so a command reads them and
 * never puts a file or a link there for the host to write through.
 */
export const workspaceSpillDir = (id: string, instanceId: string): string =>
  join(workspaceStateDir(id), SPILLS_DIR_NAME, instanceId);

/**
 * The project a workspace's work belongs to, a JSON string of its id the
 * agent writes as the workspace is cut and as each work item's session
 * spawns there (`boundaryFor`), so the workspace reads that project's folder
 * on the hub's machine (`workspacePolicy`). In the state dir, which nothing
 * inside the boundary writes.
 */
export const workspaceProjectFile = (id: string): string =>
  join(workspaceStateDir(id), "project.json");

/**
 * The objects dirs a place's repository borrows from, a JSON list of real
 * paths the agent writes once, as it first holds the place, from the
 * repository's alternates (agent workspace-records.ts `keepBorrowedObjects`),
 * so the place's git reads them (`workspacePolicy`). In the state dir, which
 * nothing inside the boundary writes.
 */
export const workspaceBorrowedObjectsFile = (id: string): string =>
  join(workspaceStateDir(id), "borrowed-objects.json");

/**
 * The folders a place's sandbox has written: a JSON list of the real paths
 * its folder stood at each time the agent held it (agent workspace-records.ts
 * `keepPlaceFolder`), kept for good, since what a sandbox wrote there stays
 * after it closes. Every workspace's policy takes nothing a file there says as
 * evidence for a grant (`workspacePolicy`'s `workspaceWritten`). In the state
 * dir, which nothing inside the boundary writes.
 */
export const workspacePlaceFoldersFile = (id: string): string =>
  join(workspaceStateDir(id), "place-folders.json");

/**
 * A cut's record in its state dir (`create.json`): the clone's path, written
 * before anything is at it, the object pool it borrows from, and the URL of
 * `origin` it was cut from (core object-pool.ts `CreateRecordSchema`).
 */
export const workspaceCreateFile = (id: string): string =>
  join(workspaceStateDir(id), "create.json");

/**
 * Where CawCo keeps one bare repository per origin whose objects every
 * workspace clone of that origin borrows (core object-pool.ts): written only
 * by the agent on this host, read only inside every boundary.
 */
export const objectPoolsDir = (): string =>
  join(homedir(), ".cawco", "object-pools");
