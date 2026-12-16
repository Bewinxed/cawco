/**
 * When a pick's next task may ask for a style. What the page and Tune's
 * marks change is settled by the browser in its next frame, its own step.
 * Until then WebKit settles it in whichever task first asks for a style,
 * and walks every layer of the page for a layer moved, faded or taken away:
 * 13 to 40 ms with 400 rows more in the dashboard's rail. So a task that
 * reads styles waits for the frame, where something changed since the last
 * one; where nothing did, it takes the next turn at once.
 */

import { nextTask } from "./tune-slices";

/** A frame this long leaves the page's timers due, which change it again before the task that waited for it. */
const LONG_FRAME_MS = 50;
/** How many frames a pick waits for in all, a few more than its steps that read styles: a page that changes in every frame, each 100 ms and more (2,000 rows more in the rail), is read between them from then on, or its picks take a minute. */
const WAITS = 10;

const WATCHED: MutationObserverInit = {
  attributes: true,
  characterData: true,
  childList: true,
  subtree: true,
};

/** The page's frames while a pick reads it. */
export class PageFrames {
  /** How often anything changed since the last frame. */
  private changes = 0;
  /** The next frame drawn, with how long it took, ms: one for all who wait, so what changes once they go on is never taken for settled in it. */
  private next: Promise<number> | null = null;
  private observer: MutationObserver | null = null;
  private readonly own: Node;
  private waited = 0;

  /** `own`: what Tune draws its marks in. */
  constructor(own: Node) {
    this.own = own;
  }

  /** A pick of an element of `doc` began: what changes is watched until {@link rest}. */
  watch(doc: Document): void {
    this.rest();
    this.changes = 1;
    this.waited = 0;
    // Tune's own marks, taken off an element once it is read, count too.
    const observer = new MutationObserver(() => {
      this.changes += 1;
    });
    observer.observe(doc, WATCHED);
    observer.observe(this.own, WATCHED);
    this.observer = observer;
    this.next ??= this.frame();
  }

  /** The pick is read, or given up. */
  rest(): void {
    this.observer?.disconnect();
    this.observer = null;
  }

  /** The next frame, then a task by a message, ahead of the page's timers: what changed before it is settled. Another follows while a pick reads. */
  private frame(): Promise<number> {
    return new Promise((resolve) => {
      requestAnimationFrame(() => {
        const began = performance.now();
        const { port1, port2 } = new MessageChannel();
        port1.onmessage = () => {
          port1.close();
          this.observer?.takeRecords();
          this.changes = 0;
          this.next = this.observer ? this.frame() : null;
          resolve(performance.now() - began);
        };
        port2.postMessage(null);
      });
    });
  }

  /** A task's end, where the next one asks for styles: the page's turn, then a frame where something waits for one. A page not shown draws none. */
  readonly settled = async (): Promise<void> => {
    await nextTask();
    if (this.changes === 0 || document.hidden || this.waited >= WAITS) {
      return;
    }
    this.waited += 1;
    if (((await this.next) ?? 0) > LONG_FRAME_MS) {
      this.waited += 1;
      await this.next;
    }
  };
}
