/**
 * The Claude conversations that have to stay, kept past Claude Code's own
 * clean-up.
 *
 * WHAT TAKES THEM. Claude Code deletes "the files in the paths below once
 * they're older than `cleanupPeriodDays`", 30 days unless a person or their
 * organisation sets it (code.claude.com/docs/en/claude-directory, read
 * 2026-12-28). Run on 2.1.358, on config dirs made for it: any process that
 * holds a session sweeps its whole config dir, every other session's files
 * too, 5 s after it starts, or ten minutes after when one swept within the
 * day. It reads a file's modification time: a transcript goes with its
 * folder; a tool's stored output goes by its own time, a running session's
 * too; a session's folder under `tasks`, `file-history` and `session-env`
 * goes whole by the folder's own time. `--settings` outranks the person's
 * period and a project's, and binds the processes CawCo starts alone: never
 * the person's own `claude` on the same dir, nor over an organisation's.
 *
 * SO EVERY FILE GETS A SECOND NAME, a hard link in {@link keptClaudeDir},
 * where no Claude Code runs. A sweep takes the one name, and the bytes stay
 * by the other, whatever process sweeps, by whichever period, and however
 * long this machine was off. An open file is appended to under both, so the
 * name is made once. It costs no disk while both stand. Where the config dir
 * is on another disk, which takes no link, a copy stands for it, made again
 * as the file moves.
 *
 * READ WHERE IT IS KEPT, brought back as it starts. A conversation at rest
 * that a sweep took is read from here (core `listClaudeFiles`, claude.ts
 * `claudeSessionFile`, `listSessions`), never put back into the dir: the
 * next process there would take it again. Its start brings it back, before
 * Claude Code looks for it ({@link bringBack}, claude-sessions.ts). A
 * transcript keeps its modification time through all of it, as that is when
 * its session was last used, and the hub dates its row by it.
 *
 * WHAT IS DONE WITH A FILE. The dir's version of it is D, the kept one K. The
 * hub names each conversation as one that stays, one whose work is over, or
 * one left (its row is gone, its files stay); a machine that is not told of
 * one, or can't be reached, does nothing with it.
 *
 * | found                 | stays, at rest | stays, runs    | starts      | over, left, moves away     | the person deletes it |
 * |-----------------------|----------------|----------------|-------------|----------------------------|-----------------------|
 * | D alone               | K made of D    | K made of D    | -           | -                          | D goes                |
 * | K alone               | -              | K put back (1) | K put back (1) | K put back              | K goes                |
 * | D and K, one version  | -              | -              | -           | -                          | both go               |
 * | D goes on from K      | K made of D    | K made of D    | K made of D | K made of D                | both go               |
 * | K goes on from D      | D made of K    | - (2)          | D made of K | D made of K                | both go               |
 * | a transcript, each has its own | both made one (4), D and K | K made both in one, D as it is (2) | as at rest | as at rest | both go |
 * | another file, each has its own | the newer is both, the older is set aside in the kept folder | D is both, K is set aside | as at rest | as at rest, and what is set aside is put back too | all go |
 * | another file set aside before | stays kept | stays kept | stays kept  | put back too               | goes                  |
 * | then                  |                |                |             | K let go, once D holds all of it | done, or owed (3) |
 *
 * 1. But what the session itself took out: a file missing from a list that
 *    stands, or from {@link READ_ONCE}.
 * 2. A process writes D now. K has all of it, and stays.
 * 3. Done once every place that held files of it was read, and holds none:
 *    the dirs of the other accounts it was on too, by what is on record of
 *    each (conversation-store.ts). One that isn't there counts no more once
 *    the person says it is gone for good; should it come back, the
 *    conversation is deleted from it then.
 *
 * 4. The lines of both, none twice (harnesses/claude-join.ts): each line names
 *    the one before it, so of two that went apart neither alone need be the
 *    whole conversation, and Claude Code gives the model only what it can
 *    follow back.
 *
 * "Set aside" is a file of its own beside the kept one, named as Claude Code
 * names a transcript it sets aside (`.superseded-<ms>`).
 *
 * WHICH DIR IS D'S is the row's account's, but where the conversation has gone
 * on to another since the hub said so ({@link dirNow}): a session moves
 * between accounts while a pass runs.
 *
 * TWO THINGS TAKE A KEPT FILE AWAY, and no other: {@link dropKept}, for the
 * person's delete ({@link deleteConversation}), and {@link letGo}, which takes
 * none whose content does not stand in the conversation's dir.
 *
 * ONE WHOSE ROW WENT WHILE AN OLDER BUILD RAN is kept and named in none of
 * the hub's lists. That build knew nothing of what is kept here, and its
 * records don't say whether the person deleted the conversation or its
 * project alone. The files do, where they can ({@link settleForgotten}): a
 * transcript that stands was left, and is handed back; one used too lately for
 * any clean-up, or gone from beside files a clean-up would have taken with it,
 * was deleted, and that delete is finished. Else nothing says which, and what is kept goes on to
 * {@link unsureClaudeDir}: on no list, read by nothing, and lost to nobody.
 *
 * One over is Claude Code's to clean up again, by the period the person set
 * and the times its files have. One left has no row to say when it was last
 * used, and the person was told that it stays: its files count from the
 * moment it is handed back.
 */
