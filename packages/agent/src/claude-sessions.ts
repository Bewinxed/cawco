/**
 * A Claude session's own data on this machine, by the classes core
 * `paths/claude.ts` owns: where it is, the one carry that moves all of it into the
 * dir its session runs in ({@link sessionConfigDir}), and the reads that
 * take it from there.
 *
 * The carry is the only thing that moves a session's data. A launch carries
 * before the CLI starts, the hub orders a carry before a row says another
 * account ({@link CONTROL_CARRY_SESSIONS}), an account dir that goes carries
 * its sessions out first ({@link retireConfigDir}), and the agent's start
 * carries every session the hub names into its row's dir. A carry leaves
 * nothing behind: each entry is moved, and an entry the destination already
 * has keeps the newer copy under its name and the older beside it, set aside
 * the way Claude Code sets a transcript aside (`.superseded-<ms>`).
 */

import type { Dirent } from "node:fs";
import { cp, lstat, readdir, rmdir } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { isGone } from "@cawco/core/absent";
import { makeFolder } from "@cawco/core/folders";
import { makeKeyedLock } from "@cawco/core/keyed-lock";
import {
  claudeConfigDirs,
  projectSlug,
  SESSION_ENTRIES,
  type SessionEntry,
  sessionConfigDir,
} from "@cawco/core/paths/claude";
import type { Effect } from "effect";
import { runPromise } from "./daemon-runtime";
import { fromPromise } from "./rejected";
import { endMove, relocate, sameEntry, samePlace } from "./relocate";

/** Claude Code names every session by a UUID; a name that starts with one is that session's. */
const SESSION_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/iu;

/** A session or account id as a path segment: a plain token, never `..`. */
const TOKEN = /^(?!\.{1,2}$)[A-Za-z0-9._-]{1,128}$/u;

/** What Claude Code puts before an orphaned transcript's session id. */
const ORPHANED = ".orphaned-";

/** One session's entries in one config dir, as paths relative to it. */
type SessionIndex = Map<string, string[]>;

