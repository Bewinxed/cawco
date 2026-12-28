/**
 * A project's story files outside its git (core ui-mocks.ts), between its
 * folder on the hub and the trees they are worked on in. In the folder they
 * are ordinary files, `ui-mocks/<repository>/<toolchain root>/…`, the
 * repository by the name its project links it by (projects.ts
 * `normaliseRemote`), which a clone whose own `origin` is a path has from
 * the project's folders of the same repository; a project whose folder has
 * none is asked nothing and written nothing.
 *
 * They travel one way each: handed to a tree as inputs are
 * (handed-inputs.ts `sendHeld`) and put in place by a command in it, in its
 * boundary; read back by a command as outputs are, and written into the
 * folder in one commit (project-folder.ts), whose trailer names the code
 * they went with (core `UI_MOCKS_CODE_TRAILER`). What a tree changed is what
 * differs from the record it was given with them (core ui-mocks-record.ts),
 * and is merged with what the folder holds now from the version the record
 * names, which the folder's history holds by that very name.
 *
 * The newest story files go with the newest code. A workspace whose code has
 * moved along its base branch since it was given them (its record's `base`)
 * is given them again, its own changes merged in and kept as its own: asked
 * for by its `git` as the move ends, before the command after it reads one
 * (agent worktree-guard.ts `gitShim`), and by a landing that moved it.
 *
 * Whoever wants a project's story files kept so makes the folder
 * `ui-mocks/<repository>` in it: the next landing's go there.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { CommandResult } from "@cawco/core/commands/controls";
import { makeFolder } from "@cawco/core/folders";
import { makeKeyedLock } from "@cawco/core/keyed-lock";
import { SAFE_GIT_SHELL } from "@cawco/core/safe-git";
import { knowsNotControl } from "@cawco/core/session/controls";
import { shellQuote } from "@cawco/core/shell-quote";
import { shortId } from "@cawco/core/short-id";
import {
  inFolder,
  inTree,
  UI_MOCKS,
  UI_MOCKS_CODE_TRAILER,
} from "@cawco/core/ui-mocks";
import {
  isStoryPath,
  type MockChange,
  mockChangeLines,
  mockChanges,
  readLook,
  UI_MOCKS_EXCLUDED,
  UI_MOCKS_LOOK,
  UI_MOCKS_RECORD,
  UI_MOCKS_SEARCHED,
  type UiMocksLook,
  type UiMocksRecord,
} from "@cawco/core/ui-mocks-record";
import { uiMocksWords } from "@cawco/core/words/ui-mocks";
import {
  CONTROL_MOCKS_PLACE,
  FOLDER_FILE_LIMIT,
  type InputsPlace,
  type MocksGiven,
  type WorkspaceRef,
} from "@cawco/core/workspace/controls";
import { HTTPError } from "elysia";
import type { DbShape } from "./db";
import type { WorkItemRow } from "./db/project-work";
import type { MachineCall } from "./machine-answers";
import {
  blobOf,
  changeFolderInTurn,
  folderBlob,
  folderRefuses,
  folderTreeAt,
  storedProjectRoot,
} from "./project-folder";
import { normaliseRemote, readCheckout } from "./projects";
import { type AnyProblem, isProblem } from "./refusal";
import { sendHeld } from "./send-held";
import { isMarked, meeting, same } from "./ui-mocks-merge";

/** A tree story files stand in: a workspace's clone, by its id, or a checkout a session works in. */
export interface MocksTree {
  machineId: string;
  path: string;
  /** Where files reach it on its machine; a workspace's commands run in its boundary. */
  place: InputsPlace;
  projectId: string | null;
  /** How its commands run, when not as any other: a landing's in its turn. */
  run?: (cmd: string) => Promise<CommandResult>;
}

/** Files by their path in their repository's folder of them. */
type Files = Map<string, Uint8Array>;

/** A tree as it was read: its project's folder keeps some for its repository, or did as the tree was given them. */
interface Read {
  changes: MockChange[];
  /** Its repository's folder of them, from the project's. */
  dir: string;
  /** Whether that folder is no more: nothing can be given from it, and nothing taken. */
  gone: boolean;
  look: UiMocksLook;
  printed: string;
  projectId: string;
  tree: MocksTree;
}

