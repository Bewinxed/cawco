/**
 * The rail opens a session's card beside its row, by a resting mouse or a
 * key (SessionHover): a session row standing in it says so to a screen
 * reader and leaves its Peek button to a finger. A row in any other list
 * has no card, and keeps the button.
 */
import { getContext, setContext } from "svelte";

const KEY = Symbol("row-cards");

export const provideRowCards = (): void => {
  setContext(KEY, true);
};

/** Whether the rows here open a card, read at a component's start. */
export const rowCardsHere = (): boolean => getContext<boolean>(KEY) === true;
