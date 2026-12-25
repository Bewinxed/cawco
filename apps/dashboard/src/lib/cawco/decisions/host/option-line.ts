/** What a card's program says, as its Decision and its Options read it off their props. */
import { optionLine } from "@cawco/core/ask-card";
import { programNext } from "@cawco/core/decisions";

/** A prop's text; undefined for anything else. */
export const textOf = (value: unknown): string | undefined =>
  typeof value === "string" ? value : undefined;

/** An Option's line: what happens next if it is picked (an older page's line and cost), and that it can't be undone. */
export const optionLineOf = (props: {
  cost?: unknown;
  irreversible?: unknown;
  next?: unknown;
}): string =>
  optionLine({
    next: programNext(props),
    irreversible: props.irreversible === true,
  });
