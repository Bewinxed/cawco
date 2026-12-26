/**
 * A file of the project's as Tune reads and writes it, by every reader and
 * writer here: its text with no byte order mark, which a parser may drop
 * before it counts (PostCSS, Svelte's compiler) or count as a character of
 * the first line (Vue's, Babel), so an offset of one is an offset of all;
 * and the mark, which a write puts back.
 */
import { readFileSync, statSync, writeFileSync } from "node:fs";

const BYTE_ORDER_MARK = "﻿";

/** `text` with no byte order mark. */
export const unmarked = (text: string): string =>
  text.startsWith(BYTE_ORDER_MARK) ? text.slice(1) : text;

/** File `file`'s text. */
export const sourceText = (file: string): string =>
  unmarked(readFileSync(file, "utf8"));

const LINE_END = /\r?\n/gu;

/** `made`, to go in `text` at `at`, its lines ended as the line there is (`\r\n` in a file saved on Windows). */
export function endedAs(text: string, at: number, made: string): string {
  const next = text.indexOf("\n", at);
  const end = next === -1 ? text.lastIndexOf("\n") : next;
  return made.replace(LINE_END, text[end - 1] === "\r" ? "\r\n" : "\n");
}

/** A file's inode, size and change time; null when there is none. An atomic write (a new file renamed over it) is a new inode. The change time, never the modification time: a copy or an extraction sets that one back to what it was, and nothing sets this one. */
export const fileStamp = (file: string): string | null => {
  const at = statSync(file, { throwIfNoEntry: false });
  return at ? `${at.ino}:${at.size}:${at.ctimeMs}` : null;
};

/** `out` written as file `file`'s text, in place of `text` as it was read ({@link sourceText}); whether it was: not where the file changed since. */
export function writeSource(file: string, text: string, out: string): boolean {
  const stands = readFileSync(file, "utf8");
  if (unmarked(stands) !== text) {
    return false;
  }
  if (out !== text) {
    const mark = stands.slice(0, stands.length - text.length);
    writeFileSync(file, `${mark}${out}`);
  }
  return true;
}
