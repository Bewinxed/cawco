/**
 * A read of the hub looked at again every {@link LOOK_MS} while the page is
 * seen, one look per key however many views follow it: a design a view only
 * shows (design-drawing.ts), what a parked card's pieces show
 * (parked/card-media.ts). A piece's Try again, and one whose address serves
 * it no more (`cawco:revision`, decisions/host Preview), looks at once,
 * where it is served asked again.
 */

/** How often it is looked at: the hub's own look at a design an open page shows (hub stage-builds.ts `LOOK_MS`). */
const LOOK_MS = 2000;

/** A read made afresh for each key followed, keeping what it learns between looks, but on one asked `afresh`; null when nothing came back. */
type Reads<T> = () => (afresh: boolean) => Promise<T | null>;

interface Followed<T> {
  heard: Set<(now: T) => void>;
  last: T | null;
  stop: () => void;
}

/** Looks with `read` until stopped, each answer told `tell`. */
function look<T>(
  read: (afresh: boolean) => Promise<T | null>,
  tell: (now: T) => void
): () => void {
  let live = true;
  let next: ReturnType<typeof setTimeout> | undefined;
  const again = async (asked?: Event): Promise<void> => {
    clearTimeout(next);
    const now =
      document.visibilityState === "visible"
        ? await read(asked !== undefined)
        : null;
    if (!live) {
      return;
    }
    if (now !== null) {
      tell(now);
    }
    clearTimeout(next);
    next = setTimeout(() => again(), LOOK_MS);
  };
  addEventListener("cawco:revision", again);
  again();
  return () => {
    live = false;
    clearTimeout(next);
    removeEventListener("cawco:revision", again);
  };
}

/** A set of things looked at, each by its key: `follow` hears what it is now and each change; returns its stop. */
export const looked = <T>() => {
  const followed = new Map<string, Followed<T>>();
  return (
    key: string,
    reads: Reads<T>,
    heard: (now: T) => void
  ): (() => void) => {
    let one = followed.get(key);
    if (!one) {
      const made: Followed<T> = {
        heard: new Set(),
        last: null,
        stop: () => undefined,
      };
      made.stop = look(reads(), (now) => {
        if (JSON.stringify(now) === JSON.stringify(made.last)) {
          return;
        }
        made.last = now;
        for (const each of made.heard) {
          each(now);
        }
      });
      followed.set(key, made);
      one = made;
    }
    const held = one;
    held.heard.add(heard);
    if (held.last !== null) {
      heard(held.last);
    }
    return () => {
      held.heard.delete(heard);
      if (held.heard.size === 0) {
        held.stop();
        followed.delete(key);
      }
    };
  };
};
