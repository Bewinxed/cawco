/**
 * What the page moves while a pick reads it, left to the browser's frames:
 * a style asked for between two frames would pay it in a task of Tune's, at
 * a cost that grows with the page. Each engine has its own.
 *
 * Chromium moves the page's clock for a task that asks for a style, and
 * computes every running animation's element again at the new time: 50 ms
 * at 4x for the spinners of 400 rows more in the dashboard's rail. It holds
 * the clock while a frame is asked for (PageAnimator `PostAnimate`), so
 * Tune's marks ask for one, from within each frame, while their observers
 * wait ({@link holdClock}). A pick asks for none: a frame asked for all
 * through it was drawn inside it, 115 ms at 4x with 100 rows more, and its
 * tasks stood under 50 ms without it. Nothing waits for a frame there.
 *
 * WebKit settles what the page changed in whichever task first asks for a
 * style, and counts it as that task's style: the page's pending style, its
 * layout, then, only once layout is clean, its layers (the compositing walk
 * that grows with the rows, 18 to 26 ms with 400 rows more in the rail after
 * the rail's hover card lands). A style resolved while layout is due passes
 * the layers by (Document::resolveStyle, `updateCompositingLayersAfterStyleChange`),
 * so a settle that lays the page out leaves them to the next style asked
 * for, however quick its layout: a node taken out of the hover card lays out
 * in 0.2 ms and leaves 6 to 9 ms of layers, and a pick's fallback round after
 * such a settle paid 20 to 23 ms. A page's turn taken between a settle and
 * its read lets the page make more due. So a task that reads styles first
 * settles style and layout in a task of its own, then the layers in another,
 * until a settle finds nothing due and a second, made in its task with
 * layout clean, finds no layers due either; the read goes on in that task.
 */

import { nextTask } from "./tune-slices";

/** Whether the engine is WebKit, which settles what is due in whichever task first asks for a style. One taken for another settles nothing, and reads the same. */
const isWebKit = (): boolean => navigator.vendor.startsWith("Apple");
/** A settle this quick found nothing due, ms: the read goes on in its task. */
const SETTLED_MS = 1;
/** How many tasks a read gives to settling at most: style and layout in the first, the layers once layout is clean in the second, and the page may change again between them. */
const SETTLE_PASSES = 4;

/** The page's clock held from its next frame on, as long as `needed` says so as each frame begins: what asks for a style meanwhile (a pick's task, an observer's notice a frame or two away) finds the page's animations where the last frame drew them. */
export const holdClock = (needed: () => boolean): void => {
  const frame = () => {
    if (needed()) {
      requestAnimationFrame(frame);
    }
  };
  requestAnimationFrame(frame);
};

/** The page's next frame drawn, then a task: what the page changed is settled in its own step. Its next turn where it isn't shown, and draws none. */
export const nextFrame = (): Promise<void> =>
  document.hidden
    ? nextTask()
    : new Promise((resolve) => {
        requestAnimationFrame(() => {
          nextTask().then(resolve);
        });
      });

/** What is due on the page, settled before a task of Tune's reads its styles. */
export class PageFrames {
  /** A node of Tune's own, not drawn, written and laid out to have what is due settled ({@link settle}). */
  private readonly touched = document.createElement("cawco-tune-touched");
  private readonly settles = isWebKit();

  /** `own`: what Tune draws its marks in. */
  constructor(own: Node) {
    if (this.settles) {
      // There from the start: a node added to the marks' own costs a walk by itself.
      this.touched.hidden = true;
      own.appendChild(this.touched);
    }
  }

  /** What is due, settled: a style written on Tune's own node and its layout read, which pays the page's pending style and layout, and once layout is clean, the layers WebKit updates after a style; how long it took, ms. */
  private settle(): number {
    const { touched } = this;
    const from = performance.now();
    touched.style.setProperty("--touched", String(from));
    // Read for its side: WebKit lays the page out for it whatever the node draws, and a node that draws nothing scrolls 0.
    const top = touched.scrollTop;
    return performance.now() - from + top;
  }

  /** The page's turn, then, in WebKit, what is due settled in tasks of their own until a settle finds nothing and one after it in its task, with layout clean, finds no layers: the read that awaits this goes on in that task, with nothing left for it to pay. */
  readonly settled = async (): Promise<void> => {
    await nextTask();
    if (!this.settles) {
      return;
    }
    for (let pass = 1; pass < SETTLE_PASSES; pass += 1) {
      if (this.settle() < SETTLED_MS && this.settle() < SETTLED_MS) {
        return;
      }
      await nextTask();
    }
  };
}
