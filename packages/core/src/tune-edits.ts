/**
 * THE EDITS A KEEP MAKES IN ONE TEXT, PLACED TOGETHER. Each change of a keep
 * is planned alone, as if nothing else were written beside it, and lands
 * with every other: a class added right where the next one is taken out, the
 * first class of a list and the last taken out at once, an `@apply` whose
 * every class goes. What each edit replaces is decided here, once, of all of
 * them: the writer (agent stage-host tune/write.ts) writes what this places,
 * and an offer that depends on what a keep leaves (core stage-tune
 * `emptiedUtilities`) asks the same.
 *
 * Every offset is into the text as it stood before any of the edits.
 */

/** A stretch of a text. */
interface Stretch {
  end: number;
  start: number;
}

/** A stretch replaced by `made`; an insertion where it is empty. */
export interface TextEdit extends Stretch {
  made: string;
}

/** The class list a class stands in: the text its classes stand in, spaces between them. */
interface ClassListAt extends Stretch {
  /** What goes once no class is left in it: its attribute, a class object's entry, its `@apply`; null where the list stands empty. */
  wipe: Stretch | null;
}

/** An edit as one write asks for it. */
export interface AskedEdit extends TextEdit {
  /** Of an edit that takes a class out whole: the list it goes from, whose space goes with it. */
  list?: ClassListAt;
}

/** An edit as it is made, and the asked ones it makes. */
interface PlacedEdit<T> extends TextEdit {
  of: T[];
}

const WORD = /\S+/gu;
/** What an `@apply` ends its list with that is no class. */
const BANG = "!important";

/** Whether two stretches share text, or one is an insertion inside the other; an insertion at the other's edge is beside it. */
const overlaps = (a: Stretch, b: Stretch): boolean =>
  a.start < b.end && b.start < a.end;

const isWithin = (one: Stretch, round: Stretch): boolean =>
  round.start <= one.start && one.end <= round.end;

/**
 * `asked` apart, in the order they stand: an insertion where a stretch
 * starts before it, two at one place as they were asked. Two that only take
 * text out and share some take it out once; one that reaches into another
 * asked before it is a `clash`.
 */
function apart<T>(asked: readonly PlacedEdit<T>[]): {
  clash: T[];
  edits: PlacedEdit<T>[];
} {
  let edits: PlacedEdit<T>[] = [];
  const clash: T[] = [];
  for (const one of asked) {
    const met = edits.filter((each) => overlaps(each, one));
    if (met.some((each) => each.made !== "" || one.made !== "")) {
      clash.push(...one.of);
      continue;
    }
    const all = [...met, one];
    edits = [
      ...edits.filter((each) => !met.includes(each)),
      {
        start: Math.min(...all.map((each) => each.start)),
        end: Math.max(...all.map((each) => each.end)),
        made: one.made,
        of: all.flatMap((each) => each.of),
      },
    ];
  }
  return {
    clash,
    edits: edits.sort((a, b) => a.start - b.start || a.end - b.end),
  };
}

/** `now` in place of `was`, which starts at `start`, as the least of it that changes. */
function leastEdit(start: number, was: string, now: string): TextEdit {
  const most = Math.min(was.length, now.length);
  let head = 0;
  while (head < most && was[head] === now[head]) {
    head += 1;
  }
  let tail = 0;
  while (tail < most - head && was.at(-1 - tail) === now.at(-1 - tail)) {
    tail += 1;
  }
  return {
    start: start + head,
    end: start + was.length - tail,
    made: now.slice(head, now.length - tail),
  };
}

/** The classes of the list from `start` to `end`, each a stretch, those one of `edits` reaches across as one; the first an empty one where the list starts, which holds what goes in before every class. */
function wordsOf(
  text: string,
  { end, start }: Stretch,
  edits: readonly Stretch[]
): Stretch[] {
  const words: Stretch[] = [{ start, end: start }];
  for (const one of text.slice(start, end).matchAll(WORD)) {
    const word = {
      start: start + one.index,
      end: start + one.index + one[0].length,
    };
    const across = edits.find((each) => overlaps(each, word));
    const last = words.at(-1);
    if (across && last && last.end > last.start && overlaps(across, last)) {
      last.end = word.end;
    } else {
      words.push(word);
    }
  }
  return words;
}

