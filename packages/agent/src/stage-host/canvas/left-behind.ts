/**
 * What a story's own module copies (own.ts) leave on a width's window past
 * the story: a listener on the window or its document, and a timer, that
 * code meant to run for the page's life sets and never lets go of (a store
 * that starts its client as it loads). The app has one copy of that code.
 * Here each mount evaluates it again, and what each copy left stood for
 * good: a conversation left eight listeners and an interval a step, every
 * copy it had been drawn by still answering each key and each focus.
 *
 * One is a copy's when the code nearest its adding, past any library that
 * adds it on its behalf, is a copy's. It is let go once both hold:
 *
 * - every copy that stood as it was added is gone;
 * - a copy since has added the same again, from the same place in the code.
 *
 * The second keeps what the page still uses: a library every story shares
 * may put up one listener for them all the first time a story's code calls
 * it, and never again (Solid's delegated events), so no later copy adds it
 * and it stays. What a copy leaves, each copy leaves, so the last one's is
 * all that ever stands.
 */

import { whenGone } from "@cawco/core/realm";

/** Where a copy's code names itself (own.ts `ownPlace`): served by nothing, read back by the page. A number for each version of a module follows it, then the module's address. */
export const RUNNER_CODE = "/@cawco/runner/";

/** A stack's frame in a copy's code, by any engine: its module's address caught, its place in it not, so an edit that moves its lines leaves it the same. */
const COPY_FRAME = new RegExp(`${RUNNER_CODE}\\d+(\\S*?)(?::\\d+)+\\)?$`, "u");

type Heard = EventListenerOrEventListenerObject;
type HeardOptions = AddEventListenerOptions | boolean | undefined;

/** One listener or timer a copy's code added. */
interface Left {
  /** The copies that stood as it was added. */
  by: ReadonlySet<object>;
  letGo: () => void;
  readonly place: string;
}

/** Where the code running now adds `what`: the calls down to the nearest of a copy's code, by any library between; undefined where no copy's code called. */
const placeOf = (what: string): string | undefined => {
  const frames = (new Error(what).stack ?? "").split("\n");
  const copy = frames.findIndex((frame) => COPY_FRAME.test(frame));
  return copy === -1
    ? undefined
    : [
        what,
        ...frames.slice(0, copy),
        frames[copy]?.replace(COPY_FRAME, "$1"),
      ].join("\n");
};

/** What stands on one window of its stories' copies: {@link copyStands}, for that window. */
function heldBy(win: Window & typeof globalThis): () => () => void {
  const copies = new Set<object>();
  const left = new Map<string, Set<Left>>();
  const stands = ({ by }: Left) => [...by].some((copy) => copies.has(copy));
  /** What copies now gone left at `place` let go, where one since stands there. */
  const sweep = (place: string, all: Set<Left>) => {
    for (const one of all) {
      if (!stands(one)) {
        one.letGo();
        all.delete(one);
      }
    }
    if (all.size === 0) {
      left.delete(place);
    }
  };
  const added = (place: string, letGo: () => void): Left => {
    const one: Left = { by: new Set(copies), letGo, place };
    const all = left.get(place) ?? new Set();
    sweep(place, all);
    all.add(one);
    left.set(place, all);
    return one;
  };
  const dropped = (one: Left) => {
    left.get(one.place)?.delete(one);
  };

  /** Each listener's own entries, by where and for what it listens. */
  const listening = new WeakMap<Heard, Map<string, Left>>();
  for (const [name, target] of [
    ["window", win],
    ["document", win.document],
  ] as const) {
    const add = target.addEventListener.bind(target);
    const remove = target.removeEventListener.bind(target);
    const forWhat = (type: string, options: HeardOptions) =>
      `${name} ${type} ${typeof options === "object" ? !!options.capture : !!options}`;
    target.addEventListener = (
      type: string,
      heard: Heard | null,
      options?: HeardOptions
    ) => {
      add(type, heard as Heard, options);
      const what = forWhat(type, options);
      const known = heard && listening.get(heard)?.get(what);
      if (known) {
        // The one function again is the one listener, now this copy's too.
        known.by = new Set([...known.by, ...copies]);
        return;
      }
      const place = heard ? placeOf(what) : undefined;
      if (!(heard && place)) {
        return;
      }
      // Held weakly: one the browser let go of itself (`once`, a signal) is kept by nothing here.
      const held = new WeakRef(heard);
      const one = added(place, () => {
        const still = held.deref();
        if (still) {
          remove(type, still, options);
        }
      });
      const its = listening.get(heard) ?? new Map<string, Left>();
      its.set(what, one);
      listening.set(heard, its);
    };
    target.removeEventListener = (
      type: string,
      heard: Heard | null,
      options?: HeardOptions
    ) => {
      remove(type, heard as Heard, options);
      const its = heard && listening.get(heard);
      const one = its?.get(forWhat(type, options));
      if (one) {
        its?.delete(forWhat(type, options));
        dropped(one);
      }
    };
  }

  /** Each timer a copy's code set that stands, by its id: intervals and timeouts share theirs. */
  const timing = new Map<number, Left>();
  const clear = win.clearTimeout.bind(win);
  const ended = (id: number | undefined) => {
    const one = id === undefined ? undefined : timing.get(id);
    if (one && id !== undefined) {
      timing.delete(id);
      dropped(one);
    }
  };
  for (const kind of ["setInterval", "setTimeout"] as const) {
    const set = win[kind].bind(win);
    const setting = (run: TimerHandler, ...rest: [number?, ...unknown[]]) => {
      const place = placeOf(kind);
      if (!place) {
        return set(run, ...rest);
      }
      const id: number =
        kind === "setTimeout" && typeof run === "function"
          ? set(
              (...given: unknown[]) => {
                ended(id);
                Reflect.apply(run, win, given);
              },
              ...rest
            )
          : set(run, ...rest);
      timing.set(
        id,
        added(place, () => {
          timing.delete(id);
          clear(id);
        })
      );
      return id;
    };
    Object.assign(win, { [kind]: setting });
  }
  const cleared = (id: number | undefined) => {
    clear(id);
    ended(id);
  };
  Object.assign(win, { clearInterval: cleared, clearTimeout: cleared });

  return () => {
    const copy = {};
    copies.add(copy);
    return () => {
      copies.delete(copy);
      for (const [place, all] of left) {
        if ([...all].some(stands)) {
          sweep(place, all);
        }
      }
    };
  };
}

/** What stands on each window ({@link heldBy}), until its document goes: a frame that loads another keeps its window's name, with none of what was put on it. */
const windows = new WeakMap<Window, () => () => void>();

/** A story's own copy of its modules stands on window `win` from now until the answer is called: what its code adds there and leaves goes by this file's rule. */
export function copyStands(win: Window & typeof globalThis): () => void {
  let stands = windows.get(win);
  if (!stands) {
    stands = heldBy(win);
    windows.set(win, stands);
    whenGone(win, () => windows.delete(win));
  }
  return stands();
}
