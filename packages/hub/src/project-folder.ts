/**
 * A project's folder on the hub (§5.1 of the Projects spec): the project's own
 * files, kept in a git repository of their own so every change is a commit
 * with an author and a message.
 *
 * ```
 * AGENTS.md   you own it; agents propose
 * tasks/      one file per task
 * stages.md   stages, kinds, moves, views
 * views/  delegates/  routines/  knowledge/
 * memory/  assets/  design/  decisions/
 * ```
 *
 * The folder is `<data>/projects/<projectId>/`, beside the database. It is
 * made on first use with one commit holding an AGENTS.md stub; every other
 * folder appears when something is first written into it (git keeps no empty
 * folders, and nothing here pretends to).
 *
 * A path a caller names is relative to the folder and is refused when it is
 * absolute, climbs out with `..`, reaches into `.git`, or follows a link out
 * of the folder. Writes and deletes are commits, taken one at a time per
 * project: a promise chain per project keeps two commits from interleaving.
 *
 * Sessions commit in the folder too, with their own git, at any moment. The
 * hub's commit is built beside theirs, and moves HEAD and the index they
 * share together, under git's own lock ({@link commitPaths}), so neither
 * loses the other's files.
 *
 * Every git call runs with the hub's own identity (`-c user.name/user.email`,
 * never written to any config) and without the machine's global or system git
 * config, so an operator's signing key, hooks or aliases never reach it.
 */

import type { Stats } from "node:fs";
import {
  lstat,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  rmdir,
  stat,
  unlink,
  writeFile,
} from "node:fs/promises";
import { devNull, tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, sep } from "node:path";
import { errnoCode } from "@cawco/core/absent";
import { QUIET_MS } from "@cawco/core/bounded";
import { makeFolder } from "@cawco/core/folders";
import { freeBytes } from "@cawco/core/free-bytes";
import { copyIndex } from "@cawco/core/git-index";
import { makeKeyedLock } from "@cawco/core/keyed-lock";
import { nulIn } from "@cawco/core/nul";
import type {
  OfficeEdit,
  OfficeEdited,
  OfficeText,
} from "@cawco/core/office-edit";
import { hubAreasDir, hubProjectsDir } from "@cawco/core/paths/hub";
import { TOOL_ANSWER_CHARS } from "@cawco/core/prompt-budget";
import { runLive } from "@cawco/core/run-captured";
import { SAFE_GIT_ENV, SAFE_GIT_FLAGS } from "@cawco/core/safe-git";
import { shortSha } from "@cawco/core/short-id";
import { readRecord, writeStateFile } from "@cawco/core/state-file";
import { secondsOf } from "@cawco/core/time";
import { unhandled } from "@cawco/core/unhandled";
import { fileHistoryWords } from "@cawco/core/words/file-history";
import { officeEditWords } from "@cawco/core/words/file-viewer";
import { projectRulesWords } from "@cawco/core/words/project-rules";
import { projectTrashWords } from "@cawco/core/words/project-trash";
import { workWords } from "@cawco/core/words/work";
import { FOLDER_FILE_LIMIT } from "@cawco/core/workspace/controls";
import { resolveReal } from "@cawco/core/workspace-judge";
import { systemProgram } from "@cawco/core/workspace-needs";
import { Effect, Result, Schedule } from "effect";
import { Elysia, ElysiaStatus, problem, t, type UnwrapSchema } from "elysia";
import { fileTypeFromBlob } from "file-type";
import { z } from "zod";
import type { HubLifetimeShape } from "./lifetime";
import { isUnread, mediaAnswer, type ReadPart } from "./media-parts";
import {
  isModelPicture,
  type ModelPicture,
  modelPicture,
} from "./model-picture";
import { nextTurn } from "./next-turn";
import {
  OFFICE_EDIT,
  type OfficeEditRefused,
  officeEdited,
  officeEditUnfit,
  officeText,
} from "./office-edit";
import { dropDeadRefLocks, dropLocks, holdsHistory } from "./own-repository";
import { type AnyProblem, isProblem } from "./refusal";
import { servedAsIs, viewedFile, viewedHeaders } from "./viewed-file";

/**
 * Where every project's folder lives: `projects/` beside the database, by
 * core's one rule, which the agent's workspace policy reads them by too.
 */
const PROJECTS_DIR = hubProjectsDir();
/**
 * Where every area's folder lives (core areas.ts): `areas/` beside
 * `projects/`. An area's folder is kept by this module as a project's is,
 * under its key `area:<id>` ({@link areaFolder}): its `decides.md`,
 * `delegates/`, read by the project's own loaders, every
 * change a commit.
 */
const AREAS_DIR = hubAreasDir();
const AREA_KEY = "area:";

/** The key this module keeps area `areaId`'s folder by, in place of a project id. */
export const areaFolder = (areaId: string): string => `${AREA_KEY}${areaId}`;

/** What forgetting a project set aside, kept rather than erased (project-trash.ts). */
export const PROJECT_TRASH_DIR = join(PROJECTS_DIR, ".trash");

/** How a write's content is given: words as they are, or bytes as base64 (a font, an image). */
export const FOLDER_ENCODINGS = ["utf8", "base64"] as const;
export type FolderEncoding = (typeof FOLDER_ENCODINGS)[number];
/** The longest content a write takes as given: a whole file's bytes, as base64, are a third longer. */
export const FOLDER_CONTENT_LIMIT = Math.ceil(FOLDER_FILE_LIMIT / 3) * 4;
const WHITESPACE = /\s+/gu;
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/u;

/**
 * `content` as what a write puts in the file: the words themselves, or the
 * bytes its base64 spells; refused when it is not base64, or is words with
 * a NUL among them, which no reader of text would take back
 * ({@link readFolderFile}). The write sizes it ({@link FOLDER_FILE_LIMIT})
 * as any other.
 */
export const folderContent = (
  content: string,
  encoding: FolderEncoding = "utf8"
) => {
  if (encoding === "utf8") {
    const nul = nulIn(content);
    return nul === undefined
      ? content
      : problem(422, {
          code: "folder-write-unfit",
          detail: `The content holds a NUL character at ${nul}, and a text file with one can't be read back as text. Take it out, or give the file's bytes as base64.`,
        });
  }
  const compact = content.replace(WHITESPACE, "");
  if (compact.length % 4 !== 0 || !BASE64.test(compact)) {
    return problem(400, {
      code: "folder-content-not-base64",
      detail:
        "The content is not base64: give the file's bytes as standard base64 (A–Z, a–z, 0–9, + and /, padded with =).",
    });
  }
  return new Uint8Array(Buffer.from(compact, "base64"));
};
/** Entries one listing answers before it says it stopped. */
// @limit measured: a page; the next page's cursor rides the answer. 2000 is the rows one page returns
const LIST_LIMIT = 2000;
/** Commits one history answers by default, and at most. */
const HISTORY_DEFAULT = 50;
// @limit measured: a page; the answer's `more` and a `skip` walk on to the next page. 200 is the most commits one page returns
const HISTORY_LIMIT = 200;
// @limit measured: the longest path in 15 project folders is 169 bytes (build-box, 2026-11-26)
const PATH_LIMIT = 1024;

const HUB_NAME = "CawCo hub";
const NO_REPLY = "noreply@cawco.invalid";
/** A new project's index: who it is for, the person's Notes, and the Rules `memory_rule` adds to (memory-lessons.ts). */
const AGENTS_STUB = `# AGENTS.md\n\n${projectRulesWords.indexIntro}\n\n## Notes\n\n## Rules\n`;

/** Who a commit is by: you, or the session that asked for it. */
export interface FolderAuthor {
  email?: string;
  name: string;
}

/** The operator: every write the dashboard makes. */
export const YOU: FolderAuthor = { name: "you" };

interface FolderEntry {
  kind: "file" | "folder" | "link";
  /** From the folder's root, `/` between parts. */
  path: string;
  /** Bytes, for a file. */
  size?: number;
}

export interface FolderListing {
  entries: FolderEntry[];
  /** The folder listed, from the root; `""` is the root. */
  path: string;
  /** True when the listing stopped at its cap before the last entry. */
  truncated: boolean;
}

export interface FolderFile {
  content: string;
  path: string;
  /** The file's bytes' sha256: what a write of it names as what it read (`FOLDER_WRITE.read`). */
  sha256: string;
  size: number;
}

/** A write or delete as it landed. */
export interface FolderCommit {
  /** False when the content was already what was asked: no commit was made. */
  changed: boolean;
  path: string;
  /** The folder's commit after this change (HEAD). */
  sha: string;
}

interface FolderChange {
  author: string;
  /** ISO 8601, the author's time. */
  date: string;
  /** The subject line. */
  message: string;
  sha: string;
}

export interface FolderHistory {
  commits: FolderChange[];
  /** Older commits exist past these: ask again with `skip` set to how many were read. */
  more: boolean;
  /** The file, or `""` for the whole folder. */
  path: string;
  /** How the file on disk stands to `commits`; null for a folder's history. */
  stands: FileStands | null;
}

/** How a file on disk stands to its newest commit. */
type FileStands =
  /** The file holds what its newest commit does. */
  | { kind: "saved" }
  /** It holds what no commit does yet, as while a session is at work on it: when it was last written, ISO 8601. */
  | { at: string; kind: "unsaved" }
  /** There is no file at the path now. */
  | { kind: "gone" };

/** An exclusive write refused: a file in its folder already holds its place (FolderWriteOptions.exclusive). */
const taken = (rel: string, holder: string) =>
  problem(409, {
    code: "folder-place-taken",
    detail: `${rel} was not written: ${holder} already holds its place in the folder.`,
  });

const PROJECT_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/u;
const DRIVE = /^[A-Za-z]:/u;
const NAME_UNSAFE = /[<>]/gu;
const EMAIL = /^[^\s<>]+@[^\s<>]+$/u;
const TRAILING_DOT = /\.$/u;
const MIB = 1024 * 1024;

const isMissing = (error: unknown): boolean => {
  const code = errnoCode(error);
  return code === "ENOENT" || code === "ENOTDIR";
};

const noop = (): void => undefined;

const hasControl = (text: string): boolean => {
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code < 32 || code === 127) {
      return true;
    }
  }
  return false;
};

/** `1 MiB`, `1.05 MiB`, `12 KiB`. */
const size = (bytes: number): string =>
  bytes >= MIB
    ? `${Number((bytes / MIB).toFixed(2))} MiB`
    : `${Math.ceil(bytes / 1024)} KiB`;

/**
 * `raw` as a path inside the folder, parts joined by `/`; `""` is the folder
 * itself. Refuses anything that could reach past the folder or into its
 * history. Exported for the tools that name paths before they touch them.
 */
export const folderPath = (raw: string) => {
  if (raw.length > PATH_LIMIT) {
    return problem(400, {
      code: "folder-path-too-long",
      detail: `The path is ${raw.length} characters long; paths stop at ${PATH_LIMIT}.`,
    });
  }
  if (hasControl(raw)) {
    return problem(400, {
      code: "folder-path-control",
      detail:
        "The path holds a control character; name files with printable characters.",
    });
  }
  if (raw.includes("\\")) {
    return problem(400, {
      code: "folder-path-backslash",
      detail: `${raw} uses a backslash; separate folders with "/".`,
    });
  }
  if (isAbsolute(raw) || DRIVE.test(raw)) {
    return problem(400, {
      code: "folder-path-absolute",
      detail: `${raw} is an absolute path; name a path inside the project folder, like tasks/T-1.md.`,
    });
  }
  const parts = raw.split("/").filter((part) => part !== "" && part !== ".");
  if (parts.includes("..")) {
    return problem(400, {
      code: "folder-path-outside",
      detail: `${raw} climbs out of the project folder with ".."; name a path inside it.`,
    });
  }
  if (parts.some((part) => part.toLowerCase() === ".git")) {
    return problem(400, {
      code: "folder-path-in-git",
      detail: `${raw} reaches into .git, the folder's history; only the hub writes there.`,
    });
  }
  return parts.join("/");
};

/** The lifetime of the hub this process runs (`foldersRunOn`). */
let runsOn: Pick<HubLifetimeShape, "run"> | undefined;

/**
 * Gives the folders the hub's lifetime, which every wait here runs on: the
 * hub's close ends a commit's tries past another git, an Office edit under
 * way and a read ({@link whileOpen}). The server gives it before anything asks for a folder.
 */
export const foldersRunOn = (lifetime: Pick<HubLifetimeShape, "run">): void => {
  runsOn = lifetime;
};

const hubLifetime = (): Pick<HubLifetimeShape, "run"> => {
  if (!runsOn) {
    throw new Error("a project's folder was asked for before its hub was made");
  }
  return runsOn;
};

/**
 * A folder read on the hub's lifetime: once the hub closes it never answers,
 * so whoever waits on it goes no further, to a database closed by then.
 */
const whileOpen = <A>(read: () => Promise<A>): Promise<A> =>
  hubLifetime().run(Effect.promise(read));

/** What one commit changed in a project's folder: the files it wrote, and the files it took out. */
export interface FolderCommitted {
  deleted: string[];
  written: string[];
}

/** Who hears what each commit changed in a project's folder (`onFolderCommits`). */
const commitListeners = new Set<
  (projectId: string, change: FolderCommitted) => void
>();

/**
 * Hears every commit to a project's folder, once it stands and the folder's
 * turn is over: the files it wrote (a move's destination included) and the
 * files it took out (a move's source included). What lives as long as a
 * file there (a project's page, server.ts) goes with it; what was made
 * against a file (a delegate type proposal, type-proposals.ts) is checked again. Answers
 * what stops hearing.
 */
export const onFolderCommits = (
  listener: (projectId: string, change: FolderCommitted) => void
): (() => void) => {
  commitListeners.add(listener);
  return () => {
    commitListeners.delete(listener);
  };
};

/** Tells each listener what a commit changed; a commit that changed nothing is told to none. */
const tellCommitted = (projectId: string, change: FolderCommitted): void => {
  if (change.written.length + change.deleted.length === 0) {
    return;
  }
  for (const listener of commitListeners) {
    listener(projectId, change);
  }
};

/** The check each guarded path's content passes before any write commits it (`guardFolderFile`). */
const guards = new Map<string, (text: string) => string[]>();

/**
 * Makes every write of `rel` in any project's folder pass `check` first,
 * the dashboard's, a session's `folder_write` and the hub's own alike: a
 * write it finds problems in is refused (422) with them, and nothing of it
 * is written. Answers what lifts the guard.
 */
export const guardFolderFile = (
  rel: string,
  check: (text: string) => string[]
): (() => void) => {
  guards.set(rel, check);
  return () => {
    guards.delete(rel);
  };
};

/** Refuses `bytes` for `rel` when its guard finds problems in them. */
const guarded = (rel: string, bytes: Uint8Array) => {
  const check = guards.get(rel);
  const problems = check ? check(new TextDecoder().decode(bytes)) : [];
  return problems.length > 0
    ? problem(422, {
        code: "folder-write-unfit",
        detail: `${rel} was not written: ${problems.join(" ")}`,
      })
    : undefined;
};

/** The folder on disk of a project the hub keeps, whether or not it has been made: its id was checked when the project was made, so no id is refused here ({@link projectRoot}). */
export const storedProjectRoot = (project: { id: string }) =>
  join(PROJECTS_DIR, project.id);

/**
 * The bytes free on the disk a project's folder is on (core free-bytes.ts,
 * the one reading of free space), read at the nearest folder that exists
 * since the project's own may not be made yet. Its id was checked when the
 * project was made ({@link storedProjectRoot}).
 */
export const folderFreeBytes = async (project: {
  id: string;
}): Promise<number> => {
  let at = storedProjectRoot(project);
  while (!(await stat(at).catch(() => undefined)) && dirname(at) !== at) {
    at = dirname(at);
  }
  return await freeBytes(at);
};

/** The project's folder on disk, whether or not it has been made; refuses anything that is not a project id. */
export const projectRoot = (projectId: string) => {
  if (projectId.startsWith(AREA_KEY)) {
    const areaId = projectId.slice(AREA_KEY.length);
    if (!PROJECT_ID.test(areaId)) {
      return problem(400, {
        code: "folder-area-id-unfit",
        detail: `${areaId} is not an area id.`,
      });
    }
    return join(AREAS_DIR, areaId);
  }
  if (!PROJECT_ID.test(projectId)) {
    return problem(400, {
      code: "folder-project-id-unfit",
      detail: `${projectId} is not a project id.`,
    });
  }
  return join(PROJECTS_DIR, projectId);
};

/**
 * The id of the project whose folder on the hub holds `cwd`: `projects/<id>`
 * or a folder inside it, compared as real paths, so a link into the folder
 * counts and one out of it does not. Undefined for any other folder, the
 * trash and an area's included. Whether the project exists is the caller's
 * to read.
 */
export const projectOfHubFolder = (cwd: string): string | undefined => {
  if (!isAbsolute(cwd)) {
    return undefined;
  }
  let inside: string;
  try {
    inside = relative(resolveReal(PROJECTS_DIR), resolveReal(cwd));
  } catch {
    // A `..` past a folder that does not exist names no folder yet.
    return undefined;
  }
  const [id] = inside.split(sep);
  return id && id !== ".." && !isAbsolute(inside) && PROJECT_ID.test(id)
    ? id
    : undefined;
};

// --- git -------------------------------------------------------------------

/** The hub's environment without any `GIT_*` it was started with, and without global or system config. */
let gitEnvironment: Record<string, string> | undefined;
const gitEnv = (): Record<string, string> => {
  if (!gitEnvironment) {
    const env: Record<string, string> = {};
    for (const [key, value] of Object.entries(process.env)) {
      if (value !== undefined && !key.startsWith("GIT_")) {
        env[key] = value;
      }
    }
    gitEnvironment = {
      ...env,
      GIT_TERMINAL_PROMPT: "0",
      // A path is a path: `*` or `:(glob)` in a file name is not a pattern.
      GIT_LITERAL_PATHSPECS: "1",
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_CONFIG_GLOBAL: devNull,
      ...SAFE_GIT_ENV,
    };
  }
  return gitEnvironment;
};

