/**
 * The least each card on the composer's stack stands whole at, and what an
 * ask's card needs for its height, as plain functions of its laid-out parts:
 * the cards measure themselves here (ask-needs.svelte.ts, `keepFloor`), and
 * so does the first paint's measure before the page is drawn
 * (first-measure.ts), each card's parts found by the same attributes
 * (`data-needs`, `data-floor`), so the numbers it draws are those the page
 * takes up as it hydrates. No runes and no imports: the first paint's script
 * is built from this file.
 */

/** The lines of what is read, and of a question's own words, that always show. */
const LINES = 3;
/** The lines of what stands under the answer that show, its gap with them, so it reads as more to scroll to. */
const PEEK = 2;

export interface AskParts {
  /** The question with its every answer: its own column where it stands beside what is read (theme.css `ask-columns`). */
  answer?: HTMLElement | null;
  /** The question's own words, over its answers. */
  asks?: HTMLElement | null;
  /** Between the card's title and its foot, which stand whatever it holds. */
  body: HTMLElement;
  card: HTMLElement;
  /** The card's foot under the answer, in two columns. */
  foot?: HTMLElement | null;
  /** What is read before the answer, which gives way first and scrolls by itself. */
  read?: HTMLElement | null;
  /** The last of the body the answer needs in view; what is under it scrolls. All of it when left out. */
  through?: HTMLElement | null;
}

/** How far down `body`'s content `node` ends, in the layout's px (the card may be drawn under a transform). */
const endOf = (node: HTMLElement, body: HTMLElement): number => {
  const frame = body.getBoundingClientRect();
  const scale = frame.height / body.offsetHeight || 1;
  return (
    (node.getBoundingClientRect().bottom - frame.top) / scale + body.scrollTop
  );
};

/**
 * How far down what `node` holds ends, its own padding under it: its
 * content alone, where `scrollHeight` is never less than the box, so a card
 * sized taller than it says measured its own height as its least and was
 * never made shorter again.
 */
const contentEnd = (node: HTMLElement): number => {
  let end = 0;
  for (const child of node.children) {
    if (child instanceof HTMLElement) {
      end = Math.max(end, endOf(child, node));
    }
  }
  return Math.min(
    node.scrollHeight,
    Math.ceil(end + Number.parseFloat(getComputedStyle(node).paddingBottom))
  );
};

/** The answers a card's answer column holds: its options, else its field. */
const ANSWERS =
  '[role="radio"], [role="checkbox"], input:not([type="hidden"]), textarea, [contenteditable="true"]';

/** How far down `answer`'s content its first answer ends, its padding under it: the least of it a card shows. */
const firstAnswerEnd = (answer: HTMLElement): number => {
  const first = answer.querySelector<HTMLElement>(ANSWERS);
  const { paddingBottom } = getComputedStyle(answer);
  return first
    ? Math.ceil(endOf(first, answer)) + Number.parseFloat(paddingBottom)
    : contentEnd(answer);
};

/** What `words` holds past its first lines, px: what it gives where a card is short of room, scrolled to. */
const pastLines = (words: HTMLElement | null | undefined): number =>
  words
    ? Math.max(
        0,
        words.offsetHeight -
          Math.min(
            words.scrollHeight,
            LINES * Number.parseFloat(getComputedStyle(words).lineHeight)
          )
      )
    : 0;

/**
 * The least a card in one column stands whole at: its title and foot
 * (`around`), and its body down to its first answer and that answer's foot,
 * or all of it with none to pick (a permission's); what is read over that
 * answer, and the question's own words, each kept at its first lines, as the
 * card's own cap keeps it.
 */
const oneColumnFloor = (
  around: number,
  body: HTMLElement,
  over: (HTMLElement | null | undefined)[]
): number => {
  const first = body.querySelector<HTMLElement>(ANSWERS);
  const end = first
    ? endOf(first, body) +
      Number.parseFloat(getComputedStyle(body).paddingBottom)
    : contentEnd(body);
  let gives = 0;
  for (const words of over) {
    if (words && endOf(words, body) <= end) {
      gives += pastLines(words);
    }
  }
  return Math.ceil(around + end - gives);
};

