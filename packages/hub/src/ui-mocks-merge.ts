/**
 * THE ONE RULE FOR A STORY FILE TWO SIDES CHANGED (core ui-mocks.ts): what
 * stands of it, for a landing against the project's folder (ui-mocks.ts) and
 * for a workspace taken past the move that took them out of git
 * (scripts/codemods/lib/story-files-carry.ts). Text is merged from the
 * version both were made from, an overlap `marked` for whoever's work it is
 * to go through; nothing else waits for anyone, a `note` saying which side
 * stands: a change over a deletion, whichever side made it, and of a file
 * that is no text this work's, the folder's history keeping the other.
 */
import { uiMocksWords } from "@cawco/core/words/ui-mocks";
import { mergeMarked } from "./proposal-base";

const LANDED = "landed";
const YOURS = "yours";
/** A file as {@link mergeMarked} left it, not yet gone through. */
const MARKED = new RegExp(`^<{7} ${LANDED}$[^]*^>{7} ${YOURS}$`, "mu");

/** Whether two files are one: null and undefined, no file, are each other. */
export const same = (
  one: Uint8Array | null | undefined,
  other: Uint8Array | null | undefined
): boolean =>
  one && other ? Buffer.compare(one, other) === 0 : !(one || other);

/** `bytes` as text; undefined for what git calls binary, or no UTF-8. */
const textOf = (bytes: Uint8Array): string | undefined => {
  if (bytes.includes(0)) {
    return;
  }
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
      bytes
    );
  } catch {
    // Not UTF-8: nothing to merge by line.
  }
};

/** Whether `bytes` still holds both versions of a change, marked. */
export const isMarked = (bytes: Uint8Array): boolean =>
  MARKED.test(textOf(bytes) ?? "");

/** What stands of a file `mine` changed from `base()`, which `is` may have changed too (`still`: it has not); null for none. */
export const meeting = async (
  mine: Uint8Array | null,
  is: Uint8Array | null,
  { base, still }: { base: () => Promise<string | undefined>; still: boolean }
): Promise<{ marked?: true; note?: string; to: Uint8Array | null }> => {
  if (same(mine, is) || still) {
    return { to: mine };
  }
  if (!(mine && is)) {
    return { note: uiMocksWords.overDeletion, to: mine ?? is };
  }
  const [yours, landed] = [textOf(mine), textOf(is)];
  if (yours === undefined || landed === undefined) {
    return { note: uiMocksWords.overOther, to: mine };
  }
  const { clean, text } = await mergeMarked(
    landed,
    (await base()) ?? "",
    yours,
    { now: LANDED, proposed: YOURS }
  );
  return { to: Buffer.from(text), ...(clean ? {} : { marked: true }) };
};