/** `git` with `args` as it runs against the project folder at `root`. */
const gitArgv = (root: string, args: readonly string[]) => [
  "git",
  ...SAFE_GIT_FLAGS,
  `--git-dir=${join(root, ".git")}`,
  `--work-tree=${root}`,
  "-c",
  `user.name=${HUB_NAME}`,
  "-c",
  `user.email=${NO_REPLY}`,
  "-c",
  "init.defaultBranch=main",
  "-c",
  "commit.gpgsign=false",
  "-c",
  "core.quotePath=false",
  ...args,
];

/**
 * One git command against a project folder; answers its exit code and
 * output. `env` is added to its environment. `stdin` names a file it reads:
 * paths go to git that way, since a change of thousands of files is longer
 * than one command line may be.
 */
const run = async (
  root: string,
  args: string[],
  { env, stdin }: { env?: Record<string, string>; stdin?: string } = {}
) => {
  if (!Bun.which("git")) {
    return problem(503, {
      code: "folder-git-missing",
      detail:
        "git is not installed on the hub's machine, so project folders cannot keep their history. Install git there, then try again.",
    });
  }
  const ran = await runLive(
    [
      ...(stdin ? [systemProgram("sh"), "-c", 'exec "$@" < "$0"', stdin] : []),
      ...gitArgv(root, args),
    ],
    { cwd: root, env: { ...gitEnv(), ...env } }
  );
  switch (ran.kind) {
    case "answered":
      return ran.value;
    case "unanswered":
      // Not a git answer: never read as a failed or empty one.
      return problem(504, {
        code: "folder-git-unanswered",
        detail: `git ${args[0]} said nothing and did no work for ${secondsOf(QUIET_MS)} s in the project folder, so it was stopped.`,
      });
    default:
      unhandled("read", ran);
  }
};

/** {@link run}, refusing with the first line of git's own words when it fails. */
const git = async (
  root: string,
  args: string[],
  how?: Parameters<typeof run>[2]
) => {
  const result = await run(root, args, how);
  if (result instanceof ElysiaStatus) {
    return result;
  }
  if (result.code !== 0) {
    const said = result.stderr.trim().split("\n")[0]?.replace(TRAILING_DOT, "");
    return problem(500, {
      code: "folder-git-failed",
      detail: `git ${args[0]} failed in the project folder: ${said || `exit ${result.code}`}.`,
    });
  }
  return result.stdout;
};

/** A failed commit's refusal, saying (in `asWas`) the files were put back as they were. */
const putBack = <R extends AnyProblem>(refused: R, asWas: string) =>
  refused.status === 500
    ? problem(500, {
        code: "folder-git-failed",
        detail: `${refused.response.detail} ${asWas}`,
      })
    : refused;

/** A commit's author as git reads one from its environment: no angle brackets or control characters in the name. */
const authorEnv = (author: FolderAuthor): Record<string, string> => {
  const name = [...author.name]
    .filter((char) => !hasControl(char))
    .join("")
    .replace(NAME_UNSAFE, "")
    .trim();
  const email =
    author.email && EMAIL.test(author.email) ? author.email : NO_REPLY;
  return { GIT_AUTHOR_NAME: name || YOU.name, GIT_AUTHOR_EMAIL: email };
};

/** The commit message a caller asked for, trimmed; undefined for none, so the hub names the change. */
const askedMessage = (message: string | undefined) => {
  const trimmed = message?.trim();
  return trimmed || undefined;
};

/** The paths a change touches, each from the folder's root: the files it wrote, and those it took out. */
interface Touched {
  deletes: string[];
  writes: string[];
}

/** Another git held a lock of the folder's, or moved HEAD, as this one ran: git's own words for either. */
const COLLIDED = /\.lock': File exists|cannot lock ref/u;

/** Git holds the locks a commit takes for milliseconds. One still held after {@link QUIET_MS} is no commit under way: its git was killed. */
const besideOthers = Schedule.spaced("50 millis").pipe(
  Schedule.upTo({ duration: QUIET_MS })
);

/** `step`, run again while another git in the folder is in its way; the refusal of the last try when it stays there. */
const pastOthers = <T>(step: () => Promise<T>): Promise<T> =>
  hubLifetime().run(
    Effect.promise(step).pipe(
      Effect.flatMap((done) =>
        isProblem(done) && COLLIDED.test(done.response.detail)
          ? Effect.fail(done)
          : Effect.succeed(done)
      ),
      Effect.retry(besideOthers),
      Effect.catch((refused) => Effect.succeed(refused))
    )
  );

/**
 * `touched` put into an index as the work tree has it: each written file
 * added, each taken-out one removed. It is `git update-index`, which takes a
 * path it is given: `git add` refuses one a `.gitignore` covers, and a
 * delegate's outputs can hold a `.gitignore` of their own. `index` is one of
 * the hub's own, whose lock no other git takes.
 */
const intoIndex = async (root: string, touched: Touched, index: string) => {
  const list = join(root, ".git", "cawco-paths");
  for (const [rels, how] of [
    [touched.deletes, ["--force-remove"]],
    [touched.writes, ["--add", "--replace"]],
  ] as const) {
    if (rels.length === 0) {
      continue;
    }
    await writeFile(list, rels.map((rel) => `${rel}\0`).join(""));
    const put = await git(root, ["update-index", ...how, "-z", "--stdin"], {
      stdin: list,
      env: { GIT_INDEX_FILE: index },
    });
    if (put instanceof ElysiaStatus) {
      return put;
    }
  }
};

/**
 * The tree of commit `base` with `touched` as the work tree has it, and
 * whether that is `base`'s own tree. Made in an index of the hub's own,
 * which no other git reads or locks; one project's turn uses it at a time,
 * so what a hub that died left of it is cleared here.
 */
const treeWith = async (root: string, base: string, touched: Touched) => {
  const index = join(root, ".git", "cawco-index");
  const env = { GIT_INDEX_FILE: index };
  await rm(`${index}.lock`, { force: true });
  const read = await git(root, ["read-tree", base], { env });
  if (read instanceof ElysiaStatus) {
    return read;
  }
  const put = await intoIndex(root, touched, index);
  if (put) {
    return put;
  }
  const tree = await git(root, ["write-tree"], { env });
  if (tree instanceof ElysiaStatus) {
    return tree;
  }
  const had = await git(root, ["rev-parse", `${base}^{tree}`]);
  return had instanceof ElysiaStatus
    ? had
    : { tree: tree.trim(), same: tree === had };
};

/** What the hub writes in an `index.lock` of its own: one a hub that died left behind is known by it, and taken over. */
const HUB_LOCK = "cawco";

/**
 * `work` while the hub holds the folder's `index.lock`, git's own claim on
 * the index: no other git writes the index meanwhile. Refused as git refuses
 * it while another holds it.
 */
const holdingIndex = async <T>(root: string, work: () => Promise<T>) => {
  const lock = join(root, ".git", "index.lock");
  try {
    await writeFile(lock, HUB_LOCK, { flag: "wx" });
  } catch (error) {
    if (errnoCode(error) !== "EEXIST") {
      throw error;
    }
    if ((await readFile(lock, "utf8").catch(noop)) !== HUB_LOCK) {
      return problem(500, {
        code: "folder-git-failed",
        detail: `Another git is at work in the project folder: Unable to create '${lock}': File exists.`,
      });
    }
  }
  try {
    return await work();
  } finally {
    await rm(lock, { force: true });
  }
};

/**
 * Moves HEAD from `at` to `sha`, a commit of `touched` on it, and the
 * folder's index with it, under the index's lock. Both or neither, as a
 * session sees them: its `git commit` writes the whole index as the next
 * tree, so an index without files HEAD has would take them out again. (Files
 * staged ahead of the commit, with no lock across the two, were lost so to
 * sessions committing in a loop: git reads the index before it locks it, and
 * wrote back the one it had read.)
 */
const moveHead = (
  root: string,
  touched: Touched,
  { at, message, sha }: { at: string; message: string; sha: string }
) =>
  holdingIndex(root, async () => {
    const index = join(root, ".git", "index");
    const next = join(root, ".git", "cawco-next-index");
    await rm(`${next}.lock`, { force: true });
    await copyIndex(index, next);
    const put = await intoIndex(root, touched, next);
    if (put) {
      return put;
    }
    // The index first: a hub that dies between the two leaves the files
    // staged, which harms nothing.
    await rename(next, index);
    const moved = await git(root, [
      "update-ref",
      "-m",
      `commit: ${message.split("\n")[0]}`,
      "HEAD",
      sha,
      at,
    ]);
    return moved instanceof ElysiaStatus ? moved : undefined;
  });

/**
 * Commits `touched` alone, as the work tree has it, on top of HEAD. `was` is
 * HEAD from before the files were placed: `changed` says whether it held
 * them so already, in which case nothing is committed.
 *
 * A session may run git in the folder at any moment. So the commit is built
 * from an index of the hub's own ({@link treeWith}) and put at HEAD only
 * while HEAD is the commit it was built on ({@link moveHead}); when a
 * session's commit came first, it is built again on that one. When that
 * commit took these very files, HEAD holds them and the write has succeeded,
 * whoever's commit carried it.
 */
const commitPaths = async (
  root: string,
  was: string,
  touched: Touched,
  message: string,
  author: FolderAuthor
) => {
  const first = await treeWith(root, was, touched);
  if (first instanceof ElysiaStatus) {
    return first;
  }
  const committed = await pastOthers(async () => {
    const at = await headCommit(root);
    const now = at === was ? first : await treeWith(root, at, touched);
    if (now instanceof ElysiaStatus) {
      return now;
    }
    if (now.same) {
      return { sha: at, changed: !first.same };
    }
    const made = await git(
      root,
      ["commit-tree", now.tree, "-p", at, "-m", message],
      { env: authorEnv(author) }
    );
    if (made instanceof ElysiaStatus) {
      return made;
    }
    const sha = made.trim();
    const kept = await moveHead(root, touched, { at, message, sha });
    return kept ?? { sha, changed: true };
  });
  if (!(committed instanceof ElysiaStatus) && committed.changed) {
    // What `git commit` does after each commit, and the commands above do
    // not: the folder's loose objects packed once there are many.
    // The commit stands whatever that answers.
    await run(root, ["maintenance", "run", "--auto", "--quiet"]).then(
      noop,
      noop
    );
  }
  return committed;
};

// --- files that come in together -------------------------------------------

/** Where the files a change places together stand named until they are committed ({@link FolderWriteOptions.together}). */
const PLACING = "cawco-placing.json";

const PlacingSchema = z.array(
  z.object({ rel: z.string(), sha256: z.string() })
);

/** `work`, which places `writes` and commits them, with their names kept beside the history while it runs. */
const placingTogether = async <T>(
  root: string,
  writes: readonly { bytes: Uint8Array; rel: string }[],
  work: () => Promise<T>
) => {
  const kept = join(root, ".git", PLACING);
  await writeStateFile(
    kept,
    JSON.stringify(
      writes.map(({ bytes, rel }) => ({ rel, sha256: sha256Of(bytes) }))
    )
  );
  try {
    return await work();
  } finally {
    await rm(kept, { force: true });
  }
};

/**
 * Takes out what a hub that died left of files it was placing together
 * ({@link placingTogether}): each one HEAD does not hold, while it is still
 * as it was placed. Files a commit took stay, and so does one written over
 * since.
 */
const undoPlacing = async (root: string) => {
  const kept = join(root, ".git", PLACING);
  const placing = await readRecord(kept, PlacingSchema);
  if (!placing) {
    return;
  }
  const listed = await git(root, [
    "ls-tree",
    "-r",
    "-z",
    "--name-only",
    "HEAD",
  ]);
  if (listed instanceof ElysiaStatus) {
    return listed;
  }
  const committed = new Set(listed.split("\0"));
  const undone: string[] = [];
  for (const { rel, sha256 } of placing) {
    if (committed.has(rel)) {
      continue;
    }
    const abs = join(root, rel);
    const bytes = await readFile(abs).catch((error: unknown) => {
      if (isMissing(error)) {
        return;
      }
      throw error;
    });
    if (bytes && sha256Of(bytes) === sha256) {
      await unlink(abs);
      await pruneEmpty(root, dirname(abs));
      undone.push(rel);
    }
  }
  if (undone.length > 0) {
    // The index had them already when the hub died between it and HEAD.
    await unstage(root, undone);
    console.warn(
      `[folder] ${root}: the hub stopped before it committed ${undone.length} file(s) it was placing together; they are taken out again, to be placed whole.`
    );
  }
  await rm(kept, { force: true });
};

// --- one project at a time ---------------------------------------------------

/**
 * Each project's commits, one at a time once every earlier one has settled,
 * so commits never interleave. A caller that reads a file, changes it and
 * writes it back (the task files) takes its own lock around those writes.
 */
const projectTurns = makeKeyedLock();
/** Projects whose folder this process has seen made, so a read skips the check. */
const ready = new Set<string>();
/** Projects whose folder went to the trash since the hub started: never made again until it comes back. */
const forgotten = new Set<string>();

/** `lstat`, with undefined for a path that is not there. */
const lstatIfThere = async (path: string): Promise<Stats | undefined> => {
  try {
    return await lstat(path);
  } catch (error) {
    if (isMissing(error)) {
      return;
    }
    throw error;
  }
};

const exists = async (path: string): Promise<boolean> =>
  (await lstatIfThere(path)) !== undefined;

/**
 * The folder's repository made, or its making finished where a hub that died
 * left it cut (own-repository.ts), over whatever stands there: `git init`,
 * then one commit holding the AGENTS.md stub; the refusal of the step that
 * failed. The branch is put at that commit last, in one rename, so a folder
 * whose HEAD leads to a commit was made whole. (`git commit` moves the branch
 * before it lets go of `HEAD.lock`: cut between the two, it left a commit
 * and a lock that refused every one after it.)
 */
const startFolder = async (projectId: string, root: string) => {
  const gitDir = join(root, ".git");
  if (await holdsHistory(gitDir)) {
    return problem(500, {
      code: "folder-git-failed",
      detail: `The project folder's history is damaged: ${gitDir} holds commits, and its HEAD leads to none of them. Its files are as they were. Mend HEAD there with git, then try again.`,
    });
  }
  await dropLocks(gitDir);
  const made = await git(root, ["init", "-q"]);
  if (made instanceof ElysiaStatus) {
    return made;
  }
  // An area's folder holds no AGENTS.md: it is set up, never worked in.
  const area = projectId.startsWith(AREA_KEY);
  if (!area) {
    const agents = join(root, "AGENTS.md");
    if (!(await exists(agents))) {
      await writeStateFile(agents, AGENTS_STUB, {
        exclusive: true,
        scratchDir: gitDir,
      });
    }
    const added = await git(root, ["add", "--", "AGENTS.md"]);
    if (added instanceof ElysiaStatus) {
      return added;
    }
  }
  const tree = await git(root, ["write-tree"]);
  if (tree instanceof ElysiaStatus) {
    return tree;
  }
  const commit = await git(root, [
    "commit-tree",
    tree.trim(),
    "-m",
    area ? "Start the area folder" : "Start the project folder",
  ]);
  if (commit instanceof ElysiaStatus) {
    return commit;
  }
  const branch = await git(root, ["symbolic-ref", "HEAD"]);
  if (branch instanceof ElysiaStatus) {
    return branch;
  }
  await writeStateFile(join(gitDir, branch.trim()), commit, {
    scratchDir: gitDir,
  });
};

/**
 * Makes the folder on first use ({@link startFolder}), and clears what a hub
 * that died left in one made: its git's locks ({@link dropDeadRefLocks}) and
 * files half placed ({@link undoPlacing}). Runs inside the project's turn.
 */
const prepare = async (projectId: string, root: string) => {
  if (ready.has(projectId)) {
    return;
  }
  // A read that outlived its project's forget (a task's triage, a waits
  // read) would make a new empty folder in the place its own goes back to.
  if (forgotten.has(projectId)) {
    return problem(404, {
      code: "folder-forgotten",
      detail: projectTrashWords.forgottenFolder(projectId),
    });
  }
  await makeFolder(root);
  const head = await run(root, ["rev-parse", "--verify", "-q", "HEAD"]);
  if (head instanceof ElysiaStatus) {
    return head;
  }
  if (head.code === 0) {
    await dropDeadRefLocks(join(root, ".git"));
  } else {
    const unmade = await startFolder(projectId, root);
    if (unmade) {
      return unmade;
    }
  }
  const refused = await undoPlacing(root);
  if (refused) {
    return refused;
  }
  ready.add(projectId);
};

/** The folder's root for a read, made first when this is its first use. */
const forReading = async (projectId: string) => {
  const root = projectRoot(projectId);
  if (root instanceof ElysiaStatus) {
    return root;
  }
  if (!ready.has(projectId)) {
    const prepared = await projectTurns.run(projectId, () =>
      prepare(projectId, root)
    );
    if (prepared instanceof ElysiaStatus) {
      return prepared;
    }
  }
  return root;
};

/**
 * Makes project `projectId`'s folder now if it is not there yet, before a
 * workspace of the project is cut (workspaces.ts `openWorkspace`, `recut`).
 * A workspace's boundary on the hub's machine reads the folder only once it
 * exists (core workspace-policy.ts `projectFolderOf`). If the folder appears
 * later, at its first read or write, the form of every boundary of the
 * project changes, and each one is handed over to a second boundary at its
 * next command. r361, 2026-10-25: twenty delegates cut at 15:14:38, the
 * folder started at 15:14:43, and each boundary was handed over by 15:14:47.
 */
export const makeProjectFolder = async (projectId: string) => {
  const root = await forReading(projectId);
  return root instanceof ElysiaStatus ? root : undefined;
};

// --- where a path leads -----------------------------------------------------

const within = (parent: string, child: string): boolean =>
  child === parent || child.startsWith(`${parent}${sep}`);

/** Where `abs` really leads: the real path of its deepest existing part, with the parts not made yet after it. */
const landing = async (abs: string): Promise<string> => {
  try {
    return await realpath(abs);
  } catch (error) {
    const parent = dirname(abs);
    if (!isMissing(error) || parent === abs) {
      throw error;
    }
    return join(await landing(parent), basename(abs));
  }
};

