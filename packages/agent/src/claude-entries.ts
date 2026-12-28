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
import { isGone } from "@cawco/core/absent";
import { makeKeyedLock } from "@cawco/core/keyed-lock";
import {
  projectSlug,
  SESSION_ENTRIES,
  type SessionEntry,
} from "@cawco/core/paths/claude";
import { runPromise } from "./daemon-runtime";
import { fromPromise } from "./rejected";

/** Claude Code names every session by a UUID; a name that starts with one is that session's. */
const SESSION_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/iu;

/** What Claude Code names a transcript it set aside as orphaned with: before the session's id once, after it now. */
const ORPHANED = ".orphaned-";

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

/** Every transcript and transcript folder under `projects/`, into `index`. */
const indexProjects = async (
  configDir: string,
  index: SessionIndex
): Promise<void> => {
  const projects = join(configDir, "projects");
  for (const project of await entriesOf(projects)) {
    if (!project.isDirectory()) {
      continue;
    }
    for (const item of await entriesOf(join(projects, project.name))) {
      const id = projectEntryOwner(item);
      if (id) {
        add(index, id, join("projects", project.name, item.name));
      }
    }
  }
};

/** Every per-session entry in one config dir, by session id: one pass over it. */
export const indexConfigDir = async (
  configDir: string
): Promise<SessionIndex> => {
  const index: SessionIndex = new Map();
  for (const entry of SESSION_ENTRIES) {
    if (entry.kind === "project") {
      await indexProjects(configDir, index);
      continue;
    }
    for (const item of await entriesOf(join(configDir, entry.root))) {
      const id = rootEntryOwner(entry, item);
      if (id) {
        add(index, id, join(entry.root, item.name));
      }
    }
  }
  return index;
};

/** What each of `dirs` holds of `sessions`, by session, each dir read in one pass. Run on the stores thread (stores/ops.ts `claude.entries`): a machine's dirs hold thousands of project folders. */
export const entriesOfSessions = async (read: {
  dirs: readonly string[];
  sessions: readonly string[];
}): Promise<Map<string, SessionIndex>> => {
  const asked = new Set(read.sessions);
  const found = new Map<string, SessionIndex>();
  for (const dir of read.dirs) {
    const index = await indexConfigDir(dir);
    found.set(
      dir,
      new Map([...index].filter(([sessionId]) => asked.has(sessionId)))
    );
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
    if (!project.isDirectory()) {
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
 * Every entry `configDir` holds of `sessionId`, as paths relative to it:
 * its transcript and side folder under `projects/<slug>/`, set-aside copies
 * of it, and its per-session entries elsewhere ({@link SESSION_ENTRIES}).
 * What a move of its folder carries to another machine (folder-carry.ts).
 */
export const sessionEntriesIn = async (
  configDir: string,
  sessionId: string
): Promise<string[]> => (await indexConfigDir(configDir)).get(sessionId) ?? [];