/**
 * What always shows of what is read in one column: a question's context
 * (`data-reads`) whole, the card as tall as the whole ask up to the room
 * (theme.css `--spacing-ask-room-reads`), and so a list the answer is about
 * (`data-list`: what joins or leaves a starting set), since the person
 * answers for every row of it; anything else's first lines.
 */
const oneColumnRead = (card: HTMLElement, read: HTMLElement): number =>
  card.hasAttribute("data-reads") || read.hasAttribute("data-list")
    ? read.scrollHeight
    : Math.min(
        read.scrollHeight,
        LINES * Number.parseFloat(getComputedStyle(read).lineHeight)
      );

export const needsOf = ({
  asks,
  card,
  body,
  read,
  through,
  answer,
  foot,
}: AskParts) => {
  const around = card.offsetHeight - body.offsetHeight;
  // Two columns: the answer's column and its foot under the title, and what
  // is read beside them, each its whole height (the body spans the foot's
  // row, so `around` is the title's). What is read stretches with the card,
  // so its content is read, never its box: a card first drawn at its share
  // of the column read that share as its need, and kept it.
  if (answer && read && getComputedStyle(card).display === "grid") {
    const footHeight = foot?.offsetHeight ?? 0;
    return {
      answer: around + answer.scrollHeight + footHeight,
      read: around + contentEnd(read),
      floor: Math.ceil(
        around + firstAnswerEnd(answer) - pastLines(asks) + footHeight
      ),
    };
  }
  if (through) {
    const { lineHeight, paddingBottom } = getComputedStyle(body);
    const end = Math.ceil(endOf(through, body));
    const bodyFoot = Number.parseFloat(paddingBottom);
    const rest = Math.max(0, body.scrollHeight - bodyFoot - end);
    return {
      answer: around + end + bodyFoot,
      read: Math.min(rest, PEEK * Number.parseFloat(lineHeight)),
      floor: oneColumnFloor(around, body, [read, asks]),
    };
  }
  return {
    answer: around + body.scrollHeight - (read?.offsetHeight ?? 0),
    floor: oneColumnFloor(around, body, [read, asks]),
    read: read ? oneColumnRead(card, read) : 0,
  };
};

/** What an ask's card needs for its height, px (`needsOf`). */
export type AskNeeds = ReturnType<typeof needsOf>;

/** The options a pick's card shows, with what each shows: what its answer needs in view (ParkedPrompt, `data-needs-through`). */
const THROUGH = '[data-slot="option-card"], [data-slot="option-group"]';
/** A pick's own question, over its options (ui/option-group). */
const PICK_ASKS = '[data-slot="option-question"]';
/** What a decision card's options share, drawn under them: judged with them, so the answer needs it too. */
const SHARED = '[data-slot="decision-media"]';

/**
 * An ask's card's parts by their marks: its body (`data-needs="body"`), what
 * is read, its answer and its foot, and, on a pick's card
 * (`data-needs-through`), its options. None while it has no body.
 */
export function askPartsOf(card: HTMLElement): AskParts | null {
  const part = (name: string) =>
    card.querySelector<HTMLElement>(`[data-needs="${name}"]`);
  const body = part("body");
  if (!body) {
    return null;
  }
  return {
    answer: part("answer"),
    asks: part("asks") ?? body.querySelector<HTMLElement>(PICK_ASKS),
    body,
    card,
    foot: part("foot"),
    read: part("read"),
    through:
      card.dataset.needsThrough === undefined
        ? null
        : (body.querySelector<HTMLElement>(SHARED) ??
          body.querySelector<HTMLElement>(THROUGH)),
  };
}

/**
 * The least of a card that scrolls in one part (`scroller`): the card's
 * height less what that part takes now, and `keep` px of it, or all of it
 * where it holds less.
 */
