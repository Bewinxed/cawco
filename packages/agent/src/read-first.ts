/**
 * WHAT A DELEGATE HAS READ BEFORE ITS WORK LANDS: which files CawCo put back
 * in its folder workspace. It may have dropped or changed some of them since,
 * and a landing takes the workspace as it stands. The words go with its next
 * command, as any notice does (boundary/tell.ts). A landing asked for before
 * that lands nothing and answers them ({@link readBefore}); the next one
 * lands. So the delegate reads them once, whichever comes first.
 *
 * An answer may be lost with the hub, so what one said counts as read only
 * once the hub has it. The record is in the workspace's state dir, and goes
 * into its carry when it is put away before.
 */
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { unlessGone } from "@cawco/core/absent";
import { workspaceStateDir } from "@cawco/core/paths/workspace";
import { readRecord, writeStateFile } from "@cawco/core/state-file";
import { z } from "zod";
import { noticeOf, takeNotice } from "./boundary/state";
import { tell } from "./boundary/tell";
import { READ_FIRST } from "./carry";

const ReadFirstSchema = z.object({
  /** The last landing's answer that said some of them, and the one the hub had before it, which the landing after goes on from. */
  answered: z
    .object({ before: z.string().nullable(), id: z.string() })
    .optional(),
  /** Each told and not known to be read, with the answer that said it, if one has. */
  lines: z.array(z.object({ answer: z.string().optional(), text: z.string() })),
});
type ReadFirst = z.infer<typeof ReadFirstSchema>;

const recordIn = (dir: string): string => join(dir, READ_FIRST);
const recordOf = async (dir: string): Promise<ReadFirst> =>
  (await readRecord(recordIn(dir), ReadFirstSchema)) ?? { lines: [] };
const note = (id: string, record: ReadFirst): Promise<void> =>
  writeStateFile(recordIn(workspaceStateDir(id)), JSON.stringify(record));

/** Tells workspace `id`'s delegate `line`, which it is to have read before its work lands. */
export const tellFirst = async (id: string, line: string): Promise<void> => {
  const { answered, lines } = await recordOf(workspaceStateDir(id));
  await note(id, { answered, lines: [...lines, { text: line }] });
  await tell(id, line);
};

/** Those of `lines` the delegate has not read, as far as anyone knows: said by an answer the hub does not have (`heard`, the last it has), or in the notice no command has shown yet. */
const unread = async (
  id: string,
  lines: ReadFirst["lines"],
  heard: string | null
): Promise<ReadFirst["lines"]> => {
  const notice = await readFile(noticeOf(id), "utf8").catch(unlessGone(""));
  return lines.filter(({ answer, text }) =>
    answer === undefined ? notice.includes(text) : answer !== heard
  );
};

/** What starts each line of a notice (boundary/tell.ts). */
const SAID_BY = /^cawco: /u;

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
  const { answered, lines } = await recordOf(workspaceStateDir(id));
  const before = answered && answered.id === heard ? answered.before : heard;
  const open = await unread(id, lines, heard);
  if (open.length === 0 || !sends) {
    if (lines.length > 0 && open.length === 0) {
      await note(id, { answered, lines: [] });
    }
    return { heard: before };
  }
  const answer = randomBytes(8).toString("hex");
  // All a command would have shown goes with it, and is on record before it is taken.
  const notice = await readFile(noticeOf(id), "utf8").catch(unlessGone(""));
  const said = [
    ...new Set([
      ...open.map(({ text }) => text),
      ...notice
        .split("\n")
        .filter(Boolean)
        .map((line) => line.replace(SAID_BY, "")),
    ]),
  ];
  await note(id, {
    answered: { before, id: answer },
    lines: said.map((text) => ({ answer, text })),
  });
  await takeNotice(id);
  return { first: { answer, lines: said }, heard: before };
};

/** What workspace `id`'s delegate was told and has not read, in its new carry `carry` too. */
export const keepUnread = async (id: string, carry: string): Promise<void> => {
  const { lines } = await recordOf(workspaceStateDir(id));
  const open = await unread(id, lines, null);
  if (open.length > 0) {
    await writeStateFile(
      recordIn(carry),
      JSON.stringify({
        lines: open.map(({ text }) => ({ text })),
      } satisfies ReadFirst)
    );
  }
};

/** What the carry `carry` says was not read, told to the delegate of workspace `id`, made again from it. */
export const tellUnread = async (id: string, carry: string): Promise<void> => {
  for (const { text } of (await recordOf(carry)).lines) {
    await tellFirst(id, text);
  }
};
