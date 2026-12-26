/**
 * Whether a command a line runs (command-line.ts) is the one a rule names, or
 * may be it by a part the line doesn't say. A rule is a {@link Pattern}: its
 * harness's own words for one, read by that harness's module.
 */
import { commandsIn } from "./command-line";
import {
  type Gap,
  HOME,
  isText,
  once,
  programOf,
  type Ran,
  shown,
  type Word,
} from "./command-words";

/** `ran` as a rule may name it: as it is written, and by its program's own name where it is written as a path; each with the person's home as `~` too. */
export const spellingsOf = (ran: Ran): readonly Ran[] => {
  const [head, ...rest] = ran;
  if (!head) {
    return [];
  }
  return once(
    [ran, [programOf(head), ...rest]].flatMap((words) => [
      words,
      words.map((word) => {
        const [first, ...more] = word;
        return first !== undefined &&
          isText(first) &&
          (first === HOME || first.startsWith(`${HOME}/`))
          ? [`~${first.slice(HOME.length)}`, ...more]
          : word;
      }),
    ])
  );
};

/** `ran`'s words, a part the line doesn't say as it is written there. */
export const wordsOf = (ran: Ran): readonly string[] => ran.map(shown);

/** Whether the line says none or only some of `word`. */
export const unsaid = (word: Word): boolean => !word.every(isText);

/** Whether `word` may come to several words, or to none. */
export const mayBeSeveral = (word: Word): boolean =>
  word.some((piece) => !isText(piece) && piece.many);

/** The first part of `ran` the line doesn't say, as it is written; none where it says all of it. */
export const unsaidIn = (ran: Ran): string | undefined =>
  ran.flat().find((piece): piece is Gap => !isText(piece))?.text;

/** The end of a word, between two of them. */
const END = "\0";
/** A run of any characters: within one word, or across them. */
interface Any {
  readonly any: "line" | "word";
}
type Sign = Any | string;
const ANY: Any = { any: "line" };

const signsOf = (ran: Ran): readonly Sign[] =>
  ran.flatMap((word, index): Sign[] => [
    ...(index > 0 ? [END] : []),
    ...word.flatMap((piece): Sign[] =>
      isText(piece) ? [...piece] : [{ any: piece.many ? "line" : "word" }]
    ),
  ]);

/** A rule's command: its words, each what it may be there, and whether more may follow. */
export interface Pattern {
  readonly more: boolean;
  readonly signs: readonly Sign[];
}

/** The pattern of a rule that names the first words of a command. */
export const startsWith = (words: readonly string[]): Pattern => ({
  more: true,
  signs: words.flatMap((word, index) => [...(index > 0 ? [END] : []), ...word]),
});

/** The pattern of a rule written as text with a `*` for anything, and ` *` at its end for `more` or nothing. */
export const globbed = (text: string, more = text.endsWith(" *")): Pattern => ({
  more,
  signs: [...(more ? text.slice(0, -2) : text)].map((sign) => {
    if (sign === "*") {
      return { any: "line" };
    }
    return sign === " " ? END : sign;
  }),
});

/** `text`, a rule's command, as {@link wordsOf} writes a command: its quotes read, where it is one command. */
export const plainly = (text: string): string => {
  const [only, ...others] = commandsIn(text);
  return only && others.length === 0 ? wordsOf(only).join(" ") : text;
};

const isAny = (sign: Sign | undefined): sign is Any =>
  sign !== undefined && typeof sign !== "string";

/** The texts a pattern stands for: its own words, and with more after them. */
const endsOf = ({ more, signs }: Pattern): readonly (readonly Sign[])[] => [
  signs,
  ...(more ? [[...signs, END, ANY]] : []),
];

/** Whether `ran`, read as the line writes it, is the command a rule names. */
export const isOf = (ran: Ran, pattern: Pattern): boolean => {
  const said = signsOf(ran.map((word) => [shown(word)]));
  return endsOf(pattern).some((end) => meet(said, end));
};

/**
 * Whether `ran`, part of which the line doesn't say, could be the command a
 * rule names. An option it would only have by a gap needs something after it
 * to act on: `rm "$file"` is no `rm -rf`.
 */
export const mayBe = (ran: Ran, pattern: Pattern): boolean => {
  const said = signsOf(ran);
  const { more, signs } = pattern;
  const option = signs[signs.lastIndexOf(END) + 1] === "-";
  return endsOf(pattern)
    .slice(more && option ? 1 : 0)
    .some((end) => meet(said, end));
};

/** Where a said sign and a pattern's leave the two that far along: past the one, the other, or both. */
const steps = (
  said: Sign | undefined,
  pattern: Sign | undefined
): readonly (readonly [number, number])[] => {
  const next: (readonly [number, number])[] = [];
  if (isAny(said)) {
    next.push([1, 0]);
    if (pattern !== undefined && (said.any === "line" || pattern !== END)) {
      next.push([0, 1]);
    }
  }
  if (isAny(pattern)) {
    next.push([0, 1]);
    if (said !== undefined) {
      next.push([1, 0]);
    }
  }
  const same = said === pattern || (pattern === END && said === " ");
  if (said !== undefined && !isAny(said) && same) {
    next.push([1, 1]);
  }
  return next;
};

/** Whether some text is both `said` and `pattern`, each with runs of anything in it. */
const meet = (said: readonly Sign[], pattern: readonly Sign[]): boolean => {
  const width = pattern.length + 1;
  const seen = new Uint8Array((said.length + 1) * width);
  const next = [0];
  for (let key = next.pop(); key !== undefined; key = next.pop()) {
    const at = Math.floor(key / width);
    const to = key % width;
    if (at === said.length && to === pattern.length) {
      return true;
    }
    for (const [past, on] of steps(said[at], pattern[to])) {
      const then = (at + past) * width + to + on;
      if (seen[then] === 0) {
        seen[then] = 1;
        next.push(then);
      }
    }
  }
  return false;
};