/** What a tree's own changes came to against `now`, the folder's newest. */
interface Merged {
  /** The files whose text now holds both versions of an overlap, marked. */
  both: string[];
  /** Every file as the tree should hold it now. */
  files: Files;
  /** Each file one side's version of stands though the other changed it too, with why, by its path in the tree. */
  notes: Map<string, string>;
  now: { commit: string; files: Files };
  /** What the folder is to take: null for a file to go. */
  own: Map<string, Uint8Array | null>;
}

/** A file a tree changed: its bytes now, null for none, and git's name for what it was given there. */
interface Own {
  bytes: Uint8Array | null;
  path: string;
  was: string | null;
}

/** Whose changes a commit of the folder's holds: a work item's, or a session's in a checkout. */
type Whose = Pick<WorkItemRow, "id" | "taskId" | "title"> | { title: string };

/** A tree's changes as the folder took them, a line each; or the files that hold two versions of a change, marked in them just now (`fresh`) or left so. */
export type MocksTaken =
  { changed: string[] } | { both: string[]; fresh: boolean };

/** The placing command's exit where the tree's files moved since it was read: nothing of it was done. */
const MOVED = 3;
/** Files read by one command: their names stay far under what one argument may hold (landing-run.ts `MAX_ARG_STRLEN`). */
const READ_AT_ONCE = 100;

/** What puts files sent to `from` in place at `top`, in a workspace's boundary (a checkout's are put there by its machine's agent, core `CONTROL_MOCKS_PLACE`): nothing, unless the tree's mock files are still as they were read. */
const placing = (from: string, top: string): string =>
  [
    `(from=${from}; trap 'rm -rf "$from"' EXIT`,
    `cd ${shellQuote(top)} || exit`,
    `${UI_MOCKS_LOOK} > "$from/now" || exit`,
    `cmp -s "$from/now" "$from/was" || exit ${MOVED}`,
    'exclude=$(git rev-parse --git-path info/exclude) && mkdir -p "$(dirname "$exclude")" || exit',
    `for line in ${UI_MOCKS_EXCLUDED.map(shellQuote).join(" ")}; do grep -qxF -- "$line" "$exclude" 2>/dev/null || printf '\\n%s\\n' "$line" >> "$exclude" || exit; done`,
    `[ -e .rgignore ] || [ -L .rgignore ] || printf %s ${shellQuote(UI_MOCKS_SEARCHED)} > .rgignore || exit`,
    'tar -xmf "$from/tree.tar" || exit',
    // Not on an empty list: some xargs run the command all the same, and rm wants a name.
    '[ ! -s "$from/gone" ] || xargs -0 rm -f -- < "$from/gone" || exit',
    // Kept as git keeps a file, by the name the record has for it: what a diff of a later change reads as its other side (agent folder-changes.ts).
    '[ ! -s "$from/placed" ] || xargs -0 git hash-object -w --no-filters -- < "$from/placed" >/dev/null || exit',
    'for given in "$from"/given/*; do if [ -e "$given" ]; then git hash-object -w --no-filters -- "$given" >/dev/null || exit; fi; done)',
  ].join("\n");

/**
 * The most bytes of files one call hands a checkout: as large as a file of a
 * project's folder may be, so none is ever split. What a person sends a
 * session leaves behind what is on its machine's socket already (core
 * wire.ts `laneOf`), so what goes in one call is all it may wait for.
 */
const CALL_BYTES = FOLDER_FILE_LIMIT;

/** `given` and `files` as a checkout is handed them, in turn: at least one call, each of at most {@link CALL_BYTES} unless one file alone is more. */
const inCalls = (
  given: readonly Uint8Array[],
  files: readonly {
    bytes: Uint8Array;
    path: string;
    was: string | null | undefined;
  }[]
): MocksGiven[] => {
  const empty = (): MocksGiven => ({ files: [], given: [], gone: [] });
  const calls = [empty()];
  let room = CALL_BYTES;
  const callFor = (size: number): MocksGiven => {
    if (size > room && room < CALL_BYTES) {
      calls.push(empty());
      room = CALL_BYTES;
    }
    room -= size;
    return calls.at(-1) ?? empty();
  };
  const encoded = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");
  for (const bytes of given) {
    callFor(bytes.length).given.push(encoded(bytes));
  }
  for (const { bytes, path, was } of files) {
    const content = encoded(bytes);
    callFor(bytes.length).files.push({ content, path, was });
  }
  return calls;
};

