/**
 * HOW A PRESS WAS ANSWERED, told to the person's own hub as one line of its
 * journal (hub press-timings.ts, `press timing:`), so a phone that feels
 * slow says by how much, and where the time went. Two presses are timed:
 * the phone's sidebar button, and a conversation pressed on a phone.
 *
 * Every time is ms after the finger landed (the press's `pointerdown`). The
 * line holds the kind of press, a few facts of it (`facts`), its moments
 * (`at`), and the frames that came late between (`gaps`): Safari has no
 * long-task observer, and a frame that comes late is the task that held it.
 * No words of any session and no id are in it. Nothing runs while nothing
 * is pressed but the note of the last finger's landing; a timing runs a
 * frame callback from its press until it ends, at most {@link LONGEST_MS}.
 *
 * Its moments, each the first time it came:
 * - `handler`: the press's handler ran (the sidebar button's click).
 * - `click`: the click came (a conversation's, after the finger lifted).
 * - `frame`: the first frame after the press began.
 * - `moved`: the sheet the press moves set out, its animation's start, when
 *   a frame came while it ran; `moving`, the first frame drawn with it part
 *   way; `there`, the first drawn with it at its end. A frame that came
 *   late past all of its way draws `there` with no `moving`.
 * - the rest, from the parts the press reaches, about its conversation
 *   alone ({@link pressTiming.mark}): its pane built (`pane build`,
 *   `pane built`), its slot shown (`slot shown`), each read of its newest
 *   page asked and answered (`read <cause>`, `answered <cause>`), and its
 *   messages drawn (`revealed`).
 */

import { hub } from "#lib/platform/hub.js";
import { hubReached } from "#lib/platform/hub-read.js";
import { version } from "$app/env";

/** The press a timing is of. */
type Press = "sidebar" | "conversation";

/** The longest a timing runs, ms: one not ended by then is told as it stands. */
const LONGEST_MS = 6000;

/** A frame this much after the one before it came late, ms: four at 60Hz. */
const LATE_MS = 50;

/** The late frames a line keeps, the latest first gone. */
const GAPS = 16;

interface Timing {
  readonly at: Record<string, number>;
  /** When the finger landed, on the page's clock. */
  readonly down: number;
  /** The moments that end it, once all have come. */
  readonly ends: readonly string[];
  readonly facts: Record<string, string>;
  frame: number;
  readonly gaps: [number, number][];
  last: number;
  readonly press: Press;
  /** The sheet the press moves. */
  readonly sheet: Element | null;
  stop: () => void;
  /** The conversation pressed, whose parts' moments count; null for the sidebar button. */
  readonly subject: string | null;
}

let timing: Timing | null = null;

/** When the last finger landed, on the page's clock. */
let landed = Number.NEGATIVE_INFINITY;

/** `moment` of the timing in hand, ms after its press, unless it came already. */
function note(open: Timing, moment: string, time = performance.now()): void {
  if (!(moment in open.at)) {
    open.at[moment] = Math.round(time - open.down);
  }
}

/** The timing in hand, ended and told to the hub. */
function tell(open: Timing): void {
  open.stop();
  if (timing === open) {
    timing = null;
  }
  hubReached(
    hub.api["press-timings"].post(
      {
        press: open.press,
        facts: open.facts,
        at: open.at,
        gaps: open.gaps,
        version,
        userAgent: navigator.userAgent.slice(0, 400),
      },
      { fetch: { keepalive: true } }
    )
  ).catch(() => undefined);
}

/** Ends the timing in hand once each of its ending moments has come. */
function endIfDone(open: Timing): void {
  if (open.ends.every((moment) => moment in open.at)) {
    tell(open);
  }
}

/** Each frame of a timing: late frames kept, the sheet's animation caught. */
function watch(open: Timing, time: number): void {
  note(open, "frame", time);
  const gap = time - open.last;
  if (open.last > 0 && gap > LATE_MS) {
    open.gaps.push([Math.round(open.last - open.down), Math.round(gap)]);
    if (open.gaps.length > GAPS) {
      open.gaps.sort((a, b) => b[1] - a[1]).pop();
    }
  }
  open.last = time;
  const started = (open.sheet?.getAnimations() ?? [])
    .map((run) => Number(run.startTime ?? Number.NaN))
    .filter((start) => start >= open.down - 1);
  if (started.length > 0) {
    note(open, "moved", Math.min(...started));
  }
  endIfDone(open);
}