/** For a read: links are followed, and refused when they lead out of the folder or into `.git`. */
const readable = async (root: string, rel: string) => {
  const realRoot = await realpath(root);
  const real = await landing(join(root, rel));
  if (!within(realRoot, real)) {
    return problem(400, {
      code: "folder-link-outside",
      detail: `${rel} is a link that leads outside the project folder.`,
    });
  }
  if (within(join(realRoot, ".git"), real)) {
    return problem(400, {
      code: "folder-link-in-git",
      detail: `${rel} is a link into .git, the folder's history.`,
    });
  }
  return real;
};

/**
 * For a write or delete: the file itself is replaced or removed, never
 * followed, and every folder on the way must be a real folder inside (git
 * refuses a path beyond a link, and so does this).
 */
const writable = async (root: string, rel: string) => {
  const realRoot = await realpath(root);
  const abs = join(root, rel);
  const parent = await landing(dirname(abs));
  if (parent !== dirname(join(realRoot, rel))) {
    return problem(400, {
      code: "folder-path-through-link",
      detail: `${rel} passes through a link; name the path it leads to inside the project folder.`,
    });
  }
  return abs;
};

/** A missing path as the 404 it is; any other failure is thrown on. */
const notFound = (rel: string) => (error: unknown) => {
  if (isMissing(error)) {
    return problem(404, {
      code: "folder-file-missing",
      detail: `${rel || "The folder"} is not in the project folder.`,
    });
  }
  throw error;
};

// --- the folder's surface ---------------------------------------------------

/**
 * `rawPath` as a path in project `projectId`'s folder ({@link folderPath})
 * and the folder's root for a read ({@link forReading}); or the refusal of
 * either.
 */
const inFolder = async (projectId: string, rawPath: string) => {
  const rel = folderPath(rawPath);
  if (rel instanceof ElysiaStatus) {
    return rel;
  }
  const root = await forReading(projectId);
  return root instanceof ElysiaStatus ? root : { rel, root };
};

/** Where `rel` in project `projectId`'s folder really leads ({@link readable}), and what is there; refused when nothing is. */
const statIn = async (projectId: string, rel: string) => {
  const root = await forReading(projectId);
  if (root instanceof ElysiaStatus) {
    return root;
  }
  const real = await readable(root, rel);
  if (real instanceof ElysiaStatus) {
    return real;
  }
  const info = await stat(real).catch(notFound(rel));
  return info instanceof ElysiaStatus ? info : { real, info };
};

/** The entries of one folder, or of everything under it when `recursive`, in name order, capped; `statted` hears each file's stat as it is read. */
const listingOf = async (
  projectId: string,
  rawPath: string,
  recursive: boolean,
  limit: number,
  statted?: Statted
) => {
  const rel = folderPath(rawPath);
  if (rel instanceof ElysiaStatus) {
    return rel;
  }
  const found = await statIn(projectId, rel);
  if (found instanceof ElysiaStatus) {
    return found;
  }
  const { real, info } = found;
  if (!info.isDirectory()) {
    return problem(409, {
      code: "folder-listed-file",
      detail: `${rel} is a file; read it instead of listing it.`,
    });
  }
  const entries: FolderEntry[] = [];
  const complete = await walk(real, rel, recursive, entries, limit, statted);
  const listing: FolderListing = { path: rel, entries, truncated: !complete };
  return listing;
};

/** The entries of one folder, or of everything under it when `recursive`, in name order, capped. */
export const listFolder = (
  projectId: string,
  rawPath = "",
  recursive = false
) => listingOf(projectId, rawPath, recursive, LIST_LIMIT);

/**
 * How old a file's last change must be before its stamp is trusted: a change
 * made within one tick of the file system's clock after another leaves the
 * same times on the file (git's "racily clean" entries,
 * git-scm.com/docs/racy-git), so a stamp taken in the tick of a change could
 * stand for two contents.
 */
// @limit external: FAT keeps a file's write time to 2 s, the coarsest clock of the file systems a hub's data folder stands on (https://learn.microsoft.com/en-us/windows/win32/sysinfo/file-times)
const STAMP_SETTLED_MS = 2000;

/** A file's stamp ({@link listFolderStamped}); none for one changed at `settledBy` or since. */
const stampOf = (info: Stats, settledBy: number): string | undefined =>
  info.ctimeMs < settledBy
    ? `${info.ino}:${info.size}:${info.mtimeMs}:${info.ctimeMs}`
    : undefined;

/** A listing with each file's stamp, by path ({@link listFolderStamped}). */
export interface StampedListing extends Omit<FolderListing, "truncated"> {
  stamps: ReadonlyMap<string, string>;
}

/**
 * One folder's entries, every one however many it holds, since a reader
 * takes one it does not find as gone; and each file's stamp by path:
 * its inode, size and times, which any change to the file moves (its ctime,
 * which no program sets), as git tells a file it need not read again. So a
 * reader that kept what a file held under a stamp reads it again only when
 * the stamp moved. A file changed less than {@link STAMP_SETTLED_MS} ago has
 * none yet, and is read.
 */
export const listFolderStamped = (projectId: string, rawPath: string) =>
  whileOpen(async () => {
    const stamps = new Map<string, string>();
    // Taken before any stat: a change after one is stamped later than this.
    const settledBy = Date.now() - STAMP_SETTLED_MS;
    const listing = await listingOf(
      projectId,
      rawPath,
      false,
      Number.POSITIVE_INFINITY,
      (path, info) => {
        const stamp = stampOf(info, settledBy);
        if (stamp !== undefined) {
          stamps.set(path, stamp);
        }
      }
    );
    if (listing instanceof ElysiaStatus) {
      return listing;
    }
    const stamped: StampedListing = {
      entries: listing.entries,
      path: listing.path,
      stamps,
    };
    return stamped;
  });

/** The files under a folder of the project's, by path ({@link listFolder}); none when it has no such folder, the folder's refusal when it does not list. */
export const folderFilePaths = async (
  projectId: string,
  dir: string,
  recursive = false
) => {
  const listing = await listFolder(projectId, dir, recursive);
  if (listing instanceof ElysiaStatus) {
    return listing.status === 404 ? [] : listing;
  }
  return listing.entries
    .filter((entry) => entry.kind === "file")
    .map((entry) => entry.path);
};

/**
 * Files stat'd or read at once: their answers come back to the loop together,
 * so a folder of hundreds taken whole held it until the last of them was
 * dealt with; between two batches every other request is answered.
 */
// @limit measured: beside a read of 933 task files, another request waits 2.0 ms at 16 and at 32, 2.3 at 64, 3.8 at 128, 4.0 at 256; the read takes 13, 10, 9, 9 and 8.5 ms (build-box, 2026-12-23)
const FILES_AT_ONCE = 64;

/** `read` of each of `files`, {@link FILES_AT_ONCE} at once, in their order. */
export const eachFile = async <F, R>(
  files: readonly F[],
  read: (file: F) => Promise<R>
): Promise<R[]> => {
  const done: R[] = [];
  for (let from = 0; from < files.length; from += FILES_AT_ONCE) {
    done.push(
      ...(await Promise.all(files.slice(from, from + FILES_AT_ONCE).map(read)))
    );
  }
  return done;
};

/** Hears a listed file's stat, by its path in the folder. */
type Statted = (path: string, info: Stats) => void;

/**
 * Adds `dir`'s entries (paths under `prefix`) to `entries`, depth first in
 * name order, so a listing capped at `limit` is the first of them.
 * The folder's own `.git` is never an entry. Answers false when it stopped at
 * the cap.
 */
const walk = async (
  dir: string,
  prefix: string,
  recursive: boolean,
  entries: FolderEntry[],
  limit: number,
  statted?: Statted
): Promise<boolean> => {
  const children = (await readdir(dir, { withFileTypes: true }))
    .filter((child) => prefix !== "" || child.name !== ".git")
    .sort((a, b) => (a.name < b.name ? -1 : Number(a.name > b.name)));
  const stats = await eachFile(children, async (child) =>
    child.isFile() ? await lstat(join(dir, child.name)) : undefined
  );
  for (const [index, child] of children.entries()) {
    if (entries.length >= limit) {
      return false;
    }
    const path = prefix ? `${prefix}/${child.name}` : child.name;
    if (child.isDirectory()) {
      entries.push({ path, kind: "folder" });
      if (
        recursive &&
        !(await walk(
          join(dir, child.name),
          path,
          recursive,
          entries,
          limit,
          statted
        ))
      ) {
        return false;
      }
    } else if (child.isSymbolicLink()) {
      entries.push({ path, kind: "link" });
    } else if (child.isFile()) {
      const info = stats[index];
      entries.push({ path, kind: "file", size: info?.size });
      if (info) {
        statted?.(path, info);
      }
    }
  }
  return true;
};

const decoder = new TextDecoder("utf-8", { fatal: true });

/** Where git looks for a NUL to judge a file binary. */
// @limit external: git judges a file binary by a NUL in its first 8000 bytes, FIRST_FEW_BYTES in git's xdiff-interface.c
const BINARY_HEAD = 8000;

/** The bytes as UTF-8 text, or undefined when they are binary (a NUL early on, as git judges, or not UTF-8). */
const asText = (bytes: Uint8Array): string | undefined => {
  if (bytes.subarray(0, BINARY_HEAD).includes(0)) {
    return undefined;
  }
  try {
    return decoder.decode(bytes);
  } catch {
    return undefined;
  }
};

/** The file or folder at `rawPath` in a project's folder, to read; refused with `unnamed` when it names none. */
const statToRead = async (
  projectId: string,
  rawPath: string,
  unnamed: string
) => {
  const rel = folderPath(rawPath);
  if (rel instanceof ElysiaStatus) {
    return rel;
  }
  if (!rel) {
    return problem(400, { code: "folder-file-unnamed", detail: unnamed });
  }
  const found = await statIn(projectId, rel);
  return found instanceof ElysiaStatus ? found : { rel, ...found };
};

/** A file's bytes as {@link FolderFile.sha256} names them. */
export const sha256Of = (bytes: Uint8Array): string =>
  new Bun.CryptoHasher("sha256").update(bytes).digest("hex");

/** The file at `rawPath` to read as text; refused when it names none, or names a folder. */
const fileToRead = async (projectId: string, rawPath: string) => {
  const found = await statToRead(
    projectId,
    rawPath,
    "Name a file to read, like AGENTS.md."
  );
  if (found instanceof ElysiaStatus) {
    return found;
  }
  if (found.info.isDirectory()) {
    return problem(409, {
      code: "folder-read-folder",
      detail: `${found.rel} is a folder; list it instead of reading it.`,
    });
  }
  return found;
};

/**
 * A project's folder held open for the reads of one request: its root, and
 * where each of its folders really leads, are asked of the disk once and
 * shared by them all. Made for that request and let go with it.
 */
export interface OpenFolder {
  readonly projectId: string;
  /** Where folder `rel` really leads when it lies on no link; undefined when it does, or the root is refused. */
  readonly real: (rel: string) => Promise<string | undefined>;
}

export const openFolder = (projectId: string): OpenFolder => {
  let root: Promise<{ named: string; real: string } | undefined> | undefined;
  const rootNow = async () => {
    const named = await forReading(projectId);
    return named instanceof ElysiaStatus
      ? undefined
      : { named, real: await realpath(named) };
  };
  const folders = new Map<string, Promise<string | undefined>>();
  const lead = async (rel: string): Promise<string | undefined> => {
    root ??= rootNow();
    const at = await root;
    if (!at) {
      return;
    }
    const real = await landing(join(at.named, rel));
    return real === join(at.real, rel) ? real : undefined;
  };
  return {
    projectId,
    real: (rel) => {
      let real = folders.get(rel);
      if (!real) {
        real = lead(rel);
        folders.set(rel, real);
      }
      return real;
    },
  };
};

/**
 * Those of `paths` a file stands at in a project's folder, whatever it
 * holds: for a caller that takes files out or asks whether any is left, to
 * whom one that doesn't read is there as much as any other.
 */
export const filesThere = async (projectId: string, paths: string[]) => {
  const root = await forReading(projectId);
  if (root instanceof ElysiaStatus) {
    return root;
  }
  const there: string[] = [];
  for (const path of paths) {
    const rel = folderPath(path);
    if (rel instanceof ElysiaStatus) {
      return rel;
    }
    const info = await lstatIfThere(join(root, rel));
    if (info && !info.isDirectory()) {
      there.push(path);
    }
  }
  return there;
};

/** The words of the file at `rawPath` ({@link readFolderFile}); undefined when there is none. */
const wordsAt = async (projectId: string, rawPath: string) => {
  const file = await readFolderFile(projectId, rawPath);
  if (file instanceof ElysiaStatus) {
    return file.status === 404 ? undefined : file;
  }
  return file.content;
};

/**
 * The plain file at `rawPath` in `folder`, as the disk has it: null when
 * nothing is there; undefined for anything {@link readFolderFile} is to
 * follow or refuse (a path it takes no part of, a folder on a link, what is
 * no plain file).
 */
const plainAt = async (
  folder: OpenFolder,
  rawPath: string
): Promise<Stats | null | undefined> => {
  const rel = folderPath(rawPath);
  if (!rel || rel instanceof ElysiaStatus) {
    return;
  }
  const dir = await folder.real(dirname(rel));
  if (dir === undefined) {
    return;
  }
  try {
    const info = await lstat(join(dir, basename(rel)));
    return info.isFile() ? info : undefined;
  } catch (error) {
    if (isMissing(error)) {
      return null;
    }
    throw error;
  }
};

/**
 * A reader of text files of projects' folders that keeps what `parse` made
 * of each and parses it again only once its stamp moved: a page of three
 * hundred decisions stats its files and reads the few that changed. What it
 * answers is shared by every caller, who changes none of it. A plain file
 * in a folder on no link is found by its folder's real path; anything else
 * (a link, a folder, one too large) is {@link readFolderFile}'s to follow or
 * refuse. Undefined when no file is there.
 */
export const makeFolderReads = <T>(parse: (text: string) => T | Promise<T>) => {
  const kept = new Map<string, { read: T; stamp: string }>();
  return async (folder: OpenFolder, rawPath: string) => {
    const { projectId } = folder;
    const key = `${projectId}/${rawPath}`;
    const settledBy = Date.now() - STAMP_SETTLED_MS;
    const info = await plainAt(folder, rawPath);
    const stamp = info ? stampOf(info, settledBy) : undefined;
    const held = kept.get(key);
    if (held && held.stamp === stamp) {
      return held.read;
    }
    kept.delete(key);
    const words = info === null ? undefined : await wordsAt(projectId, rawPath);
    if (words === undefined || words instanceof ElysiaStatus) {
      return words;
    }
    const read = await parse(words);
    if (stamp !== undefined) {
      kept.set(key, { read, stamp });
    }
    return read;
  };
};

/**
 * One text file, whole: up to {@link FOLDER_FILE_LIMIT}; a binary file is
 * refused. For the hub's own readers of a file they parse or write back
 * whole, and the dashboard's file view; `folder_read` reads any size by page
 * ({@link readFolderPage}).
 */
export const readFolderFile = (projectId: string, rawPath: string) =>
  whileOpen(async () => {
    const found = await fileToRead(projectId, rawPath);
    if (found instanceof ElysiaStatus) {
      return found;
    }
    const { rel, real, info } = found;
    if (info.size > FOLDER_FILE_LIMIT) {
      return problem(413, {
        code: "folder-file-too-large",
        detail: `${rel} is ${size(info.size)}; reads stop at ${size(FOLDER_FILE_LIMIT)}.`,
      });
    }
    const bytes = await readFile(real);
    const content = asText(bytes);
    if (content === undefined) {
      return problem(415, {
        code: "folder-file-binary",
        detail: `${rel} is a binary file, so it cannot be read as text.`,
      });
    }
    const file: FolderFile = {
      path: rel,
      content,
      sha256: sha256Of(bytes),
      size: bytes.byteLength,
    };
    return file;
  });

/**
 * One page of a text file, as `folder_read` answers it: the file's words
 * from byte `offset`, and `next`, the byte offset its following page starts
 * at, null on its last page. Pages split between characters, never inside
 * one, so every page's words read whole and its pages in order are the file.
 */
export interface FolderPage {
  content: string;
  /** Null on the file's last page. */
  next: number | null;
  /** The byte this page starts at. */
  offset: number;
  path: string;
  /** The whole file's bytes. */
  size: number;
}

/**
 * The most UTF-16 units one page carries: one tool answer's room, less the
 * room its first line takes (the file's path, up to {@link PATH_LIMIT}, and
 * its bytes), so the line naming the next page always reaches the model.
 */
// @limit measured: one tool answer's room, TOOL_ANSWER_CHARS, measured in core prompt-budget.ts from Claude Code's MAX_MCP_OUTPUT_TOKENS and 22,145 fleet tool results; a page past it is cut by the harness before its model reads it
const PAGE_CHARS = TOOL_ANSWER_CHARS - PATH_LIMIT - 200;
/** The most bytes a UTF-8 character takes: what one page's {@link PAGE_CHARS} read from disk may weigh. */
const UTF8_WIDEST = 4;
const lenient = new TextDecoder("utf-8");

/** How many bytes a UTF-8 character starting with `lead` takes; 1 for a byte that starts none. */
const leadWidth = (lead: number): number => {
  if (lead >= 0xf0 && lead <= 0xf4) {
    return 4;
  }
  if (lead >= 0xe0 && lead <= 0xef) {
    return 3;
  }
  return lead >= 0xc2 && lead <= 0xdf ? 2 : 1;
};

/** Whether `byte` continues a UTF-8 character rather than starting one. */
const continues = (byte: number | undefined): boolean =>
  byte !== undefined && byte >= 0x80 && byte <= 0xbf;

/**
 * The bytes the character at `bytes[at]` takes: its lead's width when every
 * byte of it `bytes` holds continues it (so past `bytes`' end when `bytes`
 * holds only its start), else 1, a stray byte read as U+FFFD.
 */
const charWidth = (bytes: Uint8Array, at: number): number => {
  const width = leadWidth(bytes[at] ?? 0);
  for (let next = at + 1; next < at + width && next < bytes.length; next += 1) {
    if (!continues(bytes[next])) {
      return 1;
    }
  }
  return width;
};

/**
 * Where the characters `bytes` holds whole end, after at most
 * {@link PAGE_CHARS} UTF-16 units: never inside a character, nor inside one
 * `bytes` holds only the start of when the file goes on past them (`more`).
 */