/** `record` without the files `tracked` names. */
const besides = (
  record: UiMocksRecord,
  tracked: ReadonlySet<string>
): UiMocksRecord => ({
  ...record,
  files: Object.fromEntries(
    Object.entries(record.files).filter(([path]) => !tracked.has(path))
  ),
});

/** The folder's refusal, thrown where a landing or a cut would go on without the files it is about; a route it reaches answers it as it is. */
class FolderProblem extends HTTPError {
  readonly type = "about:blank";
  readonly problem: AnyProblem;
  constructor(refused: AnyProblem) {
    super(uiMocksWords.unkept(refused.response.detail));
    this.name = "FolderProblem";
    this.problem = refused;
  }
  override value() {
    return this.problem;
  }
}

/** What the folder answered; its refusal thrown. */
const answered = <T>(asked: T): Exclude<T, AnyProblem> => {
  if (isProblem(asked)) {
    throw new FolderProblem(asked);
  }
  return asked as Exclude<T, AnyProblem>;
};

/** A checkout's machine runs an agent that can't put files there yet: said where it was found. */
class OlderAgent extends Error {
  override name = "OlderAgent";
}

/** Nothing says which repository a tree is, so which of the project's story files are its own: in the words for why. `given`, whether it was given some before; `changed`, how many of those it changed since. */
class Unnamed extends Error {
  override name = "Unnamed";
  readonly changed: number;
  readonly given: boolean;
  constructor(look: UiMocksLook) {
    const given = look.record !== null;
    const changed = given ? mockChanges(look).length : 0;
    super(uiMocksWords.unnamed(look.origin, changed));
    this.changed = changed;
    this.given = given;
  }
}

/** Undefined for a tree of no name with nothing for the folder: it changed none it was given. Any other failure thrown. */
const unlessUnnamed = (error: unknown): undefined => {
  if (!(error instanceof Unnamed) || error.changed > 0) {
    throw error;
  }
};

/** Undefined where the checkout's machine can't take the files yet; any other failure thrown. */
const unlessOlder = (error: unknown): undefined => {
  if (!(error instanceof OlderAgent)) {
    throw error;
  }
};

interface UiMocksDeps {
  readonly call: MachineCall;
  /** A command on a machine, inside `workspace`'s boundary when one is named (machine-commands.ts `runOnMachine`). */
  readonly command: (
    machineId: string,
    cwd: string,
    cmd: string,
    timeoutMs?: number,
    workspace?: WorkspaceRef
  ) => Promise<CommandResult>;
  readonly db: Pick<DbShape, "project" | "updateWorkspace">;
  readonly online: (machineId: string) => boolean;
}

