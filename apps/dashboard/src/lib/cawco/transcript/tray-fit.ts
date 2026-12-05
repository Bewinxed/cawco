/**
 * The delegate tray's fit as it was last measured, kept so the server draws
 * the row the page will: how many chips stand in it and which go into "+N"
 * turn on the row's width and each chip's floor (DelegateTray `fit`), which
 * only a browser can measure. Drawn without them, the server stood every
 * chip in the row, past its end, and the page folded them into "+N" as it
 * hydrated.
 *
 * Kept in localStorage, the source, and as a pref (lib/platform/prefs.ts),
 * the server's copy, which the layout's load reads (`trayFit`). Entries,
 * the most recently measured last, as many as fit a cookie:
 * - `row:<session>`: that conversation's tray row width, px;
 * - `row:phone`, `row:desk`: the last measured on each, for a conversation
 *   whose own row was never measured here;
 * - `floor:<child>`: a chip's floor, px, where it is more than the least.
 */
import {
  keepPrefs,
  newestThatFit,
  TRAY_FIT_PREF,
} from "#lib/platform/prefs.js";
import { store, stored } from "#lib/platform/storage.js";

/** The kept measures, by entry; nothing for a value that is not them. */
export function parseTrayFit(
  raw: string | null | undefined
): Record<string, number> {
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
        (entry): entry is [string, number] =>
          typeof entry[1] === "number" && Number.isFinite(entry[1])
      )
    );
  } catch {
    return {};
  }
}

/** The width `session`'s tray row was last measured at in `kept`, else the device's last (`narrow`: a phone's); 0 for none. */
export function keptRow(
  kept: Record<string, number>,
  session: string,
  narrow: boolean
): number {
  return kept[`row:${session}`] ?? kept[narrow ? "row:phone" : "row:desk"] ?? 0;
}

/** A chip's floor as last measured in `kept`; none where it was the least. */
export const keptFloor = (
  kept: Record<string, number>,
  child: string
): number | undefined => kept[`floor:${child}`];

/**
 * Measures settle together (a row and its chips, as a tray mounts): they go
 * to the server as one request once they have, not one each.
 */
const SEND_AFTER = 400;
let sending: ReturnType<typeof setTimeout> | undefined;

/** Keeps measures for the server's next render (client only); an entry given undefined is let go. */
export function rememberTrayFit(
  measured: Record<string, number | undefined>
): void {
  const kept = new Map(
    Object.entries(parseTrayFit(stored("local", TRAY_FIT_PREF)))
  );
  let changed = false;
  for (const [key, value] of Object.entries(measured)) {
    if (kept.get(key) === value) {
      continue;
    }
    changed = true;
    kept.delete(key);
    if (value !== undefined) {
      kept.set(key, value);
    }
  }
  if (!changed) {
    return;
  }
  const fit = newestThatFit([...kept]);
  store("local", TRAY_FIT_PREF, fit);
  clearTimeout(sending);
  sending = setTimeout(
    () => keepPrefs({ [TRAY_FIT_PREF]: stored("local", TRAY_FIT_PREF) ?? fit }),
    SEND_AFTER
  );
}
