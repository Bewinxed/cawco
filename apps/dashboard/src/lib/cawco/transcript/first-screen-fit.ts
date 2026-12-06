/**
 * Where the reader left each conversation away from its tail, kept so a
 * reload returns there: the block at the view's top and how far into it
 * (`keptPlace`). The server reads the newest page back through it and draws
 * the first screen there (Transcript `servedPlace`), and the page returns to
 * it (KeptPlace `resume`). A conversation left at its tail keeps nothing,
 * and its first screen is the tail of the page the server read.
 *
 * Kept in localStorage, the source, and as a pref (lib/platform/prefs.ts),
 * the server's copy, which the layout's load reads (`firstScreens`): each
 * conversation's place, the most recently left last, as many as fit a
 * cookie.
 */
import {
  FIRST_SCREEN_PREF,
  keepPrefs,
  newestThatFit,
} from "#lib/platform/prefs.js";
import { store, stored } from "#lib/platform/storage.js";

/** What marks a kept value as a reader's place. */
const PLACE = "@";

/** A reader's place away from the tail: the block at the view's top, and how far into it. */
export interface KeptPlaceAt {
  block: string;
  into: number;
}

/** `at` as the pref keeps it. */
export const keptPlace = (at: KeptPlaceAt): string =>
  `${PLACE}${Math.round(at.into)}${PLACE}${at.block}`;

/** The reader's place a kept value names; null for none. */
export function placeOf(kept: string | undefined): KeptPlaceAt | null {
  if (!kept?.startsWith(PLACE)) {
    return null;
  }
  const at = kept.indexOf(PLACE, 1);
  const into = Number(kept.slice(1, at));
  const block = kept.slice(at + 1);
  return at > 1 && block && Number.isFinite(into) ? { block, into } : null;
}

/** The kept places, by conversation; nothing for a value that is not one (a first screen's row an older page kept among them). */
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
        (entry): entry is [string, string] =>
          typeof entry[1] === "string" && placeOf(entry[1]) !== null
      )
    );
  } catch {
    return {};
  }
}

/** Keeps `session`'s reader's place away from the tail for the server's next render (client only, `keptPlace`); undefined lets it go. */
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
