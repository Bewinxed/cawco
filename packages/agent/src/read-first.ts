/**
 * WHAT A DELEGATE HAS READ BEFORE ITS WORK LANDS: which files CawCo put back
 * in its folder workspace. It may have dropped or changed some of them since,
 * and a landing takes the workspace as it stands. The words go with its next
 * command, as any notice does (boundary/tell.ts). That a command showed them
 * says nothing of whether they were read: a delegate reads what its commands
 * print once its turn's calls are over, and one of those may be the hand-in.
 * So the first landing asked for lands nothing and answers them
 * ({@link readBefore}), and the next one lands.
 *
 * An answer may be lost with the hub, so what one said counts as read only
 * once the hub has it. The record is in the workspace's state dir, and goes
 * into its carry when it is put away before.
 *
 * A line says only what still is as it was put back (put-back.ts): once the
 * delegate has seen to all of it, nothing asks for it any more, and what is left
 * to say, where other versions lie, goes with its finished landing if no
 * command has shown it ({@link newsSaid}). That it was
 * shown is kept beside it: a workspace put away and made again since tells it no
 * more ({@link tellUnread}), and the landing asks for it all the same. One
 * that no one knows to have been shown is told again.
 *
 * Words that count more files than they name say where all are listed
 * ({@link listOf}): in the workspace's scratch dir, as its delegate reads
 * nothing of a carry.
 */
import { randomBytes } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { errnoCode } from "@cawco/core/absent";
import { makeFolder } from "@cawco/core/folders";
import { pathWords } from "@cawco/core/path-words";
import {
  workspaceScratchDir,
  workspaceStateDir,
} from "@cawco/core/paths/workspace";
import { readRecord, writeStateFile } from "@cawco/core/state-file";
import { z } from "zod";
import { addNotice, noticeTaken, waitingNotice } from "./boundary/state";
import { tell } from "./boundary/tell";
import { READ_FIRST } from "./carry";
import { readLayer } from "./layer";
import {
  backLine,
  isNews,
  listOf,
  type PutBack,
  PutBackSchema,
  pathsBack,
  stamped,
  standing,
} from "./put-back";

const ReadFirstSchema = z.object({
  /** The last landing's answer that said some of them, and the one the hub had before it, which the landing after goes on from. */
  answered: z
    .object({ before: z.string().nullable(), id: z.string() })
    .optional(),
  /** Each told and not known to be read, with the answer that said it, if one has. */
  lines: z.array(
    z.object({
      /** Every path it is about, where it names a file that lists them. */
      all: z.array(z.string()).optional(),
      answer: z.string().optional(),
      /** What it says was put back, so that it is said again as it is by then. */
      back: PutBackSchema.optional(),
      /** A command showed it, in this workspace or before it was put away. */
      shown: z.literal(true).optional(),
      text: z.string(),
      /** No command showed it, as far as is known, though the workspace's notice hasn't it: it isn't there yet, or an answer took it from there. */
      untold: z.literal(true).optional(),
    })
  ),
});
type ReadFirst = z.infer<typeof ReadFirstSchema>;
type Line = ReadFirst["lines"][number];

const recordIn = (dir: string): string => join(dir, READ_FIRST);
const recordOf = async (dir: string): Promise<ReadFirst> =>
  (await readRecord(recordIn(dir), ReadFirstSchema)) ?? { lines: [] };
const note = (id: string, record: ReadFirst): Promise<void> =>
  writeStateFile(recordIn(workspaceStateDir(id)), JSON.stringify(record));

/** Every one of `paths` in {@link listOf} them, for workspace `id`'s delegate, where words don't name them all. */
const listed = async (
  id: string,
  paths: readonly string[]
): Promise<Pick<Line, "all">> => {
  const list = listOf(id, paths);
  if (list === undefined) {
    return {};
  }
  // Gone where a put-away was cut short.
  await makeFolder(workspaceScratchDir(id));
  // Made anew or not at all: a workspace writes its scratch dir, and a link it has there leads nowhere for this.
  await writeFile(list, `${paths.map(pathWords).join("\n")}\n`, {
    flag: "wx",
  }).catch((error: unknown) => {
    if (errnoCode(error) !== "EEXIST") {
      throw error;
    }
  });
  return { all: [...paths] };
};

