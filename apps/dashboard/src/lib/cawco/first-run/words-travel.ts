/**
 * The first request going from the onboarding into the message it became.
 * The shared elements (motion/share) fly the destination from where its
 * source stood; here that is under the onboarding, which stands over the app
 * until the end, so the words themselves go: they shrink onto the message's
 * first line while the page over the app clears, and hand over to it as they
 * arrive, where their lines may break elsewhere. With less motion the two
 * only change places.
 */
import { CURVE, dur, motionOk } from "#lib/platform/motion/curves.svelte.js";

/** How long the conversation has to draw the message; past it the page goes without it. Our call. */
const LANDS_MS = 1500;
/** How far along the words hand over to the message's own. */
const HAND_OVER = 0.6;

/** The words of message `id` once the conversation has drawn them, or null where it hasn't in time. A page nobody looks at draws no frame, so it waits for them to be back. */
const drawnAs = (id: string): Promise<HTMLElement | null> =>
  new Promise((found) => {
    const until = performance.now() + LANDS_MS;
    const look = () => {
      const words = document.querySelector<HTMLElement>(
        `[data-message="${CSS.escape(id)}"] [data-slot="words"]`
      );
      if (words || performance.now() > until) {
        found(words);
      } else {
        requestAnimationFrame(look);
      }
    };
    requestAnimationFrame(look);
  });

const sizeOf = (node: Element): { font: number; line: number } => {
  const style = getComputedStyle(node);
  return {
    font: Number.parseFloat(style.fontSize),
    line: Number.parseFloat(style.lineHeight),
  };
};

/** How long a line of `text` runs in `node`'s type, its tracking counted: display type is set tighter than a message's. */
function lineOf(text: string, node: Element): number {
  const style = getComputedStyle(node);
  const pen = document.createElement("canvas").getContext("2d");
  if (!pen) {
    return Number.parseFloat(style.fontSize);
  }
  pen.font = style.font;
  const tracking = Number.parseFloat(style.letterSpacing) || 0;
  return pen.measureText(text).width + text.length * tracking;
}

/** The first line of what `node` says, where it is drawn, and the element that sets its type. */
function firstLine(
  node: HTMLElement
): { box: DOMRect; set: Element; text: string } | null {
  const texts = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) {
    const text = texts.currentNode;
    if (text.textContent?.trim() && text.parentElement) {
      const range = document.createRange();
      range.selectNodeContents(text);
      const [box] = range.getClientRects();
      if (box) {
        return { box, set: text.parentElement, text: text.textContent };
      }
    }
  }
  return null;
}

/** Sends `words` into message `id`; `onleave` as they set off, settled once they are there. */
export async function travel(
  words: HTMLElement | null,
  id: string,
  onleave: () => void
): Promise<void> {
  const into = await drawnAs(id);
  onleave();
  const line = into && firstLine(into);
  if (!(words && into && line)) {
    return;
  }
  const from = words.getBoundingClientRect();
  const big = sizeOf(words);
  const scale = sizeOf(line.set).font / big.font;
  const along = lineOf(line.text, line.set) / lineOf(line.text, words);
  const x = line.box.left - from.left;
  const y =
    line.box.top + line.box.height / 2 - from.top - (big.line * scale) / 2;
  const timing = { duration: dur("--duration-slow") };
  // Where they end: the page they stand on goes as they arrive.
  words.style.opacity = "0";
  const runs = [
    // CSS can't: it hands over to the message's own words, on their clock.
    words.animate(
      [{ opacity: 1 }, { opacity: 1, offset: HAND_OVER }, { opacity: 0 }],
      timing
    ),
    // The message's words come in whole under these, never faded: WebKit draws a
    // frame with no words in it as a fade over them ends, and theirs have a fade
    // of their own (sending, then sent) it starts again from this one's 0 (27.3
    // Simulator, 2026-12-25).
    // CSS can't: the message is the transcript's, which knows nothing of this page.
    into.animate(
      [
        { visibility: "hidden" },
        { visibility: "hidden", offset: HAND_OVER },
        { visibility: "visible", offset: HAND_OVER },
        { visibility: "visible" },
      ],
      timing
    ),
  ];
  if (motionOk.current) {
    const there = `translate(${x}px, ${y}px) scale(${along}, ${scale})`;
    words.style.transformOrigin = "0 0";
    words.style.transform = there;
    runs.push(
      // CSS can't: where it goes is measured on the message once it is drawn.
      words.animate([{ transform: "none" }, { transform: there }], {
        ...timing,
        easing: CURVE.drawer,
      })
    );
  }
  await Promise.allSettled(runs.map((run) => run.finished));
}