import { constants, type Stats } from "node:fs";
import {
  access,
  copyFile,
  link,
  lstat,
  readdir,
  rename,
  rm,
  rmdir,
  utimes,
} from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { errnoCode, isGone, unlessGone } from "@cawco/core/absent";
import { makeFolder } from "@cawco/core/folders";
import { makeLock } from "@cawco/core/keyed-lock";
import {
  claudeConfigDirs,
  keptClaudeDir,
  sessionConfigDir,
  unsureClaudeDir,
} from "@cawco/core/paths/claude";
import type {
  ConversationsKept,
  KeepConversationsRequest,
  StoredConversation,
} from "@cawco/core/session/controls";
import { DAY_MS } from "@cawco/core/time";
import { listingRead } from "./catalog-index";
import {
  absentIn,
  indexConfigDir,
  projectEntryOwner,
  type SessionsRead,
  type StoredRead,
  type TurnsSince,
  transcriptIn,
  turnsFromNow,
  withSession,
} from "./claude-entries";
import {
  type Absence,
  absenceOf,
  folderEntries,
  folderShut,
  notHeld,
  provenAbsent,
  StoreUnread,
} from "./conversation-store";
import { type FileAt, versionsOf } from "./file-versions";
import { removeTree } from "./remove-tree";
import { storeWork } from "./stores/client";

/** What a link answers where the two names can't be one file: another disk, or a filesystem or a file that takes no more links. A copy stands for it. */
const NO_LINK: ReadonlySet<string | undefined> = new Set([
  "EXDEV",
  "EPERM",
  "EMLINK",
  "ENOTSUP",
  "EOPNOTSUPP",
  "ENOSYS",
]);

/** How far apart two times of one file may read on two filesystems: exFAT keeps two seconds. */
// @limit external: "LastModifiedTimestamp … 2-second multiples" (Microsoft's exFAT specification, 7.4.8.5)
const TIME_GRAIN_MS = 2000;

/** How long a running session's transcript goes unwritten before its running counts as a use of it ({@link used}). Ours: far inside Claude Code's 30 days, and long enough that a restart of what ran this week redates nothing. */
const USED_AFTER_MS = 7 * DAY_MS;

/** The least period Claude Code's clean-up takes: it never took what was used since. */
// @limit external: `cleanupPeriodDays` is "a whole number, minimum `1`" of days (code.claude.com/docs/en/settings-reference, read 2026-12-28)
const LEAST_PERIOD_MS = DAY_MS;

/** The folders of a config dir in which a clean-up takes a session's whole, by the folder's own time (module doc). */
const SWEPT_WHOLE: ReadonlySet<string> = new Set([
  "file-history",
  "session-env",
  "tasks",
]);

/** The files Claude Code itself takes away one by one as a session reads them: put back alone, an answer it read would be told again. */
const READ_ONCE = "mcp-tasks";

/** A file set aside ({@link setAside}). */
const SET_ASIDE = /\.superseded-\d+(?:-\d+)?$/u;

const at = (path: string): Promise<Stats | undefined> =>
  lstat(path).catch(unlessGone(undefined));

/** Whether two files are one, or one a copy of the other as it stands, by what `lstat` says. */
const looksSame = (one: Stats, other: Stats): boolean =>
  (one.dev === other.dev && one.ino === other.ino) ||
  (one.size === other.size &&
    Math.abs(one.mtimeMs - other.mtimeMs) < TIME_GRAIN_MS);

/** `from` by the name `to` too: a link, else a copy with its times ({@link NO_LINK}). */
const nameAlso = async (from: string, to: string): Promise<void> => {
  try {
    await link(from, to);
  } catch (error) {
    if (!NO_LINK.has(errnoCode(error))) {
      throw error;
    }
    const { atimeMs, mtimeMs } = await lstat(from);
    await copyFile(from, to, constants.COPYFILE_FICLONE);
    await utimes(to, atimeMs / 1000, mtimeMs / 1000);
  }
};

/**
 * A second name for `from`, whole, staged beside `to` and then handed to
 * `place` to be called that ({@link nameAlso}). Staged by one name only
 * this keeps, so what one cut short left goes with the next. A sweep takes every empty folder in its
 * dir, one made for this a moment ago too (boundary/decisions.ts
 * `keepSpill`): it is made again until the name stands in it.
 */
const staged = async (
  from: string,
  to: string,
  place: (made: string) => Promise<void>
): Promise<void> => {
  const made = join(dirname(to), `.${basename(to)}.cawco-keeping`);
  await rm(made, { force: true });
  try {
    for (;;) {
      await makeFolder(dirname(to), { mode: 0o700 });
      try {
        await nameAlso(from, made);
        break;
      } catch (error) {
        if (!(isGone(error) && (await at(from)))) {
          throw error;
        }
      }
    }
    await place(made);
  } finally {
    await rm(made, { force: true });
  }
};

/** `from` called `to` too, whole, in place of what stands there. */
const nameOver = (from: string, to: string): Promise<void> =>
  staged(from, to, (made) => rename(made, to));

/** `from` called `to` too, whole, where nothing stands there; whether it was. */
const nameNew = async (from: string, to: string): Promise<boolean> => {
  let named = true;
  await staged(from, to, async (made) => {
    try {
      await link(made, to);
    } catch (error) {
      if (errnoCode(error) === "EEXIST") {
        named = false;
        return;
      }
      if (!NO_LINK.has(errnoCode(error))) {
        throw error;
      }
      // A filesystem that takes no link: the look and the rename are two steps there.
      if (await at(to)) {
        named = false;
        return;
      }
      await rename(made, to);
    }
  });
  return named;
};

/** The version `one` of the kept file at `kept` set aside beside it, once: one set aside already with the same content is it. */
const setAside = async (one: FileAt, kept: string): Promise<void> => {
  const name = `${kept}.superseded-${Math.trunc(one.info.mtimeMs)}`;
  for (let more = 1; ; more += 1) {
    const to = more === 1 ? name : `${name}-${more}`;
    if (await nameNew(one.path, to)) {
      return;
    }
    const info = await at(to);
    if (info && (await versionsOf(one, { info, path: to })) === "same") {
      return;
    }
  }
};

