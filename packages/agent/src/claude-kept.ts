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
 * NOTHING HERE DELETES A CONVERSATION BUT THE PERSON'S DELETE ({@link
 * dropKept}). The hub says which stay and which are over
 * (`CONTROL_KEEP_CONVERSATIONS`); one it does not name, or a machine it
 * cannot reach, changes nothing. One that is over is put back whole first,
 * and only then loses its second name ({@link release}): Claude Code cleans
 * it up from there, by the period the person set.
 */
import { constants, type Stats } from "node:fs";
import {
  copyFile,
  link,
  lstat,
  open,
  readdir,
  rename,
  rm,
  rmdir,
  utimes,
} from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { errnoCode, isGone, unlessGone } from "@cawco/core/absent";
import { makeFolder } from "@cawco/core/folders";
import {
  claudeConfigDirs,
  keptClaudeDir,
  sessionConfigDir,
} from "@cawco/core/paths/claude";
import type {
  ConversationsKept,
  KeepConversationsRequest,
  StoredConversation,
} from "@cawco/core/session/controls";
import { DAY_MS } from "@cawco/core/time";
import { listingRead } from "./catalog-index";
import {
  indexConfigDir,
  type StoredRead,
  transcriptIn,
  withSession,
} from "./claude-entries";
import { provenAbsent } from "./conversation-store";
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

/** How much of two transcripts' beginnings is compared. A record's id and time are in its first line, so two conversations differ well within it. Ours. */
const HEAD_BYTES = 4096;

/** How long a running session's transcript goes unwritten before its running counts as a use of it ({@link used}). Ours: far inside Claude Code's 30 days, and long enough that a restart of what ran this week redates nothing. */
const USED_AFTER_MS = 7 * DAY_MS;

/** The files Claude Code itself takes away one by one as a session reads them: put back alone, an answer it read would be told again. */
const READ_ONCE = "mcp-tasks";

const at = (path: string): Promise<Stats | undefined> =>
  lstat(path).catch(unlessGone(undefined));

/** Whether two files are one, or one a copy of the other as it stands. */
const same = (one: Stats, other: Stats): boolean =>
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

/** The first {@link HEAD_BYTES} of the file at `path`, or as much of them as `length`. */
const headOf = async (path: string, length: number): Promise<Buffer> => {
  const file = await open(path, "r");
  try {
    const size = Math.min(HEAD_BYTES, length);
    const { buffer, bytesRead } = await file.read(
      Buffer.alloc(size),
      0,
      size,
      0
    );
    return buffer.subarray(0, bytesRead);
  } finally {
    await file.close();
  }
};

/** Whether the transcript at `now` is `was` gone on: as long at least, from the same beginning. */
const goesOnFrom = async (
  now: string,
  nowSize: number,
  was: string,
  wasSize: number
): Promise<boolean> =>
  nowSize >= wasSize &&
  (await headOf(now, wasSize)).equals(await headOf(was, wasSize));

/**
 * The file at `from` kept as `to`. One Claude Code replaced rather than
 * appended to is another file by now: its new one is taken. A transcript
 * that does not go on from the one kept (Claude Code began it again after a
 * sweep took the first from under it) leaves that one beside it, set aside
 * as Claude Code names one (`.superseded-<ms>`).
 */
const keepFile = async (
  from: string,
  to: string,
  transcript: boolean
): Promise<void> => {
  const here = await at(from);
  if (!here?.isFile()) {
    return;
  }
  const held = await at(to);
  if (held && same(here, held)) {
    return;
  }
  if (
    held &&
    transcript &&
    !(await goesOnFrom(from, here.size, to, held.size))
  ) {
    await rename(to, `${to}.superseded-${Math.trunc(held.mtimeMs)}`);
  }
  await staged(from, to, (made) => rename(made, to));
};

/** What is at `from`, a file or a folder with all in it, kept as `to`; a link is passed by, as Claude Code's sweep does. What a sweep takes meanwhile is kept already, or gone. */
const keepTree = async (
  from: string,
  to: string,
  transcript = false
): Promise<void> => {
  if (!(await at(from))?.isDirectory()) {
    await keepFile(from, to, transcript).catch(unlessGone(undefined));
    return;
  }
  for (const name of await readdir(from).catch(unlessGone<string[]>([]))) {
    await keepTree(join(from, name), join(to, name));
  }
};

