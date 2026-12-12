/**
 * What a decision page's Preview (`by=embed`) tells the page holding it
 * (core stage.ts `CANVAS_EMBED_*`; dashboard decisions host Preview.svelte
 * and embed-turns.ts): its column's shape once it has settled, or why it
 * can't draw what the Preview names. The column
 * of drawings is the stage's (stage.ts `bootColumn`); this says its shape.
 *
 * The shape is said once the column has settled: every states file drawn
 * or saying why not, every drawing laid out by a frame, the faces loaded,
 * its arrivals played to their end and its pictures loaded (or failed: a
 * picture that fails stands as what its component draws for one), and a
 * frame gone by in which nothing laid out anew. Its arrivals are waited
 * for, never landed: a
 * framework's transition ends by its own clock (Svelte's runs to its
 * planned end in its frame loop, the Web Animation only drawing it), so
 * landed, RoutineForm's next field still unfolded at the first one's
 * planned end, after its shape was said.
 *
 * Each drawing's own ResizeObserver hears it lay out
 * ({@link EmbedTeller.changed}), made once the drawing has mounted and its
 * effects have run, so it hears after the component's own observers: what
 * their answers lay out anew in the same frame is heard before the column
 * is called settled. Each change costs one frame's callback and the task
 * after that frame, where nothing heard since says it settled: what an
 * observer answered in one frame and wrote in the next's callbacks (the
 * dashboard's frameObserver) is heard in it. Read in the task after the
 * frame the drawings were last heard in instead, a frame sooner, TaskOutput,
 * StopTrayPick, FolderFile and ReportOutputs said one shape and then
 * another (states-mount). On WebKit, whose one main thread draws every
 * frame of a page of Previews, each frame waited for took 240 to 760 ms,
 * and the double-rAF read each height change took held the page of five
 * past its bound (canvas-parallel, 7fc9b5c7e).
 */

import { readWithin } from "@cawco/core/bounded";
import { frameSaid, type PageSays } from "@cawco/core/page-wire";
import {
  CANVAS_EMBED_FAILED,
  CANVAS_EMBED_SEEN,
  CANVAS_EMBED_SIZE,
} from "@cawco/core/stage";
import { graphWords } from "@cawco/core/words/graph";

/** Says `message` to the page holding the embed. */
const say = (message: PageSays): void =>
  window.parent.postMessage(message, "*");

/** What the column answers its teller with. */
export interface EmbedColumn {
  /** What is still arriving in it, each settling once it has: a finite animation a story set off (a Svelte `in:`, a fold; never a loop) at its end, a picture once it loaded or failed. */
  arriving: () => Promise<unknown>[];
  /** The width's documents its stories draw in (frame-doc.ts), each once it is open. */
  docs: () => Document[];
  /** The column's element: its height is the shape's. */
  el: HTMLElement;
  /** Why it can't draw what its Preview names, in plain words; null while it draws. */
  failure: () => string | null;
  /** Every states file it draws from has drawn or said why not, and every drawing has been laid out by a frame. */
  ready: () => boolean;
  /** The stories it draws, by name, for a warning. */
  stories: () => string[];
  /** Each drawn story whose crop (core `StoryCrop`) has found nothing it draws yet, with what the crop names. */
  uncut: () => { selector: string[]; story: string }[];
  /** Its widest story's own width; null where none names one. */
  width: () => number | null;
}

export interface EmbedTeller {
  /** A drawing laid out anew (its observer heard it), or the column's states files drew: its shape is read again once it settles. */
  changed: () => void;
  /** A states file's stories mounted afresh (loaded, or loaded again as it was edited): the next shape is theirs at rest, once they settle. */
  mounted: () => void;
  /** A width's document its stories draw in, open: a press or a key in it is a person's in the embed. */
  watch: (doc: Document) => void;
}

