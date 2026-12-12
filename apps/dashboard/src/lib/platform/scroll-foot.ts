import type { Attachment } from "svelte/attachments";
import { frameObserver } from "#lib/platform/frame-observer.js";

/**
 * A scroller's foot fade (design.css `scroll-edge-foot`), as an
 * attachment: `--foot-run`, how far the band at its foot fades, is the
 * fade's length while more stands below and runs out over the last stretch
 * of the scroll, written from where the scroller stands. Its sizes are read
 * in the size observer's delivery (frameObserver `read`, no layout of its
 * own), its place on each scroll.
 *
 * Run on the scroller's own scroll timeline instead, the fade was a
 * scroll-driven animation, and in WebKit one that has not finished
 * re-resolves the page's style, its container queries and three layouts
 * with them every frame it stands, at rest too: the phone's rail, resting
 * in its closed sheet, kept the page doing it for as long as it was open.
 */
export const scrollFoot: Attachment<HTMLElement> = (node) => {
  /** How far it scrolls, and where it stands, in px. */
  let span = 0;
  let at = 0;
  /** The fade's length (`--foot-run-len`), in px. */
  let run = 0;
  const write = () => {
    const px = `${Math.min(run, Math.max(0, span - at))}px`;
    if (node.style.getPropertyValue("--foot-run") !== px) {
      node.style.setProperty("--foot-run", px);
    }
  };
  const sizes = frameObserver(write, {
    read: () => {
      span = node.scrollHeight - node.clientHeight;
      at = node.scrollTop;
      run =
        Number.parseFloat(
          getComputedStyle(node).getPropertyValue("--foot-run-len")
        ) || 0;
    },
  });
  sizes.observe(node);
  const stopChildren = sizes.observeChildren(node);
  sizes.request();
  const onscroll = () => {
    at = node.scrollTop;
    write();
  };
  node.addEventListener("scroll", onscroll, { passive: true });
  return () => {
    node.removeEventListener("scroll", onscroll);
    stopChildren();
    sizes.disconnect();
  };
};
