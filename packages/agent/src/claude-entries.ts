/**
 * What a Claude Code config dir holds of each session (core paths/claude.ts
 * `SESSION_ENTRIES`), found by the session's id: what the carry between
 * accounts moves (claude-sessions.ts) and what is kept past Claude Code's own
 * clean-up (claude-kept.ts). And the one turn at a time either takes with a
 * session's files ({@link withSession}).
 */
import type { Dirent } from "node:fs";
import { lstat, realpath } from "node:fs/promises";
import { join } from "node:path";
import { isGone } from "@cawco/core/absent";
import { makeKeyedLock } from "@cawco/core/keyed-lock";
import {
  keptClaudeDir,
  projectSlug,
  SESSION_ENTRIES,
  type SessionEntry,
} from "@cawco/core/paths/claude";
import { storeWords } from "@cawco/core/words/harness";
import { Effect } from "effect";
import {
  type Absence,
  absenceOf,
  folderEntries,
  folderStore,
  lastSeen,
  recorded,
  type Store,
  type StoreLook,
  type StoreWalk,
  type Unread,
} from "./conversation-store";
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
  /** The first look that failed at a folder that is there. */
  refused?: unknown;
  /** The first look that failed beside `projects/`: what is there of each session is on no record. */
  sides?: unknown;
}

const wordsOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** What `configDir` holds, whatever of it can be read. */
const readConfigDir = async (configDir: string): Promise<DirRead> => {
  const read: DirRead = { index: new Map() };
  const look = (dir: string, side = false): Promise<Dirent[]> =>
    folderEntries(dir).catch((error: unknown) => {
      read.failed ??= error;
      if (!(error instanceof Error && isGone(error.cause))) {
        read.refused ??= error;
      }
      if (side) {
        read.sides ??= error;
      }
      return [];
    });
  const readProjects = async (): Promise<void> => {
    const projects = join(configDir, "projects");
    for (const project of await look(projects)) {
      if (!project.isDirectory()) {
        continue;
      }
      for (const item of await look(join(projects, project.name))) {
        const id = projectEntryOwner(item);
        if (id) {
          add(read.index, id, join("projects", project.name, item.name));
        }
      }
    }
  };
  for (const entry of SESSION_ENTRIES) {
    if (entry.kind === "project") {
      await readProjects();
      continue;
    }
    for (const item of await look(join(configDir, entry.root), true)) {
      const id = rootEntryOwner(entry, item);
      if (id) {
        add(read.index, id, join(entry.root, item.name));
      }
    }
  }
  return read;
};

/** Every per-session entry in one config dir that can be read, by session id. */
export const indexReadable = async (configDir: string): Promise<SessionIndex> =>
  (await readConfigDir(configDir)).index;

