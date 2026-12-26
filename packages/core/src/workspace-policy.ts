/**
 * What a workspace may read and write on the host, in one place: the policy
 * every harness judges its file tools by (`judge` and `judgeCall` in
 * `workspace-judge.ts`, kept apart because the hook runs it as a plain script),
 * in @anthropic-ai/sandbox-runtime's filesystem shape, so the boundary's srt
 * settings and macOS profile are written from it too (`boundary-policy.ts`):
 * shell commands, file tools and both OSes answer to this one policy.
 *
 * - Reads: the whole home dir is denied, and back come the workspace's own
 *   trees (its clone, its state dir's read-only part and its scratch dir, what
 *   every workspace shares (`sharedWorkspaceWrites`), the host's package
 *   stores and version managers' roots it reaches (workspace-stores.ts: on
 *   Linux the host's own, under its view's overlay, on macOS its clones of
 *   them, and each manager's root on the host), and the objects its git borrows as the agent
 *   recorded them (`borrowedObjects`): a clone's object pool, a place's
 *   repository's alternates),
 *   the `package.json` and version files of each folder
 *   above the clone up to the home dir (`ancestorManifests`,
 *   `ancestorVersionFiles`), the
 *   toolchains on PATH and the tool
 *   trees their commands link into, as read outside every folder a
 *   workspace writes (`homeToolchains`), the user's git
 *   config, the host tool caches skills run binaries from
 *   (`hostToolCaches`: Playwright's browsers), the
 *   cawco binary, on macOS the selected
 *   Xcode bundle (`darwinDeveloperBundle`), and the user layer of
 *   Claude Code (CLAUDE.md, memories, skills, plugins, agents, commands,
 *   rules, output styles, workflows, themes, plans), also by its names in
 *   the config dir of each account the workspace's sessions run on
 *   (`accountLayers`), and what the fleet sync writes for every harness
 *   (`fleetSyncedPaths`). On the hub's machine, its project's folder there
 *   (`projectFolder`). Each session's own folder of saved tool results, the
 *   one its harness tells the model to read (`spillDirs`). A Claude session's
 *   file tools also read its own `projects/<slug>/` dir, which the judge adds
 *   from the transcript the CLI names.
 * - Writes: the clone, the scratch dir and what every workspace shares
 *   only (its boundary also writes the host stores its Linux view lays an
 *   overlay over, each write landing in its own upper); never
 *   the clone's git config, hooks, submodule dirs or alternates, or the harness project
 *   config the host loads at the next session, outside any boundary
 *   ({@link cloneDenies}).
 * - Every credential store (`credentialStores`) is denied for reading and
 *   writing, even inside an allowed tree. On Linux so are the host's runtime
 *   dirs, with every daemon's socket, and the journal.
 * - What CawCo itself keeps and runs from (core paths/host-policy.ts
 *   `cawcoOwn`) no workspace writes, wherever its folder is: a person's whole
 *   home, or a folder above it. CawCo's folders are hidden there as the home
 *   is elsewhere, and only the workspace's own parts of them open again, for
 *   writing too: the deeper entry decides, so what is hidden in a folder that
 *   is written is not written. Nor does one write another's clone, and a
 *   delegate over the home writes nothing this machine's agents run from
 *   ({@link closedIn}).
 * - A design folder's tree (core workspace-id.ts `design`) writes its folder
 *   under the hub's artifacts root, which lies in the hub's data dir, a
 *   store: the store above that folder alone is no write deny of its
 *   (`designStoresOpen`), the deeper entry deciding as it does for reads.
 *   Nothing on the host loads from it, so it keeps no clone denies.
 */
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import {
  lstat,
  open,
  readdir,
  readFile,
  readlink,
  realpath,
  stat,
} from "node:fs/promises";
import { homedir } from "node:os";
import {
  basename,
  delimiter,
  dirname,
  isAbsolute,
  join,
  relative,
  resolve,
} from "node:path";
import { z } from "zod";
import { errnoCode, unlessGone } from "./absent";
import { binaryRoot } from "./binary-installation";
import {
  CLONE_ALTERNATES,
  type CloneDeny,
  cloneDenies,
  PROTECTED_CONFIG,
  PROTECTED_PARENTS,
  protectedFindTests,
} from "./clone-denies";
import { harnessNamed } from "./harness/kinds";
import { alternatesText, copiedFolderSync, recordedPool } from "./object-pool";
import {
  accountConfigDir,
  claudeConfigDirs,
  claudeHome,
  USER_LAYER_DIRS,
  USER_LAYER_FILES,
} from "./paths/claude";
import { fleetSyncedPaths } from "./paths/fleet";
import {
  cawcoOwn,
  credentialStores,
  darwinDeveloperBundle,
  darwinUserDirs,
  harnessHomes,
  hostToolCaches,
  isSecretFileName,
  sharedWorkspaceWrites,
  userGitConfigDir,
} from "./paths/host-policy";
import { hubProjectsDir } from "./paths/hub";
import { ownFoldersKeptDir } from "./paths/own-folder";
import { workspaceScratchRoot, xdgDataHome } from "./paths/roots";
import {
  workspaceAccountsFile,
  workspaceBorrowedObjectsFile,
  workspaceDoorDir,
  workspaceInstructionHoldsFile,
  workspacePlaceFoldersFile,
  workspaceProjectFile,
  workspaceReadOnlyDir,
  workspaceScratchDir,
  workspaceSpillDir,
  workspaceSpillsFile,
  workspacesDir,
} from "./paths/workspace";
import { SAFE_GIT_ENV, safeGitArgv } from "./safe-git";
import { hostEnvironment } from "./session-env";
import { readRecord } from "./state-file";
import type { WorkspaceRef } from "./workspace/controls";
import { workspaceIdKind, workspaceIdKindOf } from "./workspace-id";
import {
  HELD_INSTRUCTIONS,
  heldInstructions,
  type Policy,
  resolveDenied,
  resolveReal,
} from "./workspace-judge";
import { findProgram, hostJavaHome, startedPath } from "./workspace-needs";
import { isVersionManager, readWorkspaceStores } from "./workspace-stores";
import { writtenFolders } from "./written-folders";

/**
 * Whether CawCo wrote an untracked path of a clone's and keeps it out of its
 * status itself, asked by the path as git names it from the clone's root, a
 * folder's ending in a slash: its deny paths, which no delegate writes
 * ({@link cloneDenies}: the stand-ins CawCo made there, the placed skills and
 * their store, the project's memory documents as the fleet places them), its
 * stage's host (agent stage.ts `writeHost`), and the folder that stands in
 * for an instruction file it holds ({@link heldDenies}). A file of that last
 * name is somebody's.
 */
export const cawcoWrote = (clone: string): ((path: string) => boolean) => {
  const own = [
    ...cloneDenies(clone).map((deny) => deny.path),
    join(clone, ".cawco"),
  ].map((path) => relative(clone, path));
  return (path) =>
    own.some((one) => path === one || path.startsWith(`${one}/`)) ||
    HELD_INSTRUCTIONS.some((name) => path === `${name}/`);
};

/**
 * The `git status` that names a clone's untracked paths git ignores, a
 * folder a rule matches whole as one, NUL-ended: what {@link
 * excludedPaths} reads, its `!! ` entries given to `git check-ignore -v -z
 * --stdin`.
 */
export const IGNORED_STATUS = [
  "status",
  "--porcelain=v1",
  "-z",
  "--ignored=matching",
  "--untracked-files=all",
] as const;

const TRAILING_SLASH = /\/$/u;

/**
 * CawCo's folder in a toolchain root below the clone's: a stage's host
 * there, and its project's story files, which hold the workspace by what it
 * changed of them (agent workspace.ts `mocksIn`). The `.rgignore` that has a
 * search find those is CawCo's too (hub ui-mocks.ts `placing`).
 */
const CAWCO_BELOW = /(?:^|\/)\.cawco(?:\/|$)|^\.rgignore$/u;

/** Whether `path`, from a clone's root and untracked there, is in CawCo's folder of a toolchain root, or the `.rgignore` that goes with it. */
export const isCawcoBelow = (path: string): boolean => CAWCO_BELOW.test(path);

/**
 * The paths of `git check-ignore -v -z` output (`rules`: source, line,
 * pattern and path, each NUL-ended) kept out of git by no `.gitignore` the
 * repository tracks (`tracked`, `git ls-files -z -- ':(glob)**\/.gitignore'`):
 * the clone's `.git/info/exclude` or an untracked `.gitignore`, which its
 * delegate writes. A path a tracked `.gitignore` covers goes with the clone,
 * as does one the owner's global excludes file covers (an absolute source,
 * outside every clone: no clone's config may name one, safe-git.ts
 * `repositoryConfigProblem`). What CawCo wrote there ({@link cawcoWrote})
 * is CawCo's, and goes too. Each is work no remote has: it holds the
 * workspace (agent workspace.ts `holding`), and finish_item names it (hub
 * work-items.ts `leftoversIn`).
 */
export const excludedPaths = (
  clone: string,
  tracked: string,
  rules: string
): string[] => {
  const own = cawcoWrote(clone);
  const committed = new Set(tracked.split("\0").filter(Boolean));
  const fields = rules.split("\0");
  const excluded: string[] = [];
  for (let at = 0; at + 3 < fields.length; at += 4) {
    const source = fields[at];
    const path = fields[at + 3];
    const bare = path.replace(TRAILING_SLASH, "");
    if (!(
      committed.has(source) ||
      isAbsolute(source) ||
      isCawcoBelow(bare) ||
      own(path)
    )) {
      excluded.push(path);
    }
  }
  return excluded;
};

