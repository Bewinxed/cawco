/**
 * What a Claude Code config dir holds of each session (core paths/claude.ts
 * `SESSION_ENTRIES`), found by the session's id: what the carry between
 * accounts moves (claude-sessions.ts) and what is kept past Claude Code's own
 * clean-up (claude-kept.ts). And the one turn at a time either takes with a
 * session's files ({@link withSession}).
 */
import type { Dirent } from "node:fs";
import { lstat, readdir } from "node:fs/promises";
import { join } from "node:path";
import { errnoCode, isGone } from "@cawco/core/absent";
import { makeKeyedLock } from "@cawco/core/keyed-lock";
import {
  keptClaudeDir,
  projectSlug,
  SESSION_ENTRIES,
  type SessionEntry,
} from "@cawco/core/paths/claude";
import { conversationGone, KindedError } from "@cawco/core/relaunch";
import { harnessWords } from "@cawco/core/words/harness";
import { holdsNone } from "./conversation-store";
import { runPromise } from "./daemon-runtime";
import { fromPromise } from "./rejected";

/** Claude Code names every session by a UUID; a name that starts with one is that session's. */
const SESSION_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/iu;

/** What Claude Code names a transcript it set aside as orphaned with: before the session's id once, after it now. */
const ORPHANED = ".orphaned-";

/** What follows a session's id in its transcript's name. */
const TRANSCRIPT = ".jsonl";

/** One session's entries in one config dir, as paths relative to it. */
export type SessionIndex = Map<string, string[]>;

/** A dir's entries; none when it is not there. */
export const entriesOf = async (dir: string): Promise<Dirent[]> => {
  try {
    return await readdir(dir, { withFileTypes: true });
  } catch (error) {
    if (
      isGone(error) ||
      (error instanceof Error && "code" in error && error.code === "ENOTDIR")
    ) {
      return [];
    }
    throw error;
  }
};

const add = (index: SessionIndex, id: string, path: string): void => {
  const list = index.get(id);
  if (list) {
    list.push(path);
  } else {
    index.set(id, [path]);
  }
};

/** The session a name in `projects/<slug>/` belongs to, if it is one's. */
export const projectEntryOwner = (entry: Dirent): string | undefined => {
  const { name } = entry;
  if (name.startsWith(ORPHANED)) {
    return SESSION_ID.exec(name.slice(ORPHANED.length))?.[0];
  }
  const id = SESSION_ID.exec(name)?.[0];
  if (!id) {
    return;
  }
  const rest = name.slice(id.length);
  if (entry.isDirectory()) {
    return rest === "" ? id : undefined;
  }
  return rest === ".jsonl" ||
    rest.startsWith(".jsonl.") ||
    rest.startsWith(ORPHANED)
    ? id
    : undefined;
};

/** The session one name under a per-session root belongs to, if it is one's. */
const rootEntryOwner = (
  entry: Exclude<SessionEntry, { kind: "project" }>,
  item: Dirent
): string | undefined => {
  const { name } = item;
  switch (entry.kind) {
    case "dir":
      return item.isDirectory() ? name : undefined;
    case "file":
      return name.endsWith(entry.suffix) && name.length > entry.suffix.length
        ? name.slice(0, -entry.suffix.length)
        : undefined;
    case "prefix": {
      const id = SESSION_ID.exec(name)?.[0];
      return id && name.slice(id.length).startsWith(entry.suffix)
        ? id
        : undefined;
    }
  }
};

/** One config dir as one pass over it read it. */
interface DirRead {
  /** The first look in it that failed, for any reason but nothing being there. */
  failed?: unknown;
  index: SessionIndex;
  /** The conversations whose transcripts it holds, by session id, those in a project folder that is a link too. */
  stored: Set<string>;
  /**
   * Why a conversation it does not hold may be there all the same: a look in
   * it failed, a link in it leads nowhere, or it holds no conversation at
   * all, as the folder a disk stands in does while that disk is away (a
   * project folder alone says nothing: a workspace's start makes one there,
   * boundary/decisions.ts `keepSpill`). Absent: it was read whole, and a
   * conversation it does not hold is not in it.
   */
  unread?: string;
}

const wordsOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** The conversations in the project folder the link at `path` leads to, into `read`; one that leads nowhere is {@link DirRead.unread}. */
const readLinked = async (path: string, read: DirRead): Promise<void> => {
  try {
    for (const name of await readdir(path)) {
      if (name.endsWith(TRANSCRIPT)) {
        read.stored.add(name.slice(0, -TRANSCRIPT.length));
      }
    }
  } catch (error) {
    // A link to a file is no project folder.
    if (errnoCode(error) !== "ENOTDIR") {
      read.unread ??= wordsOf(error);
    }
  }
};

