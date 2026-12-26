import type { Pin } from "@cawco/core/comments/model";
import { readAs } from "../find/mention.svelte";

/**
 * How a Comments rail row marks what a search found it by (CommentRail,
 * PinRow): `marked` is the query's words (core find-match `parse` tokens).
 */

/** A word: the runs a row's text is split into to mark the query's words. */
const WORD_AT = /([\p{L}\p{N}]+)/u;
/** How far into a line a match may stand before the line starts near it instead, characters. Our call: under a line of the rail. */
const HIT_LEAD = 40;

/**
 * A row's words, each word of the query marked in the selection ink: the
 * runs between the hits joined into one text each, so the row's name reads
 * as its words do, spaces and all.
 */
export function segments(
  text: string,
  marked: readonly string[]
): { text: string; hit: boolean }[] {
  if (marked.length === 0) {
    return [{ text, hit: false }];
  }
  const runs: { text: string; hit: boolean }[] = [];
  for (const part of text.split(WORD_AT).filter(Boolean)) {
    const hit = marked.some((word) => part.toLowerCase().startsWith(word));
    const last = runs.at(-1);
    if (last && !last.hit && !hit) {
      last.text += part;
    } else {
      runs.push({ text: part, hit });
    }
  }
  return runs;
}

/** Where the query's first word starts in `text`, as a row marks it (a word starting with it); -1 for none. */
function firstHit(text: string, marked: readonly string[]): number {
  let at = 0;
  for (const part of text.split(WORD_AT)) {
    if (marked.some((word) => part.toLowerCase().startsWith(word))) {
      return at;
    }
    at += part.length;
  }
  return -1;
}

/** `text`, starting a few words before its first match when that stands further in than a clamped line shows. */
export function aroundHit(text: string, marked: readonly string[]): string {
  const at = firstHit(text, marked);
  if (at <= HIT_LEAD) {
    return text;
  }
  const from = text.lastIndexOf(" ", at - HIT_LEAD / 2);
  return `…${text.slice(from > 0 ? from + 1 : at)}`;
}

/**
 * What a row's words line says: the comment's first words, or, while a
 * search finds the comment by words further in (in them past what two
 * lines show, or in a reply), the passage holding the first match, so
 * every row a search shows marks what it was found by.
 */
export function wordsOf(
  pin: Pin,
  first: string,
  marked: readonly string[]
): string {
  if (marked.length === 0) {
    return first;
  }
  // Searched as they read: a thing named is its title, never its address.
  const said = [first, ...pin.thread.map((entry) => entry.text)].map(readAs);
  const holding = said.find((words) => firstHit(words, marked) >= 0);
  return holding === undefined ? first : aroundHit(holding, marked);
}
