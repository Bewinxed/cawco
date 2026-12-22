/**
 * Media conditions the canvas answers other than the browser would: reduced
 * motion as the view says (pseudo.ts `forceMotion`), a height query as the
 * story's screen does (screen.ts). Each says how it reads a list's text; a
 * list stands at its own text read by each of them in turn, so one let go
 * puts back its own part alone.
 */

/** Who answers a list, in the order they read it. */
type Reader = "motion" | "screen";
type Read = (text: string) => string;

interface Answered {
  by: Map<Reader, Read>;
  own: string;
}

const lists = new WeakMap<MediaList, Answered>();

/** Conditions that hold and fail at any width, valid inside `and`. */
export const HOLDS = "(min-width: 0px)";
export const FAILS = "(not (min-width: 0px))";

/** `list`'s own text, whoever answers it. */
export const ownText = (list: MediaList): string =>
  lists.get(list)?.own ?? list.mediaText;

/** `list` read by `reader` with `read` from now on, or no more (null). Written only when it changes: each write is a new media query the engine restyles the page for. */
export function answerList(
  list: MediaList,
  reader: Reader,
  read: Read | null
): void {
  const had = lists.get(list);
  const own = ownText(list);
  if (!had && (read === null || read(own) === own)) {
    return;
  }
  const by = had?.by ?? new Map<Reader, Read>();
  if (read) {
    by.set(reader, read);
  } else {
    by.delete(reader);
  }
  lists.set(list, { by, own });
  const motion = by.get("motion")?.(own) ?? own;
  const next = by.get("screen")?.(motion) ?? motion;
  if (list.mediaText !== next) {
    list.mediaText = next;
  }
}
