/**
 * Where the card of the person's return folds at rest (RecapCard): under
 * the last whole row that fits its room (theme.css `--spacing-recap-room`),
 * so its edge crosses no chip and no row, and scrolling brings the rest.
 *
 * On a desk its sections stand in two columns whose rows do not line up, so
 * the edge under a whole row of one can fall inside a longer row of the
 * other. That row ends in an ellipsis at its last whole line over the edge
 * while the card is at rest, and keeps its own height, so nothing under it
 * moves when the first scroll draws it whole. An edge that would cross a
 * heading, a chip or a row's first line is passed over for a higher one.
 *
 * CSS has no length for "the last row that fits", so the rows are measured:
 * read in the size observer's delivery, the first on the frame the card
 * mounts in, before it paints.
 */
import type { Attachment } from "svelte/attachments";
import {
  deliveringNow,
  deliverWithRoot,
  frameObserver,
} from "#lib/platform/frame-observer.js";

/** The card's parts, as RecapCard and RecapRecords mark them. */
const ROOM = "[data-recap-room]";
const RECORDS = "[data-recap-records]";
const ROW = "[data-recap-row]";
const HEAD = "[data-recap-head]";
const WORDS = "[data-recap-words]";
const CHIP = "[data-recap-chip]";

/** Two edges closer than this are one, px. */
const SAME = 0.5;

/** A row the fold falls inside: the lines it keeps, and the height of those it leaves, px. */
interface Cut {
  lines: number;
  rest: number;
}

interface Fold {
  cuts: Map<HTMLElement, Cut>;
  /** The records' height at rest, px; none where they stand whole. */
  height: number | null;
}

const WHOLE: Fold = { cuts: new Map(), height: null };

/** How `row` stands across an edge at `at`: what it keeps, or null where the edge would cross its chip or its first line. */
function cutOf(row: HTMLElement, at: number): Cut | null {
  const words = row.querySelector<HTMLElement>(WORDS);
  const chip = row.querySelector(CHIP);
  if (!words || (chip && chip.getBoundingClientRect().bottom > at + SAME)) {
    return null;
  }
  const { top } = words.getBoundingClientRect();
  const line = Number.parseFloat(getComputedStyle(words).lineHeight);
  // Its last line stands as far over the edge as a whole row's does.
  const pad = top - row.getBoundingClientRect().top;
  const lines = Math.floor((at - pad - top + SAME) / line);
  const all = Math.round(words.scrollHeight / line);
  return lines < 1 ? null : { lines, rest: Math.max(0, all - lines) * line };
}

/** The fold an edge at `at` makes, or null where it would cross what cannot give way. */
function cutsAt(
  rows: HTMLElement[],
  heads: Element[],
  at: number
): Fold["cuts"] | null {
  const crossed = (node: Element) => {
    const { top, bottom } = node.getBoundingClientRect();
    return top < at - SAME && bottom > at + SAME;
  };
  if (heads.some(crossed)) {
    return null;
  }
  const cuts: Fold["cuts"] = new Map();
  for (const row of rows.filter(crossed)) {
    const cut = cutOf(row, at);
    if (!cut) {
      return null;
    }
    if (cut.rest > 0) {
      cuts.set(row, cut);
    }
  }
  return cuts;
}

/** Reads where `card` folds. */
function foldOf(card: HTMLElement): Fold {
  const records = card.querySelector<HTMLElement>(RECORDS);
  const room = card.querySelector<HTMLElement>(ROOM)?.offsetHeight ?? 0;
  if (!(records && room > 0)) {
    return WHOLE;
  }
  const { top } = records.getBoundingClientRect();
  const rim = card.offsetHeight - card.clientHeight - card.clientTop;
  const most = room - rim - (top - card.getBoundingClientRect().top);
  if (records.scrollHeight <= most) {
    return WHOLE;
  }
  // The records' own top as they stand at rest.
  const start = top - records.scrollTop;
  const rows = [...records.querySelectorAll<HTMLElement>(ROW)];
  const heads = [...records.querySelectorAll(HEAD)];
  const edges = rows
    .map((row) => row.getBoundingClientRect().bottom)
    .filter((edge) => edge - start <= most + SAME)
    .toSorted((a, b) => b - a);
  for (const edge of edges) {
    const cuts = cutsAt(rows, heads, edge);
    if (cuts) {
      return { cuts, height: edge - start };
    }
  }
  return WHOLE;
}

const sameFold = (a: Fold, b: Fold): boolean =>
  Math.abs((a.height ?? -1) - (b.height ?? -1)) < SAME &&
  a.cuts.size === b.cuts.size &&
  [...a.cuts].every(([row, cut]) => {
    const other = b.cuts.get(row);
    return other?.lines === cut.lines && other.rest === cut.rest;
  });

/** Draws `row` ending at its cut, or whole. */
function drawCut(row: HTMLElement, cut: Cut | undefined): void {
  row.toggleAttribute("data-recap-cut", !!cut);
  if (cut) {
    row.style.setProperty("--cut-lines", `${cut.lines}`);
    row.style.setProperty("--cut-rest", `${cut.rest}px`);
  }
}

/** Folds the card it is attached to, for as long as it stands. */
export const recapFold: Attachment<HTMLElement> = (card) => {
  let fold = WHOLE;
  let read = WHOLE;
  /** The person has scrolled into it: every row is drawn whole. */
  let scrolled = false;

  const drawCuts = (from: Fold) => {
    for (const row of from.cuts.keys()) {
      drawCut(row, undefined);
    }
    if (!scrolled) {
      for (const [row, cut] of fold.cuts) {
        drawCut(row, cut);
      }
    }
  };
  const draw = () => {
    if (sameFold(fold, read)) {
      return;
    }
    const was = fold;
    fold = read;
    const records = card.querySelector<HTMLElement>(RECORDS);
    if (records) {
      records.style.maxHeight = fold.height === null ? "" : `${fold.height}px`;
    }
    drawCuts(was);
    // A row cut at another width kept the height it had there: read again as it now stands.
    sizes.readNext();
  };
  /** Its first delivery is yet to come, in the frame it mounts in: what is drawn there is in that frame's paint. */
  let mounting = !deliveringNow();
  const sizes = frameObserver(draw, {
    read: () => {
      read = foldOf(card);
    },
    first: () => {
      if (!mounting) {
        sizes.request();
        return;
      }
      mounting = false;
      return draw;
    },
  });

  const held = new Set<Element>();
  const hold = () => {
    const parts = new Set(
      card.querySelectorAll(`${ROOM}, ${RECORDS}, ${RECORDS} section`)
    );
    for (const gone of held.difference(parts)) {
      held.delete(gone);
      sizes.unobserve(gone);
    }
    for (const part of parts.difference(held)) {
      held.add(part);
      sizes.observe(part);
    }
  };
  hold();
  if (mounting) {
    deliverWithRoot();
  }
  const inside = new MutationObserver(() => {
    hold();
    sizes.readNext();
  });
  inside.observe(card, { childList: true, subtree: true });

  const onscroll = ({ target }: Event) => {
    const into =
      target instanceof Element &&
      target.matches(RECORDS) &&
      target.scrollTop > 0;
    if (into !== scrolled) {
      scrolled = into;
      drawCuts(fold);
    }
  };
  card.addEventListener("scroll", onscroll, { capture: true, passive: true });
  return () => {
    card.removeEventListener("scroll", onscroll, { capture: true });
    inside.disconnect();
    sizes.disconnect();
  };
};