/**
 * The workspace id of place `placeId`'s stage clone (agent stage-clone.ts),
 * as its machine and the hub both name it: a workspace id of the clone kind
 * (core workspace-id.ts), never a place's, its first 8 characters its own
 * hash, so its scratch and door dirs are its own and not the place's.
 *
 * A place (core workspace-id.ts `place`) is the workspace id the hub gives
 * the boundary of a person's own folder, never a delegate's. A session with
 * no workspace of its own has one over the folder it works in, which names
 * its stage (hub `stagePlaceRef`). It is a person's own folder, not a
 * disposable clone, so its boundary never writes into it (no stand-ins, no
 * copied inodes, no exclude lines): its policy denies what is there
 * ({@link workspaceDenies}, {@link ownerOnlyIn}, {@link linkedIn}), its judge
 * refuses protected config by name (`protectConfig`), and its guard checks
 * each command (boundary/place-guard.ts `placeGuard`).
 */
export const stageCloneId = (placeId: string): string =>
  derivedCloneId("stage", placeId);

/** The workspace id, of the clone kind, of the one tree this machine's agent keeps for `of` and use `use`: the same each time it is asked. */
export const derivedCloneId = (use: "made" | "stage", of: string): string => {
  const hex = createHash("sha256").update(`${use}\0${of}`).digest("hex");
  return [
    // @limit external: RFC 9562 section 4: a UUID is 8-4-4-4-12 hex digits, and this is its first group
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20, 32),
  ].join("-");
};

/** The most `find` writes about a place: every path it names, NUL-separated. */
const FIND_OUTPUT_MAX = 64 * 1024 * 1024;

/**
 * The paths `find root -mindepth 1 <expression>` prints with `-print0`, over
 * the whole place: `find` reads a tree of hundreds of thousands of entries in
 * a second. It exits 1 when a dir under the place is not the owner's to
 * read, which nothing in the boundary reads either; any other failure
 * refuses the boundary, saying `what` could not be found.
 */
const findIn = (
  root: string,
  expression: readonly string[],
  what: string
): Promise<string[]> =>
  new Promise((done, fail) => {
    execFile(
      "find",
      [root, "-mindepth", "1", ...expression],
      { encoding: "utf8", env: hostEnvironment(), maxBuffer: FIND_OUTPUT_MAX },
      (error, out) => {
        if (error && error.code !== 1) {
          fail(
            new Error(
              `${what} in ${root} could not be found: ${error.message}`,
              {
                cause: error,
              }
            )
          );
          return;
        }
        done(out.split("\0").filter(Boolean));
      }
    );
  });

/** What git exits with, and what it wrote. */
const gitIn = (
  root: string,
  args: readonly string[]
): Promise<{ code: number; out: string; err: string }> =>
  new Promise((done) => {
    execFile(
      "git",
      safeGitArgv(["-C", root, ...args]).slice(1),
      {
        encoding: "utf8",
        maxBuffer: FIND_OUTPUT_MAX,
        env: { ...process.env, ...SAFE_GIT_ENV, LC_ALL: "C" },
      },
      (error, out, err) => {
        if (!error) {
          done({ code: 0, out, err });
          return;
        }
        done({
          code: typeof error.code === "number" ? error.code : -1,
          out,
          err,
        });
      }
    );
  });

/**
 * The dirs under `root` its project ignores, as git states them: each
 * untracked dir every one of whose entries the project's own ignore rules
 * (`.gitignore`, `.git/info/exclude`, the user's `core.excludesFile`) leave
 * out, `git ls-files --others --ignored --exclude-standard --directory`,
 * never a dir of a name protected config lies under
 * ({@link PROTECTED_PARENTS}), whose protected entries lie below it. None for a folder that is no git work tree: it declares no
 * ignores. Any other failure refuses the boundary, in git's words.
 */
const ignoredDirs = async (root: string): Promise<string[]> => {
  if ((await gitIn(root, ["rev-parse", "--is-inside-work-tree"])).code !== 0) {
    return [];
  }
  const listed = await gitIn(root, [
    "ls-files",
    "--others",
    "--ignored",
    "--exclude-standard",
    "--directory",
    "-z",
  ]);
  if (listed.code !== 0) {
    throw new Error(
      `the dirs ${root} ignores could not be read: git ls-files exited ${listed.code}: ${listed.err.trim()}`
    );
  }
  return listed.out
    .split("\0")
    .filter(
      (entry) =>
        entry.endsWith("/") &&
        !PROTECTED_PARENTS.has(basename(entry.slice(0, -1)))
    )
    .map((entry) => join(root, entry.slice(0, -1)));
};

/** `find -path`'s pattern for exactly `path`: its glob characters escaped. */
const FIND_GLOB = /[\\*?[\]]/gu;

/** `find`'s test for any of `paths`, exactly; one that is never true for none. */
const anyPath = (paths: readonly string[]): string[] =>
  paths.length === 0
    ? ["-false"]
    : [
        "(",
        ...paths.flatMap((path, at) => [
          ...(at > 0 ? ["-o"] : []),
          "-path",
          path.replace(FIND_GLOB, "\\$&"),
        ]),
        ")",
      ];

/** `find`'s test for an entry that is a dir or a file of its own: never a link. */
const DIR_OR_FILE = ["(", "-type", "d", "-o", "-type", "f", ")"];

/**
 * The protected config a place has now ({@link PROTECTED_CONFIG}, what the
 * fleet places included), anywhere in it but below the dirs its project
 * ignores ({@link ignoredDirs}; an ignored dir that is protected config
 * itself is found): each a dir or file of its own, which srt binds onto itself and so leaves nothing on
 * the host. One that is absent is never denied to srt, which would make its
 * mount point in the person's folder.
 *
 * Every one, empty or not: an empty `.claude/hooks` or `.vscode` is the
 * person's, and a hook planted there runs in their own Claude Code. CawCo
 * makes no stand-in in a place (stand-ins.ts `removeStandIns`), so nothing
 * there is CawCo's to leave unbound; one an earlier build made is denied
 * like the rest, which only keeps it as it is.
 */
const protectedIn = async (root: string): Promise<string[]> =>
  findIn(
    root,
    [
      ...protectedFindTests(PROTECTED_CONFIG),
      ...DIR_OR_FILE,
      "-print0",
      "-prune",
      "-o",
      ...anyPath(await ignoredDirs(root)),
      "-prune",
    ],
    "the protected config"
  );

/**
 * `denies` with the alternates file of a clone that borrows `pool` standing
 * in as its one line (object-pool.ts `alternatesText`), not empty: should
 * the file be missing as a sandbox starts, the boundary's host makes it so,
 * and git inside still finds the pool's objects. The file stays one no
 * command inside writes. Unchanged for a clone that borrows nothing.
 */
const borrowing = (
  denies: readonly CloneDeny[],
  clone: string,
  pool: string | undefined
): readonly CloneDeny[] => {
  if (!pool) {
    return denies;
  }
  const alternates = join(clone, CLONE_ALTERNATES);
  return denies.map((deny) =>
    deny.path === alternates
      ? { ...deny, empty: { kind: "file", text: alternatesText(pool) } }
      : deny
  );
};

/**
 * The clone-side denies a workspace's boundary keeps ({@link cloneDenies}),
 * the alternates file of a clone that borrows a pool standing in as that
 * pool's line ({@link borrowing}).
 * A place keeps only the protected config it has
 * ({@link protectedIn}), each with nothing to stand in for it: a person's own
 * folder is never written into. A design folder keeps none: its stage alone
 * runs there, inside its boundary, and nothing on the host loads its files
 * as config; nor does a stage clone or pin that is a copy of a folder in no
 * repository ({@link copiedFolderSync}), held as a design folder is. At most {@link PROTECTED_MAX}, the config
 * that crowds past it denied as the dirs that hold it ({@link collapsed}).
 */
export const workspaceDenies = async (
  workspace: WorkspaceRef
): Promise<readonly CloneDeny[]> => {
  const clone = resolveReal(workspace.path);
  switch (workspaceIdKind(workspace.id)) {
    case "design":
      return [];
    case "clone":
      if (copiedFolderSync(workspace.id)) {
        return heldDenies(workspace, clone, []);
      }
      return heldDenies(
        workspace,
        clone,
        borrowing(cloneDenies(clone), clone, await recordedPool(workspace.id))
      );
    case "place":
      return collapsed(await protectedIn(clone), clone, PROTECTED_MAX).map(
        (path) => ({
          path,
          empty: { kind: "none" },
        })
      );
  }
};

/** The harnesses whose instruction files workspace `id` holds ({@link workspaceInstructionHoldsFile}). */
export const instructionHolds = async (id: string) =>
  (
    (await readRecord(
      workspaceInstructionHoldsFile(id),
      z.array(z.unknown())
    )) ?? []
  ).flatMap((named) => {
    const harness = harnessNamed(named);
    return harness ? [harness] : [];
  });

/**
 * Every root workspace `workspace` writes as the host has it, each a real
 * path: its clone, its scratch dir and what every workspace shares
 * (`sharedWorkspaceWrites`). The host stores its Linux view lays an overlay
 * over are written only through that overlay, by its boundary (agent
 * boundary/plan.ts `overlaid`), never here: its file tools, judged on the
 * host, only read them.
 */
const writeRoots = async (
  workspace: WorkspaceRef,
  look: PolicyLook
): Promise<string[]> =>
  unique(
    [
      workspace.path,
      workspaceScratchDir(workspace.id),
      ...sharedWorkspaceWrites(),
      ...(await darwinUserDirs()),
    ].map(look.real)
  );

/**
 * `denies`, and every file a harness that ran in the workspace holds
 * read-only (core workspace-judge.ts `heldInstructions`: its instruction
 * files at the clone's root and the workspace's files they include), as it
 * stands now, so the hold follows what they name as the person changes it
 * between sessions. One the clone has is bound as it is; one it lacks
 * stands in as an empty read-only dir, which no harness reads as
 * instructions, so no command makes it in the hold's place. Git shows an
 * empty dir nowhere, but `git stash -u` and `git clean -d` take one away,
 * which this one, a mount, refuses: so the clone's `info/exclude` names those
 * at its root (agent stand-ins.ts `listStandIns`), and neither touches them.
 */