const wholeCharsEnd = (bytes: Uint8Array, more: boolean): number => {
  let at = 0;
  let units = 0;
  while (at < bytes.length) {
    const width = charWidth(bytes, at);
    const takes = width === UTF8_WIDEST ? 2 : 1;
    if (units + takes > PAGE_CHARS || (more && at + width > bytes.length)) {
      break;
    }
    at = Math.min(at + width, bytes.length);
    units += takes;
  }
  return at;
};

/**
 * Where a page of `bytes` ends ({@link wholeCharsEnd}); a page the file goes
 * on past ends after its last line break, when one stands in its second half.
 */
const pageEnd = (bytes: Uint8Array, more: boolean): number => {
  const at = wholeCharsEnd(bytes, more);
  if (at === bytes.length && !more) {
    return at;
  }
  const lineEnd = bytes.subarray(0, at).lastIndexOf(0x0a) + 1;
  return lineEnd > at / 2 ? lineEnd : at;
};

/** Whether byte `back` of `bytes` falls inside a character that starts before it. */
const insideCharacter = (bytes: Uint8Array, back: number): boolean => {
  for (let at = 0; at < back; at += 1) {
    if (at + charWidth(bytes, at) > back && charWidth(bytes, at) > 1) {
      return true;
    }
  }
  return false;
};

/** A picture of the folder, as `folder_read` hands it to the model. */
export interface FolderPicture {
  path: string;
  picture: ModelPicture;
  /** The file's bytes. */
  size: number;
}

/** What an agent can do with a binary file that is no picture it reads, by the type its bytes say. */
const binaryWayOn = (mime: string | undefined): string => {
  if (mime?.startsWith("image/")) {
    return "Save a PNG copy of it and read that.";
  }
  if (mime?.startsWith("video/")) {
    return "Save the frames you need as PNGs and read those.";
  }
  return "A finished work item's files reach a session as files: delegate and handoff take them as the input { assets: its id }.";
};

/**
 * A file that is not text: the picture it is, judged by its bytes and never
 * its name; else refused, saying what it is and what to do instead.
 */
const readBinary = async (rel: string, real: string, bytes: number) => {
  const mime = (await fileTypeFromBlob(Bun.file(real)))?.mime;
  if (!(mime && isModelPicture(mime))) {
    return problem(415, {
      code: "folder-file-binary",
      detail: `${rel} is ${mime ? `a binary file (${mime})` : "a binary file of no known type"}, ${size(bytes)}. folder_read shows text, and PNG, JPEG, WebP and GIF pictures. ${binaryWayOn(mime)}`,
    });
  }
  const picture = await modelPicture(real, mime);
  if (picture === "damaged") {
    return problem(422, {
      code: "folder-picture-damaged",
      detail: `${rel} (${mime}, ${size(bytes)}) does not decode: it is damaged or cut short. Have it written again, then read it.`,
    });
  }
  if (picture === "vast") {
    return problem(413, {
      code: "folder-picture-too-large",
      detail: `${rel} (${mime}, ${size(bytes)}) is too large to decode: a picture may have 268 million pixels and 256 MiB at most. Save a smaller copy, or the part you need, and read that.`,
    });
  }
  const read: FolderPicture = { path: rel, picture, size: bytes };
  return read;
};

/**
 * What `folder_read` answers for a file: one page of a text file of any
 * size, from byte `offset` (0, or a page's `next`), or a picture whole
 * ({@link readBinary}). A file is binary as
 * git judges it (a NUL in its first {@link BINARY_HEAD} bytes) or when its
 * start is not UTF-8; a stray byte further in reads as U+FFFD, so a long
 * log with one bad byte still reads to its end. An offset past a file's
 * end, or inside a character, is refused.
 */
export const readFolderPage = async (
  projectId: string,
  rawPath: string,
  offset = 0
) => {
  const found = await fileToRead(projectId, rawPath);
  if (found instanceof ElysiaStatus) {
    return found;
  }
  return await readPage(found.rel, found.real, offset);
};

/** {@link readFolderPage} of the file at `real`, which its reader knows as `rel`. */
export const readPage = async (rel: string, real: string, offset = 0) => {
  const { size: total } = await stat(real);
  if (offset > total) {
    return problem(422, {
      code: "folder-page-past-end",
      detail: `${rel} is ${total} bytes, so no page starts at ${offset}.`,
    });
  }
  const file = Bun.file(real);
  const start = await file.slice(0, BINARY_HEAD).bytes();
  if (
    asText(start.subarray(0, wholeCharsEnd(start, start.length < total))) ===
    undefined
  ) {
    return await readBinary(rel, real, total);
  }
  // From up to a character's width before `offset`: what tells whether it
  // falls inside one.
  const from = Math.max(0, offset - (UTF8_WIDEST - 1));
  const near = await file
    .slice(from, offset + PAGE_CHARS * UTF8_WIDEST)
    .bytes();
  if (insideCharacter(near, offset - from)) {
    return problem(422, {
      code: "folder-page-mid-character",
      detail: `Byte ${offset} of ${rel} falls inside a character; start at 0 or at the offset a page names as next.`,
    });
  }
  const read = near.subarray(offset - from);
  const end = pageEnd(read, offset + read.length < total);
  const page: FolderPage = {
    path: rel,
    content: lenient.decode(read.subarray(0, end)),
    offset,
    next: offset + end < total ? offset + end : null,
    size: total,
  };
  return page;
};

/** The pictures the hub serves a folder file as, by extension. */
export const IMAGE_TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  avif: "image/avif",
  gif: "image/gif",
  svg: "image/svg+xml",
};

/** The videos and sounds the hub serves a task's output as, by extension. */
export const MEDIA_TYPES: Record<string, string> = {
  mp4: "video/mp4",
  m4v: "video/x-m4v",
  webm: "video/webm",
  mov: "video/quicktime",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  aac: "audio/aac",
  wav: "audio/wav",
  ogg: "audio/ogg",
  oga: "audio/ogg",
  flac: "audio/flac",
};

/**
 * A folder file's bytes as served to a page: as `type`, never sniffed as
 * anything else, read again every time, and an SVG opened on its own runs
 * nothing.
 */
export const servedFile = (bytes: Blob, type: string) =>
  new ElysiaStatus(200, bytes, {
    "content-type": type,
    "cache-control": "no-cache",
    "x-content-type-options": "nosniff",
    "content-security-policy":
      "default-src 'none'; style-src 'unsafe-inline'; sandbox",
  });

/** The largest folder file the hub reads to work on (the viewer's words or Office files, an office edit, a delegate's inputs, a past commit's copy); a file served as it is goes off the disk at any size. */
// @limit measured: the largest file in 15 project folders is 2.1 MiB (build-box, 2026-11-26)
const FOLDER_RAW_LIMIT = 256 * 1024 * 1024;

/** A file past the most a read of the folder takes. */
const rawTooLarge = (rel: string, bytes: number, limit: number) =>
  problem(413, {
    code: "folder-file-too-large",
    detail: `${rel} is ${size(bytes)}; files open up to ${size(limit)}.`,
  });

/**
 * One file of the folder, text or not, up to `limit`: where it really is and
 * its size, for what is drawn or served rather than read as text. Refused
 * like a read: a path out of the folder, a link out of it, a folder, or too
 * large.
 */
export const folderFileRaw = async (
  projectId: string,
  rawPath: string,
  limit = FOLDER_RAW_LIMIT
) => {
  const found = await statToRead(
    projectId,
    rawPath,
    "Name a file, like media/cover.png."
  );
  if (found instanceof ElysiaStatus) {
    return found;
  }
  const { rel, real, info } = found;
  if (info.isDirectory()) {
    return problem(409, {
      code: "folder-read-folder",
      detail: `${rel} is a folder, not a file.`,
    });
  }
  return info.size > limit
    ? rawTooLarge(rel, info.size, limit)
    : { path: rel, real, size: info.size };
};

/**
 * One file's bytes, whole, text or not, up to `limit`: an output an attempt
 * handed in.
 */
export const readFolderBytes = async (
  projectId: string,
  rawPath: string,
  limit: number
) => {
  const file = await folderFileRaw(projectId, rawPath, limit);
  return file instanceof ElysiaStatus
    ? file
    : { path: file.path, bytes: new Uint8Array(await readFile(file.real)) };
};

/** A blob id's hex digits in a repository that names its objects by SHA-256; by SHA-1, 40. */
// @limit external: git names an object by its SHA-1 or, in a sha256 repository, its SHA-256 (https://git-scm.com/docs/hash-function-transition)
const SHA256_ID = 64;

/** Git's name for a file of `content`, in the repository whose objects are named as `like` is: a commit or a blob of it; by SHA-1 with none. */
export const blobOf = (content: string | Uint8Array, like = ""): string =>
  new Bun.CryptoHasher(like.length === SHA256_ID ? "sha256" : "sha1")
    .update(`blob ${Buffer.byteLength(content)}\0`)
    .update(content)
    .digest("hex");

/**
 * Whether `content` is the file git keeps as `blob`: a commit's own word for
 * what it left at a path ({@link FolderFileChange.blob}), so a file still as
 * that commit left it is known without asking git for it.
 */
export const isBlob = (content: string, blob: string): boolean =>
  blobOf(content, blob) === blob;

const COMMIT_SHA = /^[0-9a-f]{40}$/u;
/** Files as a commit held them, by commit and path: a commit never changes, so neither does its reading. */
const readAt = new Map<string, string | undefined>();
/** How many past readings {@link readFolderFileAt} keeps. */
const READ_AT_LIMIT = 2000;

/**
 * A text file as commit `sha` held it; undefined when that commit has no
 * such file, or it is not text. Kept once read: a commit never changes.
 */
export const readFolderFileAt = (
  projectId: string,
  sha: string,
  rawPath: string
) =>
  whileOpen(async () => {
    const rel = folderPath(rawPath);
    if (rel instanceof ElysiaStatus) {
      return rel;
    }
    if (!(rel && COMMIT_SHA.test(sha))) {
      return problem(400, {
        code: "folder-commit-unnamed",
        detail: "Name a commit's full sha and a file in it.",
      });
    }
    const key = `${projectId}\0${sha}\0${rel}`;
    if (readAt.has(key)) {
      return readAt.get(key);
    }
    const root = await forReading(projectId);
    if (root instanceof ElysiaStatus) {
      return root;
    }
    const shown = await run(root, ["show", `${sha}:${rel}`]);
    if (shown instanceof ElysiaStatus) {
      return shown;
    }
    const content = shown.code === 0 ? shown.stdout : undefined;
    if (readAt.size >= READ_AT_LIMIT) {
      const oldest = readAt.keys().next();
      if (!oldest.done) {
        readAt.delete(oldest.value);
      }
    }
    readAt.set(key, content);
    return content;
  });

/** The text git keeps as `blob` in a project's folder, a file as some commit there had it; undefined when its history has none. */
export const folderBlob = async (projectId: string, blob: string) => {
  const root = await forReading(projectId);
  if (root instanceof ElysiaStatus) {
    return root;
  }
  if (!COMMIT_SHA.test(blob)) {
    return;
  }
  const shown = await run(root, ["cat-file", "blob", blob]);
  if (shown instanceof ElysiaStatus) {
    return shown;
  }
  return shown.code === 0 ? shown.stdout : undefined;
};

/**
 * Every file under folder `rawDir` as commit `sha` held it, or as the newest
 * commit that changed one there left it (`sha` absent), by path from it, and
 * that commit; no file where the commit holds none there, or is not in this
 * folder's history. Read as one `git archive`, no turn taken: a commit
 * never changes.
 */
export const folderTreeAt = async (
  projectId: string,
  rawDir: string,
  sha?: string
) => {
  const at = await inFolder(projectId, rawDir);
  if (at instanceof ElysiaStatus) {
    return at;
  }
  const { rel, root } = at;
  const newest =
    sha ?? (await git(root, ["log", "-1", "--format=%H", "--", rel]));
  if (newest instanceof ElysiaStatus) {
    return newest;
  }
  const commit = newest.trim();
  const files = new Map<string, Uint8Array>();
  const tree = `${commit}:${rel}`;
  const has = await run(root, ["cat-file", "-e", tree]);
  if (has instanceof ElysiaStatus) {
    return has;
  }
  if (!COMMIT_SHA.test(commit) || has.code !== 0) {
    return { commit, files };
  }
  const tar = join(tmpdir(), `cawco-folder-${crypto.randomUUID()}.tar`);
  try {
    const packed = await git(root, [
      "archive",
      "--format=tar",
      "-o",
      tar,
      tree,
    ]);
    if (packed instanceof ElysiaStatus) {
      return packed;
    }
    const held = await new Bun.Archive(await Bun.file(tar).bytes()).files();
    for (const [path, file] of held) {
      files.set(path, await file.bytes());
    }
  } finally {
    await rm(tar, { force: true });
  }
  return { commit, files };
};

export interface FolderWriteOptions {
  /** Who the commit is by; the operator when left out. */
  author?: FolderAuthor;
  /**
   * New files only: whether `name`, an entry in the folder `rel` goes into,
   * already holds `rel`'s place (the path itself always does). Any file held
   * before or while it is placed refuses the write with {@link taken},
   * and nothing of it stays written. Each file goes in with a hard link,
   * which never replaces what is at its path.
   */
  exclusive?: Exclusive;
  /** The commit message; "Add <path>" or "Update <path>" when left out. */
  message?: string;
  /**
   * One file's write only: the file as its writer read it, its sha256
   * (`FolderFile.sha256`), or null when it read no file there. Checked in
   * the folder's commit queue against the file as it stands: a file that
   * changed since is never written over ({@link FILE_CHANGED}).
   */
  read?: string | null;
  /**
   * With `exclusive`: the files are the folder's all together or not at all,
   * a hub that dies as it places them included. What it left placed and
   * never committed is taken out before the folder is next used
   * ({@link undoPlacing}), so nothing reads half of them as files of its own.
   */
  together?: boolean;
}

/** A write refused because the file changed since its writer read it ({@link FolderWriteOptions.read}): the writer reads it again. */
const FILE_CHANGED = "folder-file-changed";

/** Why `rel` may not be written as its writer read it (`read`, {@link FolderWriteOptions.read}): it changed since; nothing when it is as read. */
const changedSince = async (root: string, rel: string, read: string | null) => {
  const now = await readFile(join(root, rel)).then(
    sha256Of,
    (error: unknown) => {
      if (isMissing(error)) {
        return null;
      }
      throw error;
    }
  );
  return now === read
    ? undefined
    : problem(409, {
        code: FILE_CHANGED,
        detail: `${rel} changed since it was read: read it again and make the change on it as it stands.`,
      });
};

/** {@link FolderWriteOptions.exclusive}. */
export type Exclusive = (name: string, rel: string) => boolean;

/** Refuses with {@link taken} when an entry in `abs`'s folder, other than `self`, holds `rel`'s place. */
const claimed = async (
  abs: string,
  rel: string,
  exclusive: Exclusive,
  self?: string
) => {
  const names = await readdir(dirname(abs)).catch((error: unknown) => {
    if (isMissing(error)) {
      return [];
    }
    throw error;
  });
  const holder = names.find(
    (name) => name !== self && (name === basename(abs) || exclusive(name, rel))
  );
  return holder === undefined
    ? undefined
    : taken(rel, join(dirname(rel), holder));
};

/**
 * Writes `bytes` at `abs` whole, made beside the history in `.git` (on the
 * same disk, where a stray temporary file is never committed), so the rename
 * or link is the write.
 */
const placeWhole = (
  root: string,
  abs: string,
  bytes: Uint8Array,
  exclusive = false
): Promise<void> =>
  writeStateFile(abs, bytes, { exclusive, scratchDir: join(root, ".git") });

/**
 * Puts `bytes` at `abs` only while nothing is there (a hard link fails on an
 * existing path; a rename would replace it), then refuses, taking it back
 * out, if another claim landed in its folder meanwhile.
 */
const placeOnly = async (
  root: string,
  bytes: Uint8Array,
  abs: string,
  rel: string,
  exclusive: Exclusive
) => {
  const placed = await placeWhole(root, abs, bytes, true).then(
    () => true,
    (error: unknown) => {
      if (errnoCode(error) === "EEXIST") {
        return false;
      }
      throw error;
    }
  );
  if (!placed) {
    return taken(rel, rel);
  }
  const takeOut = () => unlink(abs).catch(noop);
  const held = await claimed(abs, rel, exclusive, basename(abs)).catch(
    async (error: unknown) => {
      await takeOut();
      throw error;
    }
  );
  if (held instanceof ElysiaStatus) {
    await takeOut();
  }
  return held;
};

/**
 * A write's commit message as asked ({@link askedMessage}) and the project's
 * folder it goes to; or the refusal of either.
 */
const writeTo = (projectId: string, message: string | undefined) => {
  const asked = askedMessage(message);
  const root = projectRoot(projectId);
  return root instanceof ElysiaStatus ? root : { asked, root };
};

/** `work` in the project's turn, once its folder is made ({@link prepare}), given the folder's HEAD as the turn begins. */
const inFolderTurn = <T>(
  projectId: string,
  root: string,
  work: (was: string) => Promise<T>
) =>
  projectTurns.run(projectId, async () => {
    const prepared = await prepare(projectId, root);
    return prepared instanceof ElysiaStatus
      ? prepared
      : await work(await headCommit(root));
  });

/** Unstages `rels` whatever git answers: a reset that fails, or that the folder refuses, leaves the index as it was. */
const unstage = async (root: string, rels: string[]): Promise<void> => {
  const list = join(root, ".git", "cawco-paths");
  await writeFile(list, rels.map((rel) => `${rel}\0`).join(""))
    .then(() =>
      pastOthers(() =>
        git(
          root,
          ["reset", "-q", "--pathspec-from-file=-", "--pathspec-file-nul"],
          { stdin: list }
        )
      )
    )
    .then(noop, noop);
};

/**
 * `steps` against the folder, `putAllBack` run when one of them refuses or
 * throws; a refused commit says, in `asWas`, that the files are as they
 * were.
 */
const orPutBack = async <T>(
  putAllBack: () => Promise<void>,
  asWas: string,
  steps: () => Promise<T>
) => {
  const done = await steps().catch(async (error: unknown) => {
    await putAllBack();
    throw error;
  });
  if (done instanceof ElysiaStatus) {
    await putAllBack();
    return putBack(done, asWas);
  }
  return done;
};

