/**
 * How much of a conversation's tail its first screen draws, as the page
 * last measured it: the row the view and a half above it reached, from the
 * tail (Transcript `servedRows`). The server reads a page of the newest rows
 * (`FIRST_SCREEN_PAGE`), most of which stand above the view; drawn whole,
 * they were half of WebKit's first frame for the five or so the reader
 * sees. Rows newer than the kept one are drawn too, so new turns since only
 * add; a kept row no longer in the page draws the page whole.
 *
 * Kept in localStorage, the source, and as a pref (lib/platform/prefs.ts),
 * the server's copy, which the layout's load reads (`firstScreens`): each
 * conversation's row key, the most recently measured last, as many as fit
 * a cookie. An empty key (`AWAY`) is a conversation its reader left away
 * from its tail: its page returns to that place, so the server draws it no
 * first screen of the tail (KeptPlace `standsAtTail`).
 */
import {
  FIRST_SCREEN_PREF,
  keepPrefs,
  newestThatFit,
} from "#lib/platform/prefs.js";
import { store, stored } from "#lib/platform/storage.js";

/** The kept row of a conversation its reader left away from its tail. */
export const AWAY = "";

/** The kept rows, by conversation; nothing for a value that is not them. */
export function parseFirstScreens(
  raw: string | null | undefined
): Record<string, string> {
  if (!raw) {
    return {};
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") {
      return {};
    }
    return Object.fromEntries(
      Object.entries(parsed).filter(
        (entry): entry is [string, string] => typeof entry[1] === "string"
      )
    );
  } catch {
    return {};
  }
}

/** The rows of `rows` from `from`'s on; every one where it is none or not among them. */
export function fromKept<T extends { key: string }>(
  rows: T[],
  from: string | undefined
): T[] {
  const at =
    from === undefined ? -1 : rows.findIndex((row) => row.key === from);
  return at > 0 ? rows.slice(at) : rows;
}

/** Keeps `session`'s first row to draw for the server's next render (client only), `AWAY` its reader's place away from the tail; undefined lets it go. */
export function rememberFirstScreen(
  session: string,
  from: string | undefined
): void {
  const kept = new Map(
    Object.entries(parseFirstScreens(stored("local", FIRST_SCREEN_PREF)))
  );
  if (kept.get(session) === from) {
    return;
  }
  kept.delete(session);
  if (from !== undefined) {
    kept.set(session, from);
  }
  const fit = newestThatFit([...kept]);
  store("local", FIRST_SCREEN_PREF, fit);
  keepPrefs({ [FIRST_SCREEN_PREF]: fit });
}