const heldDenies = async (
  workspace: WorkspaceRef,
  clone: string,
  denies: readonly CloneDeny[]
): Promise<readonly CloneDeny[]> => {
  const harnesses = await instructionHolds(workspace.id);
  if (harnesses.length === 0) {
    return denies;
  }
  const by = {
    clone,
    home: homedir(),
    allowWrite: await writeRoots(workspace, policyLook()),
  };
  const named = new Set(denies.map((deny) => deny.path));
  const held = harnesses
    .flatMap((harness) => heldInstructions(by, harness).files)
    .filter((path) => !named.has(path));
  return [
    ...denies,
    ...(await Promise.all(
      unique(held).map(async (path): Promise<CloneDeny> => ({
        path,
        empty: (await standsEmpty(path))
          ? { kind: "dir", readOnly: true }
          : { kind: "none" },
      }))
    )),
  ];
};

/** Whether a held file is absent, or the empty dir that stands in for it: what it takes again at each start. */
const standsEmpty = async (path: string): Promise<boolean> => {
  const found = await lstat(path).catch(() => undefined);
  return (
    found === undefined ||
    (found.isDirectory() && (await readdir(path)).length === 0)
  );
};

/**
 * `find`'s test for a mode with no group or other bit: GNU find's `/077`
 * (any of them set), BSD find's (macOS) `+077`, negated.
 */
const ANY_GROUP_OR_OTHER_BIT = process.platform === "darwin" ? "+077" : "/077";

/**
 * Every entry under `root` (never `root` itself) that only its owner may
 * read: a dir or file whose mode has no group or other bits (a 0700 dir, a
 * 0600 file), as a tool keeps its own data (x-use's accounts and cookies).
 * Not walked into, and nothing under a link; git's own dirs (`.git`) are not
 * looked in. Every other dir is, ignored or not: a tool's data dir is one a
 * project ignores, and what it keeps there is its own. A conversation's place
 * hides each from his shell and file tools; an MCP server the owner runs
 * reaches its own data on its own.
 */
const ownerOnlyIn = (root: string): Promise<string[]> =>
  findIn(
    root,
    [
      "-name",
      ".git",
      "-prune",
      "-o",
      ...DIR_OR_FILE,
      "!",
      "-perm",
      ANY_GROUP_OR_OTHER_BIT,
      "-print0",
      "-prune",
    ],
    "the files only their owner may read"
  );

/**
 * srt's cap on the words of one bwrap profile (`BWRAP_MAX_ARGS = 9000` in
 * srt 0.0.84's linux-sandbox-utils.js, the newest release), and what one
 * path takes of it: "each path takes about three arguments" (its
 * `too_many_arguments` refusal), `--ro-bind <path> <path>`.
 */
// @limit external: srt's cap on the words of one bwrap profile, BWRAP_MAX_ARGS = 9000 (srt 0.0.84 linux-sandbox-utils.js)
const BWRAP_MAX_ARGS = 9000;
const BWRAP_ARGS_PER_PATH = 3;
/** The paths srt's cap holds: 3,000. */
const SRT_PATHS = BWRAP_MAX_ARGS / BWRAP_ARGS_PER_PATH;

/**
 * THE ONE BUDGET for what a place's denies take of srt's cap, whatever its
 * folder holds: two thirds of srt's 3,000 paths, 2,000 (6,000 words), for the
 * three lists read off the folder; the rest of the profile, which no folder
 * grows (allows, credential stores, the host's private paths), keeps 1,000
 * paths (3,000 words). That rest ran to 1,320 words on build-box's cockpit
 * place on 2026-10-23 (14,370 in all, 4,350 of them linked files' denies,
 * the profile srt refused), so it has more than twice that in hand.
 *
 * The split, in paths: protected config ({@link protectedIn}) 500, denied
 * for writing; owner-only entries ({@link ownerOnlyIn}) 500, each denied for
 * reading and for writing, so 1,000 paths; linked files ({@link linkedIn})
 * 500, denied for writing. Owner-only entries get the most because each
 * costs two paths and a tool's data dirs hold many; past its share each
 * list is denied by the dirs that hold its entries ({@link collapsed}), which
 * only denies more, so a share decides how coarse a list becomes, never
 * what it protects. Our call, from srt's cap and that profile.
 */
const PLACE_PATHS = (SRT_PATHS * 2) / 3;
const PROTECTED_MAX = PLACE_PATHS / 4;
const OWNER_ONLY_MAX = PLACE_PATHS / 4;
const LINKED_MAX = PLACE_PATHS / 4;

const depthOf = (path: string): number => path.split("/").length;

/** `paths` with every one that lies under another left out: the outer one covers it. */
const outermost = (paths: readonly string[]): string[] => {
  const all = new Set(paths);
  return [...all].filter((path) => {
    for (let up = dirname(path); up !== dirname(up); up = dirname(up)) {
      if (all.has(up)) {
        return false;
      }
    }
    return !(path !== "/" && all.has("/"));
  });
};

/**
 * `paths` (each `root` or under it) as at most `max` entries that cover
 * every one of them: the deepest lifted to the dir that holds them, one level
 * at a time, so the files that crowd one dir become that dir, until they fit;
 * at worst `root` itself.
 */
const collapsed = (
  paths: readonly string[],
  root: string,
  max: number
): string[] => {
  let kept = outermost(paths);
  const floor = depthOf(root);
  while (kept.length > max) {
    const deepest = kept.reduce(
      (most, path) => Math.max(most, depthOf(path)),
      0
    );
    if (deepest <= floor) {
      break;
    }
    kept = outermost(
      kept.map((path) => (depthOf(path) === deepest ? dirname(path) : path))
    );
  }
  return kept;
};

/**
 * What in a place shares its inodes with files elsewhere: each dir its
 * project ignores ({@link ignoredDirs}) that holds such a file, whole (an
 * install that hardlinks from its cache, as bun's and uv's do, fills one with
 * them), and every other file with more than one link. A clone's are copied apart
 * but those linked to the workspaces' own bun cache (boundary/package-managers.ts
 * `ownInodes`); a person's own folder is never rewritten, so
 * these are only denied for writing: a write through one would change a file
 * the host runs.
 *
 * Never the place's own `.git/objects`: git's objects are named by their
 * content and written once, read-only (0444), never changed in place, so a
 * write through one changes nothing anyone runs; and a local clone links
 * every one of them (git-clone(1) `--local`), 4,342 files on build-box's
 * cockpit place from two clones left behind. At most {@link LINKED_MAX}
 * entries, the files that crowd past it denied as the dirs that hold them
 * ({@link collapsed}): srt refuses a profile past its cap whole, and the
 * place's boundary would not start at all.
 */
const linkedIn = async (root: string): Promise<string[]> => {
  const ignored = await ignoredDirs(root);
  const [files, dirs] = await Promise.all([
    findIn(
      root,
      [
        "-xdev",
        ...anyPath([...ignored, join(root, ".git", "objects")]),
        "-prune",
        "-o",
        "-type",
        "f",
        "-links",
        "+1",
        "-print0",
      ],
      "the files that share their inodes"
    ),
    Promise.all(
      ignored.map(async (dir) =>
        (
          await findIn(
            dir,
            ["-xdev", "-type", "f", "-links", "+1", "-print0", "-quit"],
            "the files that share their inodes"
          )
        ).length > 0
          ? [dir]
          : []
      )
    ),
  ]);
  return collapsed([...dirs.flat(), ...files], root, LINKED_MAX);
};

const unique = (paths: string[]): string[] => [...new Set(paths)];

/**
 * The objects dirs `repo`'s git borrows from (`.git/objects/info/alternates`),
 * and every one those borrow from in turn: git reads each borrowed dir's own
 * alternates too, so a clone of a clone needs the whole chain. A relative
 * entry is relative to the objects dir that names it (gitrepository-layout).
 * Each as a real path, and only a dir that is there: git skips the rest.
 *
 * Read by the agent alone, as it first holds a place (agent
 * workspace-records.ts `keepBorrowedObjects`), never by the policy: a
 * command in the folder can write that file, and what a command writes never
 * widens what it may read ({@link borrowedObjects}).
 */
export const borrowedObjectsOf = async (repo: string): Promise<string[]> => {
  const found: string[] = [];
  const pending = [join(repo, ".git", "objects")];
  for (let objects = pending.shift(); objects; objects = pending.shift()) {
    // Absent is "borrows nothing"; any other failure stands, so no record is
    // kept of a store that could not be read.
    const listed = await readFile(
      join(objects, "info", "alternates"),
      "utf8"
    ).catch(unlessGone(""));
    for (const line of listed.split("\n").map((each) => each.trim())) {
      if (!line || line.startsWith("#")) {
        continue;
      }
      const borrowed = await realpath(
        isAbsolute(line) ? line : resolve(objects, line)
      ).catch(() => undefined);
      if (
        borrowed &&
        !found.includes(borrowed) &&
        (await stat(borrowed).catch(() => undefined))?.isDirectory()
      ) {
        found.push(borrowed);
        pending.push(borrowed);
      }
    }
  }
  return found;
};

/**
 * What the workspace's git borrows objects from, read only, as the agent
 * recorded it, never as the alternates file in its folder says now: a command
 * there can write that file. A clone's is the object pool its `create.json`
 * names (object-pool.ts `recordedPool`), the folder whole, as a real path:
 * its alternates file names that pool's objects dir and nothing else
 * (safe-git.ts `repositoryConfigProblem`), and git in the clone reads it as
 * the clone's own store. A place's are the objects dirs its repository
 * borrowed when the agent first held it ({@link workspaceBorrowedObjectsFile}).
 * None that lies where the workspace writes ({@link Policy.allowWrite}): it
 * reads that already, and a link a command put there would lead elsewhere.
 * None is in any write grant: a pool is written by the agent on the host
 * alone, and git in the clone writes an object it finds there into its own
 * store when it cannot freshen the pool's copy.
 */