/**
 * Writes one file (its folders made as needed) atomically, then commits it.
 * A write whose content HEAD already holds answers HEAD with `changed: false`.
 * A failed commit puts the file back as it was.
 */
export const writeFolderFile = async (
  projectId: string,
  rawPath: string,
  content: string | Uint8Array,
  options: FolderWriteOptions = {}
) => {
  const rel = folderPath(rawPath);
  if (rel instanceof ElysiaStatus) {
    return rel;
  }
  if (!rel) {
    return problem(400, {
      code: "folder-file-unnamed",
      detail: "Name a file to write, like tasks/T-1.md.",
    });
  }
  const asGiven = typeof content === "string" ? Buffer.from(content) : content;
  if (asGiven.byteLength > FOLDER_FILE_LIMIT) {
    return problem(413, {
      code: "folder-write-too-large",
      detail: `The file is ${size(asGiven.byteLength)}; writes stop at ${size(FOLDER_FILE_LIMIT)}.`,
    });
  }
  const unfit = guarded(rel, asGiven);
  if (unfit) {
    return unfit;
  }
  const to = writeTo(projectId, options.message);
  if (to instanceof ElysiaStatus) {
    return to;
  }
  const { asked, root } = to;
  const written = await inFolderTurn(projectId, root, async (was) => {
    const stale =
      options.read === undefined
        ? undefined
        : await changedSince(root, rel, options.read);
    if (stale) {
      return stale;
    }
    const bytes = asGiven;
    const target = await fileToWrite(root, rel);
    if (target instanceof ElysiaStatus) {
      return target;
    }
    const { abs, there: before } = target;
    const message = asked ?? `${before ? "Update" : "Add"} ${rel}`;
    const previous = before?.isFile() ? await readFile(abs) : undefined;
    const parent = await parentFolder(abs, rel);
    if (parent instanceof ElysiaStatus) {
      return parent;
    }
    const { exclusive } = options;
    const placed = exclusive
      ? ((await claimed(abs, rel, exclusive)) ??
        (await placeOnly(root, bytes, abs, rel, exclusive)))
      : await placeWhole(root, abs, bytes);
    if (placed instanceof ElysiaStatus) {
      return placed;
    }
    const restore = async () => {
      if (previous) {
        await placeWhole(root, abs, previous).catch(noop);
      } else {
        await unlink(abs).catch(noop);
        await pruneEmpty(root, dirname(abs));
      }
      await unstage(root, [rel]);
    };
    return await orPutBack(restore, `${rel} is as it was.`, async () => {
      const done = await commitPaths(
        root,
        was,
        { deletes: [], writes: [rel] },
        message,
        options.author ?? YOU
      );
      return done instanceof ElysiaStatus ? done : { path: rel, ...done };
    });
  });
  if (written instanceof ElysiaStatus) {
    return written;
  }
  tellCommitted(projectId, {
    written: written.changed ? [rel] : [],
    deleted: [],
  });
  return written;
};

/** Several files written together, as {@link writeFolderFiles} landed them. */
export interface FolderCommits {
  /** False when every file was already what was asked: no commit was made. */
  changed: boolean;
  paths: string[];
  /** The folder's commit after this change (HEAD). */
  sha: string;
}

/** Files a caller asked to write, each checked and sized as one write is; refused when one cannot be. */
const toWrite = (files: { path: string; content: string | Uint8Array }[]) => {
  const writes: { rel: string; bytes: Uint8Array }[] = [];
  for (const { path, content } of files) {
    const rel = folderPath(path);
    if (rel instanceof ElysiaStatus) {
      return rel;
    }
    if (!rel) {
      return problem(400, {
        code: "folder-file-unnamed",
        detail: "Name each file to write, like assets/a.md.",
      });
    }
    const bytes = typeof content === "string" ? Buffer.from(content) : content;
    if (bytes.byteLength > FOLDER_FILE_LIMIT) {
      return problem(413, {
        code: "folder-write-too-large",
        detail: `${rel} is ${size(bytes.byteLength)}; writes stop at ${size(FOLDER_FILE_LIMIT)}.`,
      });
    }
    const unfit = guarded(rel, bytes);
    if (unfit) {
      return unfit;
    }
    writes.push({ rel, bytes });
  }
  if (writes.length === 0) {
    return problem(400, {
      code: "folder-write-none",
      detail: "Name at least one file to write.",
    });
  }
  return writes;
};

/** Where `rel` is written under `root`, and what is there now; refused when a folder is. */
const fileToWrite = async (root: string, rel: string) => {
  const abs = await writable(root, rel);
  if (abs instanceof ElysiaStatus) {
    return abs;
  }
  const there = await lstatIfThere(abs);
  if (there?.isDirectory()) {
    return problem(409, {
      code: "folder-write-onto-folder",
      detail: `${rel} is a folder, so a file cannot be written there.`,
    });
  }
  return { abs, there };
};

/** Where `rel`, a file to take out (deleted or moved), is under `root`, and what it is; refused when nothing is there. */
const fileToTake = async (root: string, rel: string) => {
  const abs = await writable(root, rel);
  if (abs instanceof ElysiaStatus) {
    return abs;
  }
  const info = await lstat(abs).catch(notFound(rel));
  return info instanceof ElysiaStatus ? info : { abs, info };
};

/** {@link fileToTake} for a delete: a folder is refused, its files going one by one. */
const fileToDelete = async (root: string, rel: string) => {
  const target = await fileToTake(root, rel);
  if (!(target instanceof ElysiaStatus) && target.info.isDirectory()) {
    return problem(409, {
      code: "folder-delete-folder",
      detail: `${rel} is a folder; delete the files in it one by one.`,
    });
  }
  return target;
};

/** Refuses `rel`: a file sits where a folder of its path would be. */
const underFile = (rel: string) =>
  problem(409, {
    code: "folder-write-under-file",
    detail: `A file sits where ${dirname(rel)} would be a folder, so ${rel} cannot be written.`,
  });

/** Makes the folder `rel` (at `abs`) is written in; refused when a file sits where it would be. */
const parentFolder = (abs: string, rel: string) =>
  makeFolder(dirname(abs)).catch((error: unknown) => {
    const code = errnoCode(error);
    if (code === "EEXIST" || code === "ENOTDIR") {
      return underFile(rel);
    }
    throw error;
  });

/**
 * Puts `bytes` at `rel` (its folders made as needed), atomically, keeping in
 * `before` what the path held first so a failed commit can put it back.
 * `exclusive`: only where nothing holds its place ({@link taken} otherwise),
 * and in `before` only once it is placed, so a put-back never removes
 * another writer's file.
 */
const putFile = async (
  root: string,
  rel: string,
  bytes: Uint8Array,
  before: Map<string, Buffer | undefined>,
  exclusive?: Exclusive
) => {
  const target = await fileToWrite(root, rel);
  if (target instanceof ElysiaStatus) {
    return target;
  }
  const { abs, there } = target;
  if (exclusive) {
    const held = await claimed(abs, rel, exclusive);
    if (held instanceof ElysiaStatus) {
      return held;
    }
  } else if (!before.has(abs)) {
    before.set(abs, there?.isFile() ? await readFile(abs) : undefined);
  }
  const parent = await parentFolder(abs, rel);
  if (parent instanceof ElysiaStatus) {
    return parent;
  }
  if (exclusive) {
    const placed = await placeOnly(root, bytes, abs, rel, exclusive);
    if (placed instanceof ElysiaStatus) {
      return placed;
    }
    before.set(abs, undefined);
    return;
  }
  await placeWhole(root, abs, bytes);
};

/** Puts back what {@link putFile} replaced, and unstages the paths. */
const putBackAll = async (
  root: string,
  rels: string[],
  before: Map<string, Buffer | undefined>
): Promise<void> => {
  for (const [abs, previous] of before) {
    if (previous) {
      await placeWhole(root, abs, previous).catch(noop);
    } else {
      await unlink(abs).catch(noop);
      await pruneEmpty(root, dirname(abs));
    }
  }
  await unstage(root, rels);
};

/**
 * Writes several files (their folders made as needed) and commits them
 * together, one commit for what one piece of work produced (a work item's
 * outputs). Each is checked and sized as {@link writeFolderFile} checks one.
 * Files HEAD already holds as asked change nothing; when none changed, no
 * commit is made. A failed write or commit puts every file back as it was;
 * with `exclusive`, one file whose place is held refuses them all.
 */
export const writeFolderFiles = (
  projectId: string,
  files: { path: string; content: string | Uint8Array }[],
  options: FolderWriteOptions & { message: string }
) => changeFolderFiles(projectId, { writes: files, deletes: [] }, options);

/** Hears a file a change leaves out, and why its place refused it. */
type PassOver = (path: string, why: string) => void;

/** A file the folder did not take, and why. */
export interface FolderRefused {
  path: string;
  why: string;
}

/** What {@link takeFolderFiles} came to: `commits`, of what the folder took, undefined when it took none; and each file it did not take. */
export interface FolderTaken {
  commits?: FolderCommits;
  refused: FolderRefused[];
}

/** Why the folder takes no file of `bytes` bytes at `path`, wherever it would stand; nothing when it takes one. */
const unfitFile = (path: string, bytes: number): string | undefined => {
  // The first is a name decoded with a byte lost, the second one listed so
  // its machine finds it by that byte (core `OutputListed`).
  if (path.includes("\uFFFD") || !path.isWellFormed()) {
    return workWords.outputNameUnread;
  }
  const rel = folderPath(path);
  if (rel instanceof ElysiaStatus) {
    return rel.response.detail;
  }
  return bytes > FOLDER_FILE_LIMIT
    ? `it is ${size(bytes)}, and a file there stops at ${size(FOLDER_FILE_LIMIT)}`
    : undefined;
};

/**
 * Which of `files` project `projectId`'s folder does not take, and why:
 * its size, its name, or what stands at its place (a folder there, a file
 * where a folder of its path would be). Read and nothing written, so a
 * finish_item names them while the delegate can still act.
 */
export const folderRefuses = async (
  projectId: string,
  files: readonly { path: string; size: number }[]
) => {
  const root = await forReading(projectId);
  if (root instanceof ElysiaStatus) {
    return root;
  }
  const refused: FolderRefused[] = [];
  for (const { path, size: bytes } of files) {
    const why = unfitFile(path, bytes) ?? (await placeRefuses(root, path));
    if (why) {
      refused.push({ path, why });
    }
  }
  return refused;
};

/** Why no file can stand at `rel` as the folder is now, or nothing. */
const placeRefuses = async (
  root: string,
  rel: string
): Promise<string | undefined> => {
  const target = await fileToWrite(root, rel);
  if (target instanceof ElysiaStatus) {
    return target.response.detail;
  }
  for (
    let above = dirname(target.abs);
    within(root, above) && above !== root;
    above = dirname(above)
  ) {
    const there = await lstatIfThere(above);
    if (there) {
      return there.isDirectory() ? undefined : underFile(rel).response.detail;
    }
  }
};

/**
 * Writes what the folder takes of `files` in one commit, as {@link
 * writeFolderFiles} does, and answers the rest with why ({@link
 * FolderTaken}): a file it cannot take holds back no other.
 */
export const takeFolderFiles = async (
  projectId: string,
  files: readonly { path: string; content: Uint8Array }[],
  options: { author: FolderAuthor; message: string }
) => {
  const refused: FolderRefused[] = [];
  const fit = files.filter(({ path, content }) => {
    const why = unfitFile(path, content.byteLength);
    if (why) {
      refused.push({ path, why });
    }
    return !why;
  });
  if (fit.length === 0) {
    const none: FolderTaken = { refused };
    return none;
  }
  const checked = changeAsked({ ...options, deletes: [], writes: fit });
  if (checked instanceof ElysiaStatus) {
    return checked;
  }
  const root = projectRoot(projectId);
  if (root instanceof ElysiaStatus) {
    return root;
  }
  const commits = await inFolderTurn(projectId, root, (was) =>
    changeCommitted(
      root,
      was,
      checked,
      options.author,
      undefined,
      (path, why) => refused.push({ path, why })
    )
  );
  if (commits instanceof ElysiaStatus) {
    return commits;
  }
  tellCommitted(projectId, {
    written: commits.changed ? commits.paths : [],
    deleted: [],
  });
  const took: FolderTaken = {
    refused,
    ...(commits.paths.length > 0 ? { commits } : {}),
  };
  return took;
};

/** The files of `files` project `projectId`'s folder does not hold with those very bytes: what is left to copy. */
export const folderLacks = async <F extends { path: string; sha256?: string }>(
  projectId: string,
  files: readonly F[]
) => {
  const root = await forReading(projectId);
  if (root instanceof ElysiaStatus) {
    return root;
  }
  const held = await eachFile(files, async ({ path, sha256 }) => {
    if (sha256 === undefined || unfitFile(path, 0)) {
      return false;
    }
    const at = join(root, path);
    const there = await lstatIfThere(at);
    return there?.isFile() === true && sha256Of(await readFile(at)) === sha256;
  });
  return files.filter((_file, index) => !held[index]);
};

/** Takes `rel` out of the tree, keeping in `before` what it held so a failed commit can put it back. */
const removeFile = async (
  root: string,
  rel: string,
  before: Map<string, Buffer | undefined>
) => {
  const target = await fileToDelete(root, rel);
  if (target instanceof ElysiaStatus) {
    return target;
  }
  const { abs, info } = target;
  if (!before.has(abs)) {
    before.set(abs, info.isFile() ? await readFile(abs) : undefined);
  }
  await unlink(abs);
};

/**
 * New files put in place several at once ({@link eachFile}): each is
 * flushed to the disk, and a disk flushes many files in the time of a few
 * (64 task files took 12 to 22 s one by one on a busy disk, 0.4 to 2.4 at
 * once). None ever replaces a file ({@link placeOnly}), so
 * their order says nothing. Answers the first refusal, or throws the first
 * failure, once every one has settled, so what is put back after is whole.
 */
const placeNew = async (
  root: string,
  writes: { bytes: Uint8Array; rel: string }[],
  before: Map<string, Buffer | undefined>,
  exclusive: Exclusive
) => {
  const put = await eachFile(writes, ({ rel, bytes }) =>
    putFile(root, rel, bytes, before, exclusive).then(
      (refused) => ({ refused }),
      (error: unknown) => ({ error })
    )
  );
  for (const one of put) {
    if ("error" in one) {
      throw one.error;
    }
  }
  return put
    .flatMap((one) => ("refused" in one ? [one.refused] : []))
    .find((refused) => refused !== undefined);
};

/**
 * Puts each of `change`'s writes in place and takes each delete out,
 * keeping in `before` what they held; with `exclusive`, the writes go in at
 * once ({@link placeNew}) and each one's place is claimed again once all are
 * in. The first refusal is answered, or with
 * `passOver` told to it, the file left out.
 */
const placeChange = async (
  root: string,
  change: { deletes: string[]; writes: { bytes: Uint8Array; rel: string }[] },
  before: Map<string, Buffer | undefined>,
  exclusive: Exclusive | undefined,
  passOver: PassOver | undefined
) => {
  if (exclusive) {
    const refused = await placeNew(root, change.writes, before, exclusive);
    if (refused) {
      return refused;
    }
  } else {
    for (const { rel, bytes } of change.writes) {
      const put = await putFile(root, rel, bytes, before);
      if (put instanceof ElysiaStatus) {
        if (!passOver) {
          return put;
        }
        passOver(rel, put.response.detail);
      }
    }
  }
  for (const rel of change.deletes) {
    const removed = await removeFile(root, rel, before);
    if (removed instanceof ElysiaStatus) {
      return removed;
    }
  }
  if (!exclusive) {
    return;
  }
  // A claim that landed on an earlier file while a later one went in.
  for (const { rel } of change.writes) {
    const abs = join(root, rel);
    const held = await claimed(abs, rel, exclusive, basename(abs));
    if (held instanceof ElysiaStatus) {
      return held;
    }
  }
};

/** A change's deletes, each a file in the folder, each once; refused when one names none. */
const toDelete = (paths: string[]) => {
  const named: string[] = [];
  for (const path of paths) {
    const rel = folderPath(path);
    if (rel instanceof ElysiaStatus) {
      return rel;
    }
    named.push(rel);
  }
  return named.some((rel) => !rel)
    ? problem(400, {
        code: "folder-file-unnamed",
        detail: "Name each file to delete.",
      })
    : [...new Set(named)];
};

/** A change of several files as asked: its writes and deletes, and its commit's author and message. */
export interface FolderChangeAsked {
  author?: FolderAuthor;
  deletes: string[];
  message: string;
  writes: { content: string | Uint8Array; path: string }[];
}

/**
 * A change's writes and deletes checked, and its message: or why it cannot
 * be made.
 */
const changeAsked = (change: FolderChangeAsked) => {
  const asked = askedMessage(change.message);
  if (!asked) {
    return problem(400, {
      code: "folder-message-missing",
      detail: "Say what the files are in a commit message.",
    });
  }
  const writes = change.writes.length > 0 ? toWrite(change.writes) : [];
  if (writes instanceof ElysiaStatus) {
    return writes;
  }
  const deletes = toDelete(change.deletes);
  if (deletes instanceof ElysiaStatus) {
    return deletes;
  }
  if (writes.length + deletes.length === 0) {
    return problem(400, {
      code: "folder-change-none",
      detail: "Name at least one file to change.",
    });
  }
  const written = new Set(writes.map((write) => write.rel));
  const both = deletes.find((rel) => written.has(rel));
  if (both) {
    return problem(400, {
      code: "folder-change-twice",
      detail: `${both} is both written and deleted; name it once.`,
    });
  }
  return { asked, deletes, writes };
};

/** A change as {@link changeAsked} checked it. */
type ChangeChecked = Exclude<ReturnType<typeof changeAsked>, AnyProblem>;

/**
 * A checked change ({@link changeAsked}) placed and committed, inside the
 * project's turn, whose HEAD at its start is `was`; a failure puts every
 * file back as it was. With `passOver`, a file whose place refuses it is
 * told to that and the others are committed.
 */
