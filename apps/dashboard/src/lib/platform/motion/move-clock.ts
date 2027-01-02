/**
 * THE CLOCK A MOVE RUNS ON, AND ALL THAT GOES WITH IT SETS OUT AT ONCE. A
 * fold of the composer's stack moves the card, the tray row on it, the cards'
 * window, the conversation's rows and a sheet standing on them; a sheet's
 * open or close moves it and its scrim (motion/drag). What a press sets
 * going is made in the press, and what is read off the page only inside the
 * layout of the frame that draws the press. WebKit hands the compositor an
 * animation begun there an update later than one begun before it, and drew
 * the card some 50ms down over a conversation standing still (27.3
 * Simulator, 2026-12-26: all made in one update, one frame of the recording
 * with the card gone and nothing in its place).
 *
 * So a move's clock is held at its start through the frame that lays the move
 * out, the press's, with every animation on it ({@link goesWith}): each is
 * drawn where it sets out from. In the task after that frame has been drawn
 * and sent they are all started, at that moment, and the next frame hands
 * them to the compositor. Started in that next frame's own callbacks, on its
 * time, Linux WebKit handed them over an update later still, and a long task
 * in that time played none of the move: a sheet stood, then stood at its end
 * (a 400ms task 50ms in). What the press and that layout cost is no part of
 * the move: started in the press, a move had run most of its way by its
 * first drawn frame on a phone. All of the move is made in that one layout,
 * or it would start in two: what the press changes of the room is told
 * before it (ComposerStack `turnRow`).
 */

/** Each clock still held: what waits on it, and what waits for it to reach the compositor. */
const held = new WeakMap<
  Animation,
  { riders: Animation[]; sent: Set<() => void> }
>();

/** The clock of a move `ms` long on `easing`: held until the frame that lays it out is sent, or over at once where it takes no time. */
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
  held.set(clock, { riders: [], sent: new Set() });
  requestAnimationFrame(() => {
    setTimeout(() => setOut(clock), 0);
  });
  return clock;
}

/** The task after the next frame has been drawn and sent: what that frame started is the compositor's by then. */
const afterNextFrame = (then: () => void): void => {
  requestAnimationFrame(() => {
    setTimeout(then, 0);
  });
};

/** Starts `clock` and all that waits on it now; one let go of meanwhile stays so. */
function setOut(clock: Animation): void {
  const waiting = held.get(clock);
  held.delete(clock);
  const now = performance.now();
  for (const run of [clock, ...(waiting?.riders ?? [])]) {
    if (run.playState === "paused") {
      run.startTime = now;
    }
  }
  const sent = [...(waiting?.sent ?? [])];
  if (sent.length > 0) {
    afterNextFrame(() => {
      for (const then of sent) {
        then();
      }
    });
  }
}

/**
 * `then` once `clock`'s move has reached the compositor: in the task after
 * the frame that starts it has been sent. Work that a stall would hold the
 * move for (a pane built behind a sheet that leaves) waits for it, and no
 * longer. Answers a stop that drops `then`.
 */
export function onceSent(clock: Animation, then: () => void): () => void {
  let live = true;
  const once = () => {
    if (live) {
      then();
    }
  };
  const waiting = held.get(clock);
  if (waiting) {
    waiting.sent.add(once);
  } else {
    afterNextFrame(once);
  }
  return () => {
    live = false;
    waiting?.sent.delete(once);
  };
}

/** `clock`'s move is still to land: held, or running (a keyboard's fall, a transition, until it is ready too). */
export const underWay = (clock: Animation): boolean =>
  held.has(clock) || clock.pending || clock.playState === "running";

/** `clock`'s move has begun: what joins it goes on from where it is drawn. */
export const hasSetOut = (clock: Animation): boolean =>
  !(held.has(clock) || clock.pending) && clock.playState === "running";

/**
 * The clock of a move the layout itself makes (a CSS transition the same
 * change starts: the composer's stack rising, folding, or its outline going
 * from one height to the next), for what rides it by script: set going as the
 * frame that draws the change is, with no hold, so each rider sets out in the
 * frame the transition does.
 */
export function layoutClock(ms: number, easing: string): Animation {
  const clock = new Animation(
    new KeyframeEffect(null, null, { duration: ms, easing }),
    document.timeline
  );
  clock.play();
  return clock;
}

/** `run` goes on `clock`, started when it is, so the two stand at one point of one curve. */
export function goesWith(run: Animation, clock: Animation): void {
  const waiting = held.get(clock);
  if (waiting) {
    run.pause();
    run.currentTime = 0;
    waiting.riders.push(run);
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