/**
 * The two versions of one file made one by the table (module doc): `dir` as
 * it stands in the conversation's dir, `kept` as it is kept. `runs`: a
 * process may write `dir`, which is then the one that goes on, and is not
 * replaced.
 */
const settle = async (
  dir: FileAt,
  kept: FileAt,
  runs: boolean
): Promise<void> => {
  if (looksSame(dir.info, kept.info)) {
    return;
  }
  switch (await versionsOf(dir, kept)) {
    case "same":
      // A copy whose times moved: read no more until they do again.
      await utimes(kept.path, dir.info.atime, dir.info.mtime);
      return;
    case "first":
      await nameOver(dir.path, kept.path);
      return;
    case "second":
      if (!runs) {
        await replaceInDir(kept, dir);
      }
      return;
    case "apart":
      if (isTranscriptLog(kept.path)) {
        await joinBoth(dir, kept, runs);
        return;
      }
      if (runs || dir.info.mtimeMs >= kept.info.mtimeMs) {
        await setAside(kept, kept.path);
        await nameOver(dir.path, kept.path);
      } else {
        await setAside(dir, kept.path);
        await replaceInDir(kept, dir);
      }
  }
};

/** Whether the file at `path` is a transcript, a session's or a subagent's: lines added at its end, each naming the one before it. */
export const isTranscriptLog = (path: string): boolean =>
  path.endsWith(".jsonl");

/** What `older` and `newer` are joined of, and whether nothing writes the newer now (harnesses/claude-join.ts). */
interface Joining {
  readonly ended: boolean;
  readonly newer: FileAt;
  readonly older: FileAt;
}

/** The join of two versions of a transcript put at `to`, whole, dated as the newer; where the newer adds nothing to one that is at `to` already, it stays. */
export const joinInto = async (
  { ended, newer, older }: Joining,
  to: string
): Promise<void> => {
  const joined = join(dirname(to), `.${basename(to)}.cawco-joining`);
  try {
    const added = await storeWork("claude.join", {
      ended,
      newer: newer.path,
      older: older.path,
      to: joined,
    });
    if (added === 0 && older.path === to) {
      return;
    }
    await utimes(joined, newer.info.atime, newer.info.mtime);
    await rename(joined, to);
  } finally {
    await rm(joined, { force: true });
  }
};

/** A transcript's two versions, each with its own, made one where it is kept, and in its dir too unless a process writes it there. */
const joinBoth = async (
  dir: FileAt,
  kept: FileAt,
  runs: boolean
): Promise<void> => {
  const [older, newer] =
    runs || dir.info.mtimeMs >= kept.info.mtimeMs ? [kept, dir] : [dir, kept];
  await joinInto({ ended: !runs, newer, older }, kept.path);
  const info = await at(kept.path);
  if (info && !runs) {
    await replaceInDir({ info, path: kept.path }, dir);
  }
};

/**
 * `kept` put in the place of `dir`, which it was read to hold all of, or
 * which is set aside. One written in since is left for the next look; what
 * is written between that look and the rename goes on in the file set aside,
 * or is lost with one `kept` went on from: no call closes that.
 */
const replaceInDir = async (kept: FileAt, dir: FileAt): Promise<void> => {
  await staged(kept.path, dir.path, async (made) => {
    const now = await at(dir.path);
    if (now?.size === dir.info.size && now.mtimeMs === dir.info.mtimeMs) {
      await rename(made, dir.path);
    }
  });
};

/** The file at `from`, in the conversation's dir, kept as `to`. */
const keepFile = async (
  from: string,
  to: string,
  runs: boolean
): Promise<void> => {
  const info = await at(from);
  if (!info?.isFile()) {
    return;
  }
  const held = await at(to);
  if (held) {
    await settle({ info, path: from }, { info: held, path: to }, runs);
  } else {
    await nameNew(from, to);
  }
};

/** What is at `from`, a file or a folder with all in it, kept as `to`; a link is passed by, as Claude Code's sweep does. What a sweep takes meanwhile is kept already, or gone. */
const keepTree = async (
  from: string,
  to: string,
  runs: boolean
): Promise<void> => {
  if (!(await at(from))?.isDirectory()) {
    await keepFile(from, to, runs).catch(unlessGone(undefined));
    return;
  }
  for (const name of await readdir(from).catch(unlessGone<string[]>([]))) {
    await keepTree(join(from, name), join(to, name), runs);
  }
};

/** What a session is put back for: to be `used`, or `whole`, to be let go of where it is kept. */
type Purpose = "use" | "whole";

/** How {@link putBackTree} puts back. */
interface PutBack {
  /** What `to` lacks is put there; else only what both have is settled. */
  readonly adds: boolean;
  /** What is put there counts from now. */
  readonly dated: boolean;
  readonly purpose: Purpose;
  readonly runs: boolean;
}

/** The kept file `held` put at `to`, or settled with what stands there ({@link settle}). */
const putBack = async (
  held: string,
  to: string,
  { adds, dated, runs }: PutBack
): Promise<void> => {
  const kept = await at(held);
  if (!kept?.isFile()) {
    return;
  }
  if (!(await at(to))) {
    if (!(adds && (await nameNew(held, to)))) {
      return;
    }
    if (dated) {
      const now = new Date();
      await utimes(to, now, now);
    }
    return;
  }
  const info = await at(to);
  if (info?.isFile()) {
    await settle({ info, path: to }, { info: kept, path: held }, runs);
  }
};

