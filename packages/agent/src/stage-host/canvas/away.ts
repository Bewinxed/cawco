/**
 * A window's work held while nobody can see it: every animation-frame
 * callback a window of the page asks for (a canvas's own and each story's,
 * in each document a story draws in) held while the page holding it says its
 * pane is away (core `CANVAS_AWAY`), and asked for once it is back: WebKit
 * runs a frame's rAF at full rate under a pane `content-visibility: hidden`
 * puts away, and nothing in the frame can tell it is skipped. A held
 * callback is the one the page asked for, run on the next frame it is seen:
 * what a person sees is the same.
 *
 * And each window's document at rest while nobody can see it: its root
 * marked `data-offscreen` while its pane is away or none of it stands in
 * the top page's view (the implicit root of an observer in a frame), which
 * stops a dashboard canvas's loops as the dashboard stops its own
 * scrolled out of view (its design.css: `:where([data-offscreen]) .loops`
 * carries no animation; motion/rest.ts). WebKit renders every frame of the
 * page it shares a process with, whatever stands in view: a decision page
 * of 33 Previews, untouched, held its web process at 23% of a core, its
 * frames' loops (9 spinners and skeleton pulses, all in frames scrolled
 * away) the only thing running (canvas-cost `page`, its census), and at
 * 2% held here (56,310 ms of CPU over 240 s, then 5,130); Chromium draws
 * no cross-origin frame out of view.
 */

import { awaySaid } from "@cawco/core/page-wire";
import { whenGone } from "@cawco/core/realm";

/** The pane says it is away (core `CANVAS_AWAY`): its frames are held. */
let away = false;
/** Whether the pane is away: its frames are held. */
export const paneAway = () => away;

/** Who hears the pane go away or come back, in the order they asked. */
const heardAway = new Set<(away: boolean) => void>();
/** Calls `heard` each time the page holding this one says its pane went away or came back; answers what ends that. */
export const onPaneAway = (heard: (away: boolean) => void): (() => void) => {
  heardAway.add(heard);
  return () => heardAway.delete(heard);
};
addEventListener("message", (event) => {
  const said =
    event.source === window.parent ? awaySaid(event.data) : undefined;
  if (said === undefined) {
    return;
  }
  away = said;
  for (const heard of heardAway) {
    heard(said);
  }
});

/**
 * Window `win`'s frames held while the pane is away, and its root marked at
 * rest while nobody can see it. Once per window. `seen` hears it stand in
 * the top page's view, or leave it.
 */
export function holdAway(
  win: Window & typeof globalThis,
  seen?: (inView: boolean) => void
): void {
  const ask = win.requestAnimationFrame.bind(win);
  const cancel = win.cancelAnimationFrame.bind(win);
  let unseen = false;
  const root = win.document.documentElement;
  const rest = () => root.toggleAttribute("data-offscreen", away || unseen);
  new win.IntersectionObserver((entries) => {
    unseen = !entries.at(-1)?.isIntersecting;
    rest();
    seen?.(!unseen);
  }).observe(root);
  /** Callbacks asked for while away, by the id the page was given (negative: none the browser gives). */
  const held = new Map<number, FrameRequestCallback>();
  /** A held callback asked for once back: the browser's id for it, by the page's. */
  const asked = new Map<number, number>();
  let last = 0;
  win.requestAnimationFrame = (callback) => {
    if (!away) {
      return ask(callback);
    }
    last -= 1;
    held.set(last, callback);
    return last;
  };
  win.cancelAnimationFrame = (id) => {
    if (held.delete(id)) {
      return;
    }
    const real = asked.get(id);
    asked.delete(id);
    cancel(real ?? id);
  };
  const letGo = onPaneAway((said) => {
    rest();
    if (said) {
      return;
    }
    for (const [id, callback] of held) {
      asked.set(
        id,
        ask((time) => {
          asked.delete(id);
          callback(time);
        })
      );
    }
    held.clear();
  });
  whenGone(win, letGo);
}