const borrowedObjects = async (
  id: string,
  writable: readonly string[]
): Promise<string[]> => {
  const listed = await listedObjects(id);
  return listed.filter(
    (dir): dir is string =>
      typeof dir === "string" &&
      isAbsolute(dir) &&
      !writable.some((root) => within(dir, root))
  );
};

/** The objects dirs workspace `id` borrows as recorded ({@link borrowedObjects}): a design folder is no repository, and borrows none. */
const listedObjects = async (id: string): Promise<unknown[]> => {
  switch (workspaceIdKind(id)) {
    case "place":
      return (
        (await readRecord(
          workspaceBorrowedObjectsFile(id),
          z.array(z.unknown())
        )) ?? []
      );
    case "clone":
      return await poolOf(id);
    case "design":
      return [];
  }
};

/** Workspace `id`'s recorded pool ({@link borrowedObjects}) at its real path, when it is a folder there. */
const poolOf = async (id: string): Promise<string[]> => {
  const pool = await recordedPool(id);
  const real = pool ? await realpath(pool).catch(() => undefined) : undefined;
  return real && (await stat(real).catch(() => undefined))?.isDirectory()
    ? [real]
    : [];
};

const NODE_MODULES = "/node_modules";

const within = (path: string, root: string): boolean =>
  path === root || path.startsWith(`${root}/`);

/** A script's `#!` line, up to its interpreter's absolute path. */
const SHEBANG = /^#![ \t]*(\/[^\s]+)/u;
/** How much of a command {@link interpreterOf} reads for its `#!` line. */
const SHEBANG_BYTES = 512;

/** The interpreter `path` names on its `#!` line by an absolute path, as named; none for a binary or `#!/usr/bin/env`. */
const interpreterOf = async (path: string): Promise<string | undefined> => {
  const file = await open(path, "r").catch(() => undefined);
  if (!file) {
    return;
  }
  try {
    const head = Buffer.alloc(SHEBANG_BYTES);
    const { bytesRead } = await file.read(head, 0, SHEBANG_BYTES, 0);
    return SHEBANG.exec(head.subarray(0, bytesRead).toString("latin1"))?.[1];
  } catch {
    // A directory, or a file this process may not read: no interpreter.
  } finally {
    await file.close();
  }
};

/**
 * Where every clone and macOS copy is cut (agent workspace.ts
 * `createWorkspace`, layer.ts `makeLayer`): `~/.worktrees/<repo>-<id8>`.
 */
const clonesDir = (home: string): string => join(home, ".worktrees");

/**
 * Every folder a workspace on this machine writes, each at its real path:
 * every place's folder, as the agent recorded it at each hold
 * ({@link workspacePlaceFoldersFile}) and, for a place held before that
 * record was kept, as its `place.json` names it; every design folder, as
 * its tree's `create.json` names it (agent stage-design.ts); the dir every clone and
 * copy is cut in ({@link clonesDir}); the scratch root; the workspaces'
 * caches. Kept for good, not only while a boundary runs: what a sandbox wrote
 * there stays after it closes. Nothing a file in one says is evidence for a
 * grant to any workspace ({@link homeToolchains}).
 */
const workspaceWritten = async (home: string): Promise<string[]> => {
  const ids = await readdir(workspacesDir()).catch(unlessGone<string[]>([]));
  const places = ids.filter((id) => workspaceIdKindOf(id) === "place");
  const designs = await Promise.all(
    ids
      .filter((id) => workspaceIdKindOf(id) === "design")
      .map(async (id) => {
        const created = await readRecord(
          join(workspacesDir(), id, "create.json"),
          z.object({ path: z.unknown().optional() })
        ).catch(() => undefined);
        return typeof created?.path === "string" && isAbsolute(created.path)
          ? [resolveReal(created.path)]
          : [];
      })
  );
  const folders = await Promise.all(
    places.map(async (id) => {
      const [kept, held] = await Promise.all([
        readRecord(workspacePlaceFoldersFile(id), z.array(z.string())),
        readRecord(
          join(workspacesDir(), id, "place.json"),
          z.object({ path: z.unknown().optional() })
        ),
      ]);
      return [
        ...(kept ?? []),
        ...(typeof held?.path === "string" ? [resolveReal(held.path)] : []),
      ].filter((folder) => isAbsolute(folder));
    })
  );
  return unique([
    ...folders.flat(),
    ...designs.flat(),
    ...[
      clonesDir(home),
      workspaceScratchRoot(home),
      ...sharedWorkspaceWrites(),
    ].map(resolveReal),
  ]);
};

/** The most links one {@link resolverOutside} resolution follows: Linux's own limit ("a maximum of 40 symbolic links", path_resolution(7)). */
// @limit external: Linux's own limit, "a maximum of 40 symbolic links" (path_resolution(7))
const MAX_LINKS = 40;

/**
 * Resolves an absolute path as realpath(3) does, one name at a time, each
 * link followed from the real dir it lies in, so `..` after a link climbs
 * from where it points; to none when the path is not there, or when a link
 * on the way lies in a folder of `written` ({@link workspaceWritten}), which
 * a sandbox may have made to lead anywhere. Each name is looked up once per
 * resolver, so the paths of one walk share their dirs' lookups. `onLink`
 * hears each link the resolution follows, by its path and what it reads.
 */
const resolverOutside = (
  written: readonly string[]
): ((
  path: string,
  onLink?: (link: string, target: string) => void
) => Promise<string | undefined>) => {
  // What is at a path: absent (undefined), no link (null), or a link's target.
  const looks = new Map<string, Promise<string | null | undefined>>();
  const look = (path: string): Promise<string | null | undefined> => {
    let found = looks.get(path);
    if (!found) {
      found = lstat(path)
        .then((info) => (info.isSymbolicLink() ? readlink(path) : null))
        .catch(() => undefined);
      looks.set(path, found);
    }
    return found;
  };
  return async (path, onLink) => {
    let real = "/";
    let pending = path.split("/");
    let links = 0;
    for (
      let name = pending.shift();
      name !== undefined;
      name = pending.shift()
    ) {
      // `join` takes "", "." and ".." here as they read from a real dir.
      const next = join(real, name);
      const target = await look(next);
      if (target === undefined) {
        return;
      }
      if (target === null) {
        real = next;
        continue;
      }
      links += 1;
      if (links > MAX_LINKS || written.some((root) => within(next, root))) {
        return;
      }
      onLink?.(next, target);
      real = isAbsolute(target) ? "/" : real;
      pending = [...target.split("/"), ...pending];
    }
    return real;
  };
};

/**
 * The dirs under home where each dir directly below is one tool's own tree:
 * the XDG data dir (`~/.local/share/uv`, `~/.local/share/claude`), `~/.local`
 * (`~/.local/pipx`) and, on macOS, Application Support. Deepest first, so a
 * landing is judged by the deepest one that holds it.
 */
const toolRoots = (home: string): string[] =>
  unique([
    xdgDataHome(),
    join(home, ".local", "share"),
    join(home, ".local"),
    join(home, "Library", "Application Support"),
  ]).sort((a, b) => b.length - a.length);

/**
 * The tool tree a command landing at `landing` runs from: the outermost
 * `node_modules` it lies in (its packages resolve their dependencies up to
 * it); else the dir right below the deepest {@link toolRoots} entry that
 * holds it, never a root itself or `~/.local/state`, where shells keep their
 * histories; else, for a landing elsewhere under home, the dir right below
 * home when that dir is a Python virtual environment (a `pyvenv.cfg` that
 * `trusted` resolves). Anything else under home is the owner's own files or
 * a harness's state, never a tool's.
 */
const toolTreeOf = async (
  landing: string,
  home: string,
  roots: readonly string[],
  trusted: (path: string) => Promise<string | undefined>
): Promise<string | undefined> => {
  const at = landing.indexOf(`${NODE_MODULES}/`);
  if (at >= 0) {
    return landing.slice(0, at + NODE_MODULES.length);
  }
  const root = roots.find((dir) => landing.startsWith(`${dir}/`));
  if (root) {
    const tree = join(root, landing.slice(root.length + 1).split("/")[0] ?? "");
    return roots.includes(tree) || tree === join(home, ".local", "state")
      ? undefined
      : tree;
  }
  const top = join(home, landing.slice(home.length + 1).split("/")[0] ?? "");
  return top !== landing && (await trusted(join(top, "pyvenv.cfg")))
    ? top
    : undefined;
};

/**
 * The toolchains on this process's PATH that live under the home dir, never
 * the home dir itself, and the tool trees under home their commands run
 * from. A global npm or bun install, a `uv tool` or pipx install, Claude
 * Code's own installer, each put a command in a PATH dir as a link into a
 * tree elsewhere under home (`~/.bun/bin/node-gyp` to `~/node_modules`,
 * `~/.local/bin/hf` to `~/.local/share/uv/tools/…`, `~/.local/bin/claude` to
 * `~/.local/share/claude/versions/…`), and the command needs its tree: its
 * dependencies, its virtual environment, the interpreter its `#!` line names
 * (a uv tool's runs `~/.local/share/uv/python/…`). Seatbelt judges a link by
 * where it lands, so without the tree the command is refused (EPERM)
 * wherever it runs from; srt shows it as missing. Each tree is
 * {@link toolTreeOf} the command's landing and of its interpreter's, and,
 * for a command in a Python venv, the prefix of the Python the venv was made
 * from ({@link venvBaseOf}: a pipx venv on pyenv's `~/.pyenv/versions/…`),
 * read only. A tool installed editable, its code in a clone of its own
 * (`~/glm-ocr`), stays refused: that clone is another repository. Never a
 * tree in a git work tree, a clone's (a `.git` in the tree's
 * parent, the tree or any dir down to the landing), and never one that is or
 * lies in a credential store; a store inside a tree stays denied, the deeper
 * entry deciding.
 *
 * Every dir, link, `#!` line and `pyvenv.cfg` this reads lies outside every
 * folder a workspace writes ({@link workspaceWritten}), and so does every
 * dir it grants: a file a sandbox wrote never widens any workspace's grant,
 * its own or another's, and this reading is every workspace's. A PATH dir
 * that is or leads into such a folder grants nothing, nor does a command
 * whose way passes a link there or that lands there, nor its interpreter, its
 * venv's or its tree. A place's own boundary reads its folder already; no
 * other workspace is given a person's own folder by this reading, as
 * {@link toolTreeOf} gives none outside the tool roots, nor a work tree: so
 * a landing in a place grants nothing beyond the place itself, which only
 * that place reads.
 */