/** What is kept at `held`, a file or a folder, put at `to` ({@link putBack}). */
const putBackTree = async (
  held: string,
  to: string,
  how: PutBack
): Promise<void> => {
  const info = await at(held);
  if (!info?.isDirectory()) {
    await putBack(held, to, how);
    return;
  }
  const standing = await at(to);
  for (const name of await readdir(held)) {
    if (how.purpose === "use" && SET_ASIDE.test(name)) {
      // Kept for whoever looks for it: in a folder a session uses, its harness would meet it.
      continue;
    }
    const adds =
      how.adds &&
      (how.purpose === "whole" ||
        !(standing && name === READ_ONCE && (await at(join(to, name)))));
    await putBackTree(join(held, name), join(to, name), { ...how, adds });
  }
};

/** Whether `entry` (a path in a config dir) is session `sessionId`'s transcript itself, not its folder or a copy set aside. */
const isTranscript = (entry: string, sessionId: string): boolean =>
  basename(entry) === `${sessionId}.jsonl`;

const inProjects = (entry: string): boolean => entry.startsWith("projects/");

/** `entry` under the project folder `slug`, when it is one of a project's. */
const under = (entry: string, slug: string | undefined): string =>
  slug && inProjects(entry) ? join("projects", slug, basename(entry)) : entry;

/** What is kept of a session, and the project folder its transcript stands in now; none when a sweep took it. */
interface Held {
  readonly entries: readonly string[];
  readonly slug: string | undefined;
}

/** Where the kept `entry` of a session belongs in `configDir`: where it stands, else under the project folder its transcript is in. */
const placeOf = async (
  configDir: string,
  entry: string,
  slug: string | undefined
): Promise<string> => {
  const own = join(configDir, entry);
  return (await at(own)) ? own : join(configDir, under(entry, slug));
};

/**
 * Session `sessionId` made one in `configDir` and where it is kept, by the
 * table (module doc). A folder a sweep takes whole is put back for `use`
 * only once it is gone: what a session took out of one that stands stays
 * out. What is put back for it counts from now, a stored output or a list,
 * so the next sweep leaves it; the transcript keeps its time. The copies set
 * aside of a transcript that stands stay where they are kept then, as
 * nothing reads them, and so does what goes in a folder beside `projects/`
 * that does not read ({@link shutRoots}): the session goes on without it.
 */
const complete = async (
  configDir: string,
  sessionId: string,
  { entries, slug }: Held,
  { purpose, runs }: Pick<PutBack, "purpose" | "runs">
): Promise<void> => {
  const adds = async (entry: string, to: string): Promise<boolean> => {
    if (purpose === "whole" || isTranscript(entry, sessionId)) {
      return true;
    }
    if (!inProjects(entry)) {
      return !(await at(to));
    }
    return basename(entry) === sessionId || slug === undefined;
  };
  const shut =
    purpose === "use" ? await shutRoots(configDir, entries) : new Set<string>();
  for (const entry of entries) {
    if (shut.has(rootOf(entry))) {
      continue;
    }
    const to = await placeOf(configDir, entry, slug);
    await putBackTree(join(keptClaudeDir(), entry), to, {
      adds: await adds(entry, to),
      dated:
        purpose === "use" &&
        (!inProjects(entry) || basename(entry) === sessionId),
      purpose,
      runs,
    });
  }
};

/** The folder of a config dir that `entry` is under. */
const rootOf = (entry: string): string => entry.slice(0, entry.indexOf("/"));

/** The folders `entries` go in beside `projects/` that do not read in `configDir`, each said. */
const shutRoots = async (
  configDir: string,
  entries: readonly string[]
): Promise<Set<string>> => {
  const shut = new Set<string>();
  for (const root of new Set(entries.map(rootOf))) {
    const folder = join(configDir, root);
    const why =
      root === "projects" ||
      (await access(folder, constants.R_OK + constants.X_OK).then(
        () => true,
        () => false
      ))
        ? undefined
        : await folderShut(folder);
    if (why !== undefined) {
      shut.add(root);
      console.warn(`[claude] what is kept for it stays kept: ${why}`);
    }
  }
  return shut;
};

/** The project folder session `sessionId`'s transcript stands in, in `configDir`. */
const slugIn = async (
  configDir: string,
  sessionId: string
): Promise<string | undefined> => {
  const path = await transcriptIn(configDir, sessionId);
  return path ? basename(dirname(path)) : undefined;
};

/** What is kept of session `sessionId`, as paths in {@link keptClaudeDir}. */
const keptOf = async (sessionId: string): Promise<string[]> =>
  (await indexConfigDir(keptClaudeDir())).get(sessionId) ?? [];

/** The transcript at `path`, of a session that runs, used now when nothing was written in it for {@link USED_AFTER_MS}: Claude Code's sweep goes by its time alone, a running session's too. */
const used = async (path: string | null): Promise<void> => {
  const info = path ? await at(path) : undefined;
  if (path && info && Date.now() - info.mtimeMs > USED_AFTER_MS) {
    const now = new Date();
    await utimes(path, now, now);
  }
};

/**
 * Session `sessionId`, about to start on `configDir`, brought back there
 * whole from what is kept of it. For a caller that holds the session's
 * files ({@link withSession}).
 */
export const bringBack = async (
  configDir: string,
  sessionId: string
): Promise<void> => {
  const held = {
    entries: await keptOf(sessionId),
    slug: await slugIn(configDir, sessionId),
  };
  await complete(configDir, sessionId, held, { purpose: "use", runs: false });
  await used(await transcriptIn(configDir, sessionId));
};

/** The project folders `entries` were in under `root`, where things are kept, gone where they are empty now. */
const dropEmpty = async (
  entries: readonly string[],
  root = keptClaudeDir()
): Promise<void> => {
  for (const folder of new Set(entries.filter(inProjects).map(dirname))) {
    await rmdir(join(root, folder)).catch((error: unknown) => {
      if (!(isGone(error) || errnoCode(error) === "ENOTEMPTY")) {
        throw error;
      }
    });
  }
};

