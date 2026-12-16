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
 * WebKit settles what the page and Tune's marks changed in whichever task
 * first asks for a style: 13 to 56 ms with the same rows where the page has
 * just mounted something (the rail's hover card), which a style asked for
 * with Tune never on pays as well (22 to 35 ms). There a task that reads
 * styles waits for the frame where settling is dear, as settling last took;
 * else, and once a frame was long, it is settled in a task of its own, and
 * the next turn taken at once. Waiting for a frame wherever the page changed
 * what it draws made picks slower and left as many tasks over: the
 * dashboard changes its body all the time.
 */

import { nextTask } from "./tune-slices";

/** Whether the engine is WebKit, which walks every layer when a style is asked for. One taken for another waits for no frame, and reads the same. */
const isWebKit = (): boolean => navigator.vendor.startsWith("Apple");
/** A frame this long is the page's own work, and the ones after it have more of it: a pick that waited for one waits for no other, and settles what they would in tasks of its own. */
const LONG_FRAME_MS = 200;
/** The frame worth waiting for, ms, where no settling has told yet what it takes ({@link DEAR_SETTLE_MS}). A changed frame takes 8 ms on the dashboard, 16 with 100 rows more in the rail, 45 with 400. */
const DEAR_FRAME_MS = 20;
/** What settling takes where it is the frame's to do, ms: a task of Tune's may take 12.5, and it varies by a half. */
const DEAR_SETTLE_MS = 8;
/** How many frames a pick waits for in all, a few more than its steps that read styles: a page that changes in every frame, each 100 ms and more (2,000 rows more in the rail), is read between them from then on, or its picks take a minute. */
const WAITS = 10;

const WATCHED: MutationObserverInit = {
  attributes: true,
  characterData: true,
  childList: true,
  subtree: true,
};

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

/** The page's frames while a pick reads it. */
export class PageFrames {
  /** How often anything changed since the last frame. */
  private changes = 0;
  /** How long the last frame that had something to settle took, ms; the first pick waits for one to tell. */
  private cost = Number.POSITIVE_INFINITY;
  private observer: MutationObserver | null = null;
  private readonly own: Node;
  /** The pick being read; 0 for none. */
  private pick = 0;
  private picks = 0;
  /** A node of Tune's own, not drawn, changed to have styles computed ({@link settle}). */
  private readonly touched = document.createElement("cawco-tune-touched");
  /** What settling last took with no frame waited for, ms; null where none has told, or a whole frame took less than a dear one since. */
  private walk: number | null = null;
  private waited = 0;
  /** The tasks that wait for the next frame. */
  private waiting: (() => void)[] = [];
  private readonly waits = isWebKit();

  /** `own`: what Tune draws its marks in. */
  constructor(own: Node) {
    this.own = own;
    if (this.waits) {
      // There from the start: a node added to the marks' own costs a walk by itself.
      this.touched.hidden = true;
      own.appendChild(this.touched);
    }
  }

  /** A pick of an element of `doc` began: where a pick waits for frames (WebKit), each frame is counted and what changes is watched, until {@link rest}. */
  watch(doc: Document): void {
    this.rest();
    this.picks += 1;
    const mine = this.picks;
    this.pick = mine;
    if (!this.waits) {
      return;
    }
    // Each frame, while the pick is read: the changes it draws are counted ({@link frame}).
    holdClock(() => {
      const read = this.pick === mine;
      if (read) {
        this.frame();
      }
      return read;
    });
    this.changes = 1;
    this.waited = 0;
    // Tune's own marks, taken off an element once it is read, count too.
    this.observer = new MutationObserver(() => {
      this.changes += 1;
    });
    this.observer.observe(doc, WATCHED);
    this.observer.observe(this.own, WATCHED);
  }

  /** The pick is read, or given up. */
  rest(): void {
    this.pick = 0;
    this.observer?.disconnect();
    this.observer = null;
    this.taken()();
  }

  /** What waits for a frame, taken: the next to wait is for another. */
  private taken(): () => void {
    const { waiting } = this;
    this.waiting = [];
    return () => {
      for (const drawn of waiting) {
        drawn();
      }
    };
  }

  /** A frame begins. Once it is drawn, by a message, ahead of the page's timers, what changed before it is settled, and who waited before it goes on: a task may come between the two, whose changes are the next frame's. */
  private frame(): void {
    const { changes } = this;
    const go = this.taken();
    const began = performance.now();
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      const took = performance.now() - began;
      this.changes = Math.max(0, this.changes - changes);
      if (changes > 0) {
        this.cost = took;
        if (took < DEAR_SETTLE_MS) {
          this.walk = null;
        }
      }
      go();
    };
    port2.postMessage(null);
  }

  /** The next frame drawn, or the pick done with. */
  private drawn(): Promise<void> {
    return new Promise((resolve) => {
      if (this.observer) {
        this.waiting.push(resolve);
      } else {
        resolve();
      }
    });
  }

  /** What a style asked for now would settle, settled; how long it took, ms. WebKit looks at the layers only where some style is computed, so one is. */
  private settle(): number {
    const { touched } = this;
    const from = performance.now();
    touched.style.setProperty("--touched", String(performance.now()));
    touched.getBoundingClientRect();
    this.observer?.takeRecords();
    this.changes = 0;
    return performance.now() - from;
  }

  /** A task's end, where the next one asks for styles: the page's turn, then in WebKit what changed settled, by a frame first where it is dear, and what is left in a task apart. A page not shown draws no frame. */
  readonly settled = async (): Promise<void> => {
    await nextTask();
    if (!this.observer || this.changes === 0) {
      return;
    }
    const dear =
      this.walk === null
        ? this.cost >= DEAR_FRAME_MS
        : this.walk >= DEAR_SETTLE_MS;
    if (!dear) {
      this.walk = this.settle();
      await nextTask();
      return;
    }
    if (this.waited < WAITS && !document.hidden) {
      this.waited += 1;
      const asked = performance.now();
      await this.drawn();
      if (performance.now() - asked > LONG_FRAME_MS) {
        this.waited = WAITS;
      }
    }
    this.settle();
    await nextTask();
  };
}
