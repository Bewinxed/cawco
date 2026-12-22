/**
 * A decision page's pane put away or brought back, as the dashboard says
 * it (core `CANVAS_AWAY`, from motion/rest.ts `holdSkipped`), passed on to
 * every Preview's frame, one that loads while the pane is away too: its
 * page holds its stories' animation-frame callbacks while away (agent canvas
 * away.ts), as this page's own are held for those it draws itself.
 */
import { awaySaid, type FrameSays } from "@cawco/core/page-wire";
import { CANVAS_AWAY } from "@cawco/core/stage";

/** `cards`: the shadow root the page's frames stand in. */
export function relayAway(cards: ShadowRoot): void {
  let away = false;
  const tell = (frame: HTMLIFrameElement) =>
    frame.contentWindow?.postMessage(
      { type: CANVAS_AWAY, away } satisfies FrameSays,
      "*"
    );
  addEventListener("message", (event) => {
    const said =
      event.source === window.parent ? awaySaid(event.data) : undefined;
    if (said === undefined) {
      return;
    }
    away = said;
    for (const frame of cards.querySelectorAll("iframe")) {
      tell(frame);
    }
  });
  // `load` reaches no ancestor of a frame but in its capture phase.
  cards.addEventListener(
    "load",
    (event) => {
      if (away && event.target instanceof HTMLIFrameElement) {
        tell(event.target);
      }
    },
    true
  );
}