export const createUiMocks = ({ call, command, db, online }: UiMocksDeps) => {
  /** One at a time in a tree: a stage's start and its session's are asked for together. */
  const trees = makeKeyedLock();
  const inTurn = <T>(tree: MocksTree, work: () => Promise<T>): Promise<T> =>
    trees.run(`${tree.machineId} ${tree.path}`, work);

  /** Whether project `projectId`'s folder has a place for story files: every other is left alone. */
  const kept = (projectId: string | null | undefined): projectId is string =>
    typeof projectId === "string" &&
    existsSync(join(storedProjectRoot({ id: projectId }), UI_MOCKS));

  /** The machines whose agent can't put files in a checkout yet, as was said of each. */
  const older = new Set<string>();

  /** `given` put in place in the checkout `tree`, whose top is `top`, by its machine's agent. One from before that was its work leaves them as they are, which is said once ({@link OlderAgent}). */
  const inCheckout = async (
    { machineId }: MocksTree,
    top: string,
    given: MocksGiven
  ): Promise<void> => {
    try {
      await call(machineId, CONTROL_MOCKS_PLACE, [top, given]);
      older.delete(machineId);
    } catch (error) {
      if (!knowsNotControl(error, CONTROL_MOCKS_PLACE)) {
        throw error;
      }
      if (!older.has(machineId)) {
        older.add(machineId);
        console.warn(`[ui-mocks] ${uiMocksWords.olderAgent(machineId)}`);
      }
      throw new OlderAgent(machineId, { cause: error });
    }
  };

  /** The checkout `tree`, as `look` found it, given `writes`, the record the last of them, and what `other` files were given as, and rid of those `gone`: in as many calls as {@link inCalls} says. */
  const handed = async (
    tree: MocksTree,
    look: UiMocksLook,
    {
      gone,
      other,
      writes,
    }: {
      gone: readonly string[];
      other: readonly Uint8Array[];
      writes: readonly (readonly [path: string, bytes: Uint8Array])[];
    }
  ): Promise<void> => {
    const was = (path: string) =>
      path === UI_MOCKS_RECORD ? undefined : (look.files.get(path) ?? null);
    const calls = inCalls(
      other,
      writes.map(([path, bytes]) => ({ bytes, path, was: was(path) }))
    );
    calls
      .at(-1)
      ?.gone.push(...gone.map((path) => ({ path, was: was(path) ?? "" })));
    for (const one of calls) {
      await inCheckout(tree, look.top, one);
    }
  };

  /** `cmd` run in `tree`. */
  const runIn = (tree: MocksTree, cmd: string): Promise<CommandResult> =>
    tree.run
      ? tree.run(cmd)
      : command(
          tree.machineId,
          tree.path,
          `${SAFE_GIT_SHELL}${cmd}`,
          undefined,
          "id" in tree.place ? tree.place : undefined
        );

  /** What `cmd` printed in `tree`; thrown in its words when it failed. */
  const printed = async (tree: MocksTree, cmd: string): Promise<string> => {
    const ran = await runIn(tree, cmd);
    if (ran.exitCode === MOVED) {
      throw new Error(uiMocksWords.moved(tree.path));
    }
    if (ran.exitCode !== 0) {
      throw new Error(
        `the story files in ${tree.path} could not be reached: ${(ran.stderr || ran.stdout).trim() || `exit ${ran.exitCode}`}`
      );
    }
    return ran.stdout;
  };

  /**
   * The name of the repository `tree` is: its `origin`'s, else, for one that
   * names no host (a path, `file://`), the one name the project's folders of
   * the same repository have, known by its root commit as every clone of it
   * is (core hub-repo.ts). Undefined where none of those that can be read
   * has a name, or two differ (a fork beside its upstream).
   */
  const repositoryOf = async (
    tree: MocksTree,
    projectId: string,
    origin: string
  ): Promise<string | undefined> => {
    const own = normaliseRemote(origin);
    if (own) {
      return own;
    }
    const { root } = await readCheckout(
      (_machineId, _cwd, cmd) => runIn(tree, cmd),
      tree.machineId,
      tree.path
    );
    const folders = root
      ? (db.project(projectId)?.places ?? []).filter(
          (one) => one.root === root && online(one.machineId)
        )
      : [];
    const read = await Promise.all(
      folders.map((one) => readCheckout(command, one.machineId, one.path))
    );
    const [name, ...others] = new Set(
      read.flatMap(({ remote }) => remote ?? [])
    );
    return others.length > 0 ? undefined : name;
  };

  /** `tree` as it stands; thrown where nothing names its repository ({@link Unnamed}); undefined where the project's folder has none for its repository, and the tree was given none. */
  const read = async (tree: MocksTree): Promise<Read | undefined> => {
    const { projectId } = tree;
    if (projectId === null) {
      return;
    }
    const said = await printed(tree, UI_MOCKS_LOOK);
    const look = readLook(said);
    if (!look) {
      return;
    }
    const repository = await repositoryOf(tree, projectId, look.origin);
    if (!repository) {
      throw new Unnamed(look);
    }
    const dir = `${UI_MOCKS}/${repository}`;
    const gone = !existsSync(join(storedProjectRoot({ id: projectId }), dir));
    if (gone && !look.record) {
      return;
    }
    return {
      changes: mockChanges(look),
      dir,
      gone,
      look,
      printed: said,
      projectId,
      tree,
    };
  };

  /** `tree` as it stands with changes for the folder; undefined for none, and thrown where that folder is no more. */
  const changedOf = async (tree: MocksTree): Promise<Read | undefined> => {
    const from = await read(tree).catch(unlessUnnamed);
    if (!from || from.changes.length === 0) {
      return;
    }
    if (from.gone) {
      throw new Error(uiMocksWords.nowhere(from.dir, from.changes.length));
    }
    return from;
  };

  /** Folder `dir`'s files at commit `commit`, or at its newest. */
  const filesAt = async (
    { dir, projectId }: Pick<Read, "dir" | "projectId">,
    commit?: string
  ) => answered(await folderTreeAt(projectId, dir, commit));

  /** The bytes of the files at `paths` in `tree`, in turn. */
  const bytesIn = async (
    tree: MocksTree,
    paths: readonly string[]
  ): Promise<Uint8Array[]> => {
    const bytes: Uint8Array[] = [];
    for (let at = 0; at < paths.length; at += READ_AT_ONCE) {
      const said = await printed(
        tree,
        `cd "$(git rev-parse --show-toplevel)" && for file in ${paths
          .slice(at, at + READ_AT_ONCE)
          .map(shellQuote)
          .join(" ")}; do base64 < "$file" || exit; printf '\\0'; done`
      );
      bytes.push(
        ...said
          .split("\0")
          .slice(0, -1)
          .map((one) => Buffer.from(one, "base64"))
      );
    }
    return bytes;
  };

  /** Those of `paths` that `tree`'s own git tracks: the look passes them over. */
  const trackedIn = async (
    tree: MocksTree,
    paths: readonly string[]
  ): Promise<Set<string>> => {
    const tracked = new Set<string>();
    for (let at = 0; at < paths.length; at += READ_AT_ONCE) {
      const some = paths.slice(at, at + READ_AT_ONCE).map(shellQuote);
      const said = await printed(
        tree,
        `cd "$(git rev-parse --show-toplevel)" && git --literal-pathspecs ls-files -z -- ${some.join(" ")}`
      );
      for (const path of said.split("\0").filter(Boolean)) {
        tracked.add(path);
      }
    }
    return tracked;
  };

  /** Each file the tree changed, by its path in the folder. */
  const ownOf = async ({ changes, tree }: Read): Promise<Map<string, Own>> => {
    const there = changes.filter(({ now }) => now !== null);
    const bytes = await bytesIn(
      tree,
      there.map(({ path }) => path)
    );
    const own = new Map<string, Own>();
    for (const change of changes) {
      const { path, was } = change;
      const rel = inFolder(path);
      const twin = own.get(rel);
      if (twin) {
        throw new Error(uiMocksWords.twice(twin.path, path));
      }
      own.set(rel, { bytes: bytes[there.indexOf(change)] ?? null, path, was });
    }
    return own;
  };

  /** What the tree changed merged with what the folder holds now ({@link meeting}). */
  const merged = async (
    from: Read,
    own: ReadonlyMap<string, Own>
  ): Promise<Merged> => {
    const now = await filesAt(from);
    const merge: Merged = {
      both: [],
      files: new Map(now.files),
      notes: new Map(),
      now,
      own: new Map(),
    };
    for (const [rel, one] of own) {
      const is = now.files.get(rel) ?? null;
      const { was } = one;
      const { marked, note, to } = await meeting(one.bytes, is, {
        base: async () =>
          was === null
            ? undefined
            : answered(await folderBlob(from.projectId, was)),
        still: was === (is && blobOf(is)),
      });
      if (note) {
        merge.notes.set(one.path, note);
      }
      if (marked) {
        merge.both.push(one.path);
      }
      if (same(to, is)) {
        continue;
      }
      merge.own.set(rel, to);
      if (to) {
        merge.files.set(rel, to);
      } else {
        merge.files.delete(rel);
      }
    }
    return merge;
  };

  /** The record of a tree given `files` as the folder has them at `commit`, with what its next report has to say of some. */
  const recordFor = (
    { look }: Read,
    { commit, files }: { commit: string; files: Files },
    notes: ReadonlyMap<string, string> = new Map()
  ): UiMocksRecord => ({
    ...(look.base ? { base: look.base } : {}),
    commit,
    files: Object.fromEntries(
      [...files]
        .map(([rel, bytes]) => [inTree(rel, look.roots), blobOf(bytes)])
        .sort(([one = ""], [other = ""]) => (one < other ? -1 : 1))
    ),
    ...(notes.size > 0 ? { notes: Object.fromEntries(notes) } : {}),
  });

  /** Each file's note: what this look came to, else what an overlap gone through since left to say. */
  const notesOf = (
    { look }: Read,
    { notes }: Pick<Merged, "notes">
  ): Map<string, string> =>
    new Map([...Object.entries(look.record?.notes ?? {}), ...notes]);

  /**
   * The tree made to hold `files`, with `next` as its record; `given`, the
   * files it names, where the folder has them. Nothing is sent when it
   * stands so already.
   */
  const place = async (
    { look, printed: was, tree }: Read,
    files: Files,
    asked: UiMocksRecord | null,
    given: Files
  ): Promise<void> => {
    const wanted = new Map(
      [...files].map(([rel, bytes]) => [inTree(rel, look.roots), bytes])
    );
    // The code's own: not written over, nor on record as given.
    const tracked = await trackedIn(
      tree,
      [...wanted.keys()].filter((path) => !look.files.has(path))
    );
    for (const path of tracked) {
      wanted.delete(path);
    }
    const next = asked && besides(asked, tracked);
    const writes = [...wanted].filter(
      ([path, bytes]) => look.files.get(path) !== blobOf(bytes)
    );
    const gone = [...look.files.keys()].filter((path) => !wanted.has(path));
    if (
      writes.length === 0 &&
      gone.length === 0 &&
      Bun.deepEquals(next, look.record)
    ) {
      return;
    }
    const odd = [...wanted.keys(), ...gone].find((path) => !isStoryPath(path));
    if (odd !== undefined) {
      throw new Error(
        uiMocksWords.unplaced(tree.path, uiMocksWords.notStory(odd))
      );
    }
    // What was given of a file the tree has otherwise: no placed file is it.
    const other = [...given].flatMap(([rel, bytes]) =>
      same(files.get(rel), bytes) ? [] : [bytes]
    );
    const record = next && `${JSON.stringify(next, null, 2)}\n`;
    if (!("id" in tree.place)) {
      await handed(tree, look, {
        gone,
        other,
        writes: record
          ? [...writes, [UI_MOCKS_RECORD, Buffer.from(record)]]
          : writes,
      });
      return;
    }
    const id = `story-files-${shortId(crypto.randomUUID())}`;
    const tar = await new Bun.Archive({
      ...Object.fromEntries(writes),
      ...(record ? { [UI_MOCKS_RECORD]: record } : {}),
    }).bytes();
    const list = (paths: readonly string[]): Buffer =>
      Buffer.from(paths.map((path) => `${path}\0`).join(""));
    const held: [name: string, bytes: Buffer][] = [
      ["tree.tar", Buffer.from(tar)],
      ["was", Buffer.from(was)],
      ["gone", list(gone)],
      ["placed", list(writes.map(([path]) => path))],
      ...other.map((bytes, at): [string, Buffer] => [
        `given/${at}`,
        Buffer.from(bytes),
      ]),
    ];
    const sent = await sendHeld(
      call,
      tree.machineId,
      tree.place,
      held.map(([name, bytes]) => ({
        bytes,
        name: `${id}/${name}`,
        size: bytes.length,
      }))
    );
    // As its shell names it: `$TMPDIR/inputs/`.
    await printed(tree, placing(`"${sent}${id}"`, look.top));
    if (next) {
      db.updateWorkspace(tree.place.id, { mocksCommit: next.commit });
    }
  };

  /** The tree `from` given the folder's newest with its own changes merged in, both versions of each overlap in `to` marked for its session to go through. Undefined where its machine can't put them there yet: its files hold what they held. */
  const marked = async (
    from: Read,
    { both, files, notes, now }: Merged
  ): Promise<MocksTaken | undefined> => {
    try {
      const record = recordFor(from, now, notesOf(from, { notes }));
      await place(from, files, record, now.files);
    } catch (error) {
      return unlessOlder(error);
    }
    return { both, fresh: true };
  };

  /** `own`, what `from` changed, merged with what the folder holds now; with `write`, in one commit there that names `by`, unless an overlap waits for its session. */
  const intoFolder = async (
    from: Read,
    own: ReadonlyMap<string, Own>,
    { by, write }: { by?: Whose; write: boolean }
  ): Promise<{ commits?: { sha: string }; value: Merged }> => {
    try {
      return answered(
        await changeFolderInTurn(from.projectId, async () => {
          const value = await merged(from, own);
          const writes = [...value.own].flatMap(([rel, content]) =>
            content ? { content, path: `${from.dir}/${rel}` } : []
          );
          const [refused] = answered(
            await folderRefuses(
              from.projectId,
              writes.map(({ content, path }) => ({
                path,
                size: content.length,
              }))
            )
          );
          if (refused) {
            throw new Error(
              uiMocksWords.unkept(`${refused.path}: ${refused.why}`)
            );
          }
          return !(by && write) || value.both.length > 0 || value.own.size === 0
            ? { value }
            : {
                change: {
                  author: { name: by.title },
                  deletes: [...value.own].flatMap(([rel, content]) =>
                    content ? [] : `${from.dir}/${rel}`
                  ),
                  message: `ui-mocks: story files of ${whose(by)}${from.look.base ? `\n\n${UI_MOCKS_CODE_TRAILER}: ${from.look.base}` : ""}`,
                  writes,
                },
                value,
              };
        })
      );
    } finally {
      // That it is there is what says the hub keeps them, and the folder's own
      // changes take out one left empty: the last file deleted, or a first
      // commit that failed and was undone.
      await makeFolder(
        join(storedProjectRoot({ id: from.projectId }), from.dir)
      );
    }
  };

  /** The tree `from`, whose changes the folder has, given its `files` as they are at `commit`. One that can't be reached now is read again as it next lands or closes. */
  const brought = async (
    from: Read,
    files: Files,
    commit: string
  ): Promise<void> => {
    try {
      await place(from, files, recordFor(from, { commit, files }), files);
    } catch (error) {
      if (!(error instanceof OlderAgent)) {
        console.warn(
          `[ui-mocks] ${from.tree.path}: its story files are in the project's folder, and it was not told so: ${error instanceof Error ? error.message : String(error)}`
        );
      }
    }
  };

  /**
   * `tree`'s changes on their way to the folder, merged with what others
   * wrote there since ({@link merged}). Where two changes overlap the tree
   * holds both and nothing is written. `by`, whose they are, writes them in
   * one commit that names it, and the tree then holds the folder's newest;
   * without it they are only looked at, as that would go. `held`: only where
   * the folder has every one of them already (a take a stopped hub cut
   * short), else nothing is done. Undefined for nothing in the way, or
   * nothing taken.
   */
  const bring = (
    tree: MocksTree,
    by?: Whose,
    held = false
  ): Promise<MocksTaken | undefined> =>
    inTurn(tree, async () => {
      const from = await changedOf(tree);
      if (!from) {
        return;
      }
      const own = await ownOf(from);
      const left = markedIn(own);
      if (left.length > 0) {
        return { both: left, fresh: false };
      }
      const { commits, value: to } = await intoFolder(from, own, {
        by,
        write: by !== undefined && !held,
      });
      if (held && to.own.size + to.notes.size > 0) {
        return;
      }
      if (to.both.length > 0) {
        return await marked(from, to);
      }
      if (!by) {
        return;
      }
      await brought(from, to.files, commits?.sha ?? to.now.commit);
      return { changed: reported(from, notesOf(from, to)) };
    });

  /** The workspace `from`, whose code moved, given the folder's newest with its own changes merged in, still its own; what its session is to hear of them. */
  const follow = async (from: Read): Promise<string | undefined> => {
    const own = await ownOf(from);
    const left = markedIn(own);
    if (left.length > 0) {
      throw new Error(uiMocksWords.unresolved(left));
    }
    const to = await merged(from, own);
    await marked(from, to);
    return uiMocksWords.followed(to.both, to.notes);
  };

  /** Why `tree` could not be given it, whether it has some from before, and whether its code `moved` since; the words for its session once it was, undefined for none. */
  const giving = (
    tree: MocksTree,
    commit?: string
  ): Promise<
    { error: unknown; had: boolean; moved: boolean } | string | undefined
  > =>
    inTurn(tree, async () => {
      let had = false;
      let moved = false;
      try {
        const from = await read(tree);
        if (!from || from.gone) {
          return;
        }
        had = from.look.record !== null;
        moved = commit === undefined && hasMoved(from);
        if (from.changes.length === 0) {
          // Its record too where there are none yet: what says the hub keeps them.
          const now = await filesAt(from, commit);
          await place(from, now.files, recordFor(from, now), now.files);
        } else if (moved) {
          return await follow(from);
        }
      } catch (error) {
        return { error, had, moved };
      }
    });

  return {
    kept,
    /** What would keep `tree`'s changes out of the folder, looked for before its code goes ({@link bring}). */
    look: (tree: MocksTree) => bring(tree),
    /** `tree`'s changes taken into the folder ({@link bring}). */
    take: bring,

    /** Each file `tree` changed since it was given them. */
    changed: async (tree: MocksTree): Promise<MockChange[]> =>
      (await read(tree).catch(unlessUnnamed))?.changes ?? [],

    /** `tree` given the folder's newest files when it has none or changed none; thrown where it could not be, but for one of no name, whose session hears it as it starts (`offer`). */
    give: async (tree: MocksTree): Promise<void> => {
      const given = await giving(tree);
      if (typeof given === "object") {
        unlessUnnamed(given.error);
      }
    },

    /** The same for a tree that goes on without, and for a workspace that changed some whose code moved ({@link follow}), unless `commit` names which it is to have. Answers what its session is to hear: of two changes that met, or of a failure, also in the log, where the tree has none from before or its code moved past them. */
    offer: async (
      tree: MocksTree,
      commit?: string
    ): Promise<string | undefined> => {
      const given = await giving(tree, commit);
      if (typeof given !== "object") {
        return given;
      }
      const { error, had, moved } = given;
      if (error instanceof OlderAgent) {
        return had ? undefined : uiMocksWords.without(uiMocksWords.olderHere);
      }
      if (error instanceof Unnamed) {
        return error.given ? undefined : error.message;
      }
      const why = error instanceof Error ? error.message : String(error);
      console.warn(`[ui-mocks] ${tree.path}: not given the newest: ${why}`);
      if (moved) {
        return uiMocksWords.unfollowed(why);
      }
      return had ? undefined : uiMocksWords.without(why);
    },

    /** `tree` given the files `source` holds as they stand there, its own changes among them, and what they were made from; whether that has any. */
    copy: (tree: MocksTree, source: MocksTree): Promise<boolean> =>
      inTurn(tree, async () => {
        const [from, to] = await Promise.all(
          [source, tree].map((one) => read(one).catch(unlessUnnamed))
        );
        if (!(from && to && (from.look.record || from.look.files.size > 0))) {
          return false;
        }
        const { files: there, record } = from.look;
        const { files: given } = await filesAt(from, record?.commit ?? "");
        const files: Files = new Map();
        const others: string[] = [];
        for (const [path, blob] of there) {
          const bytes = given.get(inFolder(path));
          if (bytes && blobOf(bytes) === blob) {
            files.set(inFolder(path), bytes);
          } else {
            others.push(path);
          }
        }
        for (const [at, bytes] of (await bytesIn(source, others)).entries()) {
          files.set(inFolder(others[at] ?? ""), bytes);
        }
        // At the paths they have there: this tree may not be at that one's commit yet.
        const { roots } = from.look;
        await place(
          { ...to, look: { ...to.look, roots } },
          files,
          record,
          record ? given : new Map()
        );
        return true;
      }),
  };
};

