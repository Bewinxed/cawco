/**
 * Where a question's picture or clip is read (core ask-card.ts `Shown`): the
 * hub's held copy of it (hub ask-shown.ts, `GET /api/asks/:id/shown`), which
 * stands while the asking machine is away. A states file provides its own
 * source ({@link provideShownSource}), so a story draws its fixtures' files.
 */
import { getContext, setContext } from "svelte";
import { hub } from "#lib/platform/hub.js";
import { hubFile, type ServedFile } from "#lib/platform/hub-file.js";

/** Where a question's or an option's shown file is: its ask, its question's place, and its option's. */
export interface ShownPlace {
  ask: string;
  option?: number;
  question: number;
}

/** The file shown at a place: its address and its read; null where none stands. */
export type ShownSource = (place: ShownPlace) => ServedFile | null;

const KEY = Symbol("ask-shown-source");

/** The hub's held copy, by its route. */
const fromHub: ShownSource = ({ ask, question, option }) =>
  hubFile(hub.api.asks({ id: ask }).shown, {
    q: String(question),
    ...(option === undefined ? {} : { o: String(option) }),
  });

/** The source every card under the caller reads its shown files from. */
export const provideShownSource = (source: ShownSource): void => {
  setContext(KEY, source);
};

/** The source a card reads its shown files from: a states file's own, else the hub's. */
export const shownSourceHere = (): ShownSource =>
  getContext<ShownSource | undefined>(KEY) ?? fromHub;
