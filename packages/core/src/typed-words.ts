/**
 * What the person typed or picked on a page, kept on their device from the
 * moment they did until the hub holds it, so a page that goes at any moment
 * (a reload, a closed tab, a browser killed, the hub away) loses none of it.
 *
 * A page's own origin keeps nothing between loads: each load stands on
 * another (core page-writes.ts). So the page's worker hands each change to
 * the dashboard that frames it, on a channel of their own, and the dashboard
 * keeps it on disk (dashboard preview/typed-words.ts), one record a field and
 * a load. The next load's worker is handed what earlier loads left, and once
 * it holds the hub's doc puts each back ({@link putBack}): over what it was
 * typed over, as the page writes it; never over what was written since. Words
 * that can't go back become an unsent comment ({@link draftOf}).
 *
 * The channel stands between the dashboard and the worker alone, which no
 * script of the page's reaches:
 *
 * 1. the overlay's witness, before any script of the page's runs, says
 *    {@link KEEPS_ASKED} with a word of its own no one can guess;
 * 2. the dashboard takes the first such word of each load it made and answers
 *    {@link KEEPER} with a port, which the witness takes before the page
 *    hears it and hands to the worker;
 * 3. the worker says that word on the port, so a document a script put in
 *    the page's place, which never knew it, is given nothing and believed in
 *    nothing.
 */
import type { ChoiceEntry } from "./choices";
import { newId, type Pin } from "./comments/model";
import type { UnsentDraft } from "./unsent-words";
import { typedWords } from "./words/typed-words";

/** The witness's first word to the window above it. */
export const KEEPS_ASKED = "cawco:keeps";
/** The dashboard's answer, with the port. */
export const KEEPER = "cawco:keeper";

/** One field as the person left it, not known to be the hub's. */
export interface TypedRecord {
  /** The field's entry as the page keeps it, or will once typing rests. */
  entry: ChoiceEntry;
  /** Its key in the page's `state`. */
  field: string;
  /** What it is on the page, in the page's words. */
  label: string;
  /** When each entry this page wrote under it since `was` was written: the hub may hold any of them. */
  since: string[];
  /** What the hub held under it, as this page last knew. */
  was: ChoiceEntry | null;
}

/** One an earlier load left, by the name the dashboard keeps it under. */
export interface LeftRecord {
  id: string;
  record: TypedRecord;
}

/** What the worker says on the port. */
export type ToKeeper =
  /** The witness's word: the first thing said. */
  | { own: string }
  /** The field as it stands now, in place of what this load said of it before. */
  | { keep: TypedRecord }
  /** The hub holds all of this load's `field`. */
  | { settled: string }
  /** The hub would not keep this load's `field`: its words are his to say again. */
  | { refused: string }
  /** An earlier load's is over: put back, or held by the hub all along. */
  | { over: string }
  /** An earlier load's can't go back: these are its words. */
  | { id: string; words: string };

/** What the dashboard says on it: what earlier loads left. */
export interface FromKeeper {
  left: LeftRecord[];
}

/** An entry's answer: his pick, or his own words in place of one. */
const answerOf = (entry: ChoiceEntry | null) => ({
  options: entry?.options ?? [],
  own: entry?.ownWords ? entry.note : null,
});
const noteOf = (entry: ChoiceEntry | null): string | null =>
  entry && !entry.ownWords ? entry.note : null;
const keptValue = (entry: ChoiceEntry | null): unknown => entry?.value ?? null;

const same = (a: unknown, b: unknown): boolean =>
  JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Whether two entries say the same of the person. */
export const sameSaid = (
  a: ChoiceEntry | null,
  b: ChoiceEntry | null
): boolean =>
  same(answerOf(a), answerOf(b)) &&
  same(noteOf(a), noteOf(b)) &&
  same(keptValue(a), keptValue(b));

/** A kept value as words: a text as it is, a page's dials a line each. */
const valueWords = (value: unknown, at = ""): string[] => {
  if (value === null || value === undefined || value === "") {
    return [];
  }
  if (typeof value !== "object") {
    return [at ? `${at}: ${String(value)}` : String(value)];
  }
  return Object.entries(value).flatMap(([key, one]) =>
    valueWords(one, at ? `${at} ${key}` : key)
  );
};