/** Whose story files a commit of the folder's says it holds. */
const whose = (by: Whose): string => {
  if (!("id" in by)) {
    return `session “${by.title}”`;
  }
  return by.taskId
    ? `${by.taskId}, attempt ${shortId(by.id)}`
    : `work item ${shortId(by.id)}`;
};

/** Whether `from`, a workspace, stands on another commit of its base branch than when it was given its files. A checkout nobody lands from keeps what it changed as it is (checkout-mocks.ts). */
const hasMoved = ({ look, tree }: Read): boolean =>
  "id" in tree.place &&
  look.record !== null &&
  look.base !== "" &&
  look.base !== look.record.base;

/** `from`'s changes as a report lists them, each with its note; and a deletion of the tree's that another's change stood over, no change of its own any more. */
const reported = (
  { changes, look }: Read,
  notes: ReadonlyMap<string, string>
): string[] => {
  const lines = mockChangeLines(changes);
  const changed = new Set(changes.map(({ path }) => path));
  return [
    ...changes.map(({ path }, at) => {
      const note = notes.get(path);
      return `${lines[at]}${note ? ` (${note})` : ""}`;
    }),
    ...[...notes].flatMap(([path, note]) =>
      changed.has(path) || !look.files.has(path) ? [] : `D ${path} (${note})`
    ),
  ];
};

/** The files among `own` that still hold both versions of a change. */
const markedIn = (own: ReadonlyMap<string, Own>): string[] =>
  [...own.values()].flatMap(({ bytes, path }) =>
    bytes && isMarked(bytes) ? path : []
  );

export type UiMocks = ReturnType<typeof createUiMocks>;
