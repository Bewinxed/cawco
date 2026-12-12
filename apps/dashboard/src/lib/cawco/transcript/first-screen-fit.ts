/**
 * Where the reader left each conversation: at its tail, or at a place away
 * from it, the block at the view's top and how far into it (`keptPlace`).
 * One record for every way back to it: a reload, whose server reads the
 * newest page back through the place and draws the first screen there
 * (Transcript `servedPlace`), and a pane made again in the page (KeptPlace
 * `resume`). Kept by every transcript, whichever drew it, at each rest and
 * as it hides (KeptPlace `keepWhere`). The tail is kept as no entry: a
 * conversation left at its tail has its entry taken away, so it is never
 * returned to a row it was left at before.
 *
 * Kept in localStorage, the source, and as a pref (lib/platform/prefs.ts),
 * the server's copy, which the layout's load reads (`firstScreens`): each
 * conversation's place, the most recently left last, as many as fit a
 * cookie. One that did not fit is the tail.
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
const keptPlace = (at: KeptPlaceAt): string =>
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

/** `session`'s place as this browser keeps it (client only); null at the tail. */
export const placeKeptFor = (session: string): KeptPlaceAt | null =>
  placeOf(parseFirstScreens(stored("local", FIRST_SCREEN_PREF))[session]);

/** Keeps where the reader left `session` (client only): `at`, or its tail with null. */
export function rememberPlace(session: string, at: KeptPlaceAt | null): void {
  const from = at ? keptPlace(at) : undefined;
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
