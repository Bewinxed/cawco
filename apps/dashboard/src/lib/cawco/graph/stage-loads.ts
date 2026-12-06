/**
 * Stage pages framed outside a design graph (DirectionStage: a parked
 * pick's directions in the composer, a reply block's) load one at a time
 * per stage origin. Each is the graph's whole stage page, its component's
 * module graph and all (some 1,300 modules for a screen), and the
 * directions of one design are one page each: framed at once, a design's
 * three directions asked the stage for every module three times over in
 * the same moment, all of it one renderer's (the frames share the
 * dashboard's site), and Chrome refused the rest
 * (`net::ERR_INSUFFICIENT_RESOURCES`). One at a time, each page after the
 * first finds the stage's answers in the browser's cache.
 */

/** The last turn asked for on each stage origin: the next waits on it. */
const turns = new Map<string, Promise<void>>();

/**
 * `start` once every page asked for before on stage `origin` has loaded,
 * the turn held until `done` settles (the page drew, failed, or its frame
 * went). A frame that goes while it waits resolves `done` itself, and its
 * `start` checks it still stands.
 */
export function inTurn(
  origin: string,
  start: () => void,
  done: Promise<void>
): void {
  const before = turns.get(origin) ?? Promise.resolve();
  const settled = before.then(() => {
    start();
    return done;
  });
  turns.set(origin, settled);
  settled.finally(() => {
    if (turns.get(origin) === settled) {
      turns.delete(origin);
    }
  });
}