const scrollerFloor = (
  card: HTMLElement,
  scroller: HTMLElement,
  keep: number
): number =>
  Math.ceil(
    card.offsetHeight -
      scroller.offsetHeight +
      Math.min(scroller.scrollHeight, keep)
  );

/** How far down `scroller`'s content `node` ends, px, scrolled or not. */
const endIn = (node: Element, scroller: HTMLElement): number =>
  node.getBoundingClientRect().bottom -
  scroller.getBoundingClientRect().top +
  scroller.scrollTop;

/** The note's lines that always show (AwayNoteCard). */
const NOTE_LINES = 3;
/** The plan's rows that always show (PlanPane). */
const PLAN_ROWS = 3;

/** The part of a card that scrolls (`data-floor="scroller"`). */
export const scrollerIn = (card: HTMLElement): HTMLElement | null =>
  card.querySelector<HTMLElement>('[data-floor="scroller"]');

/** A box as tall as the most a card stands at by itself (`data-fold-room`), whatever it stands at now. */
export const foldRoomIn = (card: HTMLElement): HTMLElement | null =>
  card.querySelector<HTMLElement>("[data-fold-room]");

/**
 * The least each kind of card stands whole at, px, from its root (the
 * element marked `data-floor-of` with its kind): where a hand stops making it shorter, and
 * what the height the person gave its kind never goes under.
 */
export const FLOORS = {
  /** A question, a permission or a pick: its question, one answer and its foot (`needsOf`). */
  ask: (card: HTMLElement): number | null => {
    const parts = askPartsOf(card);
    return parts ? needsOf(parts).floor : null;
  },
  /** The away note: its title, a fault, and its first lines. */
  note: (card: HTMLElement): number | null => {
    const words = scrollerIn(card);
    if (!words) {
      return null;
    }
    const style = getComputedStyle(words);
    const line =
      Number.parseFloat(
        getComputedStyle(words.querySelector("p") ?? words).lineHeight
      ) || 0;
    return scrollerFloor(
      card,
      words,
      Number.parseFloat(style.paddingTop) +
        Number.parseFloat(style.paddingBottom) +
        NOTE_LINES * line
    );
  },
  /** The project offer: its lines. */
  offer: (row: HTMLElement): number => {
    const { top } = row.getBoundingClientRect();
    let end = 0;
    for (const part of row.children) {
      end = Math.max(end, part.getBoundingClientRect().bottom - top);
    }
    return Math.ceil(
      end + Number.parseFloat(getComputedStyle(row).paddingBottom)
    );
  },
  /** The plan: its title and its first rows. */
  plan: (card: HTMLElement): number | null => {
    const parts = scrollerIn(card);
    if (!parts) {
      return null;
    }
    const rows = [...parts.querySelectorAll<HTMLElement>("[data-plan-row]")];
    const last = rows[Math.min(PLAN_ROWS, rows.length) - 1];
    return scrollerFloor(
      card,
      parts,
      last ? endIn(last, parts) : contentEnd(parts)
    );
  },
  /** The list of what waits: its title and its first row. */
  waiting: (card: HTMLElement): number | null => {
    const parts = scrollerIn(card);
    if (!parts) {
      return null;
    }
    const first = parts.querySelector<HTMLElement>("[data-waiting-row]");
    return scrollerFloor(
      card,
      parts,
      first ? endIn(first, parts) : contentEnd(parts)
    );
  },
} as const;

/** A kind of card on the composer's stack. */
export type FloorKind = keyof typeof FLOORS;

/** What a fold never falls inside, whatever it holds: a picture, a control, a row of the plan or of what waits. */
const WHOLE =
  "img, svg, canvas, video, iframe, button, input, [data-plan-row], [data-waiting-row]";

/** What is drawn behind the rows, from one to the next, and no line of its own (the plan's graph): a fold may cut it. */
const BEHIND = "[data-behind]";

/** A row that slid over the others last (motion/rows): the ground it did so on is the card's own, and draws nothing. */
const SLID = "[data-flip-over]";

/** Two edges closer than this are one, px. */
const SAME = 0.5;

/** A stretch of a scroller's content one line takes, px from its top. */
interface Line {
  bottom: number;
  top: number;
}

