/**
 * What a card grown out of the composer can't do without, for its height
 * (theme.css `--spacing-ask-room`). The card stands at its share of the
 * composer's column, so the conversation stays in view over it, and what is
 * read scrolls in what its answer leaves; it passes that share only by what
 * is measured here, and never the most a card takes (`--pane-most`). In two
 * columns (theme.css `ask-columns`, `--spacing-ask-room-wide`) what is read
 * stands beside the answer, and each says its whole height.
 */
import {
  deliveringNow,
  deliverWithRoot,
  frameObserver,
} from "#lib/platform/frame-observer.js";
import { track } from "#lib/platform/track.js";

/** The lines of what is read that always show. */
const LINES = 3;
/** The lines of what stands under the answer that show, its gap with them, so it reads as more to scroll to. */
const PEEK = 2;

export interface AskParts {
  /** The question with its every answer: its own column where it stands beside what is read (theme.css `ask-columns`). */
  answer?: HTMLElement | null;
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

/** The answers a card's answer column holds: its options, else its field. */
const ANSWERS =
  '[role="radio"], [role="checkbox"], input:not([type="hidden"]), textarea';

/** How far down `answer`'s content its first answer ends, its padding under it: the least of it a card shows. */
const firstAnswerEnd = (answer: HTMLElement): number => {
  const first = answer.querySelector<HTMLElement>(ANSWERS);
  const { paddingBottom } = getComputedStyle(answer);
  return first
    ? Math.ceil(endOf(first, answer)) + Number.parseFloat(paddingBottom)
    : answer.scrollHeight;
};

/**
 * The least a card in one column stands whole at: its title and foot
 * (`around`), and its body down to its first answer and that answer's foot,
 * or all of it with none to pick (a permission's); what is read over that
 * answer kept at its first lines, as the card's own cap keeps it.
 */
const oneColumnFloor = (
  around: number,
  body: HTMLElement,
  read: HTMLElement | null | undefined
): number => {
  const first = body.querySelector<HTMLElement>(ANSWERS);
  const end = first
    ? endOf(first, body) +
      Number.parseFloat(getComputedStyle(body).paddingBottom)
    : body.scrollHeight;
  const gives =
    read && endOf(read, body) <= end
      ? read.offsetHeight -
        Math.min(
          read.scrollHeight,
          LINES * Number.parseFloat(getComputedStyle(read).lineHeight)
        )
      : 0;
  return Math.ceil(around + end - Math.max(0, gives));
};

const needsOf = ({ card, body, read, through, answer, foot }: AskParts) => {
  const around = card.offsetHeight - body.offsetHeight;
  // Two columns: the answer's column and its foot under the title, and what
  // is read beside them, each its whole height (the body spans the foot's
  // row, so `around` is the title's).
  if (answer && read && getComputedStyle(card).display === "grid") {
    const footHeight = foot?.offsetHeight ?? 0;
    return {
      answer: around + answer.scrollHeight + footHeight,
      read: around + read.scrollHeight,
      floor: around + firstAnswerEnd(answer) + footHeight,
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
      floor: oneColumnFloor(around, body, read),
    };
  }
  return {
    answer: around + body.scrollHeight - (read?.offsetHeight ?? 0),
    floor: oneColumnFloor(around, body, read),
    read: read
      ? Math.min(
          read.scrollHeight,
          LINES * Number.parseFloat(getComputedStyle(read).lineHeight)
        )
      : 0,
  };
};

/**
 * The needs of the card `parts` names, kept while it stands, as the lengths
 * its height is worked out from; none for a card with no height of its own
 * to keep (`parts` null). `on` reads what changes its height by itself, so
 * the card is measured in the frame that draws the change.
 */
export function askNeeds(parts: () => AskParts | null, on: () => unknown) {
  let needs = $state<ReturnType<typeof needsOf> | null>(null);
  $effect(() => {
    const standing = parts();
    if (!standing) {
      needs = null;
      return;
    }
    track(on());
    // Read inside the size observer's delivery, on the layout the frame
    // has just done: the first report in the frame the card mounts or
    // changes in, written there, and a resize written in the next frame.
    // Read in the effect and in the next frame's callbacks instead, each
    // reading laid the page out under the writes around it (the owner's
    // trace of the side pane beside a conversation, nightly 9611: 20ms and
    // 14ms forced layouts).
    const inFrame = !deliveringNow();
    let measured: ReturnType<typeof needsOf> | null = null;
    const take = () => {
      if (measured) {
        needs = measured;
        measured = null;
      }
    };
    const sizes = frameObserver(take, {
      read: () => {
        measured = needsOf(standing);
      },
      first: () => {
        if (!inFrame) {
          sizes.request();
          return;
        }
        return take;
      },
    });
    sizes.observe(standing.card);
    for (const part of [standing.through, standing.answer, standing.read]) {
      if (part) {
        sizes.observe(part);
      }
    }
    // What its first write resizes is delivered again in the same frame.
    if (inFrame) {
      deliverWithRoot();
    }
    return () => sizes.disconnect();
  });
  return {
    /** What its answer needs, as `--ask-answer`. */
    get answer(): string | undefined {
      return needs ? `${needs.answer}px` : undefined;
    },
    /** The least the card stands whole at, px: its question, one answer and its foot (`oneColumnFloor` in one column). */
    get floor(): number {
      return needs?.floor ?? 0;
    },
    /** What always shows of what scrolls, as `--ask-read`. */
    get read(): string | undefined {
      return needs ? `${needs.read}px` : undefined;
    },
  };
}