/** Everything kept of session `sessionId` deleted, whatever else holds it: the person's delete, and nothing else. */
const dropKept = async (sessionId: string): Promise<void> => {
  for (const root of [keptClaudeDir(), unsureClaudeDir()]) {
    const entries = (await indexConfigDir(root)).get(sessionId) ?? [];
    for (const entry of entries) {
      await removeTree(join(root, entry));
    }
    await dropEmpty(entries, root);
  }
};

/** The first file of what is kept at `held` whose content `to` does not hold, itself or in a version that goes on from it. */
const lackedAt = async (
  held: string,
  to: string
): Promise<string | undefined> => {
  const info = await at(held);
  if (info?.isDirectory()) {
    for (const name of await readdir(held)) {
      const lacked = await lackedAt(join(held, name), join(to, name));
      if (lacked) {
        return lacked;
      }
    }
    return;
  }
  if (!info?.isFile()) {
    return;
  }
  const there = await at(to);
  if (!there?.isFile()) {
    return to;
  }
  const versions = await versionsOf(
    { info: there, path: to },
    { info, path: held }
  );
  return versions === "same" || versions === "first" ? undefined : to;
};

/** The first file `configDir` does not hold of what is kept of a session. */
const lackedOf = async (
  configDir: string,
  { entries, slug }: Held
): Promise<string | undefined> => {
  for (const entry of entries) {
    const lacked = await lackedAt(
      join(keptClaudeDir(), entry),
      await placeOf(configDir, entry, slug)
    );
    if (lacked) {
      return lacked;
    }
  }
};

/** What is kept of a session let go of, once `configDir` holds the content of every file of it; else none goes, and it is thrown. */
const letGo = async (configDir: string, held: Held): Promise<void> => {
  const lacked = await lackedOf(configDir, held);
  if (lacked) {
    throw new Error(`${lacked} doesn't hold what is kept of it`);
  }
  for (const entry of held.entries) {
    await removeTree(join(keptClaudeDir(), entry));
  }
  await dropEmpty(held.entries);
};

/** `entries` of session `sessionId`, and what was set aside beside them since they were read. */
const withSetAside = async (
  sessionId: string,
  entries: readonly string[]
): Promise<string[]> => {
  const all = new Set(entries);
  for (const folder of new Set(entries.filter(inProjects).map(dirname))) {
    for (const item of await folderEntries(join(keptClaudeDir(), folder))) {
      if (projectEntryOwner(item) === sessionId) {
        all.add(join(folder, item.name));
      }
    }
  }
  return [...all];
};

/** Session `sessionId` whole in `configDir`, every version kept of each file of it: what is kept, as it is then. */
const makeWhole = async (
  configDir: string,
  sessionId: string,
  held: Held
): Promise<Held> => {
  const how = { purpose: "whole" as const, runs: false };
  await complete(configDir, sessionId, held, how);
  const whole = {
    entries: await withSetAside(sessionId, held.entries),
    slug: held.slug ?? (await slugIn(configDir, sessionId)),
  };
  await complete(configDir, sessionId, whole, how);
  return whole;
};

/** Session `sessionId`, about to go to another machine from `configDir`, whole there. For a caller that holds the session's files. */
export const bringWhole = async (
  configDir: string,
  sessionId: string
): Promise<void> => {
  await makeWhole(configDir, sessionId, {
    entries: await keptOf(sessionId),
    slug: await slugIn(configDir, sessionId),
  });
};

/** What is kept of session `sessionId`, which went to another machine as `configDir` holds it, let go of ({@link letGo}). For a caller that holds the session's files. */
export const letGoMoved = async (
  configDir: string,
  sessionId: string
): Promise<void> =>
  letGo(configDir, {
    entries: await keptOf(sessionId),
    slug: await slugIn(configDir, sessionId),
  });

/** What the machine holds of `sessions`, `also` in the dirs named beside every config dir, read on the stores thread. `ran`: every conversation the hub says ran in each dir, where it asks. */
const readNow = (
  sessions: readonly string[],
  also: readonly string[] = [],
  ran?: ReadonlyMap<string, readonly string[]>
): Promise<SessionsRead> =>
  storeWork("claude.entries", {
    dirs: [...new Set([...claudeConfigDirs(), ...also])],
    ...(ran ? { ran } : {}),
    sessions,
  });

/** Whether conversation `sessionId`, not found in `configDir`, is gone. */
export const absentFromDir = async (
  configDir: string,
  sessionId: string
): Promise<Absence> =>
  absentIn(await readNow([sessionId], [configDir]), sessionId, configDir);

/** Whether a start on conversation `sessionId` in `configDir` hears of it now: it stands there, comes from where it is kept, or from another account's dir into one that is there, or it is gone (conversation-store.ts `hearsOf`). */
export const heardIn = async (
  configDir: string,
  sessionId: string
): Promise<boolean> => {
  const read = await readNow([sessionId], [configDir]);
  const own = read.dirs.get(configDir);
  if (own?.stored.has(sessionId)) {
    return true;
  }
  if (read.dirs.values().some(({ stored }) => stored.has(sessionId))) {
    return own?.look.away === undefined;
  }
  return (
    read.kept.stored.has(sessionId) ||
    absentIn(read, sessionId, configDir).proven
  );
};

/** A lookup of conversation `sessionId` found it nowhere: null, or thrown while a place it was last seen in can't be read ({@link StoreUnread}). */
export const notHeldHere = async (sessionId: string): Promise<null> => {
  const { seen } = await readNow([sessionId]);
  return notHeld("claude", absenceOf(seen.get(sessionId), []));
};