/**
 * How long an embed in view waits on its stories settling before it says
 * its height anyway: the house's longest motion that ends,
 * `--duration-slow`. A story that starts one animation after another (a
 * ticker, a carousel) never settles, and its Preview would otherwise say it
 * didn't load: the height that held is said, and the canvas warns, naming
 * its stories.
 */
/**
 * How long a cropped story's element may take to arrive before its
 * Preview says its crop found nothing: until then its shape waits, since
 * the whole drawing is not what it shows. Our call: past an element that
 * comes with its data a few frames after the mount (the @ menu opened by
 * a typed `@`, usage lines read from their store).
 */
const CROP_WAIT_MS = 5000;

function longMotionMs(): number {
  const value = getComputedStyle(document.documentElement)
    .getPropertyValue("--duration-slow")
    .trim();
  return value.endsWith("ms")
    ? Number.parseFloat(value)
    : Number.parseFloat(value) * 1000;
}

/**
 * The column's shape told the page holding it: `CANVAS_EMBED_SIZE` with
 * its height and its widest story's own width, every drawing at its own
 * size, 1 CSS px per px, never scaled; said again whenever it changes, and
 * `rest` while it is its stories' shape at rest (said before any press or
 * key in it), the one the page keeps for the next Preview's first paint.
 * Said once every states file has drawn or says why it didn't, never of
 * what stands for them: the page holding it ends this embed's turn at its
 * shape (embed-turns.ts). An embed that can't draw what its Preview names
 * says why instead (`CANVAS_EMBED_FAILED`): a shape of nothing drawn stood
 * in its Preview as an empty box.
 *
 * A frame off the page's screen gets no rendering steps (Chromium
 * throttles a cross-origin frame there) until it is scrolled to: its shape
 * waits for its first frame. Once its box has stood in that page's view
 * (`CANVAS_EMBED_SEEN`), it waits on its stories settling at most
 * {@link longMotionMs}, then says the height that held.
 */
