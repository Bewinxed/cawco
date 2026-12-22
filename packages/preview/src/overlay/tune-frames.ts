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
 * wait ({@link holdClock}). A pick asks for none all through it: a frame
 * asked for all through it was drawn inside it, 115 ms at 4x with 100 rows
 * more, and its tasks stood under 50 ms without it. Where the page has
 * changed, a settle goes on in the next frame's rendering step, once the
 * browser has styled and laid the page out (laid-out.ts): a style read
 * anywhere else pays what the page left due, and the page leaves it due
 * with no change a mutation tells too: the rail's hover card, which a
 * pick's press opens, loads its mono's fallback face (Tune never pressed
 * alike), and a face landing lays all the page's text out anew. A first
 * pick's read of its chain's animations paid it in its task, 350 to 2,426
 * ms at 4x in dev (313 to 1,913 ms of it layout, 23,488 layout
 * invalidations, "Fonts changed"). With Tune never pressed, the page's own
 * frame paid the same layout over the 8 s after the press, 385 to 446 ms,
 * and 1,494 to 1,724 with 400 rows more (4 loads each). Every settle
 * there, changed or not, made each slice of a pick's reads wait for a frame
 * (a re-pick's selection 9.0 s at machine load 61, the head's 1.8 at 31),
 * and its reads after the marks' writes of the step paid their restyle, 53
 * and 66 ms of tasks of 64 and 114 ms.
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

import { observersOf } from "@cawco/core/realm";
import { engine } from "./engine";
import { inLaidOutFrame } from "./laid-out";
import { ownNode } from "./own-nodes";
import { nextTask } from "./tune-slices";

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

/**
 * The page's next frame laid out, then what awaits it, in that frame's
 * rendering step (laid-out.ts): the browser has styled and laid the page
 * out, so a read there asks nothing of the page's. Its next turn where it
 * draws none (hidden, or `own` out of the document).
 */
const laidOut = (own: Node): Promise<void> =>
  new Promise((resolve) => {
    if (document.hidden || !inLaidOutFrame(own, resolve, true)) {
      nextTask().then(resolve);
    }
  });

/**
 * The pointer and focus moves that change a state rules test (`:hover`,
 * `:active`, `:focus`), and what lays the page out anew (an image, a sheet
 * or a frame loaded, the window resized): the page restyles or lays out for
 * each, with no change to its elements a mutation would tell. Its fonts are
 * looked at as they stand ({@link PageFrames.looked}).
 */
const STATES = [
  "pointerover",
  "pointerout",
  "pointerdown",
  "pointerup",
  "focusin",
  "focusout",
  "load",
  "resize",
] as const;

/** What is due on the page, settled before a task of Tune's reads its styles. */
export class PageFrames {
  /** A node of Tune's own, not drawn, written and laid out to have what is due settled ({@link settle}). */
  private readonly touched = document.createElement("cawco-tune-touched");
  /** WebKit settles what is due in whichever task first asks for a style. One taken for another settles nothing, and reads the same. */
  private readonly settles = engine === "webkit";
  /**
   * The changes to the page's elements (its own and Tune's marks on them;
   * the overlay's nodes left out), heard as they come: where the page has
   * changed, a turn is its next frame. In every engine a style asked for
   * between two frames is resolved in the asking task: in Firefox a gate's
   * batch read in the task after its marking paid their restyle, 13 to 16
   * ms of a task in Nightly 164 with 400 rows more; in Chromium a first
   * pick's read paid the page's pending layout (above).
   */
  private readonly heard: MutationObserver;
  /** Whether the page may have changed since the last settle: its elements, or a state its rules test. */
  private moved = true;

  /** What Tune draws its marks in: its node is there, and its frame's step is asked through it. */
  private readonly own: Node;