/** Every file config dir `dir` holds of conversation `sessionId` deleted, as it was `read`; whether it held any. */
const deleteIn = async (
  dir: string,
  sessionId: string,
  { index, stored }: StoredRead
): Promise<boolean> => {
  const entries = index.get(sessionId) ?? [];
  for (const entry of entries) {
    await removeTree(join(dir, entry));
  }
  let found = entries.length > 0;
  // Those in project folders that are links are none of the entries.
  while (stored.has(sessionId)) {
    const linked = await transcriptIn(dir, sessionId);
    if (!linked) {
      break;
    }
    found = true;
    const folder = dirname(linked);
    for (const item of await folderEntries(folder)) {
      if (projectEntryOwner(item) === sessionId) {
        await removeTree(join(folder, item.name));
      }
    }
  }
  return found;
};

/**
 * Conversation `sessionId` deleted, as the person asked: every file of it in
 * every config dir here, and what is kept of it, so nothing brings it back.
 * `accountId`: the account it ran on last, where the asker knows it. Done
 * once every place that held files of it was read and holds none; thrown
 * while one can't be ({@link StoreUnread}), and asked again. Which dirs held
 * its transcript is on record; what lies beside `projects/` is not, so any
 * such folder that did not read is waited for.
 */
export const deleteConversation = (
  sessionId: string,
  accountId: string | null | undefined
): Promise<void> =>
  withSession(sessionId, () => deleteHeld(sessionId, accountId));

/** {@link deleteConversation}, for a caller that holds the session's files. */
const deleteHeld = async (
  sessionId: string,
  accountId: string | null | undefined
): Promise<void> => {
  const own =
    accountId === undefined ? undefined : sessionConfigDir({ accountId });
  const read = await readNow([sessionId], own ? [own] : []);
  let found = false;
  for (const [dir, one] of read.dirs) {
    found = (await deleteIn(dir, sessionId, one)) || found;
  }
  await dropKept(sessionId);
  if (!found) {
    provenAbsent("claude", absentIn(read, sessionId, own));
  }
  const [side] = [...read.dirs.values()].flatMap(({ sides }) => sides ?? []);
  const unread =
    read.seen.get(sessionId) ??
    (side === undefined ? undefined : { why: side });
  if (unread) {
    throw new StoreUnread("claude", unread);
  }
};

/** What is at `path`, a file or a folder with all in it, used now. */
const dateTree = async (path: string, now: Date): Promise<void> => {
  const info = await at(path);
  if (!info || info.isSymbolicLink()) {
    return;
  }
  if (info.isDirectory()) {
    for (const name of await readdir(path)) {
      await dateTree(join(path, name), now);
    }
  }
  await utimes(path, now, now);
};

/** Why a config dir, as it was read, is not known to be the one its conversations are in: another stands in its place, it holds none and never did, or it did not read. */
const notThere = (read: StoredRead | undefined): string | undefined =>
  read?.look.away ?? read?.look.never ?? read?.look.faults.get("");

/** How a conversation is handed back: `over`, its files with the times they have; `left`, its row gone, counting from now. */
type HandedBack = "left" | "over";

/**
 * Session `sessionId` given back to Claude Code's clean-up: whole in its dir, and
 * only then let go of where it is kept. `away`: why its dir is not known to
 * be the one it belongs in ({@link notThere}). Nothing is put there then, as
 * the folder of a disk that is away is covered once the disk is back, and
 * one left waits even where that folder has all of it.
 */
const handBack = async (
  configDir: string,
  sessionId: string,
  held: Held,
  as: HandedBack,
  away: string | undefined
): Promise<void> => {
  if (
    away !== undefined &&
    (as === "left" || (await lackedOf(configDir, held)) !== undefined)
  ) {
    throw new Error(away);
  }
  const whole = await makeWhole(configDir, sessionId, held);
  if (as === "left") {
    const now = new Date();
    for (const entry of whole.entries) {
      await dateTree(await placeOf(configDir, entry, whole.slug), now);
    }
  }
  await letGo(configDir, whole);
};

/** What is kept of a conversation (`held`) kept under the project folder it is in now, `slug`, once it left the one it was kept under: its project's folder moved. What stands in its dir where it is kept (`standing`) stays. */
const followed = async (
  held: readonly string[],
  slug: string | undefined,
  standing: readonly string[]
): Promise<string[]> => {
  const kept = keptClaudeDir();
  const now = new Set<string>();
  const left: string[] = [];
  for (const entry of held) {
    const to = standing.includes(entry) ? entry : under(entry, slug);
    now.add(to);
    if (to === entry) {
      continue;
    }
    const from = join(kept, entry);
    if (await at(join(kept, to))) {
      // Kept under both: made one, as two versions of a file are.
      await keepTree(from, join(kept, to), false);
      await removeTree(from);
    } else {
      await makeFolder(dirname(join(kept, to)), { mode: 0o700 });
      await rename(from, join(kept, to));
    }
    left.push(entry);
  }
  await dropEmpty(left);
  return [...now];
};

/**
 * The config dir conversation `one` is in now, as it was `read`: its row's,
 * but where it stands in another alone, and what stands there is what is kept
 * of it (`held`) or goes on from that. It moved there since the hub named it.
 * An older one, as a disk that came back holds, is no such dir.
 */