const changeCommitted = (
  root: string,
  was: string,
  change: ChangeChecked,
  author: FolderAuthor,
  exclusive?: Exclusive,
  passOver?: PassOver
) => {
  const rels = [...change.writes.map((write) => write.rel), ...change.deletes];
  /** The writes passed over. */
  const passed = new Set<string>();
  /** What each path held before, to put back if anything fails. */
  const before = new Map<string, Buffer | undefined>();
  return orPutBack(
    () => putBackAll(root, rels, before),
    `${rels.join(", ")} are as they were.`,
    async () => {
      const placed = await placeChange(
        root,
        change,
        before,
        exclusive,
        passOver &&
          ((path, why) => {
            passed.add(path);
            passOver(path, why);
          })
      );
      if (placed instanceof ElysiaStatus) {
        return placed;
      }
      const writes = change.writes
        .map((write) => write.rel)
        .filter((rel) => !passed.has(rel));
      if (writes.length + change.deletes.length === 0) {
        const none: FolderCommits = { changed: false, paths: [], sha: was };
        return none;
      }
      const done = await commitPaths(
        root,
        was,
        { deletes: change.deletes, writes },
        change.asked,
        author
      );
      if (done instanceof ElysiaStatus) {
        return done;
      }
      for (const rel of change.deletes) {
        await pruneEmpty(root, dirname(join(root, rel)));
      }
      const commits: FolderCommits = {
        ...done,
        paths: [...writes, ...change.deletes],
      };
      return commits;
    }
  );
};

/**
 * Writes and deletes several files of a project's folder in one commit: all
 * of them or none. A write whose content HEAD already holds answers HEAD
 * with `changed: false`.
 */
export const changeFolderFiles = async (
  projectId: string,
  change: {
    deletes: string[];
    writes: { path: string; content: string | Uint8Array }[];
  },
  options: FolderWriteOptions & { message: string }
) => {
  const checked = changeAsked({ ...change, message: options.message });
  if (checked instanceof ElysiaStatus) {
    return checked;
  }
  const root = projectRoot(projectId);
  if (root instanceof ElysiaStatus) {
    return root;
  }
  const commits = await inFolderTurn(projectId, root, (was) => {
    const landed = () =>
      changeCommitted(
        root,
        was,
        checked,
        options.author ?? YOU,
        options.exclusive
      );
    return options.together
      ? placingTogether(root, checked.writes, landed)
      : landed();
  });
  if (commits instanceof ElysiaStatus) {
    return commits;
  }
  tellCommitted(projectId, {
    written: commits.changed ? checked.writes.map((write) => write.rel) : [],
    deleted: checked.deletes,
  });
  return commits;
};

/**
 * A change decided and committed in one turn of the project's commit
 * queue: `decide`, given HEAD, reads the folder's files from disk (no other
 * commit lands while it runs, so they are HEAD's), works out its change on them, and
 * answers it with a value, or a value alone when nothing is to change, or
 * why not; the change is committed before the turn ends. So a writer that
 * reads, changes and writes back never writes over another's commit, and
 * nothing is tried twice. `decide` only reads and works out: a slow step
 * (a model, a machine) is done before, and a write of the folder inside it
 * would wait on the turn it holds.
 */
export const changeFolderInTurn = async <T>(
  projectId: string,
  decide: (
    head: string
  ) => Promise<{ change?: FolderChangeAsked; value: T } | AnyProblem>
): Promise<{ commits?: FolderCommits; value: T } | AnyProblem> => {
  const root = projectRoot(projectId);
  if (root instanceof ElysiaStatus) {
    return root;
  }
  const done = await inFolderTurn(
    projectId,
    root,
    async (
      was
    ): Promise<
      | {
          landed?: { checked: ChangeChecked; commits: FolderCommits };
          value: T;
        }
      | AnyProblem
    > => {
      const decided = await decide(was);
      if (isProblem(decided)) {
        return decided;
      }
      const { change, value } = decided;
      if (!change) {
        return { value };
      }
      const checked = changeAsked(change);
      if (isProblem(checked)) {
        return checked;
      }
      const commits = await changeCommitted(
        root,
        was,
        checked,
        change.author ?? YOU
      );
      return isProblem(commits)
        ? commits
        : { value, landed: { checked, commits } };
    }
  );
  if (isProblem(done)) {
    return done;
  }
  const { landed, value } = done;
  if (!landed) {
    return { value };
  }
  tellCommitted(projectId, {
    written: landed.commits.changed
      ? landed.checked.writes.map((write) => write.rel)
      : [],
    deleted: landed.checked.deletes,
  });
  return { value, commits: landed.commits };
};

/** Removes the now-empty folders above a deleted file, up to the root. */
const pruneEmpty = async (root: string, dir: string): Promise<void> => {
  if (dir === root || !within(root, dir)) {
    return;
  }
  try {
    await rmdir(dir);
  } catch {
    return;
  }
  await pruneEmpty(root, dirname(dir));
};

/** Deletes one file and commits that. A folder is refused: its files go one by one. */
export const deleteFolderFile = async (
  projectId: string,
  rawPath: string,
  options: FolderWriteOptions = {}
) => {
  const rel = folderPath(rawPath);
  if (rel instanceof ElysiaStatus) {
    return rel;
  }
  if (!rel) {
    return problem(400, {
      code: "folder-file-unnamed",
      detail:
        "Name a file to delete; the folder itself goes when its project does.",
    });
  }
  const to = writeTo(projectId, options.message);
  if (to instanceof ElysiaStatus) {
    return to;
  }
  const { asked, root } = to;
  const done = await inFolderTurn(projectId, root, async (was) => {
    const target = await fileToDelete(root, rel);
    if (target instanceof ElysiaStatus) {
      return target;
    }
    const { abs, info } = target;
    const message = asked ?? `Delete ${rel}`;
    const previous = info.isFile() ? await readFile(abs) : undefined;
    await unlink(abs);
    const restore = async () => {
      if (previous) {
        await placeWhole(root, abs, previous).catch(noop);
      }
      await unstage(root, [rel]);
    };
    return await orPutBack(restore, `${rel} is as it was.`, async () => {
      const made = await commitPaths(
        root,
        was,
        { deletes: [rel], writes: [] },
        message,
        options.author ?? YOU
      );
      if (made instanceof ElysiaStatus) {
        return made;
      }
      await pruneEmpty(root, dirname(abs));
      return { path: rel, ...made };
    });
  });
  if (done instanceof ElysiaStatus) {
    return done;
  }
  tellCommitted(projectId, { written: [], deleted: [rel] });
  return done;
};

/**
 * The file at `source` gone, now that what it held is written at `target`.
 * Where the disk takes the two names for one file, as APFS takes `Notes.md`
 * and `notes.md`, that file is called `target` instead: a write puts a file of
 * its own there, so two that are one here are one by their names alone.
 */
const leaveFor = async (source: string, target: string): Promise<void> => {
  const [from, to] = await Promise.all(
    [source, target].map((at) => lstat(at, { bigint: true }))
  );
  await (from?.dev === to?.dev && from?.ino === to?.ino
    ? rename(source, target)
    : unlink(source));
};

/**
 * Moves one file to another path (its folders made as needed, the old ones
 * pruned) and commits both sides as one change; with `content`, the file
 * lands with that text instead of its own, in the same commit. A file
 * already at `to` is replaced. A failed commit puts both back as they were.
 */
export const moveFolderFile = async (
  projectId: string,
  rawFrom: string,
  rawTo: string,
  options: FolderWriteOptions & { content?: string } = {}
) => {
  const from = folderPath(rawFrom);
  if (from instanceof ElysiaStatus) {
    return from;
  }
  const to = folderPath(rawTo);
  if (to instanceof ElysiaStatus) {
    return to;
  }
  if (!(from && to)) {
    return problem(400, {
      code: "folder-move-unnamed",
      detail: "Name the file to move and where it goes.",
    });
  }
  const into = writeTo(projectId, options.message);
  if (into instanceof ElysiaStatus) {
    return into;
  }
  const { asked, root } = into;
  const moved = await inFolderTurn(projectId, root, async (was) => {
    const target = await fileToTake(root, from);
    if (target instanceof ElysiaStatus) {
      return target;
    }
    if (!target.info.isFile()) {
      return problem(409, {
        code: "folder-move-not-file",
        detail: `${from} is not a file, so it cannot be moved.`,
      });
    }
    const source = target.abs;
    const before = new Map<string, Buffer | undefined>();
    const bytes = await readFile(source);
    return await orPutBack(
      () => putBackAll(root, [from, to], before),
      `${from} and ${to} is as it was.`,
      async () => {
        const put = await putFile(
          root,
          to,
          options.content === undefined
            ? bytes
            : Buffer.from(options.content, "utf8"),
          before
        );
        if (put instanceof ElysiaStatus) {
          return put;
        }
        // Moved onto itself, it is written where it is.
        if (from !== to) {
          before.set(source, bytes);
          await leaveFor(source, join(root, to));
        }
        const done = await commitPaths(
          root,
          was,
          { deletes: from === to ? [] : [from], writes: [to] },
          asked ?? `Move ${from} to ${to}`,
          options.author ?? YOU
        );
        if (done instanceof ElysiaStatus) {
          return done;
        }
        await pruneEmpty(root, dirname(source));
        const landed: FolderCommit = { ...done, path: to };
        return landed;
      }
    );
  });
  if (moved instanceof ElysiaStatus) {
    return moved;
  }
  tellCommitted(
    projectId,
    from === to
      ? { written: moved.changed ? [to] : [], deleted: [] }
      : { written: [to], deleted: [from] }
  );
  return moved;
};

/** A name a file had, and the commits it had it in: from `from` back to where it took the name ({@link namesOf}). */
interface HeldName {
  /** The newest commit it had the name in. */
  from: string;
  path: string;
  /** The commit before it took the name; none for the oldest name. */
  since?: string;
}

/** The path a commit renamed to `rel`, out of its `diff-tree -z --name-status` records; nothing when it renamed none to it. */
const renamedTo = (records: string, rel: string): string | undefined => {
  const fields = records.split("\0");
  const at = fields.findIndex(
    (field, index) => index % 3 === 2 && field === rel
  );
  return at < 0 ? undefined : fields[at - 1];
};

/**
 * Every name the file at `rel` has had, newest first: each commit that added
 * the path is asked whether it renamed another to it. `git log --follow`
 * would take a file that is only alike, still there under its own name, for
 * its older self (two documents of one template are), and bring that one's
 * text back in its place.
 */
const namesOf = async (root: string, rel: string) => {
  const names: HeldName[] = [];
  let next: HeldName | undefined = { from: "HEAD", path: rel };
  while (next) {
    const { from, path }: HeldName = next;
    next = undefined;
    const added = await git(root, [
      "log",
      "--diff-filter=A",
      "--format=%H",
      from,
      "--",
      path,
    ]);
    if (added instanceof ElysiaStatus) {
      return added;
    }
    let since: string | undefined;
    for (const sha of added.split("\n").filter(Boolean)) {
      const renames = await git(root, [
        "diff-tree",
        "-r",
        "-M",
        "-z",
        "--no-commit-id",
        "--diff-filter=R",
        "--name-status",
        sha,
      ]);
      if (renames instanceof ElysiaStatus) {
        return renames;
      }
      const older = renamedTo(renames, path);
      if (older) {
        since = `${sha}^`;
        next = { from: since, path: older };
        break;
      }
    }
    names.push({ from, path, ...(since ? { since } : {}) });
  }
  return names;
};

/**
 * How the file at `rel` stands to HEAD's copy of it; null for a folder. Its
 * bytes are hashed as a commit would take them (`--path`: the folder's
 * attributes), and nothing is written.
 */
const standsOf = async (root: string, rel: string) => {
  const held = await run(root, ["rev-parse", "--verify", "-q", `HEAD:${rel}`]);
  if (held instanceof ElysiaStatus) {
    return held;
  }
  const there = await lstatIfThere(join(root, rel));
  if (!there) {
    const gone: FileStands = { kind: "gone" };
    return gone;
  }
  if (!there.isFile()) {
    return null;
  }
  const now = await git(root, ["hash-object", `--path=${rel}`, "--", rel]);
  if (now instanceof ElysiaStatus) {
    return now;
  }
  const stands: FileStands =
    held.code === 0 && held.stdout.trim() === now.trim()
      ? { kind: "saved" }
      : { kind: "unsaved", at: there.mtime.toISOString() };
  return stands;
};

/**
 * The commits that changed one file, newest first, following it across
 * renames ({@link namesOf}); with no path, the whole folder's. A path that
 * never existed has no commits. How the file on disk stands to them goes with
 * them ({@link standsOf}): the newest is the file as it stands only while
 * nobody has written it since.
 */
export const folderHistory = async (
  projectId: string,
  rawPath = "",
  // @limit measured: a page; the next page's cursor rides the answer. 50 is the rows one page returns
  limit = HISTORY_DEFAULT,
  skip = 0
) => {
  const at = await inFolder(projectId, rawPath);
  if (at instanceof ElysiaStatus) {
    return at;
  }
  const { rel, root } = at;
  const count = Math.min(Math.max(Math.floor(limit), 1), HISTORY_LIMIT);
  const past = Math.max(Math.floor(skip), 0);
  const names = rel ? await namesOf(root, rel) : [undefined];
  if (names instanceof ElysiaStatus) {
    return names;
  }
  const stands = rel ? await standsOf(root, rel) : null;
  if (stands instanceof ElysiaStatus) {
    return stands;
  }
  const logs: string[] = [];
  for (const name of names) {
    const out = await git(root, [
      "log",
      // One past what is answered: it says there are older commits.
      `--max-count=${past + count + 1}`,
      "--format=%H%x1f%an%x1f%aI%x1f%s%x1e",
      ...(name
        ? [
            name.from,
            ...(name.since ? [`^${name.since}`] : []),
            "--",
            name.path,
          ]
        : []),
    ]);
    if (out instanceof ElysiaStatus) {
      return out;
    }
    logs.push(out);
  }
  const read = logs
    .join("")
    .split("\x1e")
    .map((record) => record.trim())
    .filter(Boolean)
    .map((record): FolderChange => {
      const [sha = "", author = "", date = "", message = ""] =
        record.split("\x1f");
      return { sha, author, date, message };
    })
    .slice(past);
  const history: FolderHistory = {
    path: rel,
    commits: read.slice(0, count),
    more: read.length > count,
    stands,
  };
  return history;
};

/** A commit as a caller names it: SHA-1's or SHA-256's, whole or short. */
const COMMIT_NAME = /^[0-9a-f]{4,64}$/u;
/** The trailer a restore's commit names the copy it brought back by (as the repository's restore, file-history.ts). */
const RESTORED_TRAILER = "CawCo-Restored-From";

/**
 * The copy of `rel` that commit `sha` left: the commit's whole name, the
 * blob it holds and its size. A file renamed since is found under the name
 * it had then, as {@link folderHistory} follows it, and only that one:
 * another file may have had today's name before this one took it. Refused when `sha` names
 * no commit, or that commit left no file there.
 */
const copyIn = async (root: string, rel: string, sha: string) => {
  if (!COMMIT_NAME.test(sha)) {
    return problem(400, {
      code: "folder-commit-unnamed",
      detail: "Name the commit whose copy of the file to read.",
    });
  }
  const named = await run(root, [
    "rev-parse",
    "--verify",
    "--quiet",
    `${sha}^{commit}`,
  ]);
  if (named instanceof ElysiaStatus) {
    return named;
  }
  const commitSha = named.stdout.trim();
  if (named.code !== 0 || !commitSha) {
    return problem(404, {
      code: "folder-commit-unknown",
      detail: `The project folder has no commit ${sha}.`,
    });
  }
  /** The blob at `path` in the commit, or undefined for none. */
  const blobAt = async (path: string) => {
    const held = await run(root, [
      "ls-tree",
      "-l",
      "-z",
      commitSha,
      "--",
      path,
    ]);
    if (held instanceof ElysiaStatus) {
      return held;
    }
    const [, type, blob, bytes] = held.stdout.split(WHITESPACE);
    return held.code === 0 && type === "blob" && blob
      ? { blob, sha: commitSha, size: Number(bytes) }
      : undefined;
  };
  const names = await namesOf(root, rel);
  if (names instanceof ElysiaStatus) {
    return names;
  }
  let then = rel;
  for (const older of names.slice(1)) {
    const reached = await run(root, [
      "merge-base",
      "--is-ancestor",
      commitSha,
      older.from,
    ]);
    if (reached instanceof ElysiaStatus) {
      return reached;
    }
    if (reached.code !== 0) {
      break;
    }
    then = older.path;
  }
  const copy = await blobAt(then);
  if (copy) {
    return copy;
  }
  return problem(404, {
    code: "folder-copy-missing",
    detail: fileHistoryWords.noCopy(rel, shortSha(commitSha)),
  });
};

/** Blob `blob`'s bytes, as git holds them. */
const blobBytes = async (root: string, blob: string) => {
  const child = Bun.spawn(gitArgv(root, ["cat-file", "blob", blob]), {
    cwd: root,
    env: gitEnv(),
    stdin: "ignore",
    stdout: "pipe",
    stderr: "ignore",
  });
  const [bytes, code] = await Promise.all([
    new Response(child.stdout).blob(),
    child.exited,
  ]);
  return code === 0
    ? bytes
    : problem(500, {
        code: "folder-git-failed",
        detail: `git cat-file failed in the project folder: exit ${code}.`,
      });
};

/** Where one file of the folder is as an older commit left it ({@link copyIn}): its path, the folder's root, its blob and the blob's size. */
const folderCopyAt = async (
  projectId: string,
  rawPath: string,
  sha: string
) => {
  const at = await inFolder(projectId, rawPath);
  if (at instanceof ElysiaStatus) {
    return at;
  }
  const { rel, root } = at;
  const copy = await copyIn(root, rel, sha);
  return copy instanceof ElysiaStatus ? copy : { ...copy, rel, root };
};

/** One file of the folder as an older commit left it ({@link folderCopyAt}), its bytes whole, up to {@link FOLDER_RAW_LIMIT}. */
const folderCopyRaw = async (
  projectId: string,
  rawPath: string,
  sha: string
) => {
  const copy = await folderCopyAt(projectId, rawPath, sha);
  if (copy instanceof ElysiaStatus) {
    return copy;
  }
  const { rel, root } = copy;
  if (copy.size > FOLDER_RAW_LIMIT) {
    return rawTooLarge(rel, copy.size, FOLDER_RAW_LIMIT);
  }
  const bytes = await blobBytes(root, copy.blob);
  return bytes instanceof ElysiaStatus ? bytes : { path: rel, bytes };
};