/**
 * Where `sheet` is drawn, frame by frame, as the page's own rendering
 * finds it (an observer: nothing is laid out to read it): the first frame
 * with it part way (`moving`), and the first with it at the other end from
 * where it stood at the press (`there`), on screen or off it.
 */
function follow(open: Timing, sheet: Element): () => void {
  let from: number | null = null;
  const seen = new IntersectionObserver(
    (entries) => {
      for (const { intersectionRatio: ratio, time } of entries) {
        if (from === null) {
          from = ratio;
          continue;
        }
        if (Math.abs(ratio - from) > 0.01) {
          note(open, "moving", time);
        }
        if (from <= 0.01 ? ratio >= 0.99 : ratio <= 0.01) {
          note(open, "there", time);
        }
      }
      if (timing === open) {
        endIfDone(open);
      }
    },
    { threshold: [0, 0.01, 0.5, 0.99, 1] }
  );
  seen.observe(sheet);
  return () => seen.disconnect();
}

function begin(
  press: Press,
  down: number,
  subject: string | null,
  facts: Record<string, string>,
  sheet: Element | null,
  ends: readonly string[]
): Timing {
  if (timing) {
    timing.facts.cut = "another press";
    tell(timing);
  }
  const open: Timing = {
    press,
    down,
    subject,
    facts,
    at: {},
    gaps: [],
    sheet,
    ends,
    frame: 0,
    last: 0,
    stop: () => undefined,
  };
  const frame = (time: number) => {
    if (timing !== open) {
      return;
    }
    watch(open, time);
    if (timing === open) {
      open.frame = requestAnimationFrame(frame);
    }
  };
  const clicked = () => {
    if (timing === open) {
      note(open, "click");
      endIfDone(open);
    }
  };
  addEventListener("click", clicked, { capture: true, passive: true });
  const longest = setTimeout(() => {
    open.facts.cut = "timed out";
    tell(open);
  }, LONGEST_MS);
  open.frame = requestAnimationFrame(frame);
  const unfollow = sheet ? follow(open, sheet) : () => undefined;
  open.stop = () => {
    unfollow();
    cancelAnimationFrame(open.frame);
    clearTimeout(longest);
    removeEventListener("click", clicked, { capture: true });
  };
  timing = open;
  return open;
}

export const pressTiming = {
  /** Notes each finger's landing, the press a handler's click answers: once, as the page starts. */
  listen(): void {
    addEventListener(
      "pointerdown",
      (event) => {
        landed = event.timeStamp;
      },
      { capture: true, passive: true }
    );
  },

  /**
   * The phone's sidebar button pressed: timed from the finger's landing,
   * in its click's handler, until `sheet` has slid in.
   */
  sidebar(click: Event, sheet: Element | null): void {
    const down = click.timeStamp - landed < 1000 ? landed : click.timeStamp;
    const open = begin("sidebar", down, null, {}, sheet, ["there"]);
    note(open, "handler");
  },

  /**
   * A finger landed on a link to conversation `id` on a phone: timed until
   * its messages are drawn in its slot on screen and the sheet it stands in
   * (if any) has left.
   * `tab`: the conversation has a tab open already.
   */
  conversation(landing: PointerEvent, id: string, tab: boolean): void {
    const sheet =
      landing.target instanceof Element
        ? landing.target.closest('[data-slot="sheet-content"]')
        : null;
    begin(
      "conversation",
      landing.timeStamp,
      id,
      { tab: tab ? "open" : "none", sheet: sheet ? "yes" : "no" },
      sheet,
      sheet ? ["revealed", "slot shown", "there"] : ["revealed", "slot shown"]
    );
  },

  /** The finger set out to scroll: its press is no press, and nothing is told. */
  cancelled(id: string): void {
    if (timing?.subject === id && !("click" in timing.at)) {
      timing.stop();
      timing = null;
    }
  },

  /** `moment` of conversation `id`, if a press of it is being timed. */
  mark(moment: string, id: string): void {
    if (timing?.subject === id) {
      note(timing, moment);
      endIfDone(timing);
    }
  },
};