/** A dir's entries; none when it is not there. */
const entriesOf = async (dir: string): Promise<Dirent[]> => {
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
const projectEntryOwner = (entry: Dirent): string | undefined => {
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
  return rest === ".jsonl" || rest.startsWith(".jsonl.") ? id : undefined;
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
const indexConfigDir = async (configDir: string): Promise<SessionIndex> => {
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

/**
 * Moves `from` to `to`. What `to` holds already, whole, as a move cut short
 * leaves it, only goes from `from`. A folder both have is merged entry by
 * entry; a file both have keeps the newer under its name and the older beside
 * it as `<name>.superseded-<ms>`, so nothing either held is lost. Where a link
 * makes the two one place, it is there already.
 */
const moveEntry = async (from: string, to: string): Promise<void> => {
  if (await samePlace(from, to)) {
    return;
  }
  const there = await lstat(to).catch(() => undefined);
  if (!there) {
    await makeFolder(dirname(to));
    await relocate(from, to);
    return;
  }
  if (await endMove(from, to)) {
    return;
  }
  const here = await lstat(from);
  if (here.isDirectory() && there.isDirectory()) {
    for (const child of await readdir(from)) {
      await moveEntry(join(from, child), join(to, child));
    }
    await rmdir(from);
    return;
  }
  const aside = `${to}.superseded-${Date.now()}`;
  if (here.mtimeMs > there.mtimeMs) {
    await relocate(to, aside);
    await relocate(from, to);
  } else {
    await relocate(from, aside);
  }
};

/** One session to carry: into the dir its row names. */
export interface CarryRequest {
  /** The account whose dir it runs in; null for {@link claudeHome}. */
  accountId: string | null;
  /**
   * The folder it runs in now: its conversation is filed under that folder's
   * name in the dir too ({@link fileUnder}). Absent: left under whichever
   * folder's name it is.
   */
  cwd?: string;
  sessionId: string;
}

/** What one carry did: the dirs it took entries from and how many, or why it stopped. */
export type Carried =
  | { entries: number; from: string[] }
  | { error: string; entries: number; from: string[] };

/**
 * Why a session cannot be carried as asked, before anything is done to it:
 * an id that is no plain token, or an account this machine has no dir for
 * (an account's dir is made by its sign-in here, never by a carry). The
 * caller asks before it ends a session's process for a carry.
 */
export const carryRefusal = async (
  request: CarryRequest
): Promise<string | undefined> => {
  if (!(
    TOKEN.test(request.sessionId) &&
    (!request.accountId || TOKEN.test(request.accountId))
  )) {
    return "not a session and account id to carry";
  }
  const into = resolve(sessionConfigDir(request));
  return (await lstat(into).catch(() => undefined))
    ? undefined
    : `${into} is not on this machine: its account was never signed in here`;
};

/** The dirs the sessions in `requests` may be in, each indexed once: one by two names, the person's own leading into an account's, is one. */
const indexAll = async (
  requests: readonly CarryRequest[]
): Promise<Map<string, SessionIndex>> => {
  const named = new Set(
    [...claudeConfigDirs(), ...requests.map(sessionConfigDir)].map((dir) =>
      resolve(dir)
    )
  );
  const dirs: string[] = [];
  for (const dir of named) {
    const known = await Promise.all(dirs.map((one) => sameEntry(one, dir)));
    if (!known.includes(true)) {
      dirs.push(dir);
    }
  }
  const indexed = await Promise.all(
    dirs.map(async (dir) => [dir, await indexConfigDir(dir)] as const)
  );
  return new Map(indexed);
};

/** Moves the entries `index` holds for `sessionId` in `from` into `into`. */
const carryOne = async (
  from: string,
  into: string,
  sessionId: string,
  entries: readonly string[]
): Promise<void> => {
  for (const entry of entries) {
    await moveEntry(join(from, entry), join(into, entry));
  }
  console.info(
    `[claude] session ${sessionId}: ${entries.length} entr${entries.length === 1 ? "y" : "ies"} moved from ${from} to ${into}`
  );
};

/** Each session's carries, by session id: the next carry of a session waits for the one before it ({@link carrySessions}). */
const carrying = makeKeyedLock<string>();

/**
 * Carries each session into the dir its row names: every per-session entry
 * any other config dir on this machine holds for it is moved there. A
 * session already whole in its dir is left as it is. One that fails says
 * why and the rest go on. The caller makes sure no process of a session runs
 * while its data moves.
 *
 * Carries of one session go one after another, each reading the dirs once
 * the one before it has ended: a launch's carry can start while the hub's
 * carry of the same session still runs (its answer late, its copy going on),
 * and two at once each list the same entries, the second then finding them
 * moved ("ENOENT … lstat '<old dir>/projects/<slug>/<id>.jsonl'") and failing
 * a launch whose conversation was already whole where it runs.
 */
export const carrySessions = (
  requests: readonly CarryRequest[]
): Promise<Map<string, Carried>> =>
  // Every session's turn, taken in one order, so two carries that name the
  // same sessions never each hold one the other waits for.
  runPromise(
    [...new Set(requests.map((request) => request.sessionId))]
      .sort()
      .reduceRight<Effect.Effect<Map<string, Carried>, unknown>>(
        (inner, sessionId) => carrying.withLock(sessionId, inner),
        fromPromise(() => carryNow(requests))
      )
  );

/** {@link carrySessions}' work, once no other carry of these sessions runs. */
const carryNow = async (
  requests: readonly CarryRequest[]
): Promise<Map<string, Carried>> => {
  const results = new Map<string, Carried>();
  const refusals = await Promise.all(requests.map(carryRefusal));
  const valid = requests.filter((request, at) => {
    const error = refusals[at];
    if (error) {
      results.set(request.sessionId, { entries: 0, from: [], error });
    }
    return !error;
  });
  const indexes = await indexAll(valid);
  for (const request of valid) {
    const into = resolve(sessionConfigDir(request));
    const carried: { entries: number; from: string[] } = {
      entries: 0,
      from: [],
    };
    try {
      for (const [dir, index] of indexes) {
        const entries = index.get(request.sessionId);
        if (!entries?.length || (await sameEntry(dir, into))) {
          continue;
        }
        await carryOne(dir, into, request.sessionId, entries);
        index.delete(request.sessionId);
        carried.entries += entries.length;
        carried.from.push(dir);
      }
      if (request.cwd) {
        await fileUnder(into, request.sessionId, request.cwd);
      }
      results.set(request.sessionId, carried);
    } catch (error) {
      results.set(request.sessionId, {
        ...carried,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return results;
};

/**
 * Files session `sessionId`'s conversation in `configDir` under the folder it
 * runs in now, `cwd`: its transcript, its folder (subagent transcripts, tool
 * output) and the copies Claude Code set aside move from the project folder
 * that holds them into `projects/<cwd's name>/`, as the Agent SDK's "resume
 * across hosts" restores a session "inside any directory under
 * ~/.claude/projects/", and the project's auto memory is copied there when
 * that name has none. A session whose project folder changed (Locate folder
 * pointed its project's folder elsewhere, hub project-locate.ts) then goes
 * on filed under its new folder: Claude Code resumes an id from any project
 * folder, but keeps writing under the one it found it in. One already there
 * is left as it is.
 */
const fileUnder = async (
  configDir: string,
  sessionId: string,
  cwd: string
): Promise<void> => {
  const projects = join(configDir, "projects");
  const here = join(projects, projectSlug(cwd));
  const found = await transcriptIn(configDir, sessionId, cwd);
  if (!found || dirname(found) === here) {
    return;
  }
  const there = dirname(found);
  const entries = (await entriesOf(there)).filter(
    (entry) => projectEntryOwner(entry) === sessionId
  );
  for (const entry of entries) {
    await moveEntry(join(there, entry.name), join(here, entry.name));
  }
  const memory = join(there, "memory");
  if (
    (await lstat(memory).catch(() => undefined))?.isDirectory() &&
    !(await lstat(join(here, "memory")).catch(() => undefined))
  ) {
    await cp(memory, join(here, "memory"), {
      recursive: true,
      preserveTimestamps: true,
      verbatimSymlinks: true,
    });
  }
  console.info(
    `[claude] session ${sessionId}: filed under ${here}, from ${there} (${entries.length} entr${entries.length === 1 ? "y" : "ies"})`
  );
};

/**
 * Carries every session a config dir holds into `into`: the dir is about to
 * go (its account removed, or joined into another), and the sessions that
 * ran there outlive it. Answers how many sessions moved.
 */
export const retireConfigDir = async (
  dir: string,
  into: string
): Promise<number> => {
  const from = resolve(dir);
  const target = resolve(into);
  if (await sameEntry(from, target)) {
    return 0;
  }
  const index = await indexConfigDir(from);
  for (const [sessionId, entries] of index) {
    await carryOne(from, target, sessionId, entries);
  }
  return index.size;
};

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