const dirNow = async (
  one: StoredConversation,
  held: readonly string[],
  { dirs }: SessionsRead
): Promise<string> => {
  const own = sessionConfigDir(one);
  const { sessionId } = one;
  const entry = held.find((each) => isTranscript(each, sessionId));
  const kept = entry && join(keptClaudeDir(), entry);
  const info = kept && (await at(kept));
  if (!info || dirs.get(own)?.stored.has(sessionId)) {
    return own;
  }
  for (const [dir, { stored }] of dirs) {
    const path = stored.has(sessionId)
      ? await transcriptIn(dir, sessionId)
      : null;
    const there = path && (await at(path));
    if (path && there) {
      const versions = await versionsOf(
        { info: there, path },
        { info, path: kept }
      );
      if (versions === "same" || versions === "first") {
        return dir;
      }
    }
  }
  return own;
};

/**
 * Session `one` kept: what stands of it in its dir by a second name, and what
 * a sweep took from under a transcript that stands, or that runs, put back.
 * Whether anything of its conversation is there to keep. `held`: what is kept
 * of it, and `now`, what the machine holds.
 */
const keep = async (
  one: KeepConversationsRequest["keep"][number],
  held: readonly string[],
  now: SessionsRead
): Promise<boolean> => {
  const configDir = await dirNow(one, held, now);
  const { running, sessionId } = one;
  const standing = now.dirs.get(configDir)?.index.get(sessionId) ?? [];
  const runs = running === true;
  const transcript = standing.find((entry) => isTranscript(entry, sessionId));
  const slug =
    transcript && (await at(join(configDir, transcript)))
      ? basename(dirname(transcript))
      : undefined;
  const entries = await followed(held, slug, standing);
  for (const entry of standing) {
    await keepTree(join(configDir, entry), join(keptClaudeDir(), entry), runs);
  }
  if (slug || runs) {
    await complete(
      configDir,
      sessionId,
      { entries, slug },
      { purpose: "use", runs }
    );
  }
  const there =
    transcript ?? entries.find((entry) => isTranscript(entry, sessionId));
  if (runs && there) {
    await used(join(configDir, there));
  }
  return there !== undefined;
};

/** How many sessions are kept or let go of at once: each is a few files, and none waits on another. Ours. */
const AT_ONCE = 8;

/**
 * What the machine's dirs, as they were `read`, say of the conversations the
 * hub names, where it is not what the hub has marked (`one.gone`): `found`,
 * marked gone and there; `lost`, there no more ({@link absentIn}). One whose
 * files something moves as they are read is said nothing of.
 */
const lookedFor = (
  { keep: stay, over }: KeepConversationsRequest,
  read: SessionsRead,
  since: TurnsSince
): { found: string[]; lost: string[] } => {
  const dirs = [...read.dirs.values(), read.kept];
  const found: string[] = [];
  const lost: string[] = [];
  for (const one of [...stay, ...over]) {
    const { gone, sessionId } = one;
    if (dirs.some((dir) => dir.stored.has(sessionId))) {
      if (gone) {
        found.push(sessionId);
      }
    } else if (
      !(gone || since.touched(sessionId)) &&
      absentIn(read, sessionId, sessionConfigDir(one)).proven
    ) {
      lost.push(sessionId);
    }
  }
  return { found, lost };
};

/** Every conversation the hub says ran in each config dir, of a request that names all of them; one marked gone is known to be in none. */
const ranIn = ({
  keep: stay,
  over,
  whole,
}: KeepConversationsRequest): Map<string, string[]> | undefined =>
  whole
    ? new Map(
        Map.groupBy(
          [...stay, ...over].filter(({ gone }) => !gone),
          sessionConfigDir
        )
          .entries()
          .map(([dir, ones]) => [dir, ones.map(({ sessionId }) => sessionId)])
      )
    : undefined;

/** What is kept of conversations nobody could say were deleted ({@link unsureClaudeDir}) kept with the rest again, of `sessions`: the hub names them. */
const takeUp = async (sessions: readonly string[]): Promise<void> => {
  const unsure = await indexConfigDir(unsureClaudeDir());
  for (const sessionId of sessions) {
    await moveKept(
      unsure.get(sessionId) ?? [],
      unsureClaudeDir(),
      keptClaudeDir()
    );
  }
};

/** `entries` of what is kept under `from` moved under `to`, where nothing has their names. */
const moveKept = async (
  entries: readonly string[],
  from: string,
  to: string
): Promise<void> => {
  for (const entry of entries) {
    if (!(await at(join(to, entry)))) {
      await makeFolder(dirname(join(to, entry)), { mode: 0o700 });
      await rename(join(from, entry), join(to, entry)).catch(
        unlessGone(undefined)
      );
    }
  }
  await dropEmpty(entries, from);
};

/** Whether the transcript kept at `kept` was deleted from its dir, not cleaned up: files of its session stand in a folder that a clean-up takes whole by the folder's own time, and which is no newer than the transcript, so a clean-up that took the one took the other. */
const wasDeleted = async (
  kept: Stats,
  sessionId: string,
  { dirs }: SessionsRead
): Promise<boolean> => {
  for (const [dir, { index }] of dirs) {
    for (const entry of index.get(sessionId) ?? []) {
      const info = SWEPT_WHOLE.has(rootOf(entry))
        ? await at(join(dir, entry))
        : undefined;
      if (info?.isDirectory() && info.mtimeMs <= kept.mtimeMs) {
        return true;
      }
    }
  }
  return false;
};

/** Whether conversation `sessionId`, which stands in no dir of `now`, is in none: every one of them read. */
const nowhere = (sessionId: string, { dirs, seen }: SessionsRead): Absence => {
  const [failed] = [...dirs.values()].flatMap((one) => one.failed ?? []);
  return failed === undefined
    ? absenceOf(
        seen.get(sessionId),
        [],
        [...dirs.values()].map(({ look }) => look)
      )
    : { proven: false, why: failed };
};

