/**
 * The words of a command line as command-line.ts puts them together: text, and
 * the gaps where the line doesn't say what stands there.
 */
import { homedir } from "node:os";
import { basename } from "node:path";

/** Text the line doesn't say. */
export interface Gap {
  readonly kind: "data" | "output";
  /** It may be several words, or none. */
  readonly many: boolean;
  /** What `<(…)` holds, for the shell that reads it. */
  readonly prints?: Prints;
  /** As the line writes it. */
  readonly text: string;
  /** It is a line that was more than could be read ({@link TooMuch}), not a part the line leaves open. */
  readonly unread?: true;
}

export type Piece = Gap | string;

/** One word as a program is handed it. */
export type Word = readonly Piece[];

/** One command the line runs: its name and its arguments. */
export type Ran = readonly Word[];

/** The words one written word comes to: none, one or several. */
export type Fields = readonly Word[];

/** What a command may print, one of these. */
export type Prints = readonly Word[];

/** What a command reads: what is handed to it, or nothing said. */
export type Reads = Prints | undefined;

export const HOME = homedir();

export const isText = (piece: Piece): piece is string =>
  typeof piece === "string";

/** `word` where the line says all of it. */
export const textOf = (word: Word): string | undefined =>
  word.every(isText) ? word.join("") : undefined;

/** `word` as the line writes it, its gaps too. */
export const shown = (word: Word): string =>
  word.map((piece) => (isText(piece) ? piece : piece.text)).join("");

export const SILENCE: Prints = [[]];
const WHITE_SPACE = /\s+/u;

/** How many ways a word, a variable or a command may come out before it is taken as any. */
// @limit measured: the most any command line of the sets read for this needed is 24
export const MOST_WAYS = 64;
/** How many words one line may come to, loops and calls gone through, before the rest of it is taken as any. */
// @limit measured: the longest script of this repository (136 KB) takes 45000, the most any takes is 99000, and 200000 take about a second
export const MOST_STEPS = 200_000;
/** How long one word may grow. */
// @limit measured: Linux takes no argument over 128 KiB (MAX_ARG_STRLEN)
export const LONGEST_WORD = 131_072;

/** The line comes to more than can be read of it. */
export class TooMuch extends Error {}
/** How deep text that runs text is followed. */
// @limit measured: the JS stack holds some 400 of them
export const DEEPEST = 32;

export const once = <T>(ways: readonly T[]): readonly T[] =>
  ways.length < 2
    ? ways
    : [...new Map(ways.map((way) => [JSON.stringify(way), way])).values()];

export const outputGap = (text: string, many = true): Gap => ({
  kind: "output",
  many,
  text,
});
export const dataGap = (text: string, many = true): Gap => ({
  kind: "data",
  many,
  text,
});

/** Every pick of one of each: `[a|b][c]` is `ac` and `bc`. None when they are more than {@link MOST_WAYS}. */
export const picks = <T>(
  sets: readonly (readonly T[])[]
): readonly (readonly T[])[] | undefined => {
  let ways: readonly (readonly T[])[] = [[]];
  for (const set of sets) {
    if (ways.length * set.length > MOST_WAYS) {
      return;
    }
    ways = ways.flatMap((way) => set.map((one) => [...way, one]));
  }
  return ways;
};

/** `sets` with few enough picks of one of each: while there are more than {@link MOST_WAYS}, the longest set is `any` of its place alone. */
export const fewest = <T>(
  sets: readonly (readonly T[])[],
  any: (index: number) => T
): readonly (readonly T[])[] => {
  const few = [...sets];
  while (few.reduce((count, set) => count * set.length, 1) > MOST_WAYS) {
    const most = few.reduce(
      (at, set, index) => (set.length > (few[at]?.length ?? 0) ? index : at),
      0
    );
    few[most] = [any(most)];
  }
  return few;
};

/** One way for all of `ways`, too many to tell apart: a word that starts as every one of them does (`PORT=`), and the rest any. */
export const anyOf = (ways: readonly Fields[], text: string): Fields => {
  const single = ways.every((fields) => fields.length === 1);
  const starts = ways
    .map(([word]) => {
      const [first] = word ?? [];
      return single && first !== undefined && isText(first) ? first : "";
    })
    .sort();
  // What the first and the last in order share, all of them do.
  const [first = ""] = starts;
  const last = starts.at(-1) ?? "";
  let end = 0;
  while (end < first.length && first[end] === last[end]) {
    end += 1;
  }
  const gap = outputGap(text, !single);
  return [end > 0 ? [first.slice(0, end), gap] : [gap]];
};

/** `ways` where they are few enough, else one that may be anything. */
export const fewOf = (
  ways: readonly Fields[],
  text: string
): readonly Fields[] => {
  const few = once(ways);
  return few.length > MOST_WAYS ? [anyOf(few, text)] : few;
};

/** `prints` one after the other. */
export const joined = (prints: readonly Prints[]): Prints => {
  const ways = picks(prints.filter((one) => one !== SILENCE));
  return ways ? once(ways.map((way) => way.flat())) : [[outputGap("$(…)")]];
};

// ---------------------------------------------------------------- words

/** The words written so far: those that are whole, and the one still open. */
export interface Built {
  readonly open: Word | undefined;
  readonly whole: Fields;
}