/** It draws a ground, an edge or a ring of its own, which starts over its first line. */
const drawsBox = (style: CSSStyleDeclaration): boolean =>
  style.backgroundColor !== "rgba(0, 0, 0, 0)" ||
  style.boxShadow !== "none" ||
  Number.parseFloat(style.borderTopWidth) > 0;

/**
 * The lines `scroller` holds as they are laid out, top first, whatever its
 * Markdown is: each line of words at its own height, one with a chip in it
 * as tall as the chip, a picture or a row one line, a block's own ground
 * (a code well, a table) with its first line.
 */
function linesIn(scroller: HTMLElement): Line[] {
  const from = scroller.getBoundingClientRect().top - scroller.scrollTop;
  const pieces: Line[] = [];
  /** Where the ground of a block whose first line is still to come starts. */
  let ground = Number.POSITIVE_INFINITY;
  const take = (top: number, bottom: number) => {
    if (bottom - top > SAME) {
      pieces.push({ bottom: bottom - from, top: Math.min(top, ground) - from });
      ground = Number.POSITIVE_INFINITY;
    }
  };
  const words = document.createRange();
  const takeWords = (text: Text, holder: Element) => {
    // A font's own box can be taller than its line: taken so, the lines of
    // a heading would run into one another.
    const most =
      Number.parseFloat(getComputedStyle(holder).lineHeight) ||
      Number.POSITIVE_INFINITY;
    words.selectNodeContents(text);
    for (const { bottom, height, top } of words.getClientRects()) {
      const over = Math.max(0, height - most) / 2;
      take(top + over, bottom - over);
    }
  };
  /** Takes what `node` draws itself; whether what it holds is still to take. */
  const takeBox = (node: Element): boolean => {
    if (node.matches(BEHIND)) {
      return false;
    }
    const style = getComputedStyle(node);
    const { bottom, top } = node.getBoundingClientRect();
    if (node.matches(WHOLE) || style.display.startsWith("inline-")) {
      take(top, bottom);
      return false;
    }
    if (style.display === "inline" && drawsBox(style)) {
      for (const box of node.getClientRects()) {
        take(box.top, box.bottom);
      }
    } else if (drawsBox(style) && !node.matches(SLID)) {
      ground = Math.min(ground, top);
    }
    return true;
  };
  const walk = (holder: Element) => {
    for (const child of holder.childNodes) {
      if (child instanceof Text) {
        if (child.data.trim() !== "") {
          takeWords(child, holder);
        }
      } else if (child instanceof Element && takeBox(child)) {
        walk(child);
      }
    }
  };
  walk(scroller);
  const lines: Line[] = [];
  for (const piece of pieces.toSorted((a, b) => a.top - b.top)) {
    const last = lines.at(-1);
    if (last && piece.top < last.bottom - SAME) {
      last.bottom = Math.max(last.bottom, piece.bottom);
    } else {
      lines.push({ ...piece });
    }
  }
  return lines;
}

/**
 * How tall a card that scrolls in one part stands at rest where it holds
 * more than its room: down to the first line that does not fit whole, so
 * its edge falls under its last whole line and cuts no words, chip or row,
 * and never less than its least (`FLOORS`). Null where it all fits, or its
 * last line does and only the room under it is over. CSS has no length for
 * the last line that fits, the lines being of any height, so they are read.
 */
export function foldOf(
  card: HTMLElement,
  kind: Exclude<FloorKind, "ask">
): number | null {
  const scroller = scrollerIn(card);
  const room = foldRoomIn(card)?.offsetHeight ?? 0;
  if (!scroller || room === 0) {
    return null;
  }
  const around = card.offsetHeight - scroller.offsetHeight;
  const most = room - around;
  if (scroller.scrollHeight <= most) {
    return null;
  }
  const next = linesIn(scroller).find((line) => line.bottom > most + SAME);
  return next && next.top < most
    ? Math.max(FLOORS[kind](card) ?? 0, Math.floor(around + next.top))
    : null;
}