/**
 * Blob `blob` of `total` bytes read a range at a time (media-parts.ts
 * `ReadPart`), the file named `name`. Git hands a blob over only whole and
 * from its first byte (`git cat-file blob` writes it to its stdout, and no
 * git command reads a blob from an offset), so a range is the pipe read up
 * to its start, the bytes before it let go, and its own bytes taken. Ranges
 * asked in turn, as the parts of a whole file are, go on down one pipe; one
 * before where the pipe stands starts it again. `close` ends the pipe.
 */
const blobParts = (
  root: string,
  blob: string,
  total: number,
  name: string
): { close: () => void; read: ReadPart } => {
  const mediaType = Bun.file(name).type || "application/octet-stream";
  let pipe:
    | {
        /** The bytes read off the pipe not yet taken or let go, from `at`. */
        held: Uint8Array;
        at: number;
        child: Bun.Subprocess<"ignore", "pipe", "ignore">;
        reader: ReadableStreamDefaultReader<Uint8Array>;
      }
    | undefined;
  const close = () => {
    pipe?.reader.cancel().catch(() => undefined);
    pipe?.child.kill();
    pipe = undefined;
  };
  const opened = () => {
    const child = Bun.spawn(gitArgv(root, ["cat-file", "blob", blob]), {
      cwd: root,
      env: gitEnv(),
      stdin: "ignore",
      stdout: "pipe",
      stderr: "ignore",
    });
    return {
      held: new Uint8Array(0),
      at: 0,
      child,
      reader: child.stdout.getReader(),
    };
  };
  const read: ReadPart = async ({ start, end }) => {
    if (!pipe || pipe.at > start) {
      close();
      pipe = opened();
    }
    const now = pipe;
    const bytes = new Uint8Array(
      Math.max(0, Math.min(end, total - 1) - start + 1)
    );
    let filled = 0;
    while (filled < bytes.byteLength) {
      if (now.held.byteLength === 0) {
        const next = await now.reader.read();
        if (next.done) {
          close();
          return {
            refused: `git ended ${name}'s blob at byte ${now.at} of ${total}.`,
          };
        }
        now.held = next.value;
      }
      const skip = Math.min(now.held.byteLength, start + filled - now.at);
      const take = Math.min(
        now.held.byteLength - skip,
        bytes.byteLength - filled
      );
      bytes.set(now.held.subarray(skip, skip + take), filled);
      filled += take;
      now.at += skip + take;
      now.held = now.held.subarray(skip + take);
    }
    return { bytes, mediaType, size: total, start };
  };
  return { close, read };
};

/**
 * A file as commit `sha` left it, for the viewer (`view`) or a download.
 * One served as it is (viewed-file.ts `servedAsIs`) streams from git a part
 * at a time, at any size, a range answered as media-parts.ts answers one;
 * any other is read whole, up to {@link FOLDER_RAW_LIMIT}.
 */
const folderCopyAnswer = async (
  projectId: string,
  rawPath: string,
  sha: string,
  {
    headers,
    range,
    view,
  }: {
    headers: Record<string, string | number | string[] | undefined>;
    range: string | null;
    view: boolean;
  }
) => {
  if (!servedAsIs(rawPath, view)) {
    const copy = await folderCopyRaw(projectId, rawPath, sha);
    return copy instanceof ElysiaStatus
      ? copy
      : await viewedFile(hubLifetime(), copy.path, copy.bytes, headers, view);
  }
  const copy = await folderCopyAt(projectId, rawPath, sha);
  if (copy instanceof ElysiaStatus) {
    return copy;
  }
  const own: Record<string, string> = {};
  viewedHeaders(copy.rel, own);
  const blob = blobParts(copy.root, copy.blob, copy.size, copy.rel);
  const answer = await mediaAnswer(blob.read, range, own, blob.close);
  return isUnread(answer)
    ? problem(500, {
        code: "folder-git-failed",
        detail:
          typeof answer === "string"
            ? `git did not answer for ${copy.rel}.`
            : answer.refused,
      })
    : answer;
};

/**
 * Puts `bytes` in `rel`'s place and commits it with `message` over `was`,
 * the commit the folder's turn began on: a commit that fails, or bytes the file's guard refuses,
 * leaves the file as it was.
 */
const replaceFile = async (
  root: string,
  was: string,
  rel: string,
  bytes: Uint8Array,
  message: string,
  author: FolderAuthor
) => {
  const unfit = guarded(rel, bytes);
  if (unfit) {
    return unfit;
  }
  const before = new Map<string, Buffer | undefined>();
  return await orPutBack(
    () => putBackAll(root, [rel], before),
    `${rel} is as it was.`,
    async () => {
      const put = await putFile(root, rel, bytes, before);
      if (put instanceof ElysiaStatus) {
        return put;
      }
      const done = await commitPaths(
        root,
        was,
        { deletes: [], writes: [rel] },
        message,
        author
      );
      return done instanceof ElysiaStatus ? done : { path: rel, ...done };
    }
  );
};

/** {@link tellCommitted} for one file written, or left as it was. */
const toldWritten = <T extends FolderCommit>(projectId: string, done: T): T => {
  tellCommitted(projectId, {
    written: done.changed ? [done.path] : [],
    deleted: [],
  });
  return done;
};

/**
 * Brings `rawPath` back as commit `sha` left it ({@link copyIn}), as a new
 * commit on the folder's HEAD whose {@link RESTORED_TRAILER} names it: the
 * copy it replaces stays in the history, one nobody had committed yet (a
 * session at work on the file) in a commit of its own first. A copy HEAD
 * already holds makes no commit and answers HEAD with `changed: false`.
 */
const restoreFolderFile = async (
  projectId: string,
  rawPath: string,
  sha: string
) => {
  const rel = folderPath(rawPath);
  if (rel instanceof ElysiaStatus) {
    return rel;
  }
  if (!rel) {
    return problem(400, {
      code: "folder-file-unnamed",
      detail: "Name the file to bring back, like deal/model.xlsx.",
    });
  }
  const root = projectRoot(projectId);
  if (root instanceof ElysiaStatus) {
    return root;
  }
  const restored = await inFolderTurn(projectId, root, async (was) => {
    const copy = await copyIn(root, rel, sha);
    if (copy instanceof ElysiaStatus) {
      return copy;
    }
    const bytes = await blobBytes(root, copy.blob);
    if (bytes instanceof ElysiaStatus) {
      return bytes;
    }
    const stands = await lstatIfThere(join(root, rel));
    const kept = stands?.isFile()
      ? await commitPaths(
          root,
          was,
          { deletes: [], writes: [rel] },
          fileHistoryWords.keepSubject(rel),
          { name: HUB_NAME }
        )
      : { sha: was };
    return kept instanceof ElysiaStatus
      ? kept
      : await replaceFile(
          root,
          kept.sha,
          rel,
          await bytes.bytes(),
          `${fileHistoryWords.restoreSubject(rel, shortSha(copy.sha))}\n\n${RESTORED_TRAILER}: ${copy.sha}`,
          YOU
        );
  });
  return restored instanceof ElysiaStatus
    ? restored
    : toldWritten(projectId, restored);
};

/** An Office edit's refusal (office-edit.ts) as the route answers it. */
const officeProblem = (refused: OfficeEditRefused) => {
  const body = { code: refused.code, detail: refused.detail };
  switch (refused.status) {
    case 400:
      return problem(400, body);
    case 404:
      return problem(404, body);
    case 409:
      return problem(409, body);
    case 422:
      return problem(422, body);
    case 503:
      return problem(503, {
        code: "office-tools-unready",
        detail: refused.detail,
      });
    default:
      return refused.status satisfies never;
  }
};

/** The file changed since the viewer read it: the edit is made on it as it stands, or not at all. */
const editedStale = () =>
  problem(409, { code: FILE_CHANGED, detail: officeEditWords.stale });

/**
 * Makes `edit` to the Word, Excel or PowerPoint file at `rawPath`
 * (office-edit.ts) and commits it as the person's. `read` is the file's
 * SHA-256 as the viewer read it: a file changed since, before the edit or
 * while it is made, is never written over. The edit runs outside the
 * folder's turn, so a large workbook's seconds hold up no other commit; the
 * turn is taken for the commit alone. An edit that leaves the file as it is
 * makes no commit and answers HEAD with `changed: false`.
 */
const editOfficeFile = async (
  projectId: string,
  rawPath: string,
  read: string,
  edit: OfficeEdit
) => {
  const file = await folderFileRaw(projectId, rawPath);
  if (file instanceof ElysiaStatus) {
    return file;
  }
  const { path: rel, real } = file;
  const unfit = officeEditUnfit(rel, edit);
  if (unfit) {
    return officeProblem(unfit);
  }
  const root = projectRoot(projectId);
  if (root instanceof ElysiaStatus) {
    return root;
  }
  const source = await readFile(real);
  if (sha256Of(source) !== read) {
    return editedStale();
  }
  const made = await hubLifetime().run(
    officeEdited(rel, source, edit).pipe(Effect.result)
  );
  if (Result.isFailure(made)) {
    return officeProblem(made.failure);
  }
  const { bytes, subject, values } = made.success;
  const edited = await inFolderTurn(projectId, root, async (was) =>
    (await changedSince(root, rel, read))
      ? editedStale()
      : await replaceFile(root, was, rel, bytes, subject, YOU)
  );
  if (edited instanceof ElysiaStatus) {
    return edited;
  }
  const answer: OfficeEdited = {
    ...toldWritten(projectId, edited),
    ...(values ? { values } : {}),
  };
  return answer;
};

/** The words an edit can change in the document or deck at `rawPath` (office-edit.ts `officeText`). */
const readOfficeText = async (projectId: string, rawPath: string) => {
  const file = await folderFileRaw(projectId, rawPath);
  if (file instanceof ElysiaStatus) {
    return file;
  }
  const read = await hubLifetime().run(
    officeText(file.path, await readFile(file.real)).pipe(Effect.result)
  );
  if (Result.isFailure(read)) {
    return officeProblem(read.failure);
  }
  const text: OfficeText = read.success;
  return text;
};

/**
 * The newest commit that changed `rawPath`, with the value of the trailer
 * `trailer` it carries ("" for none): what a proposal kept as a file was
 * made against, and by whom (views.ts drafts). Undefined for a path no
 * commit changed.
 */
export const lastCommitOf = async (
  projectId: string,
  rawPath: string,
  trailer: string
) => {
  const at = await inFolder(projectId, rawPath);
  if (at instanceof ElysiaStatus) {
    return at;
  }
  const { rel, root } = at;
  const out = await git(root, [
    "log",
    "-1",
    `--format=%H%x1f%(trailers:key=${trailer},valueonly)`,
    "--",
    rel,
  ]);
  if (out instanceof ElysiaStatus) {
    return out;
  }
  const [sha = "", value = ""] = out.trim().split("\x1f");
  return sha ? { sha, trailer: value.trim() } : undefined;
};

/**
 * Every commit of a project's folder whose message holds `line` (a trailer,
 * like `CawCo-Change: merge`), newest first, with the paths each wrote.
 * Read for a project that has a folder: a read makes one where none is.
 */
export const folderCommitsCarrying = async (
  projectId: string,
  line: string
) => {
  const records = await logRecords(projectId, [
    "--fixed-strings",
    `--grep=${line}`,
    "--name-only",
    "-z",
    "--format=%x1e%H",
  ]);
  return records instanceof ElysiaStatus
    ? records
    : records.map((record) => {
        // A line break comes before a commit's first path.
        const [sha = "", first = "", ...rest] = record.split("\0");
        return {
          sha,
          paths: [first.replace(FIRST_BREAK, ""), ...rest].filter(Boolean),
        };
      });
};

const FIRST_BREAK = /^\n/u;

/** `git log` over a project's folder with `args`, its output split into records at `\x1e`, each trimmed, none empty. */
const logRecords = async (projectId: string, args: string[]) => {
  const root = await forReading(projectId);
  if (root instanceof ElysiaStatus) {
    return root;
  }
  const out = await git(root, ["log", ...args]);
  if (out instanceof ElysiaStatus) {
    return out;
  }
  return out
    .split("\x1e")
    .map((record) => record.trim())
    .filter(Boolean);
};

/**
 * The name of every entry in one folder as the disk holds it now, committed
 * or not, uncapped and unsorted; none when the folder is not there. A read of
 * the directory alone: no git, no stat per file.
 */
export const folderFileNames = (projectId: string, rawDir: string) =>
  whileOpen(async () => {
    const at = await inFolder(projectId, rawDir);
    if (at instanceof ElysiaStatus) {
      return at;
    }
    const { rel, root } = at;
    const real = await readable(root, rel);
    if (real instanceof ElysiaStatus) {
      return real;
    }
    return await readdir(real).catch((error: unknown): string[] => {
      if (isMissing(error)) {
        return [];
      }
      throw error;
    });
  });

/** One commit as the folder's log pass reads it: shared by every path it touched. */
interface FolderLogCommit {
  /** When it was made, ms epoch, by commit time. */
  at: number;
  /** Its author's name. */
  author: string;
  sha: string;
  /** Its subject line. */
  subject: string;
  /** Its message's trailers (`Key: value` in the last paragraph), by key; the last of a key stands. */
  trailers: Readonly<Partial<Record<string, string>>>;
}

/** What one commit did to one file. */
export interface FolderFileChange {
  /** The id git keeps the file's content under as the commit left it ({@link isBlob}); zeros for a delete. */
  blob: string;
  change: "added" | "modified" | "renamed" | "deleted";
  commit: FolderLogCommit;
  /** For a rename, the path it came from. */
  from?: string;
  /** The file's path once the commit was made (a rename's new path). */
  path: string;
}

/** When the folder's history first added a file and last changed it, ms epoch, by commit time, and every commit that did. */
export interface FolderFileTimes {
  /** Every commit that touched it, oldest first, followed across renames; a delete is the last until it is added again. */
  changes: readonly FolderFileChange[];
  /** The oldest commit that added it, followed across renames. */
  created: number;
  /** The newest commit that added, changed or renamed it. */
  updated: number;
}

/** A folder's file times as of one commit. */
export interface FolderTimes {
  /** Every path any commit added, changed, deleted or renamed from or to: what keeps a name handed out once from being handed out again. */
  ever: ReadonlySet<string>;
  /** The commit they were read at; empty while the folder has none. */
  head: string;
  times: ReadonlyMap<string, FolderFileTimes>;
}

const REF_LINE = /^ref: (\S+)\s*$/u;
const RECORD = "\x1e";

/**
 * The commit HEAD names, read from git's own files (HEAD, then its loose
 * ref, then packed-refs) so a board read spawns no git; empty while the
 * branch has no commit.
 */
const headCommit = async (root: string): Promise<string> => {
  const gitDir = join(root, ".git");
  const said = (await readFile(join(gitDir, "HEAD"), "utf8")).trim();
  const ref = REF_LINE.exec(said)?.[1];
  if (!ref) {
    return said;
  }
  const loose = await readFile(join(gitDir, ref), "utf8").catch(
    (error: unknown): string | undefined => {
      if (isMissing(error)) {
        return;
      }
      throw error;
    }
  );
  if (loose !== undefined) {
    return loose.trim();
  }
  const packed = await readFile(join(gitDir, "packed-refs"), "utf8").catch(
    (error: unknown) => {
      if (isMissing(error)) {
        return "";
      }
      throw error;
    }
  );
  for (const line of packed.split("\n")) {
    const [sha = "", name] = line.trim().split(" ");
    if (name === ref) {
      return sha;
    }
  }
  return "";
};

const FIELD = "\x1f";
const TRAILER = "\x1d";
/**
 * One commit's header line in the log pass: sha, commit time, author,
 * subject, and its trailers unfolded onto one line. What it changed follows
 * it, NUL after each part (`--raw -z`), since a path may hold a line break.
 */
const LOG_FORMAT = `${RECORD}%H${FIELD}%ct${FIELD}%an${FIELD}%s${FIELD}%(trailers:only,unfold,separator=%x1d)`;

/** `Key: value` trailers as {@link LOG_FORMAT} prints them, by key. */
const trailersOf = (line: string): Partial<Record<string, string>> => {
  const trailers: Partial<Record<string, string>> = {};
  for (const trailer of line.split(TRAILER)) {
    const colon = trailer.indexOf(":");
    if (colon > 0) {
      trailers[trailer.slice(0, colon).trim()] = trailer
        .slice(colon + 1)
        .trim();
    }
  }
  return trailers;
};

/** A commit's header line as {@link LOG_FORMAT} prints it; undefined for one that does not read. */
const commitOf = (header: string): FolderLogCommit | undefined => {
  const [sha = "", stamp = "", author = "", subject = "", trailers = ""] =
    header.split(FIELD);
  const at = Number(stamp.trim()) * 1000;
  if (!(sha && stamp.trim() && Number.isFinite(at))) {
    return;
  }
  return { sha, at, author, subject, trailers: trailersOf(trailers) };
};

/** Commits of the log pass read in one turn of the loop: a project's `tasks/` holds thousands. */
// @limit measured: over 13,747 commits the loop waits 4 ms at 50 and at 200, 7 at 1000, 44 when all are read in one turn; the pass takes 1 s at each (build-box, 2026-12-23)
const COMMITS_A_TURN = 200;

/**
 * Applies `git log --reverse --format=<LOG_FORMAT> -M --raw -z` output to
 * `times`, oldest commit first: an add or change sets the file's last
 * time (its first stays once it has one, so a file deleted and added again
 * keeps its first add), a rename carries the old path's times and changes to
 * the new path, a delete leaves the times standing; every one is added to
 * the file's changes. Every path named goes in `ever`. An entry `known`
 * shares with an earlier read is copied before it changes, never changed in
 * place. The loop has its turn back each {@link COMMITS_A_TURN} commits.
 */