export const homeToolchains = async (home: string): Promise<string[]> => {
  const dirs = startedPath()
    .split(delimiter)
    .filter((entry) => entry.startsWith(`${home}/`));
  const written = await workspaceWritten(home);
  const stamp = `${await pathDirsStamp(home, dirs)}\n${written.join("\n")}`;
  if (toolchainsRead?.stamp === stamp) {
    return toolchainsRead.trees;
  }
  const trees = await readHomeToolchains(home, dirs, written);
  toolchainsRead = { stamp, trees };
  return trees;
};

/**
 * The last reading of {@link homeToolchains}, kept under the stamp of the
 * PATH dirs it walked ({@link pathDirsStamp}) and the folders it took
 * nothing from ({@link workspaceWritten}). Every boundary in use reads
 * its policy each look for a narrowing (agent boundary/looks.ts
 * `lookForNarrowing`, every 5 s), and the walk opened every command in every
 * PATH dir under home and read its `#!` line: about 6,600 system calls a
 * workspace a look on build-box, the most of the agent's 87,000 reads a second
 * across its boundaries in use on 2026-11-19. The trees change only as those
 * dirs do, or a folder joins those a workspace writes, so the walk runs
 * again only then.
 */
let toolchainsRead: { stamp: string; trees: string[] } | undefined;

/**
 * What the PATH dirs under home stand as: each one's inode and modification
 * time, which a command installed, removed, renamed or linked again there
 * moves (POSIX `stat`: a directory's `st_mtime` is marked for update as an
 * entry is made, removed or renamed in it), and the dirs themselves. A
 * landing that moves while its link stays (a file rewritten in place) is
 * read at the next change of its PATH dir, or the agent's next start.
 */
const pathDirsStamp = async (
  home: string,
  dirs: readonly string[]
): Promise<string> =>
  [
    home,
    ...(await Promise.all(
      dirs.map((dir) =>
        stat(dir).then(
          (found) => `${dir} ${found.ino} ${found.mtimeMs}`,
          () => `${dir} none`
        )
      )
    )),
  ].join("\n");

/**
 * {@link homeToolchains}' walk of `dirs`, the PATH dirs under `home`, taking
 * nothing from `written` ({@link workspaceWritten}).
 */
const readHomeToolchains = async (
  home: string,
  dirs: readonly string[],
  written: readonly string[]
): Promise<string[]> => {
  const resolveOutside = resolverOutside(written);
  /** `path` at its real path, when neither its way nor its landing lies in `written`. */
  const trusted = async (path: string): Promise<string | undefined> => {
    const real = await resolveOutside(path);
    return real && !written.some((root) => within(real, root))
      ? real
      : undefined;
  };
  const pathDirs = unique(
    (await Promise.all(dirs.map(trusted))).filter(
      (dir): dir is string => dir !== undefined
    )
  );
  const commands = await Promise.all(
    pathDirs.map(async (dir) => {
      const names = await readdir(dir).catch(() => []);
      return names.map((name) => join(dir, name));
    })
  );
  const landings = unique(
    (
      await Promise.all(
        commands.flat().map(async (command) => {
          const landing = await trusted(command);
          if (!landing) {
            return [];
          }
          const named = await interpreterOf(landing);
          const interpreter = named ? await trusted(named) : undefined;
          return interpreter ? [landing, interpreter] : [landing];
        })
      )
    )
      .flat()
      .filter(
        (landing) =>
          landing.startsWith(`${home}/`) &&
          !pathDirs.some((dir) => within(landing, dir))
      )
  );
  const roots = toolRoots(home);
  const stores = credentialStores().flatMap((store) => [
    store,
    resolveDenied(store),
  ]);
  const gits = new Map<string, Promise<boolean>>();
  // `lstat`: a `.git` that is a link counts wherever it leads, or if it
  // leads nowhere.
  const hasGit = (dir: string): Promise<boolean> => {
    let found = gits.get(dir);
    if (!found) {
      found = lstat(join(dir, ".git")).then(
        () => true,
        () => false
      );
      gits.set(dir, found);
    }
    return found;
  };
  const inWorkTree = async (
    tree: string,
    landing: string
  ): Promise<boolean> => {
    const chain = [dirname(tree)];
    for (let dir = dirname(landing); within(dir, tree); dir = dirname(dir)) {
      chain.push(dir);
    }
    return (await Promise.all(chain.map(hasGit))).some(Boolean);
  };
  const allowed = async (tree: string, landing: string): Promise<string[]> =>
    tree.startsWith(`${home}/`) &&
    !written.some((root) => within(tree, root)) &&
    !stores.some((store) => within(tree, store)) &&
    !(await inWorkTree(tree, landing))
      ? [tree]
      : [];
  const trees = await Promise.all(
    landings.map(async (landing) => {
      const [tree, base] = await Promise.all([
        toolTreeOf(landing, home, roots, trusted),
        venvBaseOf(landing, trusted),
      ]);
      return [
        ...(tree ? await allowed(tree, landing) : []),
        ...(base ? await allowed(base, join(base, "bin")) : []),
      ];
    })
  );
  return unique([...pathDirs, ...trees.flat()]);
};

/** `pyvenv.cfg`'s `home = …` line: the dir of the interpreter a venv was made from. */
const VENV_HOME = /^home\s*=\s*(.+?)\s*$/mu;

/**
 * The prefix of the Python a venv was made from, when `landing` is a command
 * in the venv's `bin` (`<venv>/bin/<command>`), as a real path: `pyvenv.cfg`
 * names its `bin` dir as `home` (docs.python.org/3/library/venv.html: "a
 * home key pointing to the Python installation from which the command was
 * run"), and the interpreter loads its standard library and, from a shared
 * build, `libpython` from the prefix above it (a pipx venv made from pyenv's
 * `~/.pyenv/versions/3.12.0`). The `pyvenv.cfg` and the dir it names each
 * as `trusted` resolves them ({@link homeToolchains}). None for a landing
 * outside a venv.
 */
const venvBaseOf = async (
  landing: string,
  trusted: (path: string) => Promise<string | undefined>
): Promise<string | undefined> => {
  const at = await trusted(join(dirname(dirname(landing)), "pyvenv.cfg"));
  const cfg = at
    ? await readFile(at, "utf8").catch(() => undefined)
    : undefined;
  const named = cfg ? VENV_HOME.exec(cfg)?.[1] : undefined;
  if (!(named && isAbsolute(named))) {
    return;
  }
  const real = await trusted(named);
  if (!real) {
    return;
  }
  return basename(real) === "bin" ? dirname(real) : real;
};

/**
 * Linux: what the host keeps outside the home dir that no workspace reads.
 * `/run` and `/var/run` hold every host daemon's socket (the system bus,
 * tailscaled, snapd, sshd's local socket, the user's bus and sessiond under
 * `/run/user`): srt's seccomp layer, which would refuse every unix socket,
 * cannot start under Ubuntu's `bwrap-userns-restrict` AppArmor profile (srt
 * #429), so hiding them by path is the control (artifacts/srt-eval/REPORT.md
 * §5b). The logs hold what services print, a crashed hub's tokens among it:
 * the journal, and rsyslog's copies of it in `/var/log` (`syslog`,
 * `auth.log`), which the `adm` group reads. Crash reports and core dumps hold
 * a crashed process's memory, a browser's cookies among it.
 */
const LINUX_HOST_PRIVATE_DIRS = [
  "/run",
  "/var/run",
  "/var/log",
  "/var/crash",
  "/var/lib/apport",
  "/var/lib/systemd/coredump",
];

/**
 * {@link LINUX_HOST_PRIVATE_DIRS}, and `journalctl` and `coredumpctl` where
 * the agent's PATH finds them (core workspace-needs.ts): they do not run, as
 * with nothing to read they would still report success, as if a workspace
 * could read the journal and found it empty.
 */
const linuxHostPrivate = (): string[] => [
  ...LINUX_HOST_PRIVATE_DIRS,
  ...(["journalctl", "coredumpctl"] as const).flatMap(
    (name) => findProgram(name) ?? []
  ),
];

/**
 * The dirs of the agent's PATH (core workspace-needs.ts) that lie under
 * `roots`, as written: an OS may keep its programs under a dir a boundary
 * hides (`/run`, the home dir). srt 0.0.84 binds an allowed path back under
 * a hidden dir at its parent's real path (`nameLocation`: the parent
 * canonicalized, the last name kept), from what it resolves to, and only
 * when that lies under the same hidden dir (linux-sandbox-utils.js
 * `pushReadDenyDirMounts`: "Not restoring … it resolves outside it"). So a
 * PATH dir whose way passes a link (sdkman's `current/bin`, fnm's
 * multishell dir under `/run`, `~/.nix-profile/bin` into `/nix/store`) is
 * there only at its real path, or not at all; each such link is made again
 * inside, as the host has it ({@link pathLinksUnder}).
 */