  /** `own`: what Tune draws its marks in. */
  constructor(own: Node) {
    this.own = own;
    this.fontsLoading = false;
    if (this.settles) {
      // There from the start: a node added to the marks' own costs a walk by itself.
      this.touched.hidden = true;
      own.appendChild(this.touched);
    }
    this.heard = new (observersOf(window).MutationObserver)((records) =>
      this.hear(records)
    );
    this.heard.observe(document, {
      attributes: true,
      characterData: true,
      childList: true,
      subtree: true,
    });
    for (const type of STATES) {
      addEventListener(type, () => this.stir(), {
        capture: true,
        passive: true,
      });
    }
    if (engine === "blink") {
      document.fonts.addEventListener("loading", () => {
        this.fontsLoading = true;
      });
      for (const type of ["loadingdone", "loadingerror"] as const) {
        document.fonts.addEventListener(type, () => {
          this.fontsLoading = false;
          this.stir();
        });
      }
    }
  }

  /** The page changed, or may have (by Tune's hand too: its probe sheets adopted, tune-cascade.ts): the next settle lets its frame come first. */
  readonly stir = (): void => {
    this.moved = true;
  };

  /**
   * Whether `records` hold a change that leaves the page's style due: any
   * but the overlay's own nodes', Tune's marks on the page's elements
   * included, which its probe sheet styles. Their restyle is the browser's
   * to pay in its frame too: a settle that paid it in a task of Tune's was
   * 15 to 19 ms in WebKit, twelve a gate's read of the context menu's 109
   * rows with 400 rows more, three after.
   */
  private hear(records: MutationRecord[]): void {
    if (records.some((one) => !ownNode(one.target))) {
      this.stir();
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

  /**
   * The page's turn, then a look at what the page did meanwhile: its own
   * tasks run between a turn and the task after it (a hover card's timer
   * that opens it, a font face it loads), and a read in that task pays
   * what they left due, so where the page changed, the turn is taken again,
   * a frame. In WebKit, what is due is also settled in tasks of their own
   * until a settle finds nothing and one after it in its task, with layout
   * clean, finds no layers: the read that awaits this goes on in that task,
   * with nothing left for it to pay. Where the page has changed (a press's
   * `:active` let go, a hover card it opened, a drawing), its turn is its
   * next frame, drawn before Tune settles anything, which pays what that
   * change left in the browser's own rendering: a settle that paid it was a
   * task of Tune's of 13 to 30 ms on a first pick in the rail with 400 rows
   * more. In Chromium, a first pick's read in the task after a turn that
   * had heard nothing paid 1,913 ms of layout at 4x with 400 rows more: the
   * hover card had loaded a face meanwhile.
   */
  readonly settled = async (): Promise<void> => {
    await this.turn();
    for (let pass = 1; pass < SETTLE_PASSES; pass += 1) {
      if (!(this.looked() || (this.settles && this.dueFound()))) {
        return;
      }
      await this.turn();
    }
  };

  /** Whether a settle in WebKit found something due: style and layout, or once layout is clean, the layers ({@link settle}). */
  private dueFound(): boolean {
    return this.settle() >= SETTLED_MS || this.settle() >= SETTLED_MS;
  }

  /**
   * Whether the page has changed since it was last given a frame (the
   * changes heard so far taken in), or may change before the next: while a
   * font face of its loads, as one landing lays all its text out anew with
   * no change a mutation tells. The dashboard's hover card loads its mono's
   * fallback face as it first opens under a pick's press, Tune never
   * pressed alike, and a read of Tune's in the task after it paid 1,690 ms
   * of layout at 4x in Chromium with 400 rows more (23,488 layout
   * invalidations, "Fonts changed"). In Chromium, told by the font set's
   * events: asking the set for its faces made WebKit restyle the page, 11
   * ms in a task of Tune's with 400 rows more, and WebKit's set said
   * `loading` with no `loadingdone` after it, so every settle took its
   * turns over and a context menu's padding removal on 76 chips was drawn
   * after 30 s where it had been in 18. WebKit's settles pay what a face
   * leaves due in tasks of their own (above).
   */
  private looked(): boolean {
    this.hear(this.heard.takeRecords());
    return this.fontsLoading || this.moved;
  }

  /** In Chromium, whether the page's font set is loading a face, from its `loading` event to its `loadingdone` or `loadingerror`. */
  private fontsLoading: boolean;

  /** The page's turn: where the page has changed, its next frame drawn (in Chromium laid out, the read going on in its rendering step); else a task. */
  private turn(): Promise<void> {
    if (this.looked()) {
      this.moved = false;
      return engine === "blink" ? laidOut(this.own) : nextFrame();
    }
    return nextTask();
  }
}