/** The kept file `held` put at `to`, where nothing stands: never over what Claude Code has made there since. */
const putBack = async (
  held: string,
  to: string,
  dated: boolean
): Promise<void> => {
  if (await at(to)) {
    return;
  }
  await staged(held, to, async (made) => {
    try {
      await link(made, to);
    } catch (error) {
      if (errnoCode(error) === "EEXIST") {
        return;
      }
      if (!NO_LINK.has(errnoCode(error))) {
        throw error;
      }
      await rename(made, to);
    }
    if (dated) {
      const now = new Date();
      await utimes(to, now, now);
    }
  });
};

/** What is kept at `held`, a file or a folder, put at `to` wherever `to` lacks it. */
const putBackTree = async (
  held: string,
  to: string,
  dated: boolean
): Promise<void> => {
  const info = await at(held);
  if (!info?.isDirectory()) {
    await putBack(held, to, dated);
    return;
  }
  const standing = await at(to);
  for (const name of await readdir(held)) {
    if (!(standing && name === READ_ONCE && (await at(join(to, name))))) {
      await putBackTree(join(held, name), join(to, name), dated);
    }
  }
};

/** Whether `entry` (a path in a config dir) is session `sessionId`'s transcript itself, not its folder or a copy set aside. */
const isTranscript = (entry: string, sessionId: string): boolean =>
  basename(entry) === `${sessionId}.jsonl`;

const inProjects = (entry: string): boolean => entry.startsWith("projects/");

/** `entry` under the project folder `slug`, when it is one of a project's. */
const under = (entry: string, slug: string | undefined): string =>
  slug && inProjects(entry) ? join("projects", slug, basename(entry)) : entry;

/** What a session is put back whole for: to be used, or to be Claude Code's to clean up. */
type Purpose = "over" | "use";

/**
 * Session `sessionId` whole again in `configDir`, from what is kept of it
 * (`held`): its transcript with its folder and its other entries, each only
 * where it no longer stands. `slug`: the project folder its transcript
 * stands in now; none when a sweep took it. A folder a sweep takes whole is
 * put back only once it is gone: what a session took out of one that stands
 * stays out.
 *
 * For `use`, a stored output or a list counts from now, so the next sweep
 * leaves it, and the copies Claude Code set aside of a transcript that
 * stands stay where they are kept, as nothing reads them. The transcript
 * keeps its time.
 */
const complete = async (
  configDir: string,
  sessionId: string,
  { held, slug }: { held: readonly string[]; slug: string | undefined },
  purpose: Purpose
): Promise<void> => {
  const kept = keptClaudeDir();
  for (const entry of held) {
    const from = join(kept, entry);
    const own = join(configDir, entry);
    const to = (await at(own)) ? own : join(configDir, under(entry, slug));
    if (!inProjects(entry)) {
      if (!(await at(to))) {
        await putBackTree(from, to, purpose === "use");
      }
    } else if (basename(entry) === sessionId) {
      await putBackTree(from, to, purpose === "use");
    } else if (
      isTranscript(entry, sessionId) ||
      slug === undefined ||
      purpose === "over"
    ) {
      await putBack(from, to, false);
    }
  }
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
  const held = await keptOf(sessionId);
  const slug = await slugIn(configDir, sessionId);
  await complete(configDir, sessionId, { held, slug }, "use");
  await used(await transcriptIn(configDir, sessionId));
};

/** The project folders `entries` were kept in, gone where they are empty now. */
const dropEmpty = async (entries: readonly string[]): Promise<void> => {
  for (const folder of new Set(entries.filter(inProjects).map(dirname))) {
    await rmdir(join(keptClaudeDir(), folder)).catch((error: unknown) => {
      if (!(isGone(error) || errnoCode(error) === "ENOTEMPTY")) {
        throw error;
      }
    });
  }
};

/** What is kept of a session, `entries` in {@link keptClaudeDir}, let go of. */
const letGo = async (entries: readonly string[]): Promise<void> => {
  for (const entry of entries) {
    await removeTree(join(keptClaudeDir(), entry));
  }
  await dropEmpty(entries);
};