const programDirsUnder = (roots: readonly string[]): string[] =>
  startedPath()
    .split(delimiter)
    .filter(
      (dir) => isAbsolute(dir) && roots.some((root) => within(dir, root))
    );

/** A link a boundary makes again inside a dir it hides: at its path, reading what the host's reads. */
export interface PathLink {
  readonly at: string;
  readonly to: string;
}

/**
 * Linux: each link on the way of a PATH dir that lies under a dir a
 * boundary hides (the home dir, `/run`), as the host has it, for the
 * boundary's bwrap to make again in that dir's empty tmpfs (agent
 * boundary-policy.ts `workspaceBwrap`): srt binds such a PATH dir back
 * at its real path alone ({@link programDirsUnder}), and with the links the
 * PATH's own spelling leads there again. A link grants no read: what it
 * leads to is read inside only as far as the policy reads it. None for a
 * PATH dir whose way passes a link in a folder a workspace writes
 * ({@link workspaceWritten}), which a sandbox may have made to lead
 * anywhere.
 */
export const pathLinksUnder = async (): Promise<PathLink[]> => {
  const home = homedir();
  const roots = [home, ...LINUX_HOST_PRIVATE_DIRS];
  const resolveWay = resolverOutside(await workspaceWritten(home));
  const found = await Promise.all(
    programDirsUnder(roots).map(async (dir) => {
      const links: PathLink[] = [];
      const real = await resolveWay(dir, (at, to) => {
        if (roots.some((root) => at !== root && within(at, root))) {
          links.push({ at, to });
        }
      });
      return real ? links : [];
    })
  );
  const byPath = new Map(found.flat().map((link) => [link.at, link]));
  return [...byPath.values()];
};

/**
 * {@link resolveDenied} for a path that may not resolve at all (a link loop,
 * a `..` past a folder that doesn't exist): what it can't resolve, its parent
 * resolved and its last name kept as written. Only ever judged against what
 * a boundary hides, so a path kept as written can only deny more.
 */
export const resolveAsFar = (path: string): string => {
  try {
    return resolveDenied(path);
  } catch {
    const parent = dirname(path);
    return parent === path ? path : join(resolveAsFar(parent), basename(path));
  }
};

/** The credential store one of `paths`, each resolved, is in, but for what `opened` opens of it. */
const storeHolding = (
  paths: readonly string[],
  opened: readonly string[]
): string | undefined =>
  credentialStores()
    .map(resolveDenied)
    .find((root) =>
      paths.some(
        (path) =>
          within(path, root) &&
          !opened.some((folder) => within(folder, root) && within(path, folder))
      )
    );

/** On Linux, the host's runtime dir or log ({@link linuxHostPrivate}) one of `paths`, each resolved, is in. */
const hostHolding = (paths: readonly string[]): string | undefined =>
  process.platform === "darwin"
    ? undefined
    : linuxHostPrivate()
        .map(resolveDenied)
        .find((root) => paths.some((path) => within(path, root)));

/**
 * Why a file may not leave its machine as a delegate's input (a `delegate`
 * or `handoff`'s `inputs`, copied into the delegate's `$TMPDIR/inputs/`),
 * or nothing when it may: what every boundary hides from every workspace,
 * whoever asks. A credential store ({@link credentialStores}: logins, key
 * folders, the hub's own secrets), a file named as a secret
 * ({@link isSecretFileName}), and on Linux the host's runtime dirs and logs
 * ({@link linuxHostPrivate}). `opened` is what the caller's project opens
 * inside a store, as every boundary of the project opens it
 * ({@link projectFolderOf}): a path there, as named and as its real path, is
 * not in that store. Judged on the path as named and on its real path, so a
 * link leads neither into one nor out of one.
 */
export const inputDenial = (
  named: string,
  real: string,
  opened: readonly string[]
): string | undefined => {
  const paths = [resolveAsFar(named), real];
  const store = storeHolding(paths, opened);
  if (store) {
    return `${named} is in ${store}, a credential store no workspace reads`;
  }
  if (paths.some((path) => isSecretFileName(basename(path)))) {
    return `${named} is named as a secret file (.env and its kind), which no workspace reads outside its own clone`;
  }
  const host = hostHolding(paths);
  return host
    ? `${named} is in ${host}, the host's sockets and logs, which no workspace reads; copy the lines the delegate needs into a file of your own and name that`
    : undefined;
};

/** Where a file of a checkout is, for a copy of it: at its `real` path, or no part of the checkout, `leads` the first place outside it that its name leads to. `isShared`: a workspace has written in the checkout, or may have. */
export type CheckoutFile = { isShared: boolean } & (
  { leads: string } | { real: string } | { round: true } | { store: string }
);

/** Every folder a workspace has written in, or a session's was kept in ({@link workspaceWritten}, written-folders.ts); undefined with either unread, where any may be one. */
export const foldersWritten = async (): Promise<
  readonly string[] | undefined
> => {
  try {
    const [now, all] = await Promise.all([
      workspaceWritten(homedir()),
      writtenFolders(),
    ]);
    const kept = resolveReal(ownFoldersKeptDir(homedir()));
    return [...now, ...all.map(({ folder }) => folder), kept];
  } catch {
    // Unread: whoever asks takes any folder for one.
    return undefined;
  }
};

/**
 * Where a file of the checkout at `root` is, as a workspace may be given a
 * copy of it. What lies in the checkout is its own, by whatever links its
 * name leads there. What lies elsewhere is only when nobody but the person
 * can have led it there: no link on the way is in a folder of `written`
 * ({@link foldersWritten}). Neither is in a store, or a place of the host's,
 * that every workspace is kept from; a checkout that lies in one itself is
 * the person's to have there. An answer that it is no part tells nothing of
 * what is there, nor whether anything is.
 */
export const checkoutFiles = async (
  root: string,
  written: readonly string[] | undefined
): Promise<(file: string) => Promise<CheckoutFile>> => {
  const top = await realpath(root);
  const isShared =
    written?.some((one) => within(top, one) || within(one, top)) ?? true;
  const closed = [
    ...credentialStores(),
    ...(process.platform === "darwin" ? [] : linuxHostPrivate()),
  ].map(resolveDenied);
  const inside = closed.filter((one) => one !== top && within(one, top));
  const resolveOutside = written && resolverOutside(written);
  return async (file) => {
    const at = join(top, file);
    let isRound = false;
    const found = await realpath(at).catch((error: unknown) => {
      isRound = errnoCode(error) === "ELOOP";
    });
    // One that isn't there is told as one that is.
    const end =
      found === undefined
        ? await ledTo(top, at)
        : { isOut: !within(found, top), real: found };
    if (isRound && !end.isOut) {
      return { isShared, round: true };
    }
    if (!end.isOut) {
      const store = inside.find((one) => within(end.real, one));
      return store ? { isShared, store } : { isShared, real: end.real };
    }
    const way = await resolveOutside?.(at);
    return way && !closed.some((one) => within(way, one))
      ? { isShared, real: way }
      : { isShared, leads: (await ledTo(top, at)).real };
  };
};

/** Where `path`, in the folder `top`, leads by its links, whether anything is there or not: the first place outside it (`isOut`), or where they end in it. */
const ledTo = async (
  top: string,
  path: string
): Promise<{ isOut: boolean; real: string }> => {
  let at = path;
  for (let links = 0; links <= MAX_LINKS; links += 1) {
    const next = join(resolveAsFar(dirname(at)), basename(at));
    if (!within(next, top)) {
      return { isOut: true, real: at };
    }
    const target = await readlink(next).catch(() => undefined);
    if (target === undefined) {
      return { isOut: false, real: next };
    }
    at = resolve(dirname(next), target);
  }
  return { isOut: false, real: at };
};

/** An account id as the hub mints it: one path component, never `.` or `..`. */
const ACCOUNT_ID = /^[A-Za-z0-9][A-Za-z0-9_-]*$/u;

/**
 * The user layer's entries in the config dir of each Claude account a
 * session of the workspace runs on ({@link workspaceAccountsFile}), by the
 * names that session is given: its `CLAUDE_CONFIG_DIR` is the account's dir,
 * so Claude Code hands out a skill's files under it ("Base directory for this
 * skill: <account>/claude/skills/…"). Each entry there is a link into
 * {@link claudeHome} (`accounts.ts` links them). The account dir lies in a
 * credential store (`accountsRoot`), so only these names open, each kept as
 * written under the dir's real path: srt binds what the name resolves to
 * back at the name, and refuses one that resolves into anything else the
 * policy denies (a link planted at `skills` to `~/.ssh` opens nothing,
 * `restorePlacementOf` in srt 0.0.84); Seatbelt and the judge follow the
 * link to its target, which the user layer's own entries allow. The
 * account's credential, `.claude.json`, transcripts and the rest stay denied.
 */
const accountLayers = async (id: string): Promise<string[]> => {
  const file = workspaceAccountsFile(id);
  const listed = (await readRecord(file, z.array(z.unknown()))) ?? [];
  return listed
    .filter(
      (account): account is string =>
        typeof account === "string" && ACCOUNT_ID.test(account)
    )
    .flatMap((account) => {
      const dir = resolveReal(accountConfigDir(account));
      return [...USER_LAYER_DIRS, ...USER_LAYER_FILES].map((name) =>
        join(dir, name)
      );
    });
};

/** A Claude Code session id: a UUID, as CawCo mints it for a launch (`spill` in harnesses/claude.ts) and the CLI keeps it. */
const SESSION_UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;

/** A CawCo instance id as one path component: never `.` or `..`. */
const INSTANCE_ID = /^[A-Za-z0-9][A-Za-z0-9_-]*$/u;

/**
 * Whether `dir` is one session's spill folder: Claude Code's
 * `<config dir>/projects/<slug>/<session id>/tool-results` under one of
 * `configDirs`, this machine's, or a pi or OpenCode session's {@link workspaceSpillDir}
 * of this workspace. Nothing else in the record opens.
 */