/**
 * Class list `list` with `edits` made in it: each class as it is left, the
 * space before a class kept with it, so a class taken out takes its own and
 * no other's; `empty` where no class is left.
 */
function listAfter(
  text: string,
  list: Stretch,
  edits: readonly TextEdit[]
): { empty: boolean; now: string } {
  const words = wordsOf(text, list, edits);
  const kept: { made: string; space: string }[] = [];
  let at = list.start;
  for (const [index, word] of words.entries()) {
    const next = words[index + 1]?.start ?? list.end + 1;
    // What goes in after a class goes with it, past the space after it too.
    const own = edits.filter(
      (each) =>
        word.start <= each.start && each.end <= next && each.start < next
    );
    const until = Math.max(word.end, ...own.map((each) => each.end));
    const made = editedText(
      text.slice(word.start, until),
      own.map((each) => ({
        start: each.start - word.start,
        end: each.end - word.start,
        made: each.made,
      }))
    ).out.trim();
    if (made !== "") {
      kept.push({ made, space: text.slice(at, word.start) });
    }
    at = word.end;
  }
  const before = text.slice(list.start, words[1]?.start ?? list.start);
  const after = text.slice(words.at(-1)?.end ?? list.start, list.end);
  const now = kept
    .map(({ made, space }, index) => (index === 0 ? made : `${space}${made}`))
    .join("");
  return {
    empty: kept.every(({ made }) => made === BANG),
    now: now === "" ? before || after : `${before}${now}${after}`,
  };
}

/**
 * `asked` as the edits of `text` that make them all: apart, in order, none
 * reaching into another, whatever touches ({@link apart}). Every class taken
 * out of one list goes in one edit with what else is written there, and,
 * where that leaves no class, with what the list stands in. `clash` holds
 * each one that can't be written with one asked before it.
 */
export function placedEdits<T extends AskedEdit>(
  text: string,
  asked: readonly T[]
): { clash: T[]; edits: PlacedEdit<T>[] } {
  const clash: T[] = [];
  const together: PlacedEdit<T>[] = [];
  const left = new Set(asked);
  const alone = (one: T): PlacedEdit<T> => ({
    start: one.start,
    end: one.end,
    made: one.made,
    of: [one],
  });
  for (const { list } of asked) {
    const inside = list ? [...left].filter((each) => isWithin(each, list)) : [];
    if (!(list && inside.some((each) => each.list))) {
      continue;
    }
    for (const each of inside) {
      left.delete(each);
    }
    const own = apart(inside.map(alone));
    clash.push(...own.clash);
    const { empty, now } = listAfter(text, list, own.edits);
    const { wipe } = list;
    const beyond = asked.some(
      (each) => !inside.includes(each) && wipe && overlaps(each, wipe)
    );
    together.push({
      ...(empty && wipe && !beyond
        ? { start: wipe.start, end: wipe.end, made: "" }
        : leastEdit(list.start, text.slice(list.start, list.end), now)),
      of: own.edits.flatMap((each) => each.of),
    });
  }
  together.push(...[...left].map(alone));
  const askedAt = ({ of }: PlacedEdit<T>): number =>
    Math.min(...of.map((each) => asked.indexOf(each)));
  const placed = apart(together.sort((a, b) => askedAt(a) - askedAt(b)));
  return { clash: [...clash, ...placed.clash], edits: placed.edits };
}

/** `text` with `edits` made, apart and in order ({@link placedEdits}): the new text, and where what each one put there stands in it. */
export function editedText<E extends TextEdit>(
  text: string,
  edits: readonly E[]
): { made: { edit: E; end: number; start: number }[]; out: string } {
  const made: { edit: E; end: number; start: number }[] = [];
  let out = "";
  let at = 0;
  for (const edit of edits) {
    out += text.slice(at, edit.start);
    const start = out.length;
    out += edit.made;
    made.push({ edit, start, end: out.length });
    at = edit.end;
  }
  return { made, out: out + text.slice(at) };
}