/** `line` as what its delegate finds in workspace `id` now ({@link standing}); undefined once it has seen to all of it. One that says nothing of what was put back stays as it is. */
const asItStands = async (
  id: string,
  { back, ...line }: Line
): Promise<Line | undefined> => {
  const layer = back && (await readLayer(id));
  if (!layer) {
    return { ...line, ...(back ? { back } : {}) };
  }
  const still = await standing(layer, back);
  const text = backLine(id, still);
  if (text === "") {
    return;
  }
  const { all: _, ...rest } = line;
  return {
    ...rest,
    ...(await listed(id, pathsBack(still))),
    back: still,
    text,
  };
};

/** Tells workspace `id`'s delegate `line`, which it is to have read before its work lands. */
const tellLine = async (id: string, line: Line): Promise<void> => {
  const { answered, lines } = await recordOf(workspaceStateDir(id));
  const { untold: _, ...told } = line;
  await note(id, { answered, lines: [...lines, { ...told, untold: true }] });
  await tell(id, line.text);
  await note(id, { answered, lines: [...lines, told] });
};

/** Tells workspace `id`'s delegate of `back`, just put there, which it is to have read before its work lands; nothing where there is nothing to say. */
export const tellBack = async (id: string, back: PutBack): Promise<void> => {
  const text = backLine(id, back);
  if (text) {
    const layer = await readLayer(id);
    await tellLine(id, {
      ...(await listed(id, pathsBack(back))),
      back: layer ? await stamped(layer, back) : back,
      text,
    });
  }
};

/** Those of `lines` the delegate has not read, as far as anyone knows: said by no answer yet, or by one the hub does not have (`heard`, the last it has). */
const unread = (
  lines: ReadFirst["lines"],
  heard: string | null
): ReadFirst["lines"] => lines.filter(({ answer }) => answer !== heard);

/** Whether a command showed `line`; `waiting` is what no command has (state.ts `waitingNotice`). */
const isShown = ({ shown, text, untold }: Line, waiting: string): boolean =>
  shown || !(untold || waiting.includes(text));

/** What starts each line of a notice (boundary/tell.ts). */
const SAID_BY = /^cawco: /u;

/** The lines of the notice `text` that say none of `told`: what is still so of those is said as it is now. */
const others = (text: string, told: readonly Line[]): string[] =>
  text
    .split("\n")
    .filter(Boolean)
    .map((line) => line.replace(SAID_BY, ""))
    .filter((line) => !told.some((one) => one.text === line));

/** Whether the first landing asked for is held back for `line`; else it is news at most (put-back.ts `isNews`). */
const holds = ({ back }: Line): boolean => !(back && isNews(back));

/** What workspace `id`'s delegate has not read of `told`, as it stands now: but for the news a command showed, which no one need say again. */
const openOf = async (id: string, told: readonly Line[]): Promise<Line[]> => {
  const waiting = await waitingNotice(id);
  const open: Line[] = [];
  for (const one of told) {
    const now = await asItStands(id, one);
    const wasShown = isShown(one, waiting);
    if (now && (holds(now) || !wasShown)) {
      open.push({ ...now, ...(wasShown ? { shown: true } : {}) });
    }
  }
  return open;
};

/** Workspace `id`'s record with `open` for the lines `told` it had, and its notice so where it says one of those in words that no longer hold. */
const sayAnew = async (
  id: string,
  { answered, lines: told }: ReadFirst,
  open: readonly Line[]
): Promise<void> => {
  const waiting = await waitingNotice(id);
  const isStale = told.some(
    ({ text }) =>
      waiting.includes(text) && !open.some((one) => one.text === text)
  );
  if (!isStale) {
    await note(id, { answered, lines: [...open] });
    return;
  }
  const unshown = open.filter(({ shown }) => !shown);
  await note(id, {
    answered,
    lines: open.map((one) => (one.shown ? one : { ...one, untold: true })),
  });
  const taken = await noticeTaken(id);
  const lines = [
    ...others(taken.text, told),
    ...unshown.map(({ text }) => text),
  ];
  if (lines.length > 0) {
    await addNotice(id, lines.map((line) => `cawco: ${line}\n`).join(""));
  }
  await taken.done();
  await note(id, {
    answered,
    lines: open.map(({ untold: _, ...line }) => line),
  });
};