const isSpillDir = (
  id: string,
  dir: string,
  configDirs: readonly string[]
): boolean => {
  if (!isAbsolute(dir) || dir.split("/").includes("..")) {
    return false;
  }
  if (workspaceSpillDir(id, basename(dir)) === dir) {
    return INSTANCE_ID.test(basename(dir));
  }
  const session = dirname(dir);
  const projects = dirname(dirname(session));
  return (
    basename(dir) === "tool-results" &&
    SESSION_UUID.test(basename(session)) &&
    basename(projects) === "projects" &&
    configDirs.includes(dirname(projects))
  );
};

/**
 * Each folder a session of the workspace was launched with for its harness's
 * saved tool results ({@link workspaceSpillsFile}), as a real path, read only.
 * A harness saves a result too large to hand the model to a file and tells
 * the model to read it, by the shell for one too long a line for its file
 * tool: Claude Code "Slice by character range via Bash instead — e.g.
 * python3 -c …" under its config dir, which is a credential store
 * (`accountsRoot`), pi "Use bash: sed -n …" from its host's `TMPDIR`, and
 * OpenCode cuts each line its `read` shows at 2000 characters. So each
 * session's own folder opens, the deeper entry deciding; it holds that
 * session's tool output alone, never a credential or another session's.
 */
/**
 * A macOS copy's folder's root `node_modules` (agent layer.ts
 * `LINKED_MODULES`): the copy's own `node_modules` is a link to it until its
 * own clone is swapped in, and Seatbelt judges the path a link resolves to.
 * Read only, for the workspace's whole life, so the swap narrows nothing; a
 * write there is refused, as everywhere outside the copy. Nothing for a
 * Linux view, whose folder is its own path, nor for a copy of a folder
 * with none.
 *
 * As the copy's `layer.json` records it, never as the folder stands now: the
 * folder is the person's own, which a place's sandbox over it writes, and
 * one that put a link there would have it lead anywhere. The record names
 * the folder at its real path and says the copy was cut with its
 * `node_modules` linked (`modules`), which the agent does only when that
 * was a dir of its own (layer.ts `cloneFolder`), so the path is a real path
 * as recorded. Were it swapped for a link since, Seatbelt and the judge
 * resolve it and find what it leads to outside the grant.
 */
const linkedModules = async (id: string): Promise<string[]> => {
  const layer = await readRecord(
    join(workspacesDir(), id, "layer.json"),
    z.object({
      folder: z.unknown().optional(),
      form: z.unknown().optional(),
      modules: z.unknown().optional(),
    })
  ).catch(() => undefined);
  return layer?.form === "copy" &&
    (layer.modules === "linked" || layer.modules === "own") &&
    typeof layer.folder === "string" &&
    isAbsolute(layer.folder)
    ? [join(layer.folder, "node_modules")]
    : [];
};

const spillDirs = async (id: string): Promise<string[]> =>
  (await workspaceSpills(id)).map(resolveReal);

/**
 * The spill folders workspace `id`'s policy binds ({@link spillDirs}), as
 * they are listed: each one the record names that is a session's spill
 * folder ({@link isSpillDir}). The agent makes each of them before its
 * boundary starts (boundary/decisions.ts `keepSpills`).
 */
export const workspaceSpills = async (id: string): Promise<string[]> => {
  const file = workspaceSpillsFile(id);
  const listed = (await readRecord(file, z.array(z.unknown()))) ?? [];
  const configDirs = claudeConfigDirs();
  return listed.filter(
    (dir): dir is string =>
      typeof dir === "string" && isSpillDir(id, dir, configDirs)
  );
};

/** A project id as the hub mints and accepts it (hub project-folder.ts `PROJECT_ID`). */
const PROJECT_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/u;

/**
 * The folder of the project the workspace's work belongs to
 * ({@link workspaceProjectFile}), read only ({@link projectFolderOf}). None
 * for a workspace of no project.
 */
const projectFolder = async (id: string): Promise<string[]> => {
  const file = workspaceProjectFile(id);
  const project = await readRecord(
    file,
    z.string().regex(PROJECT_ID, "a project id")
  );
  return project === undefined ? [] : projectFolderOf(project);
};

/**
 * Project `project`'s folder on the hub's machine, as a real path: what one
 * delegate hands in (`outputs`, copied into `assets/<item>/`), its project's
 * `knowledge/` and tasks, for the next delegate to read. It lies in the
 * hub's data dir, a credential store (the hub's database with its tokens and
 * keys, its backups, the transcript index, every other project's folder), so
 * only this one folder opens, the deeper entry deciding; nothing writes it.
 * THE ONE DEFINITION of that opening: a workspace's boundary reads it
 * ({@link projectFolder}), and a session of the project may name a file in
 * it as a delegate's input ({@link inputDenial}). None on a machine that is
 * not the hub's, where the folder does not exist (its delegates read the
 * folder with `folder_read`). The hub makes the folder before it cuts a
 * workspace of the project (hub project-folder.ts `makeProjectFolder`), so a
 * boundary has the folder from its first start, and its form does not change
 * when the folder is first used.
 */
export const projectFolderOf = async (project: string): Promise<string[]> => {
  if (!PROJECT_ID.test(project)) {
    throw new Error(`"${project}" is not a project id`);
  }
  const folder = join(hubProjectsDir(), project);
  const found = await stat(folder).catch(() => undefined);
  if (!found?.isDirectory()) {
    return [];
  }
  const real = resolveReal(folder);
  // Only the folder itself, never one its name leads out of the projects dir.
  return dirname(real) === resolveReal(hubProjectsDir()) ? [real] : [];
};

/**
 * The `package.json` of every folder above `clone`, up to the home dir and
 * the home dir's own, read only. Node's package-scope lookup reads each
 * folder's `package.json` upwards until one is there ("PACKAGE_SCOPE",
 * nodejs.org/api/esm.html#resolution-algorithm-specification), and a lookup
 * from the clone's own folder given with no trailing slash starts at its
 * parent: knip 6.43.0's `createRequire(process.cwd())` (util/require.js) and
 * mlly 1.8.2's `pathToFileURL(process.cwd())` (`_resolve`, under local-pkg
 * and unplugin-icons). On Linux the denied home is an empty tmpfs whose
 * lookups answer ENOENT, and the walk goes on; Seatbelt answers EPERM, which
 * Node raises ("Cannot read package config /Users/…/package.json: operation
 * not permitted"): in a Mac workspace knip read no dependency's manifest and
 * the decision host's build failed.
 */
const ancestorManifests = (clone: string, home: string): string[] => {
  const manifests: string[] = [];
  for (let dir = dirname(clone); within(dir, home); dir = dirname(dir)) {
    manifests.push(join(dir, "package.json"));
    if (dir === home) {
      break;
    }
  }
  return manifests;
};

/**
 * The files that pin a tool's version and hold nothing else: asdf's and
 * mise's `.tool-versions`, the idiomatic files pyenv, nodenv, nvm, rbenv,
 * goenv, jenv and tfenv read (`.python-version`, `.node-version`, `.nvmrc`,
 * `.ruby-version`, `.go-version`, `.java-version`, `.terraform-version`,
 * `.bun-version`), sdkman's `.sdkmanrc` and rustup's toolchain files. Never
 * a `mise.toml` or `.prototools`, which hold an `[env]` beside the versions.
 */
const VERSION_FILES = [
  ".tool-versions",
  ".python-version",
  ".node-version",
  ".nvmrc",
  ".ruby-version",
  ".go-version",
  ".java-version",
  ".terraform-version",
  ".bun-version",
  ".sdkmanrc",
  "rust-toolchain",
  "rust-toolchain.toml",
];

/**
 * Each version file ({@link VERSION_FILES}) of every folder above `clone`,
 * up to the home dir and the home dir's own, read only: a version manager
 * walks up from the working dir for the nearest one, as it does in the
 * person's shell, where a clone under the home dir takes the home dir's
 * `.tool-versions` or `.python-version` when it has none of its own. Named
 * whether there or not, as {@link ancestorManifests} are: on macOS a denied
 * one answers EPERM, which a manager may take as a failure.
 */
const ancestorVersionFiles = (clone: string, home: string): string[] =>
  ancestorManifests(clone, home).flatMap((manifest) =>
    VERSION_FILES.map((name) => join(dirname(manifest), name))
  );

/**
 * The credential stores a workspace's writes are denied in: every one, but
 * for a design folder's tree (core workspace-id.ts `design`) the stores that
 * hold its folder (the hub's data dir, where its artifacts root lies). Its
 * writes are its folder alone (`allowWrite`), so nothing else in those
 * stores opens; and a deny above the folder would refuse every write in it
 * on macOS, whose profile lets a later deny win (boundary-policy.ts
 * `seatbeltProfile`). A store at the folder itself or inside it stays denied.
 */
const designStoresOpen = (
  id: string,
  clone: string,
  stores: readonly string[]
): readonly string[] =>
  workspaceIdKind(id) === "design"
    ? stores.filter((store) => !(clone !== store && within(clone, store)))
    : stores;

/** The folder a macOS copy was made from, by its real path, as its `layer.json` records it (agent layer.ts); none for any other workspace. */
const copiedFrom = async (id: string): Promise<string | undefined> => {
  const layer = await readRecord(
    join(workspacesDir(), id, "layer.json"),
    z.object({ folder: z.string(), form: z.literal("copy") })
  ).catch(() => undefined);
  return layer && isAbsolute(layer.folder) ? layer.folder : undefined;
};

/**
 * What this machine runs its agents from in the home, which no delegate of a
 * folder that holds it writes: the harnesses' own folders ({@link
 * harnessHomes}), and the programs under the home that the PATH of this
 * process names, with the trees they lead into. Not what the workspace's view
 * lays a layer of its own over: what is written there stays the workspace's.
 */