/** What became of a conversation whose row went while an older build ran. */
type Became = "deleted" | "left" | "unsure";

/**
 * Conversation `sessionId`, whose row went while a build ran that knew
 * nothing of what is kept here (`entries`), settled by what its files say
 * (module doc). Thrown while a place it may be in does not read.
 */
const settleForgotten = async (
  sessionId: string,
  entries: readonly string[],
  now: SessionsRead
): Promise<Became> => {
  for (const [dir, { stored }] of now.dirs) {
    if (stored.has(sessionId)) {
      const slug = await slugIn(dir, sessionId);
      await handBack(
        dir,
        sessionId,
        { entries, slug },
        "left",
        notThere(now.dirs.get(dir))
      );
      return "left";
    }
  }
  const entry = entries.find((one) => isTranscript(one, sessionId));
  const kept = entry && (await at(join(keptClaudeDir(), entry)));
  if (!kept) {
    return "deleted";
  }
  provenAbsent("claude", nowhere(sessionId, now));
  if (
    Date.now() - kept.mtimeMs < LEAST_PERIOD_MS ||
    (await wasDeleted(kept, sessionId, now))
  ) {
    await deleteHeld(sessionId, undefined);
    return "deleted";
  }
  await moveKept(entries, keptClaudeDir(), unsureClaudeDir());
  console.warn(
    `[claude] conversation ${sessionId}: its session was removed while an older version of CawCo ran, and nothing says whether the conversation was deleted with it. What is kept of it is on no list now, in ${unsureClaudeDir()}`
  );
  return "unsure";
};

/** One pass over a machine's conversations at a time: what one read, another would have moved. */
const passes = makeLock();

/**
 * The conversations the hub names kept or let go of, and what the machine
 * has of them ({@link CONTROL_KEEP_CONVERSATIONS}), each by itself: one that
 * fails says why and the rest go on. The dirs are read once, on the stores
 * thread, as a listing's walk of them is (catalog-index.ts), and each
 * session's files are held only while they are its turn. Where something
 * else moved a session's files since that read, all is read again in its
 * turn, once for every session moved by then.
 */
export const keepConversations = (
  request: KeepConversationsRequest
): Promise<ConversationsKept> => passes.run(() => keepNow(request));

const keepNow = async (
  request: KeepConversationsRequest
): Promise<ConversationsKept> => {
  const forgotten = request.forgotten ?? [];
  const named = [...request.keep, ...request.over, ...request.left];
  const asked = [...named.map((one) => one.sessionId), ...forgotten];
  await takeUp(named.map((one) => one.sessionId));
  const ran = ranIn(request);
  const readAll = async () => {
    const since = turnsFromNow();
    const read = await readNow(asked, named.map(sessionConfigDir), ran);
    return { read, since };
  };
  let reading = readAll();
  const { read, since } = await reading;
  const looked = lookedFor(request, read, since);
  /** What the machine holds, read since `sessionId`'s files last moved: asked in its turn, so nothing moves them as it is read. A read made again stands for every session moved before it. */
  const readFor = async (sessionId: string): Promise<SessionsRead> => {
    for (;;) {
      const last = reading;
      const now = await last;
      if (!now.since.ended(sessionId)) {
        return now.read;
      }
      if (reading === last) {
        reading = readAll();
      }
    }
  };
  const failed: ConversationsKept["failed"] = [];
  /** `work` on the files of `one`, by what they are now; false, and said, when it fails. */
  const inTurn = <T extends Pick<StoredConversation, "sessionId">>(
    one: T,
    work: (one: T, now: SessionsRead) => Promise<boolean>
  ): Promise<boolean> =>
    withSession(one.sessionId, async () =>
      work(one, await readFor(one.sessionId))
    ).catch((error: unknown) => {
      failed.push({
        error: error instanceof Error ? error.message : String(error),
        sessionId: one.sessionId,
      });
      return false;
    });
  const heldOf = (sessionId: string, now: SessionsRead): string[] => {
    if (now.kept.failed !== undefined) {
      throw new Error(now.kept.failed);
    }
    return now.kept.index.get(sessionId) ?? [];
  };
  const stay = await listingRead(
    request.keep,
    (each) =>
      inTurn(each, (one, now) => keep(one, heldOf(one.sessionId, now), now)),
    AT_ONCE
  );
  const handing = (as: HandedBack, ones: readonly StoredConversation[]) =>
    listingRead(
      ones,
      (each) =>
        inTurn(each, async (one, now) => {
          const entries = heldOf(one.sessionId, now);
          if (entries.length === 0) {
            return false;
          }
          const configDir = await dirNow(one, entries, now);
          const slug = await slugIn(configDir, one.sessionId);
          await handBack(
            configDir,
            one.sessionId,
            { entries, slug },
            as,
            notThere(now.dirs.get(configDir))
          );
          return true;
        }),
      AT_ONCE
    );
  const released = [
    ...(await handing(
      "over",
      // Most were let go of long ago, and take no turn.
      request.over.filter(({ sessionId }) => read.kept.index.has(sessionId))
    )),
    ...(await handing("left", request.left)),
  ];
  const unsure: string[] = [];
  await listingRead(
    forgotten.map((sessionId) => ({ sessionId })),
    (each) =>
      inTurn(each, async ({ sessionId }, now) => {
        const became = await settleForgotten(
          sessionId,
          heldOf(sessionId, now),
          now
        );
        if (became === "unsure") {
          unsure.push(sessionId);
        }
        return true;
      }),
    AT_ONCE
  );
  return {
    ...looked,
    failed,
    kept: stay.filter(Boolean).length,
    released: released.filter(Boolean).length,
    ...(ran ? { unnamed: read.beside } : {}),
    unsure,
  };
};