/** Everything kept of session `sessionId` deleted: the person deleted it, or it went to another machine whole. For a caller that holds the session's files. */
export const dropKept = async (sessionId: string): Promise<void> =>
  letGo(await keptOf(sessionId));

/** Every file config dir `dir` holds of conversation `sessionId` deleted, as it was `read`. */
const deleteIn = async (
  dir: string,
  sessionId: string,
  { index, stored }: StoredRead
): Promise<void> => {
  for (const entry of index.get(sessionId) ?? []) {
    await removeTree(join(dir, entry));
  }
  // One in a project folder that is a link is none of the entries.
  const linked = stored.has(sessionId)
    ? await transcriptIn(dir, sessionId)
    : null;
  if (linked) {
    await removeTree(join(dirname(linked), sessionId));
    await removeTree(linked);
  }
};

/**
 * Conversation `sessionId` deleted, as the person asked: every file of it in
 * every config dir here, and what is kept of it, so nothing brings it back.
 * `accountId`: the account whose dir it is in. Found in no dir, it is done
 * once that dir could have shown it, and waits while it can't
 * (conversation-store.ts).
 */
export const deleteConversation = (
  sessionId: string,
  accountId: string | null | undefined
): Promise<void> =>
  withSession(sessionId, async () => {
    const own =
      accountId === undefined ? undefined : sessionConfigDir({ accountId });
    const dirs = new Set([...claudeConfigDirs(), ...(own ? [own] : [])]);
    const read = await storeWork("claude.entries", {
      dirs: [...dirs],
      sessions: [sessionId],
    });
    for (const [dir, one] of read) {
      await deleteIn(dir, sessionId, one);
    }
    await dropKept(sessionId);
    const looks = [...read];
    if (!looks.some(([, { stored }]) => stored.has(sessionId))) {
      provenAbsent(
        "claude",
        looks
          .map(([dir, { failed, unread }]) => (dir === own ? unread : failed))
          .find((why) => why !== undefined)
      );
    }
  });

/** Session `one`, whose work is over, given back to Claude Code's clean-up: put back whole where a sweep took something, and only then let go of. Nothing where its dir was not read whole (`unread`): what is put into the folder of a disk that is away is not where it belongs. */
const release = async (
  one: StoredConversation,
  held: readonly string[],
  unread: string | undefined
): Promise<void> => {
  const configDir = sessionConfigDir(one);
  if (unread !== undefined) {
    throw new Error(unread);
  }
  const slug = await slugIn(configDir, one.sessionId);
  await complete(configDir, one.sessionId, { held, slug }, "over");
  await letGo(held);
};

/** What is kept of a conversation (`held`) kept under the project folder it is in now, `slug`, once it left the one it was kept under: its project's folder moved. What stands in its dir where it is kept (`standing`) stays. */
const followed = async (
  held: readonly string[],
  slug: string | undefined,
  standing: readonly string[]
): Promise<string[]> => {
  const kept = keptClaudeDir();
  const now: string[] = [];
  const left: string[] = [];
  for (const entry of held) {
    const to = standing.includes(entry) ? entry : under(entry, slug);
    if (to === entry || (await at(join(kept, to)))) {
      now.push(entry);
      continue;
    }
    await makeFolder(dirname(join(kept, to)), { mode: 0o700 });
    await rename(join(kept, entry), join(kept, to));
    now.push(to);
    left.push(entry);
  }
  await dropEmpty(left);
  return now;
};

/**
 * Session `one` kept: what stands of it in its dir (`standing`) by a second
 * name, and what a sweep took from under a transcript that stands, or that
 * runs, put back. Whether anything of its conversation is there to keep.
 */
const keep = async (
  one: KeepConversationsRequest["keep"][number],
  standing: readonly string[],
  held: readonly string[]
): Promise<boolean> => {
  const configDir = sessionConfigDir(one);
  const { sessionId } = one;
  const transcript = standing.find((entry) => isTranscript(entry, sessionId));
  const slug =
    transcript && (await at(join(configDir, transcript)))
      ? basename(dirname(transcript))
      : undefined;
  const now = await followed(held, slug, standing);
  for (const entry of standing) {
    await keepTree(
      join(configDir, entry),
      join(keptClaudeDir(), entry),
      isTranscript(entry, sessionId)
    );
  }
  if (slug || one.running) {
    await complete(configDir, sessionId, { held: now, slug }, "use");
  }
  const there =
    transcript ?? now.find((entry) => isTranscript(entry, sessionId));
  if (one.running && there) {
    await used(join(configDir, there));
  }
  return there !== undefined;
};

