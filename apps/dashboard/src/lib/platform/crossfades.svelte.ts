import { detach } from "@cawco/core/detach";
import { pinned } from "./arrives";
import { plays } from "./motion/style-ran";

/** The new words coming in where the old ones stood. */
const WORDS_IN = "animate-fade-in anim-dur-fast";

/**
 * A line whose words change, cross-faded where it stands: an attachment on
 * its element, whose words are its own text. As `words` changes, a copy of
 * the line as it was drawn is pinned beside it where it stood (its next
 * sibling, on its offset parent), out of the flow and out of the pointer's
 * way, read by no one, and fades out
 * (--duration-fast, ease-out) as the line, already holding its new
 * words, fades in on the same clock, both by the stylesheet. A `{#key}` block's swap is the
 * framework's to time: in a batch that defers its branches the new words
 * stood offscreen until the old had faded, and then came in at once.
 */
export function crossfades(words: () => unknown) {
  return (node: HTMLElement) => {
    let copy: HTMLElement | null = null;
    let first = true;
    $effect.pre(() => {
      words();
      if (first || !node.checkVisibility()) {
        copy = null;
        return;
      }
      const was = node.cloneNode(true);
      if (!(was instanceof HTMLElement)) {
        return;
      }
      for (const name of ["id", "aria-live", "data-slot"]) {
        was.removeAttribute(name);
      }
      // Still coming in, they leave from where they are drawn.
      if (node.classList.contains("animate-fade-in")) {
        was.style.opacity = getComputedStyle(node).opacity;
      }
      was.classList.remove(...WORDS_IN.split(" "));
      was.setAttribute("aria-hidden", "true");
      for (const [prop, value] of Object.entries(pinned(node)())) {
        was.style.setProperty(prop, value);
      }
      copy = was;
    });
    $effect(() => {
      words();
      if (first) {
        first = false;
        return;
      }
      const leaving = copy;
      copy = null;
      if (!leaving) {
        return;
      }
      node.after(leaving);
      detach(plays(node, WORDS_IN), "crossfades");
      plays(leaving, "animate-fade-out anim-dur-fast").then(() =>
        leaving.remove()
      );
    });
  };
}