const agentsRunFrom = async (
  id: string,
  home: string,
  look: PolicyLook
): Promise<string[]> => {
  const layered = ((await readWorkspaceStores(id))?.mounts ?? []).map(
    ({ at }) => look.denied(at)
  );
  return [
    ...harnessHomes(),
    join(xdgDataHome(), "claude"),
    ...[...programDirsUnder([home]), ...(await look.toolchains())].filter(
      (path) => {
        const real = look.denied(path);
        return !layered.some((at) => within(real, at) || within(at, real));
      }
    ),
  ];
};

/**
 * What is closed in a folder a workspace writes, `allowWrite`, as the policy's
 * denies: everywhere else nothing is written anyway.
 *
 * - In every workspace, what CawCo keeps ({@link cawcoOwn}) and the folder all
 *   clones are cut in ({@link clonesDir}): each is another workspace's.
 * - In a delegate's, what this machine's agents run from ({@link
 *   agentsRunFrom}).
 *
 * A workspace whose folder lies in one of CawCo's own writes nothing in it, but
 * for a design's, which is there for its files alone, and one in the folder of
 * scratch dirs. A macOS copy is closed where it holds a copy of each, so its
 * delegate is told and nothing of it is landed. A path that is a link is denied
 * by where it leads, and by its own name where one is judged by it.
 */
const closedIn = async (
  { id, clone }: { clone: string; id: string },
  allowWrite: readonly string[],
  look: PolicyLook
): Promise<{ hidden: string[]; unwritten: string[] }> => {
  const { hidden, scratch, unwritten } = cawcoOwn();
  const home = homedir();
  const kind = workspaceIdKind(id);
  const inWritten = (path: string): boolean =>
    allowWrite.some((root) => within(path, root));
  const named = (paths: readonly string[]): string[] =>
    paths
      .map((path) => join(look.denied(dirname(path)), basename(path)))
      .filter((path) => look.denied(path) !== path);
  const both = (paths: readonly string[]): string[] => [
    ...paths.map(look.denied),
    ...named(paths),
  ];
  const others = both([
    clonesDir(home),
    ...(kind === "clone" ? await agentsRunFrom(id, home, look) : []),
  ]);
  const roots = hidden.map(look.denied);
  const inOwn =
    kind !== "design" &&
    roots.some(
      (root) =>
        within(clone, root) &&
        !scratch
          .map(look.denied)
          .some((dir) => within(dir, root) && within(clone, dir))
    );
  const from = kind === "clone" ? await copiedFrom(id) : undefined;
  return {
    hidden: roots.filter((root) => root !== clone && inWritten(root)),
    unwritten: [
      ...[
        ...both(unwritten),
        ...(process.platform === "darwin" ? named(hidden) : []),
      ].filter(inWritten),
      // A workspace over one of these itself is there to work on it.
      ...others.filter((path) =>
        allowWrite.some((root) => root !== path && within(path, root))
      ),
      ...(from
        ? [...both(unwritten), ...others]
            .filter((path) => path !== from && within(path, from))
            .map((path) => join(clone, relative(from, path)))
        : []),
      ...(inOwn ? [clone] : []),
    ],
  };
};

/**
 * This machine's paths as one look finds them: where each leads is asked of
 * the file system once, and shared by every policy worked out in that look.
 * Most of a policy names the machine's own paths (its credential stores,
 * toolchains and caches), the same for every workspace. Made for one look
 * and let go with it, never kept: the next one asks again.
 */
export interface PolicyLook {
  /** {@link resolveDenied}. */
  readonly denied: (path: string) => string;
  /** {@link linuxHostPrivate}. */
  readonly hostPrivate: () => string[];
  /** {@link resolveReal}. */
  readonly real: (path: string) => string;
  /** {@link homeToolchains} of the home dir. */
  readonly toolchains: () => Promise<string[]>;
}

/** `ask`, each answer kept for as long as what it returns is. A throw is not kept. */
const askedOnce = (
  ask: (path: string) => string
): ((path: string) => string) => {
  const answers = new Map<string, string>();
  return (path) => {
    let answer = answers.get(path);
    if (answer === undefined) {
      answer = ask(path);
      answers.set(path, answer);
    }
    return answer;
  };
};

export const policyLook = (): PolicyLook => {
  let hostPrivate: string[] | undefined;
  let toolchains: Promise<string[]> | undefined;
  return {
    denied: askedOnce(resolveDenied),
    hostPrivate: () => {
      hostPrivate ??= linuxHostPrivate();
      return hostPrivate;
    },
    real: askedOnce(resolveReal),
    toolchains: () => {
      toolchains ??= homeToolchains(homedir());
      return toolchains;
    },
  };
};

/**
 * The workspace's policy on this machine as it stands now, or as `look`, one
 * taken now, finds it: every path a real path but the account layer names
 * ({@link accountLayers}).
 */
export const workspacePolicy = async (
  workspace: WorkspaceRef,
  look = policyLook()
): Promise<Policy> => {
  const home = homedir();
  const real = (paths: string[]): string[] => unique(paths.map(look.real));
  // Paths that only go into a deny rule: one this process may not look up is
  // denied as written (`resolveDenied`).
  const denied = (paths: string[]): string[] => unique(paths.map(look.denied));
  const clone = look.real(workspace.path);
  const scratch = look.real(workspaceScratchDir(workspace.id));
  const stores = denied(credentialStores());
  const mac = process.platform === "darwin";
  const caches = [...sharedWorkspaceWrites(), ...(await darwinUserDirs())];
  // The host stores it reaches: on Linux the host's own, which its view lays
  // an overlay over, on macOS its own clones of them (workspace-stores.ts).
  // A version manager's root on the host is read too: on macOS its shims
  // and the links in it name the host's root, whatever its clone holds.
  const packageStores = (await readWorkspaceStores(workspace.id))?.stores ?? [];
  const javaHome = hostJavaHome();
  const allowWrite = await writeRoots(workspace, look);
  const allowRead = unique([
    ...real([
      workspace.path,
      // Its state dir's read-only part and its scratch dir: the state dir
      // itself (its hook, executor, policy, boundary record) is the host's.
      workspaceReadOnlyDir(workspace.id),
      workspaceScratchDir(workspace.id),
      // Its door sockets, under the runtime dir on Linux (`workspaceDoorDir`).
      workspaceDoorDir(workspace.id),
      ...caches,
      ...packageStores.map((store) => store.at),
      ...packageStores
        .filter((store) => isVersionManager(store.name))
        .map((store) => store.host),
      ...(await look.toolchains()),
      ...ancestorManifests(workspace.path, home),
      ...ancestorManifests(clone, home),
      ...ancestorVersionFiles(workspace.path, home),
      ...ancestorVersionFiles(clone, home),
      join(home, ".gitconfig"),
      userGitConfigDir(),
      ...hostToolCaches(),
      ...(await darwinDeveloperBundle()),
      // The JDK Maestro runs on (agent boundary-env.ts `workspaceMaestroEnv`), wherever
      // it is installed, under home included.
      ...(javaHome ? [javaHome] : []),
      binaryRoot(),
      ...USER_LAYER_DIRS.map((name) => join(claudeHome(), name)),
      // What the fleet sync writes that a harness loads, read only: CawCo's
      // own dirs of the fleet's skills, subagents, plugins (Claude Code runs
      // a plugin's hooks from where it lies) and memory, and the user
      // layer's files (core paths/fleet.ts `fleetSyncedPaths`).
      ...fleetSyncedPaths(),
      ...(mac
        ? ["Developer", "Preferences", "Keychains"].map((name) =>
            join(home, "Library", name)
          )
        : []),
    ]),
    // Kept as recorded: each is a real path already, outside every folder
    // the workspace writes, so no link a command makes leads it elsewhere.
    ...(await borrowedObjects(workspace.id, allowWrite)),
    ...(await accountLayers(workspace.id)),
    ...(mac ? [] : programDirsUnder([home, ...LINUX_HOST_PRIVATE_DIRS])),
    ...(await projectFolder(workspace.id)),
    ...(await spillDirs(workspace.id)),
    ...(await linkedModules(workspace.id)),
  ]);
  // A place: what only its owner may read in it is hidden from the
  // shell and file tools in it, for reading and writing (`ownerOnlyIn`).
  const lead = workspaceIdKind(workspace.id) === "place";
  // At most `OWNER_ONLY_MAX`, past it denied as the dirs that hold them.
  const ownerOnly = lead
    ? collapsed(await ownerOnlyIn(clone), clone, OWNER_ONLY_MAX)
    : [];
  // What shares an inode with a file elsewhere is only read (`linkedIn`).
  const linked = lead ? await linkedIn(clone) : [];
  const closed = await closedIn({ id: workspace.id, clone }, allowWrite, look);
  const denyRead = unique([
    look.denied(home),
    ...stores,
    ...closed.hidden,
    ...ownerOnly,
    ...(mac ? [] : denied(look.hostPrivate())),
  ]);
  return {
    home,
    clone,
    scratch,
    ...(lead ? { protectConfig: PROTECTED_CONFIG } : {}),
    denyRead,
    // An entry that is a deny entry itself would re-allow it whole (srt:
    // `allowRead` wins a tie; the judge: a tie denies), so it is left out, and
    // srt and the judge agree on every path. A store deeper than an entry
    // stays denied: the deeper entry decides.
    allowRead: allowRead.filter((path) => !denyRead.includes(path)),
    allowWrite,
    denyWrite: unique([
      ...denied(
        (await workspaceDenies(workspace))
          .filter((deny) => !deny.srt)
          .map(({ path }) => path)
      ),
      ...designStoresOpen(workspace.id, clone, stores),
      ...closed.unwritten,
      ...ownerOnly,
      ...linked,
    ]),
  };
};
