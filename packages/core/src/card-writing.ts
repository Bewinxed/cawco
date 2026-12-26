/**
 * What the person writes on a decision card, written in the host's own
 * composer (the dashboard's), which stands over the card where the page
 * keeps its place: the page has no way to CawCo's names, skills and files,
 * and is handed none.
 *
 * The page's half of it is an ask. The person presses "Add a note", or
 * Other, and the overlay says which card, and where on the page the words
 * go ({@link CARD_WRITE}); it says the place again as the page moves it, and
 * none while it isn't drawn ({@link CARD_WRITE_AT}). The host writes the words to the
 * artifact's doc on its own link, says how tall its composer stands, so the
 * card keeps that room ({@link CARD_WRITE_ROOM}), that the person is
 * writing, so the page's own Send waits ({@link CARD_WRITING}), and when it
 * is over ({@link CARD_WRITTEN}). The page hears nothing of the words but
 * what its doc keeps, as it hears a pick.
 */

/** The parts of a card the person's own words stand in: its note, or Other's line. */
const CARD_FIELDS = ["note", "words"] as const;
export type CardField = (typeof CARD_FIELDS)[number];

/** One card's field being written. */
export interface CardWriting {
  choice: string;
  field: CardField;
}

/** The attribute a card keeps a field's place with: the element's box is where the host's composer stands, its value the field. */
export const CARD_PLACE = "data-cawco-written";

/** Page to host: the person asks to write `choice`'s `field`, which stands at `box`. */
export const CARD_WRITE = "cawco:card-write";
/** Page to host: where the field being written stands now, `box`; none while it isn't on the page. */
export const CARD_WRITE_AT = "cawco:card-write-at";
/** Host to page: the composer stands `height` px tall. */
export const CARD_WRITE_ROOM = "cawco:card-write-room";
/** Host to page: the person is writing now. */
export const CARD_WRITING = "cawco:card-writing";
/** Host to page: the composer has gone. */
export const CARD_WRITTEN = "cawco:card-written";

/** A box in the page's viewport, px. */
export interface CardBox {
  h: number;
  w: number;
  x: number;
  y: number;
}

/** `said` as the card's field it names, read off a page's message; null for anything else. */
export const cardWritingOf = (
  said: Record<string, unknown>
): CardWriting | null => {
  const field = CARD_FIELDS.find((one) => one === said.field);
  return field && typeof said.choice === "string" && said.choice !== ""
    ? { choice: said.choice, field }
    : null;
};