/**
 * What workspace `id`'s delegate reads before its work lands: the words, and
 * the id they are answered with; none once it has read them. `heard` is the
 * last answer the hub has, and what comes back the one of a landing, which
 * the landing goes on from. A hub that does not send words back (`sends`)
 * would take them for a landing with nothing in it, so it is given none.
 */
export const readBefore = async (
  id: string,
  heard: string | null,
  sends: boolean
): Promise<{
  first?: { answer: string; lines: string[] };
  heard: string | null;
}> => {
  const record = await recordOf(workspaceStateDir(id));
  const { answered, lines: told } = record;
  const before = answered && answered.id === heard ? answered.before : heard;
  const open = await openOf(id, unread(told, heard));
  if (!open.some(holds)) {
    if (told.length > 0) {
      await sayAnew(id, record, open);
    }
    return { heard: before };
  }
  if (!sends) {
    return { heard: before };
  }
  const answer = randomBytes(8).toString("hex");
  // All a command would have shown goes with it, and is on record before it is gone from there.
  const notice = await noticeTaken(id);
  const said = [
    ...new Set([...open.map(({ text }) => text), ...others(notice.text, told)]),
  ];
  await note(id, {
    answered: { before, id: answer },
    lines: said.map((text) => {
      const line = open.find((one) => one.text === text) ?? { text };
      return { ...line, ...(line.shown ? {} : { untold: true }), answer };
    }),
  });
  await notice.done();
  return { first: { answer, lines: said }, heard: before };
};

/** The news workspace `id`'s delegate was not shown, which the answer `answer` of its finished landing says ({@link readBefore}): said again until the hub has that one. */
export const newsSaid = async (
  id: string,
  answer: string | undefined
): Promise<string[]> => {
  const { answered, lines } = await recordOf(workspaceStateDir(id));
  const waiting = await waitingNotice(id);
  const isUnsaid = (line: Line): boolean =>
    !(holds(line) || isShown(line, waiting));
  const news = lines.filter(isUnsaid);
  if (news.length > 0) {
    await note(id, {
      answered,
      lines: lines.map((line) => (isUnsaid(line) ? { ...line, answer } : line)),
    });
  }
  return news.map(({ text }) => text);
};

/** What workspace `id`'s delegate was told and has not read, in its new carry `carry` too, with whether it was shown it. */
export const keepUnread = async (id: string, carry: string): Promise<void> => {
  const { lines } = await recordOf(workspaceStateDir(id));
  // News that a finished landing said is said.
  const open = lines.filter((line) => holds(line) || !line.answer);
  if (open.length === 0) {
    return;
  }
  const waiting = await waitingNotice(id);
  await writeStateFile(
    recordIn(carry),
    JSON.stringify({
      lines: open.map(({ answer: _, shown, untold, ...line }) => ({
        ...line,
        ...(isShown({ ...line, shown, untold }, waiting)
          ? { shown: true }
          : {}),
      })),
    } satisfies ReadFirst)
  );
};

/** What the carry `carry` says was not read, for the first landing of workspace `id`, made again from it, as it stands there; told to its delegate only where it was not shown before. */
export const tellUnread = async (id: string, carry: string): Promise<void> => {
  for (const one of (await recordOf(carry)).lines) {
    const now = await asItStands(id, one);
    if (!now || (now.shown && !holds(now))) {
      continue;
    }
    // Its list went with the scratch dir.
    await listed(id, now.all ?? []);
    if (now.shown) {
      const { answered, lines } = await recordOf(workspaceStateDir(id));
      await note(id, { answered, lines: [...lines, now] });
    } else {
      await tellLine(id, now);
    }
  }
};
