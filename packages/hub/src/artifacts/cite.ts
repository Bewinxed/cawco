/**
 * How `record_pick` reads the person's words it cites, for a decision card
 * (service.ts `cite`) and for a question (ask-closes.ts `record`): the
 * message a ref names, and whether a quote stands in what he wrote.
 */

import { refParts } from "@cawco/core/find";
import type { PersonSaid, SaidRef } from "../db/sends";

/**
 * What a message ref names: a find hit's ref
 * (`<conversation>#<record>@<when>`, each id whole or its handle, as find
 * prints it), or a message's own id (a send's uuid, its harness's id).
 */
const saidRef = (ref: string): SaidRef =>
  refParts(ref.trim()) ?? { record: ref.trim() };

const SPACES = /\s+/gu;

/** Words as they compare: one form of each character, every run of space one space. */
const plain = (words: string): string =>
  words.normalize("NFC").replace(SPACES, " ").trim();

/**
 * Whether `quote` stands in `text` as he wrote it: the same words in the
 * same order, line breaks and runs of space read as one space. Case and
 * punctuation count, so a quote is his words, never a paraphrase.
 */
export const quoteIn = (quote: string, text: string): boolean => {
  const wanted = plain(quote);
  return wanted.length > 0 && plain(text).includes(wanted);
};

/**
 * The message of the person's that `ref` cites for `quote`: of those `said`
 * finds by it (db sends.ts `personSaidBy`), the first the quote stands in.
 * `unsaid` when the ref names nothing he sent; `unquoted` when it does and
 * the quote is not in it.
 */
export const citedSaid = (
  ref: string,
  quote: string,
  said: (named: SaidRef) => PersonSaid[]
): PersonSaid | "unquoted" | "unsaid" => {
  const found = said(saidRef(ref));
  return (
    found.find((one) => quoteIn(quote, one.text)) ??
    (found.length > 0 ? "unquoted" : "unsaid")
  );
};