/** `word` with `pieces` after it, text run into the text before it. */
const joinedTo = (word: Word, pieces: Word): Word => {
  const last = word.at(-1);
  const [first, ...rest] = pieces;
  return last !== undefined &&
    first !== undefined &&
    isText(last) &&
    isText(first)
    ? [...word.slice(0, -1), `${last}${first}`, ...rest]
    : [...word, ...pieces];
};

export const lengthOf = (word: Word): number =>
  word.reduce(
    (sum, piece) => sum + (isText(piece) ? piece.length : piece.text.length),
    0
  );

export const added = ({ open, whole }: Built, pieces: Word): Built => ({
  open: joinedTo(open ?? [], pieces),
  whole,
});

/** The words a value comes to where the shell splits it, and whether it begins or ends between two. */
export interface Split {
  readonly ends: boolean;
  readonly fields: Fields;
  readonly starts: boolean;
}

/** `word` split where the shell splits an unquoted one: its text at white space. */
export const split = (word: Word): Split => {
  // Each break between two words is an undefined.
  const cut = word.flatMap((piece) =>
    isText(piece)
      ? piece
          .split(WHITE_SPACE)
          .flatMap((part, index): (Piece | undefined)[] => [
            ...(index > 0 ? [undefined] : []),
            ...(part ? [part] : []),
          ])
      : [piece]
  );
  const fields: Piece[][] = [];
  for (const [index, piece] of cut.entries()) {
    if (piece !== undefined && cut[index - 1] === undefined) {
      fields.push([piece]);
    } else if (piece !== undefined) {
      fields.at(-1)?.push(piece);
    }
  }
  return {
    ends: cut.length > 0 && cut.at(-1) === undefined,
    fields,
    starts: cut.length > 0 && cut[0] === undefined,
  };
};

/** `built` with the words a value comes to run into it: the first onto the open word, the last left open. */
export const withFields = (
  built: Built,
  { ends, fields, starts }: Split
): Built => {
  let now: Built =
    starts && built.open
      ? { open: undefined, whole: [...built.whole, built.open] }
      : built;
  for (const [index, field] of fields.entries()) {
    if (index > 0 && now.open) {
      now = { open: undefined, whole: [...now.whole, now.open] };
    }
    now = added(now, field);
  }
  return ends && now.open
    ? { open: undefined, whole: [...now.whole, now.open] }
    : now;
};

export const unsplit = (word: Word): Word =>
  word.map((piece) =>
    isText(piece) || !piece.many ? piece : { ...piece, many: false }
  );

/** `fields` as one word, a space between them. */
export const asOne = (fields: Fields): Word =>
  fields.flatMap((field, index) => (index > 0 ? [" ", ...field] : field));

/** The lines of `print`; one with a gap is one line. */
export const linesOf = (print: Word): readonly Word[] => {
  const text = textOf(print);
  return text === undefined
    ? [print]
    : text
        .split("\n")
        .filter(Boolean)
        .map((line) => [line]);
};

/** `word` with `mark` in it filled in with `value`. */
export const put = (word: Word, mark: string, value: Word): Word =>
  word.flatMap((piece): Word =>
    isText(piece) && piece.includes(mark)
      ? piece
          .split(mark)
          .flatMap((part, index) => [
            ...(index > 0 ? value : []),
            ...(part ? [part] : []),
          ])
      : [piece]
  );

const LINE_END = /\n+$/u;
/** `print`, its last line ends taken off, as `$(…)` takes them. */
export const trimmed = (print: Word): Word => {
  const last = print.at(-1);
  return last !== undefined && isText(last)
    ? [...print.slice(0, -1), last.replace(LINE_END, "")]
    : print;
};

/** `word`, an argument, with what the line works on written as it is. */
export const asWritten = (word: Word): Word => {
  const pieces: Piece[] = [];
  for (const piece of word) {
    const kept = isText(piece) || piece.kind === "output" ? piece : piece.text;
    const last = pieces.at(-1);
    if (isText(kept) && last !== undefined && isText(last)) {
      pieces[pieces.length - 1] = `${last}${kept}`;
    } else {
      pieces.push(kept);
    }
  }
  return pieces;
};

/** `word`, a command's name, where a folder the line works on stands ahead of a `/` (`$DIR/build.sh`): one path. */
export const ofPath = (word: Word): Word =>
  word.map((piece, at) => {
    const next = word[at + 1];
    return isText(piece) ||
      piece.kind === "output" ||
      next === undefined ||
      !isText(next) ||
      !next.startsWith("/")
      ? piece
      : { ...piece, many: false };
  });

const ZSH_PATH = /^=\w/u;

/** The program `word` names: the last part of its path, where it is one. */
export const programOf = (word: Word): Word => {
  const at = word.findLastIndex((one) => isText(one) && one.includes("/"));
  const piece = word[at];
  if (piece === undefined || !isText(piece)) {
    const [first] = word;
    // zsh's `=name` is the path of `name`.
    return first !== undefined && isText(first) && ZSH_PATH.test(first)
      ? [first.slice(1), ...word.slice(1)]
      : word;
  }
  const last =
    piece.endsWith("/") && word.length === at + 1
      ? piece
      : basename(`x${piece}y`).slice(0, -1);
  return last ? [last, ...word.slice(at + 1)] : word.slice(at + 1);
};

export const NUMBER = /^-?\d+$/u;