/** How many sessions are kept or let go of at once: each is a few files, and none waits on another. Ours. */
const AT_ONCE = 8;

/**
 * What the machine's dirs, as they were `read`, say of the conversations the
 * hub names, where it is not what the hub has marked (`one.gone`): `found`,
 * marked gone and there; `lost`, there no more. One is lost only by a look
 * that could have found it: its own dir read whole, and none of the others,
 * nor what is kept, failing to read. Any other is said nothing of.
 */
const lookedFor = (
  { keep: stay, over }: KeepConversationsRequest,
  read: ReadonlyMap<string, StoredRead>
): { found: string[]; lost: string[] } => {
  const dirs = [...read.values()];
  const readable = dirs.every((dir) => dir.failed === undefined);
  const found: string[] = [];
  const lost: string[] = [];
  for (const one of [...stay, ...over]) {
    const { gone, sessionId } = one;
    const there = dirs.some((dir) => dir.stored.has(sessionId));
    if (there && gone) {
      found.push(sessionId);
    } else if (!(there || gone) && readable) {
      const own = read.get(sessionConfigDir(one));
      if (own && own.unread === undefined) {
        lost.push(sessionId);
      }
    }
  }
  return { found, lost };
};

/**
 * The conversations the hub names kept or let go of, and what the machine
 * has of them ({@link CONTROL_KEEP_CONVERSATIONS}), each by itself: one that
 * fails says why and the rest go on. The dirs are read on the stores thread,
 * as a listing's walk of them is (catalog-index.ts), and each session's
 * files are held only while they are its turn.
 */
export const keepConversations = async (
  request: KeepConversationsRequest
): Promise<ConversationsKept> => {
  const kept = keptClaudeDir();
  const named = [...request.keep, ...request.over];
  const read = await storeWork("claude.entries", {
    // A deletion alone asks what is kept, and nothing of the dirs.
    dirs:
      named.length === 0
        ? [kept]
        : [
            ...new Set([
              kept,
              ...claudeConfigDirs(),
              ...named.map(sessionConfigDir),
            ]),
          ],
    sessions: [...request.deleted, ...named.map((one) => one.sessionId)],
  });
  const heldOf = (sessionId: string): string[] =>
    read.get(kept)?.index.get(sessionId) ?? [];
  const failed: ConversationsKept["failed"] = [];
  /** `work` on session `sessionId`'s files; false, and said, when it fails. */
  const done = (
    sessionId: string,
    work: () => Promise<boolean>
  ): Promise<boolean> =>
    withSession(sessionId, work).catch((error: unknown) => {
      failed.push({
        error: error instanceof Error ? error.message : String(error),
        sessionId,
      });
      return false;
    });
  const stay = await listingRead(
    request.keep,
    (one) =>
      done(one.sessionId, () =>
        keep(
          one,
          read.get(sessionConfigDir(one))?.index.get(one.sessionId) ?? [],
          heldOf(one.sessionId)
        )
      ),
    AT_ONCE
  );
  const over = request.over.filter((one) => heldOf(one.sessionId).length > 0);
  const deleted = request.deleted.filter((id) => heldOf(id).length > 0);
  const gone = await listingRead(
    [
      ...over.map((one) => ({
        sessionId: one.sessionId,
        work: () =>
          release(
            one,
            heldOf(one.sessionId),
            read.get(sessionConfigDir(one))?.unread
          ),
      })),
      ...deleted.map((sessionId) => ({
        sessionId,
        work: () => letGo(heldOf(sessionId)),
      })),
    ],
    ({ sessionId, work }) =>
      done(sessionId, async () => {
        await work();
        return true;
      }),
    AT_ONCE
  );
  return {
    ...lookedFor(request, read),
    failed,
    kept: stay.filter(Boolean).length,
    released: gone.filter(Boolean).length,
  };
};