/** Every per-session entry in one config dir that goes, by session id; throws when any of it that is there can't be read. What a link leads to that is away stays there, whatever becomes of the link. */
export const indexToRetire = async (
  configDir: string
): Promise<SessionIndex> => {
  const { index, refused } = await readConfigDir(configDir);
  if (refused !== undefined) {
    throw refused;
  }
  return index;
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

/** The transcripts of config dir `configDir`, one a conversation, those in a project folder that is a link too. */
export const claudeStore = (configDir: string): Store =>
  folderStore({
    depth: 1,
    harness: "claude",
    idOf: (name) =>
      name.endsWith(TRANSCRIPT) ? name.slice(0, -TRANSCRIPT.length) : undefined,
    root: join(configDir, "projects"),
  });

/** What a config dir holds of the sessions asked of. */
interface HeldRead {
  /** The first look in it that failed ({@link DirRead.failed}), in words. */
  failed?: string;
  index: SessionIndex;
  /** {@link DirRead.sides}, in words. */
  sides?: string;
  /** The sessions whose transcripts it holds. */
  stored: Set<string>;
}

/** A config dir as the stores thread answers it: with what its transcripts come to as a store of conversations. */
export interface StoredRead extends HeldRead {
  look: StoreLook;
}

/** What the machine holds of the sessions asked of. */
export interface SessionsRead {
  /** Every conversation anything is kept of that was not asked of. */
  beside: string[];
  /** Each config dir asked of. */
  dirs: Map<string, StoredRead>;
  /** What is kept of them ({@link keptClaudeDir}). */
  kept: HeldRead;
  /** Why a place each was last seen in can't be read, by session id. */
  seen: Map<string, Unread>;
}

const heldOf = async (
  dir: string,
  { held }: StoreWalk,
  asked: ReadonlySet<string>
): Promise<HeldRead> => {
  const { failed, index, sides } = await readConfigDir(dir);
  return {
    ...(failed === undefined ? {} : { failed: wordsOf(failed) }),
    index: new Map([...index].filter(([sessionId]) => asked.has(sessionId))),
    ...(sides === undefined ? {} : { sides: wordsOf(sides) }),
    stored: new Set([...held.values()].flat()).intersection(asked),
  };
};

/** Where a dir leads: two names of one lead to the same. */
const leadsTo = (dir: string): Promise<string> =>
  realpath(dir).catch(() => dir);

/** The conversations the hub names of each dir, by where the dir leads. */
const namedIn = async (
  ran: ReadonlyMap<string, readonly string[]>,
  but: ReadonlySet<string>
): Promise<Map<string, Set<string>>> => {
  const named = new Map<string, Set<string>>();
  for (const [dir, sessions] of ran) {
    const at = await leadsTo(dir);
    named.set(
      at,
      new Set(sessions).difference(but).union(named.get(at) ?? new Set())
    );
  }
  return named;
};

/** What {@link readForSessions} is asked. */
export interface SessionsAsk {
  dirs: readonly string[];
  /** Every conversation the hub says ran in each dir and is not marked gone, where it was the hub that asked (conversation-store.ts `unmet`). */
  ran?: ReadonlyMap<string, readonly string[]>;
  sessions: readonly string[];
}

/**
 * Each of `dirs` as it was read, and what is kept, of `sessions` alone, each
 * in one pass, and every conversation the dirs hold put on record
 * (conversation-store.ts). Run on the stores thread (stores/ops.ts
 * `claude.entries`): a machine's dirs hold thousands of project folders.
 */
export const readForSessions = async (
  ask: SessionsAsk
): Promise<SessionsRead> => {
  const asked = new Set(ask.sessions);
  const keptWalk = await claudeStore(keptClaudeDir()).walk();
  const keptIds = new Set([...keptWalk.held.values()].flat());
  const { ran } = ask;
  const named = ran && (await namedIn(ran, keptIds));
  const dirs = new Map<string, StoredRead>();
  for (const dir of new Set(ask.dirs)) {
    const store = claudeStore(dir);
    const walk = await store.walk();
    dirs.set(dir, {
      ...(await heldOf(dir, walk, asked)),
      look: await recorded(
        store,
        walk,
        named && (named.get(await leadsTo(dir)) ?? new Set())
      ),
    });
  }
  return {
    beside: [...keptIds.difference(asked)],
    dirs,
    kept: await heldOf(keptClaudeDir(), keptWalk, asked),
    seen: await lastSeen(
      "claude",
      [...dirs.values()].map(({ look }) => look),
      asked
    ),
  };
};

/** Whether conversation `sessionId`, which the read found nowhere, is gone; `own` is the dir it ran in, where the asker knows it. */
export const absentIn = (
  { dirs, kept, seen }: SessionsRead,
  sessionId: string,
  own?: string
): Absence => {
  if (kept.failed !== undefined) {
    return { proven: false, why: kept.failed };
  }
  const looks = [...dirs].map(([dir, { look }]) => ({ dir, look }));
  const unasked = looks.find(({ dir, look }) => dir === own && look.unasked);
  if (unasked) {
    // Before the hub's first pass, nothing tells the store from a folder in its place.
    return { proven: false, why: storeWords.unmet(unasked.look.root) };
  }
  return absenceOf(
    seen.get(sessionId),
    looks.filter(({ dir }) => dir === own).map(({ look }) => look),
    looks.filter(({ dir }) => dir !== own).map(({ look }) => look)
  );
};

/** Each session's files, by session id: whatever moves, keeps, starts on or deletes them goes one after another. */
const files = makeKeyedLock<string>();

/** How many turns with any session's files have ended, and the last of each session's that may have moved any. */
let turns = 0;
const lastTurns = new Map<string, number>();

/** `work` on the files of `sessionIds`, once nothing else works on any of them. It says with `still` whose it left as they were; every other's may have moved ({@link turnsFromNow}). */
export const withSessions = <T>(
  sessionIds: Iterable<string>,
  work: (still: (sessionId: string) => void) => Promise<T>
): Promise<T> => {
  // Taken in one order, so two that name the same sessions never each hold
  // one the other waits for.
  const ids = [...new Set(sessionIds)].sort();
  const moved = new Set(ids);
  const turned = Effect.sync(() => {
    turns += 1;
    for (const id of moved) {
      lastTurns.set(id, turns);
    }
  });
  return runPromise(
    ids.reduceRight<Effect.Effect<T, unknown>>(
      (inner, id) => files.withLock(id, inner),
      fromPromise(() =>
        work((id) => {
          moved.delete(id);
        })
      ).pipe(Effect.ensuring(turned))
    )
  );
};

/** {@link withSessions} of one. */
export const withSession = <T>(
  sessionId: string,
  work: () => Promise<T>
): Promise<T> => withSessions([sessionId], work);

/** What became of a session's files since a moment: what was read of them then may be true no more. */
export interface TurnsSince {
  /** Whether work that may have moved them has ended since: asked in a turn of one's own, no other is under way, and one that was under way then has ended. */
  readonly ended: (sessionId: string) => boolean;
  /** {@link TurnsSince.ended}, or work on them is under way now. */
  readonly touched: (sessionId: string) => boolean;
}

/** {@link TurnsSince} this moment. */
export const turnsFromNow = (): TurnsSince => {
  const from = turns;
  const ended = (sessionId: string): boolean =>
    (lastTurns.get(sessionId) ?? 0) > from;
  return {
    ended,
    touched: (sessionId) => ended(sessionId) || files.isBusy(sessionId),
  };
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
  for (const project of await folderEntries(projects)) {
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
 * Every entry `configDir` holds of `sessionId`, as paths relative to it:
 * its transcript and side folder under `projects/<slug>/`, set-aside copies
 * of it, and its per-session entries elsewhere ({@link SESSION_ENTRIES}).
 * What a move of its folder carries to another machine (folder-carry.ts).
 */
export const sessionEntriesIn = async (
  configDir: string,
  sessionId: string
): Promise<string[]> => (await indexConfigDir(configDir)).get(sessionId) ?? [];