/** Every transcript and transcript folder under `projects/`, into `read`. */
const readProjects = async (
  configDir: string,
  read: DirRead,
  look: (dir: string) => Promise<Dirent[]>
): Promise<void> => {
  const projects = join(configDir, "projects");
  for (const project of await look(projects)) {
    const at = join(projects, project.name);
    if (project.isSymbolicLink()) {
      await readLinked(at, read);
    }
    if (!project.isDirectory()) {
      continue;
    }
    for (const item of await look(at)) {
      const id = projectEntryOwner(item);
      if (id) {
        add(read.index, id, join("projects", project.name, item.name));
        if (item.name === `${id}${TRANSCRIPT}`) {
          read.stored.add(id);
        }
      }
    }
  }
  if (read.stored.size === 0) {
    read.unread ??= holdsNone(projects);
  }
};

/** What `configDir` holds, whatever of it can be read. */
const readConfigDir = async (configDir: string): Promise<DirRead> => {
  const read: DirRead = { index: new Map(), stored: new Set() };
  const look = (dir: string): Promise<Dirent[]> =>
    entriesOf(dir).catch((error: unknown) => {
      read.failed ??= error;
      read.unread ??= wordsOf(error);
      return [];
    });
  for (const entry of SESSION_ENTRIES) {
    if (entry.kind === "project") {
      await readProjects(configDir, read, look);
      continue;
    }
    for (const item of await look(join(configDir, entry.root))) {
      const id = rootEntryOwner(entry, item);
      if (id) {
        add(read.index, id, join(entry.root, item.name));
      }
    }
  }
  return read;
};

/** Every per-session entry in one config dir, by session id; throws when any of it can't be read. */
export const indexConfigDir = async (
  configDir: string
): Promise<SessionIndex> => {
  const { failed, index } = await readConfigDir(configDir);
  if (failed !== undefined) {
    throw failed;
  }
  return index;
};

/** A {@link DirRead} as the stores thread answers it, its failure in words. */
export interface StoredRead extends DirRead {
  failed?: string;
}

/** Each of `dirs` as it was read, of `sessions` alone, each in one pass. Run on the stores thread (stores/ops.ts `claude.entries`): a machine's dirs hold thousands of project folders. */
export const readForSessions = async (ask: {
  dirs: readonly string[];
  sessions: readonly string[];
}): Promise<Map<string, StoredRead>> => {
  const asked = new Set(ask.sessions);
  const found = new Map<string, StoredRead>();
  for (const dir of ask.dirs) {
    const { failed, index, stored, unread } = await readConfigDir(dir);
    found.set(dir, {
      ...(failed === undefined ? {} : { failed: wordsOf(failed) }),
      index: new Map([...index].filter(([sessionId]) => asked.has(sessionId))),
      stored: stored.intersection(asked),
      ...(unread === undefined ? {} : { unread }),
    });
  }
  return found;
};

/** Each session's files, by session id: a carry of them and a keeping of them go one after another. */
export const carrying = makeKeyedLock<string>();

/** `work` on session `sessionId`'s files, once no carry and no keeping of them runs ({@link carrying}). */
export const withSession = <T>(
  sessionId: string,
  work: () => Promise<T>
): Promise<T> => runPromise(carrying.withLock(sessionId, fromPromise(work)));

/**
 * A session's transcript in one config dir: under its cwd's project folder
 * when that resolves, else whichever project folder holds it; null when the
 * dir has none.
 */
export const transcriptIn = async (
  configDir: string,
  sessionId: string,
  cwd?: string
): Promise<string | null> => {
  const projects = join(configDir, "projects");
  const name = `${sessionId}.jsonl`;
  if (cwd) {
    const exact = join(projects, projectSlug(cwd), name);
    if (await lstat(exact).catch(() => undefined)) {
      return exact;
    }
  }
  for (const project of await entriesOf(projects)) {
    if (!(project.isDirectory() || project.isSymbolicLink())) {
      continue;
    }
    const candidate = join(projects, project.name, name);
    if (await lstat(candidate).catch(() => undefined)) {
      return candidate;
    }
  }
  return null;
};

/**
 * What a session is told whose conversation is not where Claude Code reads
 * it, in `configDir`: that it is gone, once that dir and what is kept were
 * read whole and neither has it; else that they could not be read, which is
 * no word on the conversation, and keeps all it was sent for its next start.
 */
export const conversationMissing = async (
  configDir: string
): Promise<KindedError> => {
  const { unread } = await readConfigDir(configDir);
  const { failed } = await readConfigDir(keptClaudeDir());
  const why = unread ?? (failed === undefined ? undefined : wordsOf(failed));
  return why === undefined
    ? conversationGone()
    : new KindedError("not-written", harnessWords.claudeStoreUnread(why));
};

/**
 * Every entry `configDir` holds of `sessionId`, as paths relative to it:
 * its transcript and side folder under `projects/<slug>/`, set-aside copies
 * of it, and its per-session entries elsewhere ({@link SESSION_ENTRIES}).
 * What a move of its folder carries to another machine (folder-carry.ts).
 */
export const sessionEntriesIn = async (
  configDir: string,
  sessionId: string
): Promise<string[]> => (await indexConfigDir(configDir)).get(sessionId) ?? [];
