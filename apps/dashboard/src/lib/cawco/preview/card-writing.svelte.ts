/**
 * A decision card's own words, written here and not on its page (core
 * card-writing.ts): the page asks, on the person's press in it, and says
 * where the field stands. This holds which field is being written and where;
 * CardNote draws the composer there.
 */
import {
  CARD_WRITE,
  CARD_WRITE_AT,
  CARD_WRITTEN,
  type CardBox,
  type CardWriting,
  cardWritingOf,
} from "@cawco/core/card-writing";
import type { FrameSays } from "@cawco/core/page-wire";
import { pressedInNow } from "#lib/platform/frame-press.js";

/** `value` as a box on the page; null for none, or anything else. */
const boxOf = (value: unknown): CardBox | null => {
  if (typeof value !== "object" || value === null) {
    return null;
  }
  const { h, w, x, y } = value as Record<keyof CardBox, unknown>;
  return [h, w, x, y].every((one) => Number.isFinite(one))
    ? { h: h as number, w: w as number, x: x as number, y: y as number }
    : null;
};

export interface CardWritingDeps {
  readonly frame: () => HTMLIFrameElement | null | undefined;
  readonly post: (message: FrameSays) => void;
  /** Whoever draws it is asked for now (the comment kit, a pane's doc). */
  readonly wanted?: () => void;
}

export class CardWritings {
  /** The field being written; null while none is. */
  now = $state.raw<CardWriting | null>(null);
  /** Where it stands in the frame's own box, px, as the page last said; null while the page doesn't draw it. */
  box = $state.raw<CardBox | null>(null);
  /** The composer as it stands (CardNote). */
  note = $state.raw<{ leave: () => void } | undefined>();
  readonly #deps: CardWritingDeps;

  constructor(deps: CardWritingDeps) {
    this.#deps = deps;
  }

  /** The page's word, off `event`: true when it was one of these. */
  heard(
    message: Record<string, unknown> & { type: string },
    event: MessageEvent
  ): boolean {
    if (message.type === CARD_WRITE) {
      const asked = cardWritingOf(message);
      // Its script may ask at any moment: only the person's own press opens it.
      if (asked && pressedInNow(this.#deps.frame(), event)) {
        this.#deps.wanted?.();
        this.now = asked;
      }
      return true;
    }
    if (message.type === CARD_WRITE_AT) {
      const { now } = this;
      if (now && cardWritingOf(message)?.choice === now.choice) {
        this.box = boxOf(message.box);
      }
      return true;
    }
    return false;
  }

  /** The person pressed the page outside the composer: it puts itself away, once everything in it is kept. */
  readonly leave = (): void => this.note?.leave();

  /** The composer has gone: the page draws what it kept. */
  readonly over = (): void => {
    if (!this.now) {
      return;
    }
    this.now = null;
    this.box = null;
    this.#deps.post({ type: CARD_WRITTEN });
  };
}
