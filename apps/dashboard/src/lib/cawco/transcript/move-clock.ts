/**
 * THE CLOCK A MOVE OF THE COMPOSER'S STACK RUNS ON, AND ALL THAT GOES WITH IT
 * SETS OUT AT ONCE. A fold moves the card, the tray row on it, the cards'
 * window, the conversation's rows and a sheet standing on them. The card is
 * set going in the press; the window and the rows, whose places are read off
 * the page, only inside the layout of the frame that draws the press. WebKit
 * hands the compositor an animation begun there an update later than one begun
 * before it, and drew the card some 50ms down over a conversation standing
 * still (27.3 Simulator, 2026-12-26: all made in one update, one frame of the
 * recording with the card gone and nothing in its place).
 *
 * So a move's clock is held at its start through the frames that lay the move
 * out ({@link LAID_OUT}), with every animation on it ({@link goesWith}): each
 * is drawn where it sets out from. In the next frame's callbacks they are all
 * started, on that frame's time. What the press and that layout cost is no
 * part of the move then: started in the press, a move had run most of its way
 * by its first drawn frame on a phone.
 */

/** The frames a move is laid out in: the press's, which moves the pill and the rows, and the one after, which gives back the room the rows were held in (ScrollPin `#giveRideBack`) and carries them by it. */
const LAID_OUT = 2;

/** Each clock still held, and what waits on it. */
const held = new WeakMap<Animation, Animation[]>();

/** The clock of a move `ms` long on `easing`: held until the frames that lay it out are drawn, or over at once where it takes no time. */
export function moveClock(ms: number, easing: string): Animation {
  const clock = new Animation(
    new KeyframeEffect(null, null, { duration: ms, easing }),
    document.timeline
  );
  if (ms <= 0) {
    clock.play();
    clock.startTime = document.timeline.currentTime;
    return clock;
  }
  clock.pause();
  held.set(clock, []);
  const next = (frames: number) =>
    requestAnimationFrame(() =>
      frames > 0 ? next(frames - 1) : setOut(clock)
    );
  next(LAID_OUT);
  return clock;
}

/** Starts `clock` and all that waits on it on this frame's time; one let go of meanwhile stays so. */
function setOut(clock: Animation): void {
  const riders = held.get(clock) ?? [];
  held.delete(clock);
  for (const run of [clock, ...riders]) {
    if (run.playState === "paused") {
      run.startTime = document.timeline.currentTime;
    }
  }
}

/** `clock`'s move is still to land: held, or running (a keyboard's fall, a transition, until it is ready too). */
export const underWay = (clock: Animation): boolean =>
  held.has(clock) || clock.pending || clock.playState === "running";

/** `clock`'s move has begun: what joins it goes on from where it is drawn. */
export const hasSetOut = (clock: Animation): boolean =>
  !(held.has(clock) || clock.pending) && clock.playState === "running";

/** `run` goes on `clock`, started when it is, so the two stand at one point of one curve. */
export function goesWith(run: Animation, clock: Animation): void {
  const waiting = held.get(clock);
  if (waiting) {
    run.pause();
    waiting.push(run);
    return;
  }
  if (!clock.pending) {
    run.startTime = clock.startTime;
    return;
  }
  clock.ready.then(
    () => {
      if (run.playState === "running" && clock.startTime !== null) {
        run.startTime = clock.startTime;
      }
    },
    () => undefined
  );
}
