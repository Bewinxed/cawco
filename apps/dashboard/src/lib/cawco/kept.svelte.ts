/**
 * How the sidebar's lists are grouped, folded, pinned and unfolded, as the
 * first paint draws them. Each is a localStorage document, its source, whose
 * every write sends a copy to the server (prefs.ts `KEPT`, storage.ts
 * `writeJson`); the layout's load hands those copies to the page as `kept`.
 * While the first paint holds (first-render.svelte.ts), a store draws the
 * server's copy, so the server's HTML and the hydrated page group the same
 * rows the same way; then its own.
 */
import { page } from "$app/state";
import { firstRender } from "../platform/first-render.svelte";
import { asPref, KEPT, keepPrefs, type Pref } from "../platform/prefs";
import { stored } from "../platform/storage";

/** The server's copy of localStorage's `key`, as this page was rendered with it; null for none. */
function servedRaw(key: string): string | null {
  const pref = KEPT[key];
  const { kept } = page.data;
  return (pref && kept?.[pref]) ?? null;
}

/**
 * Each document's server copy as `parse` read it, by key, with the copy it
 * was read from. A store's getter is read once a row in the lists it draws
 * (the session filter, once per delegate in Recent's and the rail's walks
 * over the board), and parsed afresh each time while the first paint held,
 * the copy was read as many times as the board has rows: 30 ms of the task
 * that hydrates a conversation pane on a fleet of two thousand sessions.
 * A read is a pure function of the copy, so one request's never differs
 * from another's that sent the same copy.
 */
const servedReads = new Map<string, { raw: string | null; value: unknown }>();

/**
 * What a store draws for its document `key`: `own` (its localStorage
 * answer), or while the first paint holds, the server's copy read by
 * `parse` (which takes null for none), once per copy.
 */
export function drawnFrom<T>(
  key: string,
  own: T,
  parse: (raw: string | null) => T
): T {
  if (!firstRender.held) {
    return own;
  }
  const raw = servedRaw(key);
  const read = servedReads.get(key);
  if (read && read.raw === raw) {
    return read.value as T;
  }
  const value = parse(raw);
  servedReads.set(key, { raw, value });
  return value;
}

/**
 * Sends the server every copy that is behind this browser's own document
 * (written by another window, or before the copies were kept): once the
 * first paint has let go, so the next render draws what this page does.
 */
export function sendKept(): void {
  const behind: Partial<Record<Pref, string | null>> = {};
  for (const [key, pref] of Object.entries(KEPT)) {
    const own = stored("local", key);
    const copy = own === null ? null : asPref(own);
    if (copy !== servedRaw(key)) {
      behind[pref] = copy;
    }
  }
  if (Object.keys(behind).length > 0) {
    keepPrefs(behind);
  }
}