const applyLog = async (
  times: Map<string, FolderFileTimes>,
  ever: Set<string>,
  out: string
): Promise<void> => {
  /** The paths whose entry this pass made, each with its changes, which may grow in place. */
  const own = new Map<string, FolderFileChange[]>();
  let read = 0;
  let at = out.indexOf(RECORD);
  while (at !== -1) {
    const next = out.indexOf(RECORD, at + 1);
    const [header = "", ...said] = out
      .slice(at + 1, next === -1 ? undefined : next)
      .split("\0");
    const made = commitOf(header);
    if (made) {
      for (const change of movesByName(rawChangesOf(said))) {
        applyChange(times, ever, own, change, made);
      }
    }
    at = next;
    read += 1;
    if (read % COMMITS_A_TURN === 0) {
      await nextTurn();
    }
  }
};

/** One file's change as `--raw` says it: git's letter for it, its path (a rename's old one, and `to`), and the blob it left. */
interface RawChange {
  blob: string;
  from: string;
  kind: string;
  to?: string;
}

/** What git says of a change before its paths: `:100644 100644 <old blob> <new blob> M`, a line break before a commit's first. */
const RAW_CHANGE = /^\n?:\d+ \d+ [0-9a-f]+ ([0-9a-f]+) ([A-Z]\d*)$/u;

/** A commit's changes, read from the parts of its `--raw -z`: each change's words, then its path, a rename's old and new. */
const rawChangesOf = (said: readonly string[]): RawChange[] => {
  const changes: RawChange[] = [];
  for (let at = 0; at < said.length; at += 1) {
    const [, blob = "", kind = ""] = RAW_CHANGE.exec(said[at] ?? "") ?? [];
    if (!kind) {
      continue;
    }
    const isMoved = kind.startsWith("R") || kind.startsWith("C");
    const from = said[at + 1] ?? "";
    const to = isMoved ? said[at + 2] : undefined;
    changes.push({ blob, kind, from, ...(to ? { to } : {}) });
    at += isMoved ? 2 : 1;
  }
  return changes;
};

/**
 * One commit's changes, with a delete and an add of the same
 * file name in two folders read as a move (`R000`): git pairs a rename only
 * by content, and a file moved and rewritten in one commit (a task put back
 * as it comes out of the archive) can fall under its threshold. A name
 * deleted or added more than once in the commit is left as git said.
 */
const movesByName = (changes: RawChange[]): RawChange[] => {
  const byName = (kind: string) =>
    Map.groupBy(
      changes.filter((change) => change.kind.startsWith(kind)),
      (change) => basename(change.from)
    );
  const deleted = byName("D");
  const added = byName("A");
  /** Each delete an add of its name answers, by the path it left. */
  const moved = new Map<string, RawChange>();
  for (const [name, gone] of deleted) {
    const came = added.get(name);
    if (gone.length === 1 && came?.length === 1) {
      moved.set(gone[0].from, came[0]);
    }
  }
  if (moved.size === 0) {
    return changes;
  }
  const arrived = new Set(moved.values());
  return changes.flatMap((change) => {
    if (arrived.has(change)) {
      return [];
    }
    const came = change.kind.startsWith("D")
      ? moved.get(change.from)
      : undefined;
    return came
      ? [{ blob: came.blob, kind: "R000", from: change.from, to: came.from }]
      : [change];
  });
};

/** One change of the commit `made`, as {@link applyLog} reads it. */
const applyChange = (
  times: Map<string, FolderFileTimes>,
  ever: Set<string>,
  own: Map<string, FolderFileChange[]>,
  { blob, kind, from, to }: RawChange,
  made: FolderLogCommit
): void => {
  ever.add(from);
  if (to) {
    ever.add(to);
  }
  const path = to ?? from;
  const renamed = kind.startsWith("R");
  const deleted = kind.startsWith("D");
  const was = times.get(from);
  if (deleted && !was) {
    return;
  }
  let change: FolderFileChange;
  if (renamed) {
    change = { blob, change: "renamed", commit: made, from, path };
  } else if (deleted) {
    change = { blob, change: "deleted", commit: made, path };
  } else {
    change = {
      blob,
      change: kind.startsWith("A") ? "added" : "modified",
      commit: made,
      path,
    };
  }
  // An entry this pass made grows in place; one an earlier read holds is copied.
  const changes = own.get(from) ?? [...(was?.changes ?? [])];
  changes.push(change);
  if (renamed) {
    times.delete(from);
    own.delete(from);
  }
  own.set(path, changes);
  times.set(path, {
    created: was?.created ?? made.at,
    updated: deleted ? (was?.updated ?? made.at) : made.at,
    changes,
  });
};

/** The times at commit `tip`, read on from `known` when its commit is one of tip's ancestors, else from the start. */
const timesAt = async (
  root: string,
  rel: string,
  tip: string,
  known: FolderTimes | undefined
) => {
  // Paths seen once stay seen, even across a rewritten history.
  const ever = new Set(known?.ever);
  if (!tip) {
    const none: FolderTimes = { head: tip, times: new Map(), ever };
    return none;
  }
  const ancestor = known?.head
    ? await run(root, ["merge-base", "--is-ancestor", known.head, tip])
    : undefined;
  if (ancestor instanceof ElysiaStatus) {
    return ancestor;
  }
  const from = ancestor?.code === 0 ? known : undefined;
  const times = new Map(from?.times);
  const out = await git(root, [
    "log",
    "--reverse",
    `--format=${LOG_FORMAT}`,
    "-M",
    "--raw",
    "-z",
    "--no-abbrev",
    from ? `${from.head}..${tip}` : tip,
    "--",
    ...(rel ? [rel] : []),
  ]);
  if (out instanceof ElysiaStatus) {
    return out;
  }
  await applyLog(times, ever, out);
  const read: FolderTimes = { head: tip, times, ever };
  return read;
};

/** Each folder's file times, by project and folder, as of the last commit read. */
const timesRead = new Map<string, ReturnType<typeof timesAt>>();

/**
 * When each file under `rawDir` was first added and last changed by a
 * commit, and every commit that touched it (author, subject, trailers).
 * Kept per project and folder at the commit it was read at: a read
 * while HEAD stands spawns no git, and a new commit reads only the commits
 * since.
 */
export const folderFileTimes = (projectId: string, rawDir: string) =>
  whileOpen(async () => {
    const at = await inFolder(projectId, rawDir);
    if (at instanceof ElysiaStatus) {
      return at;
    }
    const { rel, root } = at;
    const tip = await headCommit(root);
    const key = `${projectId}\0${rel}`;
    const kept = await timesRead.get(key)?.catch(() => undefined);
    // A read that was refused is read again, as one that failed is.
    const known = kept instanceof ElysiaStatus ? undefined : kept;
    if (known?.head === tip) {
      return known;
    }
    const next = timesAt(root, rel, tip, known);
    timesRead.set(key, next);
    return await next;
  });

/** The files under `rawDir` whose content is not their last commit's: changed, or never committed. */
export const folderUncommitted = async (projectId: string, rawDir: string) => {
  const at = await inFolder(projectId, rawDir);
  if (at instanceof ElysiaStatus) {
    return at;
  }
  const { rel, root } = at;
  // `--no-optional-locks`: a read never takes the index lock a commit needs.
  const out = await git(root, [
    "--no-optional-locks",
    "status",
    "--porcelain=v1",
    "-z",
    "--untracked-files=all",
    "--",
    rel || ".",
  ]);
  if (out instanceof ElysiaStatus) {
    return out;
  }
  const paths = new Set<string>();
  const records = out.split("\0");
  for (let index = 0; index < records.length; index += 1) {
    const record = records[index] ?? "";
    // @limit external: git status --porcelain=v1 -z writes each record as "XY <path>": two status letters and a space before the path (https://git-scm.com/docs/git-status#_short_format)
    if (record.length > 3) {
      paths.add(record.slice(3));
      // A rename or copy's source path follows as a record of its own.
      if (record[0] === "R" || record[0] === "C") {
        index += 1;
      }
    }
  }
  return paths;
};

/** Whether the project's folder has been made: a project never written to has none. */
export const hasProjectFolder = async (projectId: string) => {
  const root = projectRoot(projectId);
  return root instanceof ElysiaStatus ? root : await exists(join(root, ".git"));
};

/**
 * A folder leaving its place (forgotten, or deleted for good): nothing read
 * of it is kept, and no read that outlives it makes it again.
 */
const letGo = (projectId: string): void => {
  ready.delete(projectId);
  forgotten.add(projectId);
  for (const key of timesRead.keys()) {
    if (key.startsWith(`${projectId}\0`)) {
      timesRead.delete(key);
    }
  }
};

/**
 * Moves a forgotten project's folder, history and all, to
 * `<data>/projects/.trash/<entry>` (never erased; project-trash.ts names the
 * entry). Answers where it went, or undefined when the project never had a
 * folder.
 */
export const trashProjectFolder = async (projectId: string, entry: string) => {
  const root = projectRoot(projectId);
  if (root instanceof ElysiaStatus) {
    return root;
  }
  return await projectTurns.run(
    projectId,
    async (): Promise<string | undefined> => {
      letGo(projectId);
      if (!(await exists(root))) {
        return;
      }
      await makeFolder(PROJECT_TRASH_DIR);
      const target = join(PROJECT_TRASH_DIR, entry);
      await rename(root, target);
      return target;
    }
  );
};

/**
 * A project deleted for good: its folder on the hub, history and all, gone,
 * and never made again by a read that outlives it. False when it had none.
 */
export const deleteProjectFolder = async (projectId: string) => {
  const root = projectRoot(projectId);
  if (root instanceof ElysiaStatus) {
    return root;
  }
  return await projectTurns.run(projectId, async () => {
    letGo(projectId);
    if (!(await exists(root))) {
      return false;
    }
    await rm(root, { recursive: true, force: true });
    return true;
  });
};

/**
 * Moves a forgotten project's folder back from `<data>/projects/.trash/<entry>`
 * to its place, and lets it be made again on first use; `entry` null: the
 * project had no folder, which is now made on first use as any project's.
 * Refused (409) when something stands there already: a move would put the
 * one folder over the other.
 */
export const untrashProjectFolder = async (
  projectId: string,
  entry: string | null
) => {
  const root = projectRoot(projectId);
  if (root instanceof ElysiaStatus) {
    return root;
  }
  return await projectTurns.run(projectId, async () => {
    if (entry === null) {
      forgotten.delete(projectId);
      return;
    }
    if (await exists(root)) {
      return problem(409, {
        code: "folder-trash-place-taken",
        detail: projectTrashWords.folderTaken(projectId, root),
      });
    }
    await makeFolder(PROJECTS_DIR);
    await rename(join(PROJECT_TRASH_DIR, entry), root);
    ready.delete(projectId);
    forgotten.delete(projectId);
  });
};

// --- routes ----------------------------------------------------------------

/**
 * The dashboard's routes for a project's folder, under
 * `/api/projects/:id/folder`: list, read, write, delete and history. Writes
 * from here are the operator's ("you"), and `changed` hears of each one (a
 * task file or stages.md may be among them). A standalone Elysia app so
 * `server.ts` mounts it with one `.use()`.
 */
/** A write of one file in a folder, as its route takes it: the project's, or an area's (areas.ts). */
export const FOLDER_WRITE = t.Object({
  path: t.String(),
  content: t.String({ maxLength: FOLDER_CONTENT_LIMIT }),
  // The file as the writer read it: its `sha256` from the read, or null for
  // a file it read as not there. A file changed since is not written over.
  read: t.Union([t.String({ pattern: "^[0-9a-f]{64}$" }), t.Null()]),
  // `base64`: `content` is the file's bytes (a font, an image).
  encoding: t.Optional(t.UnionEnum(FOLDER_ENCODINGS)),
  message: t.Optional(t.String()),
});

/**
 * A write as {@link FOLDER_WRITE} takes it, the operator's, into `folder` (a
 * project's, or an area's: {@link areaFolder}), in the folder's commit
 * queue and only over the file as its writer read it: one that changed
 * since (a memory_rule commit, an agent's) is refused
 * {@link FILE_CHANGED}, never written over. `changed` hears of it once it
 * lands.
 */
export const writeAsked = async (
  folder: string,
  body: UnwrapSchema<typeof FOLDER_WRITE>,
  changed: () => void
) => {
  const content = folderContent(body.content, body.encoding);
  if (content instanceof ElysiaStatus) {
    return content;
  }
  const written = await writeFolderFile(folder, body.path, content, {
    author: YOU,
    message: body.message,
    read: body.read,
  });
  if (!(written instanceof ElysiaStatus)) {
    changed();
  }
  return written;
};

/** A delete of the operator's from `folder` ({@link writeAsked}); `changed` hears of it once it lands. */
export const deleteAsked = async (
  folder: string,
  asked: { message?: string | undefined; path: string },
  changed: () => void
) => {
  const deleted = await deleteFolderFile(folder, asked.path, {
    author: YOU,
    message: asked.message,
  });
  if (!(deleted instanceof ElysiaStatus)) {
    changed();
  }
  return deleted;
};

export const projectFolderRoutes = (
  projectExists: (id: string) => boolean,
  changed: (id: string) => void = () => undefined
) => {
  const unknown = (id: string) =>
    projectExists(id)
      ? undefined
      : problem(404, {
          code: "folder-project-unknown",
          detail: `The hub keeps no project ${id}.`,
        });
  return (
    new Elysia()
      .get(
        "/api/projects/:id/folder",
        {
          query: t.Object({
            path: t.Optional(t.String()),
            recursive: t.Optional(t.Boolean()),
          }),
        },
        async ({ params, query }) =>
          unknown(params.id) ??
          (await listFolder(
            params.id,
            query.path ?? "",
            query.recursive ?? false
          ))
      )
      .get(
        "/api/projects/:id/folder/file",
        { query: t.Object({ path: t.String() }) },
        async ({ params, query }) =>
          unknown(params.id) ?? (await readFolderFile(params.id, query.path))
      )
      // A file's bytes as it stands (viewed-file.ts), served off the disk
      // as the browser reads it, a range at a time for a clip: no size
      // bounds it.
      .get(
        "/api/projects/:id/folder/raw",
        { query: t.Object({ path: t.String() }) },
        async ({ params, query, set }) => {
          const missing = unknown(params.id);
          if (missing) {
            return missing;
          }
          const file = await folderFileRaw(
            params.id,
            query.path,
            Number.POSITIVE_INFINITY
          );
          return file instanceof ElysiaStatus
            ? file
            : await viewedFile(
                hubLifetime(),
                file.path,
                Bun.file(file.real),
                set.headers,
                false
              );
        }
      )
      // A file as commit `sha` left it, byte for byte.
      .get(
        "/api/projects/:id/folder/copy",
        { query: t.Object({ path: t.String(), sha: t.String() }) },
        async ({ params, query, request, set }) =>
          unknown(params.id) ??
          (await folderCopyAnswer(params.id, query.path, query.sha, {
            headers: set.headers,
            range: request.headers.get("range"),
            view: false,
          }))
      )
      // A file as the file viewer reads it, as it stands or as commit `sha`
      // left it.
      .get(
        "/api/projects/:id/folder/view",
        {
          query: t.Object({ path: t.String(), sha: t.Optional(t.String()) }),
        },
        async ({ params, query, request, set }) => {
          const missing = unknown(params.id);
          if (missing) {
            return missing;
          }
          const { path, sha } = query;
          if (sha) {
            return await folderCopyAnswer(params.id, path, sha, {
              headers: set.headers,
              range: request.headers.get("range"),
              view: true,
            });
          }
          // Served off the disk as the viewer reads it, a range at a time
          // for a clip: no size bounds a file served as it is.
          const file = await folderFileRaw(
            params.id,
            path,
            servedAsIs(path, true) ? Number.POSITIVE_INFINITY : FOLDER_RAW_LIMIT
          );
          return file instanceof ElysiaStatus
            ? file
            : await viewedFile(
                hubLifetime(),
                file.path,
                Bun.file(file.real),
                set.headers,
                true
              );
        }
      )
      .put(
        "/api/projects/:id/folder/file",
        { body: FOLDER_WRITE },
        async ({ params, body }) =>
          unknown(params.id) ??
          (await writeAsked(params.id, body, () => changed(params.id)))
      )
      .delete(
        "/api/projects/:id/folder/file",
        {
          query: t.Object({
            path: t.String(),
            message: t.Optional(t.String()),
          }),
        },
        async ({ params, query }) =>
          unknown(params.id) ??
          (await deleteAsked(params.id, query, () => changed(params.id)))
      )
      .get(
        "/api/projects/:id/folder/history",
        {
          query: t.Object({
            path: t.Optional(t.String()),
            limit: t.Optional(
              t.Integer({ minimum: 1, maximum: HISTORY_LIMIT })
            ),
            skip: t.Optional(t.Integer({ minimum: 0 })),
          }),
        },
        async ({ params, query }) =>
          unknown(params.id) ??
          (await folderHistory(
            params.id,
            query.path ?? "",
            query.limit,
            query.skip
          ))
      )
      // One of the file's copies brought back as a new commit; the copy it
      // replaces stays among the file's copies.
      .post(
        "/api/projects/:id/folder/restore",
        {
          body: t.Object({
            path: t.String({ minLength: 1 }),
            sha: t.String({ minLength: 4 }),
          }),
        },
        async ({ params, body }) => {
          const missing = unknown(params.id);
          if (missing) {
            return missing;
          }
          const restored = await restoreFolderFile(
            params.id,
            body.path,
            body.sha
          );
          if (!(restored instanceof ElysiaStatus)) {
            changed(params.id);
          }
          return restored;
        }
      )
      // The words of a document or a deck an edit can change.
      .get(
        "/api/projects/:id/folder/office-text",
        { query: t.Object({ path: t.String({ minLength: 1 }) }) },
        async ({ params, query }) =>
          unknown(params.id) ?? (await readOfficeText(params.id, query.path))
      )
      // A Word, Excel or PowerPoint file edited and committed as the person's.
      .post(
        "/api/projects/:id/folder/office-edit",
        {
          body: t.Object({
            path: t.String({ minLength: 1 }),
            read: t.String({ pattern: "^[0-9a-f]{64}$" }),
            edit: OFFICE_EDIT,
          }),
        },
        async ({ params, body, request, server }) => {
          const missing = unknown(params.id);
          if (missing) {
            return missing;
          }
          // A large workbook's edit runs past the server's idle timer.
          server?.timeout(request, 0);
          const edited = await editOfficeFile(
            params.id,
            body.path,
            body.read,
            body.edit
          );
          if (!(edited instanceof ElysiaStatus)) {
            changed(params.id);
          }
          return edited;
        }
      )
  );
};
