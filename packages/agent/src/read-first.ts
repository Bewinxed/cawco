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
 * Words that count more files than they name say where all are listed
 * ({@link listOf}): in the workspace's scratch dir, as its delegate reads
 * nothing of a carry.
 */
import { createHash, randomBytes } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { errnoCode, unlessGone } from "@cawco/core/absent";
import { makeFolder } from "@cawco/core/folders";
import { pathWords } from "@cawco/core/path-words";
import {
  workspaceScratchDir,
  workspaceStateDir,
} from "@cawco/core/paths/workspace";
import { readRecord, writeStateFile } from "@cawco/core/state-file";
import { z } from "zod";
import { noticeOf, takeNotice } from "./boundary/state";
import { tell } from "./boundary/tell";
import { READ_FIRST } from "./carry";
import { NAMED } from "./carry-back";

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
      text: z.string(),
    })
  ),
});
type ReadFirst = z.infer<typeof ReadFirstSchema>;

const recordIn = (dir: string): string => join(dir, READ_FIRST);
const recordOf = async (dir: string): Promise<ReadFirst> =>
  (await readRecord(recordIn(dir), ReadFirstSchema)) ?? { lines: [] };
const note = (id: string, record: ReadFirst): Promise<void> =>
  writeStateFile(recordIn(workspaceStateDir(id)), JSON.stringify(record));

/** Where workspace `id`'s delegate finds all of `paths`, a line each, when they are more than words name (carry-back.ts `everyName`); undefined when those name them all. The same paths are in the same file, so words said again name it still. */
export const listOf = (
  id: string,
  paths: readonly string[]
): string | undefined => {
  if (paths.length <= NAMED) {
    return;
  }
  const of = createHash("sha256").update(paths.join("\0")).digest("hex");
  return join(workspaceScratchDir(id), `back-${of.slice(0, 8)}.txt`);
};

/** Tells workspace `id`'s delegate `line`, about `paths`, which it is to have read before its work lands. */
export const tellFirst = async (
  id: string,
  line: string,
  paths: readonly string[]
): Promise<void> => {
  const list = listOf(id, paths);
  if (list !== undefined) {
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
  }
  const { answered, lines } = await recordOf(workspaceStateDir(id));
  const said = { ...(list ? { all: [...paths] } : {}), text: line };
  await note(id, { answered, lines: [...lines, said] });
  await tell(id, line);
};

/** Those of `lines` the delegate has not read, as far as anyone knows: said by no answer yet, or by one the hub does not have (`heard`, the last it has). */
const unread = (
  lines: ReadFirst["lines"],
  heard: string | null
): ReadFirst["lines"] => lines.filter(({ answer }) => answer !== heard);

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
  const open = unread(lines, heard);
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
    lines: said.map((text) => ({
      ...lines.find((one) => one.text === text),
      answer,
      text,
    })),
  });
  await takeNotice(id);
  return { first: { answer, lines: said }, heard: before };
};

/** What workspace `id`'s delegate was told and has not read, in its new carry `carry` too. */
export const keepUnread = async (id: string, carry: string): Promise<void> => {
  const { lines } = await recordOf(workspaceStateDir(id));
  const open = unread(lines, null);
  if (open.length > 0) {
    await writeStateFile(
      recordIn(carry),
      JSON.stringify({
        lines: open.map(({ answer: _, ...line }) => line),
      } satisfies ReadFirst)
    );
  }
};

/** What the carry `carry` says was not read, told to the delegate of workspace `id`, made again from it. */
export const tellUnread = async (id: string, carry: string): Promise<void> => {
  for (const { all = [], text } of (await recordOf(carry)).lines) {
    await tellFirst(id, text, all);
  }
};
