/**
 * A decision card's own words, written in the host's composer over the card
 * (core card-writing.ts). The page's script can do one thing here: ask, on
 * a press of the person's, for a card's field to be written ({@link
 * CardWritings.ask}). The place is read by the overlay off the house's own
 * card, never taken from the page.
 */
import { bringIntoView } from "@cawco/core/bring-into-view";
import {
  CARD_PLACE,
  CARD_WRITE_AT,
  type CardField,
  type CardWriting,
} from "@cawco/core/card-writing";
import { rectOf } from "./frames";
import { cardsOf, hearTrees } from "./trees";

/** Hears whether the host writes for the page, and which card's field it is writing. */
export type CardWritingListener = (
  able: boolean,
  writing: CardWriting | null
) => void;

export interface CardWritings {
  /** The host can write for the page, or can't (its hello says). */
  able: (able: boolean) => void;
  /** The person asks to write `choice`'s `field`; whether the host was asked. */
  ask: (choice: string, field: CardField) => boolean;
  /** The host's composer has gone. */
  ended: () => void;
  /** Told how it stands now, and as it changes. */
  on: (listener: CardWritingListener) => () => void;
  /** The host's composer stands `height` px tall. */
  room: (height: number) => void;
  /** What of the page is in view changed (a keyboard rose over its foot): the field being written comes back into it. */
  shown: () => void;
}

export const cardWritings = (deps: {
  /** The host is asked to write a field. */
  asks: (writing: CardWriting) => void;
  post: (type: string, payload: object) => void;
  /** The person pressed something here a moment ago (witness.ts). */
  pressed: () => boolean;
}): CardWritings => {
  let hosted = false;
  let writing: CardWriting | null = null;
  let height = 0;
  /** The field is to be in view once its place is laid out: as it opens, as its composer grows, as the page's foot is covered. A scroll of the person's own is left as it is. */
  let bring = false;
  /** What the host was last told of the place, so a frame that moved nothing says nothing. */
  let told = "";
  let frame = 0;
  const listeners = new Set<CardWritingListener>();
  const tell = () => {
    for (const listener of listeners) {
      listener(hosted, writing);
    }
  };

  /** Where the field stands on its card, drawn anew by the page or not; null while the page draws no such card. */
  const placeOf = ({ choice, field }: CardWriting): HTMLElement | null =>
    cardsOf(document)?.querySelector<HTMLElement>(
      `[data-cawco-choice="${CSS.escape(choice)}"] [${CARD_PLACE}="${field}"]`
    ) ?? null;
  const boxOf = (place: HTMLElement | null) => {
    if (!place?.checkVisibility()) {
      return null;
    }
    const { height: h, width: w, x, y } = rectOf(place);
    return { h, w, x, y };
  };

  /** The place, kept its room and said to the host, each frame while a field is written: a fold opening, a card growing over it and a scroll all move it. */
  const follow = () => {
    if (!writing) {
      frame = 0;
      return;
    }
    const place = placeOf(writing);
    if (place && height > 0) {
      place.style.setProperty("block-size", `${height}px`);
      if (bring && place.checkVisibility()) {
        bring = false;
        bringIntoView(place);
      }
    }
    const box = boxOf(place);
    const now = JSON.stringify(box);
    if (now !== told) {
      told = now;
      deps.post(CARD_WRITE_AT, { ...writing, box });
    }
    frame = requestAnimationFrame(follow);
  };
  // The scroll's own frame, not the one after it: the composer keeps to its card.
  hearTrees("scroll", () => {
    if (writing) {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(follow);
    }
  });

  return {
    able: (able) => {
      hosted = able;
      tell();
    },
    ask: (choice, field) => {
      if (!(hosted && deps.pressed() && cardsOf(document))) {
        return false;
      }
      writing = { choice, field };
      height = 0;
      told = "";
      // The card draws the field's place for whoever hears this.
      tell();
      deps.asks(writing);
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(follow);
      return true;
    },
    ended: () => {
      writing = null;
      tell();
    },
    on: (listener) => {
      listeners.add(listener);
      listener(hosted, writing);
      return () => listeners.delete(listener);
    },
    room: (px) => {
      bring ||= px !== height;
      height = px;
    },
    shown: () => {
      bring = true;
    },
  };
};