export function tellHolder(column: EmbedColumn): EmbedTeller {
  let saidShape = "";
  /** A shape has been said since the stories mounted: from then on each change is said as it lays out. */
  let settledOnce = false;
  /**
   * Whether the next shape said is its stories' at rest: no press or key in
   * the embed since they mounted. Every shape said at rest is, the last the
   * one the page keeps (a story that sizes itself once it has drawn, the
   * calls page's crop, said a screen's 900px first and its own 88 after).
   */
  let atRest = true;
  const acted = () => {
    atRest = false;
  };
  const watch = (doc: Document) => {
    for (const input of ["pointerdown", "keydown"] as const) {
      doc.addEventListener(input, acted, true);
    }
  };
  watch(document);
  /** When the page holding it said its box stood in its view, by `performance.now()`; null until then. */
  let seenAt: number | null = null;
  /** When its stories last mounted, by `performance.now()`: a story's settling is counted from its mount as much as from its being seen. */
  let mountedAt = performance.now();
  /**
   * When its settling's wait started: once it has been seen and its stories
   * mounted, the later of the two; null until it is seen. Counted from the
   * seen alone, a story that mounted after its frame's load had used its
   * whole wait by then, and said its shape mid-entrance (a dialog scaling
   * in said 489x237, then 530x332).
   */
  const waitFrom = (): number | null =>
    seenAt === null ? null : Math.max(seenAt, mountedAt);
  const longest = longMotionMs();
  /** How many times a drawing has laid out anew, or the column changed: a settle reads none since its frame's callback. */
  let changes = 0;
  /** A settle is asked for and not yet read. */
  let asked = false;
  /** When a read first found a cropped story with nothing to crop to, since the stories mounted; null while none waits. */
  let uncutSince: number | null = null;
  /** The crop's wait is asked to end: its timer. */
  let uncutTimer: ReturnType<typeof setTimeout> | undefined;

  /** The shape said, unless it is the one said last. */
  const post = (height: number) => {
    const width = column.width();
    const shape = `${width} ${height}`;
    if (shape === saidShape) {
      return;
    }
    saidShape = shape;
    say({ type: CANVAS_EMBED_SIZE, height, width, rest: atRest });
  };

  /** Why it can't draw, said once per why; whether it can't. */
  const failed = (): boolean => {
    const why = column.failure();
    if (why === null) {
      return false;
    }
    if (saidShape !== `failed ${why}`) {
      saidShape = `failed ${why}`;
      say({ type: CANVAS_EMBED_FAILED, why });
    }
    return true;
  };

  /**
   * A settle asked for: in the next frame's callbacks, then in the task
   * after that frame (its observers delivered), read whether anything laid
   * out anew in it; once nothing did, the column has settled.
   */
  function ask(): void {
    if (asked || !column.ready() || failed()) {
      return;
    }
    asked = true;
    requestAnimationFrame(() => {
      const at = changes;
      setTimeout(() => {
        asked = false;
        if (changes === at) {
          readShape();
        } else {
          ask();
        }
      }, 0);
    });
  }

  /** The column read once a frame went by with nothing laid out anew: the faces loaded and its arrivals ended first, then its height said. */
  function readShape(): void {
    if (failed() || waitsOnCrop()) {
      return;
    }
    const from = waitFrom();
    const capped = from !== null && performance.now() - from >= longest;
    if (!(settledOnce || capped)) {
      const loading = [document, ...column.docs()].find(
        (doc) => doc.fonts.status !== "loaded"
      );
      if (loading) {
        loading.fonts.ready.then(ask, ask);
        return;
      }
      // Arrived, it lays out (and what follows it starts) in that frame: read again then.
      const arriving = column.arriving();
      if (arriving.length > 0) {
        const ended = () => Promise.allSettled(arriving);
        // It waits on them only for the long motion's time (one paused never
        // ends: a skeleton's fade-in its cover pauses once it is ready), from
        // when it was seen, else from now; then reads which still run.
        readWithin(
          from === null
            ? longest
            : Math.max(0, from + longest - performance.now()),
          ended
        ).then(ask, ask);
        return;
      }
    }
    const height = Math.ceil(column.el.offsetHeight);
    if (capped && !settledOnce) {
      console.warn(
        `[cawco] ${column.stories().join(", ")} still settling ${longest} ms after coming into view: its height is said as it stood, ${height}px.`
      );
    }
    settledOnce = true;
    post(height);
  }

  /**
   * A cropped story whose element hasn't arrived: its shape is not said
   * (the whole drawing stands in its frame until the crop finds it, and a
   * Preview that kept it would shrink as it came), read again as the cut
   * changes its frame, and past {@link CROP_WAIT_MS} its Preview is told
   * what its crop names that nothing draws.
   */
  function waitsOnCrop(): boolean {
    const uncut = column.uncut();
    if (uncut.length === 0) {
      uncutSince = null;
      clearTimeout(uncutTimer);
      return false;
    }
    uncutSince ??= performance.now();
    const left = uncutSince + CROP_WAIT_MS - performance.now();
    if (left > 0) {
      clearTimeout(uncutTimer);
      uncutTimer = setTimeout(ask, left);
      return true;
    }
    const why = uncut
      .map((one) => graphWords.cropFoundNothing(one.story, one.selector))
      .join(" ");
    if (saidShape !== `failed ${why}`) {
      saidShape = `failed ${why}`;
      say({ type: CANVAS_EMBED_FAILED, why });
    }
    return true;
  }

  addEventListener("message", (event) => {
    if (
      event.source === window.parent &&
      frameSaid(event.data)?.type === CANVAS_EMBED_SEEN
    ) {
      seenAt ??= performance.now();
      ask();
    }
  });

  return {
    changed: () => {
      changes += 1;
      ask();
    },
    mounted: () => {
      atRest = true;
      settledOnce = false;
      uncutSince = null;
      mountedAt = performance.now();
    },
    watch,
  };
}