/** What `record` says that the hub didn't hold, in words: what he wrote, and what he picked; "" for nothing. */
export const wordsOf = ({ entry, was }: TypedRecord): string => {
  const answer = answerOf(entry);
  const picked =
    answer.options.length > 0 && !same(answer, answerOf(was))
      ? [typedWords.picked(answer.options)]
      : [];
  const wrote = [
    same(answer.own, answerOf(was).own) ? null : answer.own,
    same(noteOf(entry), noteOf(was)) ? null : noteOf(entry),
  ].flatMap((one) => one ?? []);
  const value = same(keptValue(entry), keptValue(was))
    ? []
    : valueWords(keptValue(entry));
  return [...picked, ...wrote, ...value].join("\n");
};

/** What becomes of a record: written as `entry` (null when the hub holds it already), and `words` of it that can't go back. */
export interface PutBack {
  entry: ChoiceEntry | null;
  words: string;
}

/**
 * What becomes of `record` over `now`, what the hub holds under its field.
 * `gone`: the page has the field no more. `sentAt`: when he last sent the
 * page himself; sent since he typed, it went without this, so it is his to
 * say again, never put back as though it had gone.
 *
 * His pick, his note and his value each go back apart, where the hub holds
 * what he changed it from. One changed since stands, and his words beside it
 * are what can't go back; an older pick is let go for the newer.
 */
export const putBack = (
  record: TypedRecord,
  now: ChoiceEntry | null,
  { gone, sentAt }: { gone: boolean; sentAt: string | null }
): PutBack => {
  const { entry } = record;
  if (sameSaid(entry, now)) {
    return { entry: null, words: "" };
  }
  if (gone || (sentAt !== null && sentAt > entry.at)) {
    return { entry: null, words: wordsOf(record) };
  }
  // One of this page's own the hub took, though its answer never came.
  const was = now && record.since.includes(now.at) ? now : record.was;
  const lost: string[] = [];
  const pick = <Part>(
    of: (one: ChoiceEntry | null) => Part,
    words: (one: Part) => string
  ): Part => {
    const [mine, base, held] = [of(entry), of(was), of(now)];
    if (same(mine, base) || same(mine, held)) {
      return held;
    }
    if (same(base, held)) {
      return mine;
    }
    lost.push(words(mine));
    return held;
  };
  let answer = pick(answerOf, ({ own }) => own ?? "");
  const note = pick(noteOf, (one) => one ?? "");
  if (
    answer.own !== null &&
    !same(answer, answerOf(now)) &&
    !same(noteOf(now), noteOf(was))
  ) {
    // His words would stand where a note written since does.
    lost.push(answer.own);
    answer = answerOf(now);
  }
  const value = pick(keptValue, (one) => valueWords(one).join("\n"));
  const next: ChoiceEntry = {
    ...(now ?? entry),
    at: entry.at,
    options: answer.options,
    note: answer.own ?? note,
    value,
  };
  const {
    ownWords: _own,
    unpicked: _unpicked,
    dismissed: _dismissed,
    settled: _settled,
    from: _from,
    ...plain
  } = next;
  const takes = same(answer, answerOf(now))
    ? next
    : {
        ...plain,
        ...(answer.own === null ? {} : { ownWords: true as const }),
        ...(entry.unpicked && answer.options.length === 0 && !answer.own
          ? { unpicked: true as const }
          : {}),
      };
  return {
    entry: sameSaid(takes, now) ? null : takes,
    words: lost.filter((one) => one !== "").join("\n"),
  };
};

/** Where in its card or page `record`'s words were written. */
const fieldOf = ({ entry, was }: TypedRecord): "answer" | "field" | "note" => {
  if (!same(answerOf(entry), answerOf(was))) {
    return "answer";
  }
  return same(noteOf(entry), noteOf(was)) ? "field" : "note";
};

/** `words` of `record` that can't go back, as a comment of his on the page, not sent: named for the field they came from. Under the ids `pin` and `entry`, so it stands once however often it is made. */
export const draftOf = (
  artifact: string,
  record: TypedRecord,
  words: string,
  { entry, pin }: { entry: string; pin: string }
): UnsentDraft => {
  const { at } = record.entry;
  return {
    artifact,
    pin: {
      anchor: { selector: "body", source: null } as Pin["anchor"],
      at,
      by: "person",
      elements: [],
      id: pin,
      kind: "comment",
      number: 0,
      thread: [{ at, by: "person", id: entry, text: words }],
      title: typedWords.from(record.label, fieldOf(record)),
    },
  };
};

export const recordIds = () => ({ entry: newId(), pin: newId() });
