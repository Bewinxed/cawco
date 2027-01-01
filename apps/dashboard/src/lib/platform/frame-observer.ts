import type { Attachment } from "svelte/attachments";
import { runApart } from "./run-apart";

/**
 * A ResizeObserver whose answer comes in the next frame's callbacks
 * (`requestAnimationFrame`): once, however many deliveries came before it,
 * with every target that changed since. The dashboard's one way to hear a
 * size change (lint: `new ResizeObserver` stands nowhere else unexempted).
 *
 * What an observer writes from its answer (state a template lays out, a
 * style) changes the layout. Written inside the delivery, it resized boxes
 * at a depth the delivery had already passed, and Chromium held their
 * notifications back and reported "ResizeObserver loop completed with
 * undelivered notifications" (the hub's dashboard errors). Written in the
 * next frame's callbacks, it lands before that frame's layout, and that
 * layout reports what it changed, once.
 *
 * A box's size as it mounts is read in the first delivery after it mounts
 * (`first`, frameSize), on the layout that frame has just done and before
 * it paints, never in the task that mounted it: only the changes after that
 * wait for the next frame.
 *
 * `read`, when given, runs inside the delivery itself and only reads: the
 * layout there is the one the frame has just done, so a measure taken
 * there costs no layout of its own (fluid-tabs `rects`: measured in the next
 * frame instead, a streamed reply laid the page out again for each). What
 * it measured is written by `answer`, in the next frame.
 *
 * `request()` asks for the answer in the next frame with nothing resized:
 * the other things a site hears (a scroll, rows arriving, the window) share
 * its one frame.
 *
 * `readInFrame()` asks for them in the delivery of the frame about to be
 * drawn instead (from its callbacks, or a task before it): a run that
 * moves each frame (a hang's glide or growth) draws from the layout that
 * frame does, and paints in it. Measured in the callback itself, before
 * that layout, each frame laid the page out ahead of it under everything
 * else animating (a tab switch's hang card: ~48 forced passes a switch,
 * 60ms at 29 tabs). Once that delivery has passed (inside it, or in the
 * microtasks after it), it says so and asks for nothing: the frame's
 * layout is done there, and what is drawn then is read then.
 *
 * `readNext()` asks for `read` and `inside` in the next frame's delivery
 * with nothing resized, then the answer in the frame after: a change no
 * box's size reports (a tab moved, not resized; a row's `top` written, a
 * style turned) is measured on the layout that frame does. Measured in a
 * frame callback instead, it laid the page out ahead of that layout, under
 * what the frame had just changed (decision-pages (o): fluid-tabs `rects`'
 * `offsetParent`, a reply arriving on the phone at 4x; the highlight's
 * realign, ten 10ms layouts in twenty seconds of a page at rest). The
 * page's root is observed again for it, so a delivery comes.
 *
 * `first`, when given, takes a target's first report inside the delivery
 * itself, for a box mounting: the frame it mounts in has laid it out and not
 * painted, so what it reads there costs no layout of its own, and what it
 * writes is in that frame's paint. Read as it mounted instead, in the effect
 * that mounted it, every measure laid the page out again between the writes
 * of the same flush (a turn's Working tab arriving in the rail: its folder
 * tabs, its list's pill, a dozen layouts in one frame). It writes only what
 * resizes no box an observer watches (an overlay drawn inside the box, an
 * absolute layer under its rows), so the delivery has nothing left to report.
 * Every first report of one delivery comes in one call, so a site that
 * observes many boxes with one observer reads them all before it writes
 * any. A target it took is not answered again for that report. It reads,
 * and answers what it writes: every site's `read` and `first` run before
 * any of those writes (the shared observer, below).
 *
 * A target that leaves the page is let go of (`unobserve`, or
 * `observeChildren`'s own) in the task that takes it out. Held, it reports
 * its new size, nothing, at the depth of a box with no parent: shallower
 * than every box a delivery reaches. Taken out in the flush after a
 * delivery (Svelte's, a microtask), that report came after the delivery
 * had passed every depth, and both engines held it back as "ResizeObserver
 * loop completed with undelivered notifications"; and `holds` kept the box,
 * with all it holds, for as long as the site lived (fade-runs' scroller
 * parts, for the page's life).
 */
export interface FrameObserver {
  disconnect: () => void;
  /**
   * A target observed, held or not, reports its size in the next delivery
   * as a first report, changed or not (what `deliverWithRoot` and a row
   * observed again to be read rely on). So an answer that observes a target
   * it already holds asks for its own next answer, every frame: a target is
   * observed as it comes (PreviewTools' groups, observed again from its
   * answer: a frame loop at rest, nightly 8296).
   */
  observe: (target: Element, options?: ResizeObserverOptions) => void;
  /**
   * `parent`'s element children observed: those it holds now and each one
   * put in later, each let go of in the mutation that takes it out (a
   * MutationObserver's callback, in the microtask checkpoint that took it
   * out, before the next delivery is gathered). Hands back its stop, which
   * lets go of the children it holds then; `disconnect` stops it too.
   */
  observeChildren: (
    parent: Element,
    options?: ResizeObserverOptions
  ) => () => void;
  /**
   * `read` and `inside` in the delivery of the frame about to be drawn, on
   * its layout, with nothing resized: true when asked before it (the frame's
   * callbacks, or a task between frames), as the root reports in that
   * delivery. False, asking nothing, once the frame's delivery has passed
   * (inside it, or the microtasks after): the root's report would come at a
   * depth the frame had already passed, and be held back as a loop.
   */
  readInFrame: () => boolean;
  /** `read` and `inside` in the next frame's delivery, on that frame's layout, then the answer in the frame after, with nothing resized. */
  readNext: () => void;
  /** The answer in the next frame, with nothing resized (`changed` empty unless something also was). */
  request: () => void;
  unobserve: (target: Element) => void;
}

/**
 * An element's size, as a Svelte attachment: `measure` reads it and `take`
 * writes what it read into state. Its first size is read inside the first
 * delivery after it mounts (`first`), on the layout the frame it mounts in
 * has just done, and taken there, so that frame is painted from it: the
 * root reports in that delivery too (`deliverWithRoot`), so what the take
 * resizes is delivered again in the same frame. After each resize `measure`
 * reads inside the delivery, which costs no layout of its own, and `take`
 * writes in the next frame (frameObserver `read`). One mounted by what a
 * delivery wrote (the flush after it) takes its first size in the next
 * frame's answer: the root cannot report again in that frame, and what the
 * take resized there would be held back as a loop. The dashboard's one way
 * to hold a box's size in state: Svelte's dimension bindings
 * (`bind:clientWidth` and its kin, lint: none stands unexempted) are
 * ResizeObservers that write inside the delivery, and WebKit reported
 * "ResizeObserver loop completed with undelivered notifications" when what
 * they wrote laid the page out again (PaneTabs' card height, c4313c3d8).
 * Read in the next frame's callbacks instead, beside the other sites'
 * writes, a pane's width laid the page out on every frame of a rail drag
 * (conversation-frames: 80 forced style passes, 950ms at 4x).
 *
 * Nothing is read as it mounts: read there, in the task that mounted it,
 * each measure laid the page out between that task's writes (the design
 * board's mount, a dialog's header, a sheet's and a drawer's content
 * among its 10,600 elements; a conversation the background built, 15-31ms
 * at 4x each, sidebar-lab settle). An element mounted where nobody sees it
 * (a pane put away, a kept sheet at rest: `skipObserved`) has its first
 * size read as it is shown.
 *
 * `measure` only reads the element; `take` only writes state.
 */
export function frameSize<T extends Element, V>(
  measure: (node: T) => V,
  take: (value: V) => void
): Attachment<T> {
  return (node) => {
    // Mounted by what a delivery wrote (in the flush after it), the root
    // can no longer report in this frame: its first size comes with the
    // next frame's answer, as a change does.
    const inFrame = !rendering();
    let measured: { value: V } | null = null;
    const sized = frameObserver(
      () => {
        if (measured) {
          const { value } = measured;
          measured = null;
          take(value);
        }
      },
      {
        read: () => {
          measured = { value: measure(node) };
        },
        first: () => {
          if (!inFrame) {
            sized.request();
            return;
          }
          const now = measured;
          measured = null;
          return now ? () => take(now.value) : undefined;
        },
      }
    );
    sized.observe(node);
    if (inFrame) {
      deliverWithRoot();
    }
    return () => sized.disconnect();
  };
}

/** A site's options: what it does inside a delivery. */
interface Inside {
  /**
   * Targets' first reports, inside the delivery, all of one delivery
   * together: their mounts' measures and what they draw from them. What it
   * answers runs after every site's `first` has: a site that reads here
   * answers its writes, so no site's write lays the page out under another
   * site's read.
   */
  first?: (entries: readonly ResizeObserverEntry[]) => (() => void) | undefined;
  /**
   * Every report of the delivery, first or not, alongside the sites'
   * `first`: what it reads on the layout the frame has just done, and the
   * writes it answers, run with theirs. A site that writes boxes other
   * observers watch asks the root to report in the same delivery
   * (`deliverWithRoot`), so what its writes resize is delivered again in
   * that frame rather than held back.
   */
  inside?: (
    entries: readonly ResizeObserverEntry[]
  ) => (() => void) | undefined;
  /** Inside the delivery, reading only: what `answer` writes in the next frame. */
  read?: (entries: readonly ResizeObserverEntry[]) => void;
}

/** One site: a frameObserver's own state, or another observer's (`ForeignResizeObserver`). */
interface Site {
  /** Asks for its answer in the next frame (`request`): after a read it asked for (`readNext`). */
  ask?: () => void;
  /** Its targets in this delivery, from the shared observer. */
  delivered: ResizeObserverEntry[];
  /** Another ResizeObserver's callback (a library's): called with its entries once the sites have read, before their writes. */
  foreign?: (entries: ResizeObserverEntry[]) => void;
  options: Inside;
  /** Targets whose first report has come (`first`). */
  reported: WeakSet<Element>;
  /** Takes its targets' entries of a delivery that are not first reports (`changed`, then the next frame's answer). */
  take: (entry: ResizeObserverEntry) => void;
}

/** A site's hold on a target: the box it observes, and the size it last heard. */
interface Hold {
  box: ResizeObserverBoxOptions;
  heard: string | null;
}

/**
 * Every target observed, and each site's hold on it, held as the browser's
 * own observer holds its targets: by the target's own life. A strong map
 * kept each box a library's observer was dropped with, never disconnected,
 * and through it its whole page, for as long as the app ran.
 */
const holds = new WeakMap<Element, Map<Site, Hold>>();
/** The targets held, to go through them ({@link skipObserved}): weakly, each let go of with its target. */
const heldTargets = new Set<WeakRef<Element>>();
const refOf = new WeakMap<Element, WeakRef<Element>>();
const targetGone = new FinalizationRegistry<WeakRef<Element>>((ref) =>
  heldTargets.delete(ref)
);
/** `target` is held by a site, its first. */
const heldFirst = (target: Element): Map<Site, Hold> => {
  const held = new Map<Site, Hold>();
  holds.set(target, held);
  const ref = refOf.get(target) ?? new WeakRef(target);
  if (!refOf.has(target)) {
    refOf.set(target, ref);
    targetGone.register(target, ref);
  }
  heldTargets.add(ref);
  return held;
};
/** `target`'s last hold is let go of. */
const heldLast = (target: Element): void => {
  holds.delete(target);
  const ref = refOf.get(target);
  if (ref) {
    heldTargets.delete(ref);
  }
};
/** The targets held inside `root`. */
const heldIn = (root: Element): Element[] =>
  [...heldTargets].flatMap((ref) => {
    const target = ref.deref();
    return target && root.contains(target) ? [target] : [];
  });

/** The size of `box` an entry reports, as one string. */
const sizeOf = (entry: ResizeObserverEntry, box: ResizeObserverBoxOptions) => {
  const [size] =
    box === "border-box" ? entry.borderBoxSize : entry.contentBoxSize;
  return `${size?.inlineSize ?? 0}x${size?.blockSize ?? 0}`;
};

/**
 * The one ResizeObserver every site shares. A delivery is read whole before
 * anything is written: every site's `read`, then every site's `first` and
 * `inside`, then every other observer's callback (`ForeignResizeObserver`),
 * then the writes the sites answered; Svelte's flush, a microtask, comes
 * after the delivery. A ResizeObserver of each site's own was its own
 * callback, and the microtask checkpoint after each ran Svelte's flush
 * there: one site's `first` (a session row's trail, a pill) laid the page out
 * under the next site's `read`, inside the same delivery (fluid-tabs `rects`,
 * 2x 121ms of style in a reply's frame at 4x, decision-pages (o)), and under
 * what a library's observer read (`ForeignResizeObserver`).
 *
 * A target several sites observe is observed once, on the border box if any
 * of them asked for it: each site hears an entry only when its own box's
 * size differs from the one it heard last (a new hold has heard none).
 */
// biome-ignore lint/style/noRestrictedGlobals: the type of the one ResizeObserver the rule allows
type Shared = ResizeObserver;
let shared: Shared | null = null;
/** The platform's ResizeObserver constructor's type. */
type NativeClass = typeof globalThis.ResizeObserver;
/** The page's own ResizeObserver, as the browser made it: the shared observer's (`ForeignResizeObserver` stands in its place on the window). */
const Native: NativeClass | undefined = globalThis.ResizeObserver;

/** The sites a delivery reports to, each with its own entries (`delivered`): those whose own box's size changed. */
const sitesOf = (entries: ResizeObserverEntry[]): Set<Site> => {
  const sites = new Set<Site>();
  for (const entry of entries) {
    for (const [site, hold] of holds.get(entry.target) ?? []) {
      const heard = sizeOf(entry, hold.box);
      if (heard !== hold.heard) {
        hold.heard = heard;
        site.delivered.push(entry);
        sites.add(site);
      }
    }
  }
  return sites;
};

/** A site's first reports of a delivery; the rest go to its next frame's answer. */
const firstsOf = (site: Site): ResizeObserverEntry[] => {
  const firsts: ResizeObserverEntry[] = [];
  for (const entry of site.delivered) {
    if (site.options.first && !site.reported.has(entry.target)) {
      firsts.push(entry);
    } else {
      site.take(entry);
    }
    site.reported.add(entry.target);
  }
  return firsts;
};

/** A site's reads in the delivery's second step (`first`, `inside`), and the writes they answered. */
const readInside = (site: Site, writes: (() => void)[]) => {
  const all = site.delivered;
  const firsts = firstsOf(site);
  for (const write of [
    firsts.length > 0 ? site.options.first?.(firsts) : undefined,
    site.options.inside?.(all),
  ]) {
    if (write) {
      writes.push(write);
    }
  }
};

/** The sites that asked to read in the next delivery whatever resized (`readNext`). */
const askedToRead = new Set<Site>();
/** A frame callback is asked for that has the root report in that frame's delivery (`readNext`). */
let rootAsked = false;

/**
 * `site` reads in the next delivery the root reports in. The root is asked
 * to report from the next frame's callbacks, so that frame has a delivery
 * even with nothing resized: asked from inside a delivery, or from the
 * microtask after one, the root's report would come at a depth the frame
 * had already passed, and be held back as a loop. Only a delivery with the
 * root in it takes the site: there every box is deeper than what was
 * delivered, so what the site writes or starts observing is delivered again
 * in the same frame.
 */
const readInNextDelivery = (site: Site) => {
  askedToRead.add(site);
  if (rootAsked) {
    return;
  }
  rootAsked = true;
  requestAnimationFrame(() => {
    rootAsked = false;
    if (askedToRead.size > 0) {
      deliverWithRoot();
    }
  });
};

/**
 * Whether a delivery has come in this frame's rendering, whose later rounds
 * reach only boxes deeper than it reached: from the delivery until the
 * frame is drawn. A frame is drawn in one task, and its timeline's time is
 * set as it starts and holds until the next starts (Web Animations, "update
 * animations and send events"), so a call made with the time the delivery
 * came at (the delivery's own callbacks, the microtasks after it) is in its
 * rendering; a new frame's callbacks see a new time. A task after the frame
 * ends it too: the platform scheduler's at its highest priority
 * (`user-blocking`), so it runs ahead of a timer a frame callback queued
 * (PaneTabs' move of the session card, `moveTask`); with no scheduler
 * (Safari), a message, which a timer can come before, and that timer reads
 * as still in the rendering.
 */
let deliveredAt: number | null = null;
/** What the frame's last round delivered: a target observed now reports in this frame only if it is deeper than the shallowest of it ({@link reachable}). */
let lastRound: readonly ResizeObserverEntry[] = [];
/** How deep the shallowest of {@link lastRound} stands, once a target observed in its frame asks. */
let shallowest: number | null = null;
const frameTime = () => Number(document.timeline.currentTime ?? 0);
const rendering = () => deliveredAt !== null && frameTime() === deliveredAt;

/**
 * Whether a delivery has already come in this frame's rendering (inside
 * it, or the microtasks after it, where Svelte mounts what it wrote): a
 * target observed now reports in a later round, and the root asked for
 * now (`deliverWithRoot`) would come at a depth that round has passed.
 */
export const deliveringNow = (): boolean => rendering();
let frameDone: MessageChannel | null = null;
const frameDrawn = () => {
  deliveredAt = null;
  lastRound = [];
  shallowest = null;
};
/** A delivery came: in its frame's rendering until the frame is drawn. */
const delivered = () => {
  const already = deliveredAt !== null;
  deliveredAt = frameTime();
  if (already) {
    return;
  }
  // The DOM's types say every window has a scheduler; Safari's has none.
  if (typeof scheduler !== "undefined") {
    scheduler
      .postTask(frameDrawn, { priority: "user-blocking" })
      .catch(frameDrawn);
    return;
  }
  if (!frameDone) {
    frameDone = new MessageChannel();
    frameDone.port1.onmessage = frameDrawn;
  }
  frameDone.port2.postMessage(null);
};

const deliver = (entries: ResizeObserverEntry[]) => {
  delivered();
  lastRound = entries;
  shallowest = null;
  const sites = [...sitesOf(entries)];
  const asked: Site[] = [];
  if (entries.some((entry) => entry.target === document.documentElement)) {
    for (const site of askedToRead) {
      asked.push(site);
      if (!sites.includes(site)) {
        sites.push(site);
      }
    }
    askedToRead.clear();
  }
  const own = sites.filter((site) => !site.foreign);
  for (const site of own) {
    runApart(() => site.options.read?.(site.delivered));
  }
  for (const site of asked) {
    runApart(() => site.ask?.());
  }
  const writes: (() => void)[] = [];
  for (const site of own) {
    runApart(() => readInside(site, writes));
    site.delivered = [];
  }
  for (const site of sites) {
    if (site.foreign) {
      const mine = site.delivered;
      site.delivered = [];
      runApart(() => site.foreign?.(mine));
    }
  }
  for (const write of writes) {
    runApart(write);
  }
};

const sharedObserver = (): Shared => {
  if (!Native) {
    throw new TypeError("ResizeObserver is not available");
  }
  shared ??= new Native(deliver);
  return shared;
};

/**
 * Subtrees the engine skips (`content-visibility: hidden`: a pane put away,
 * a kept sheet at rest), whose targets the shared observer lets go of while
 * they are skipped ({@link skipObserved}).
 */
const skipped = new Set<Element>();

/** Whether `target` stands in a skipped subtree. */
const isSkipped = (target: Element) => {
  if (skipped.size === 0) {
    return false;
  }
  for (let at: Element | null = target; at; at = at.parentElement) {
    if (skipped.has(at)) {
      return true;
    }
  }
  return false;
};

/** How deep `target` stands, as a ResizeObserver counts it. */
const depthOf = (target: Element): number => {
  let depth = 0;
  for (let box: Element | null = target; box; box = box.parentElement) {
    depth += 1;
  }
  return depth;
};

/**
 * Whether `target`, observed now, reports in this frame. A frame's rounds
 * each deliver only targets deeper than the shallowest the round before
 * delivered (w3.org/TR/resize-observer/#gather-active-observations-h), and
 * one that is not is held back as "ResizeObserver loop completed with
 * undelivered notifications", its report the next frame's.
 */
const reachable = (target: Element): boolean => {
  if (!rendering()) {
    return true;
  }
  shallowest ??= Math.min(...lastRound.map((entry) => depthOf(entry.target)));
  return depthOf(target) > shallowest;
};

/** Targets this frame's rounds can no longer reach, observed in the next frame's callbacks (`observeFor`). */
const late = new Set<Element>();

/**
 * Observes `target` for its holds, on the border box if any asks for it: a
 * new hold's first report comes in the next delivery. Skipped, its holds
 * wait for it to be shown. One this frame's rounds can no longer reach
 * ({@link reachable}) is observed from the next frame's callbacks: its report
 * could only be held back as a loop. The page's root always is, nothing being
 * shallower (a comment's thread opening on a phone: its sheet mounts in the
 * flush after the delivery that measured its room, and the reply's composer
 * in it observes the root, transcript/dock-foot `measureEnd`); so is a box
 * beside what the round delivered (Jump opening on a phone: its head's fade
 * mounts in that same flush, and in its own first delivery takes hold of the
 * scroller beside it, scroll-edge/head-scrub).
 */
const observeFor = (target: Element) => {
  if (!reachable(target)) {
    if (late.size === 0) {
      requestAnimationFrame(() => {
        const targets = [...late];
        late.clear();
        for (const one of targets) {
          if (holds.has(one)) {
            observeFor(one);
          }
        }
      });
    }
    late.add(target);
    return;
  }
  const boxes = [...(holds.get(target)?.values() ?? [])].map(
    (hold) => hold.box
  );
  const observer = sharedObserver();
  observer.unobserve(target);
  if (isSkipped(target)) {
    return;
  }
  observer.observe(target, {
    box: boxes.includes("border-box") ? "border-box" : "content-box",
  });
};

/**
 * `root`'s subtree is skipped (`content-visibility: hidden`) until the
 * returned function is called: the shared observer lets go of every target
 * in it, and of any observed there meanwhile, and observes them again as it
 * is shown. Each site keeps its holds and the size it last heard, so it
 * hears a target again only if the size it is shown at differs.
 *
 * Chromium reports nothing from a skipped subtree, but still visits each of
 * its observations every frame, and one whose size differs from the last it
 * reported (a row mounted in a pane put away, never laid out) is held back
 * without that size being kept: "Skip resize observations on locked
 * elements", `IsInLockedSubtreeCrossingFrames` returning false before the
 * size is taken (resize_observation.cc `ObservationSizeOutOfSync`), an
 * ancestor walk for each such target, every frame. A 29-tab layout's panes put away held 773 of the observer's 1,236
 * targets: `NotifyResizeObservers` took 37ms of a switch window's main
 * thread against 3ms with two tabs, and 9ms once they were let go.
 */
export function skipObserved(root: Element): () => void {
  skipped.add(root);
  for (const target of heldIn(root)) {
    shared?.unobserve(target);
  }
  return () => {
    skipped.delete(root);
    for (const target of heldIn(root)) {
      observeFor(target);
    }
  };
}

/** A site's holds: observe, let go, let go of all. */
const holdsOf = (site: Site) => {
  const mine = new Set<Element>();
  const release = (target: Element) => {
    const held = holds.get(target);
    held?.delete(site);
    if (held?.size === 0) {
      heldLast(target);
      shared?.unobserve(target);
    }
    mine.delete(target);
  };
  return {
    has: (target: Element) => mine.has(target),
    observe: (target: Element, how?: ResizeObserverOptions) => {
      const held = holds.get(target) ?? heldFirst(target);
      held.set(site, { box: how?.box ?? "content-box", heard: null });
      mine.add(target);
      observeFor(target);
    },
    release,
    releaseAll: () => {
      for (const target of [...mine]) {
        release(target);
      }
    },
  };
};

/** The root's hold (`deliverWithRoot`): heard by no site. */
const rootSite: Site = {
  delivered: [],
  options: {},
  reported: new WeakSet(),
  take: () => undefined,
};
const rootHold = holdsOf(rootSite);

/**
 * The page's root reports in the next delivery. A frame's ResizeObservers
 * deliver only boxes deeper than the shallowest one they have delivered, and
 * a box resized after its depth was delivered is held back ("ResizeObserver
 * loop completed with undelivered notifications"). With the root delivered,
 * every box a site's writes resize there (motion/rows' edges, under a virtua
 * row that holds them) is deeper, and is delivered again in the same frame.
 */
export function deliverWithRoot(): void {
  rootHold.observe(document.documentElement);
}

/** The scrollers that take their rows' height (`sizesToContent`), each with what it does as a row in it is observed. */
const growing = new WeakMap<Element, () => void>();

/**
 * Attachment for a virtual list's scroller that is as tall as its rows, up
 * to its cap (find's places, the composer's layer: the layer and the
 * composer grow with it). Every box it stands in that an observer watches
 * is shallower than its rows, and virtua writes a row's measured height
 * inside the delivery: the scroller, and they with it, would resize at a
 * depth the frame's rounds have passed, and be held back ({@link reachable}).
 *
 * So a row observed before the frame's delivery (`ForeignResizeObserver`)
 * reports with the page's root (`deliverWithRoot`): every box is deeper, and
 * what the row's report resizes is delivered in that frame. A row observed
 * after a delivery (put in by Svelte's flush of what virtua heard) reports
 * in that frame too, and is drawn in it, and the scroller keeps the height
 * the delivery found it at until the next frame's callbacks. Held back to
 * the next frame whole, as each such row was, find's rows stood mounted and
 * unseen for a frame or two (first seen 931ms after the words are typed at
 * 4x, and 476ms drawn in the frame they mount).
 *
 * A list whose scroller is as tall as its box (the transcript's) needs none
 * of this: its rows resize nothing shallower.
 */
export const sizesToContent: Attachment<HTMLElement> = (node) => {
  let drawn: string | null = null;
  let frame = 0;
  const sized = frameObserver(null, {
    read: () => {
      drawn = getComputedStyle(node).height;
    },
  });
  sized.observe(node);
  growing.set(node, () => {
    if (!rendering()) {
      deliverWithRoot();
    } else if (frame === 0) {
      node.style.height = drawn ?? getComputedStyle(node).height;
      frame = requestAnimationFrame(() => {
        frame = 0;
        node.style.height = "";
      });
    }
  });
  return () => {
    growing.delete(node);
    cancelAnimationFrame(frame);
    sized.disconnect();
  };
};

/** `target` is observed: the scroller it stands in that takes its rows' height (`sizesToContent`) hears it. */
const rowObserved = (target: Element): void => {
  for (let box = target.parentElement; box; box = box.parentElement) {
    growing.get(box)?.();
  }
};

/**
 * Every other ResizeObserver on the page (a library's: virtua's lists),
 * delivered by the shared one: its callback runs once every site has read
 * and before any site writes, so what it reads (virtua's `offsetParent`, on
 * each row it hears) is the layout the frame has just done. Its own
 * observer, a callback of its own after the shared one's, ran after the
 * sites' writes, and the first read there or after it (virtua's
 * `offsetParent`; without that, the next one) laid the page out again: the
 * longest frame as a live turn arrives went from 200 to 250ms on the desk
 * and from 183 to 250ms on the phone (4x, medians of 15).
 *
 * A target the frame's rounds can no longer reach ({@link reachable}) is
 * observed in the next frame's callbacks. One inside a scroller that takes
 * its rows' height is told to it (`sizesToContent`).
 */
class ForeignResizeObserver {
  readonly #holds: ReturnType<typeof holdsOf>;
  /** Targets this frame's rounds can no longer reach, observed in the next frame's callbacks. */
  readonly #later = new Map<Element, ResizeObserverOptions | undefined>();
  #frame = 0;

  constructor(callback: ResizeObserverCallback) {
    const site: Site = {
      delivered: [],
      foreign: (entries) => callback(entries, this),
      options: {},
      reported: new WeakSet(),
      take: () => undefined,
    };
    this.#holds = holdsOf(site);
  }

  observe(target: Element, options?: ResizeObserverOptions): void {
    if (reachable(target)) {
      this.#holds.observe(target, options);
      rowObserved(target);
      return;
    }
    this.#later.set(target, options);
    this.#frame ||= requestAnimationFrame(() => {
      this.#frame = 0;
      for (const [row, how] of this.#later) {
        if (row.isConnected) {
          this.#holds.observe(row, how);
          rowObserved(row);
        }
      }
      this.#later.clear();
    });
  }

  unobserve(target: Element): void {
    this.#later.delete(target);
    this.#holds.release(target);
  }

  disconnect(): void {
    cancelAnimationFrame(this.#frame);
    this.#frame = 0;
    this.#later.clear();
    this.#holds.releaseAll();
  }
}

/**
 * Reading this module makes the window's own ResizeObserver the shared
 * observer's (`ForeignResizeObserver`), wherever it is read. Each page's
 * client entry imports it first, so it is in place before any other module
 * can make one.
 */
if (Native && typeof window !== "undefined") {
  window.ResizeObserver = ForeignResizeObserver;
}

/**
 * The sites whose answer is due in the next frame, each by the call that
 * gives it, in the order they asked. One frame callback answers them all:
 * a callback a site, a rail drag that resized forty observed boxes asked
 * for forty callbacks every frame (the owner's trace of nightly 7148: 1,702
 * of them in 6.9s).
 */
const due = new Map<object, () => void>();
let dueFrame = 0;

const answerDue = () => {
  dueFrame = 0;
  const now = [...due.values()];
  due.clear();
  // One site's failure is reported as its own and answers the rest, as
  // when each answer was a frame callback of its own.
  for (const answer of now) {
    runApart(answer);
  }
};

/**
 * `answer` null: a site that does all it does inside the delivery
 * (`inside`), with no answer in the next frame.
 */
export function frameObserver(
  answer: ((changed: Element[]) => void) | null,
  options: Inside = {}
): FrameObserver {
  const changed = new Set<Element>();
  const me = {};
  const respond = () => {
    const targets = [...changed];
    changed.clear();
    answer?.(targets);
  };
  const request = () => {
    if (answer && !due.has(me)) {
      due.set(me, respond);
      if (dueFrame === 0) {
        dueFrame = requestAnimationFrame(answerDue);
      }
    }
  };
  const site: Site = {
    ask: request,
    delivered: [],
    options,
    reported: new WeakSet(),
    take: (entry) => {
      if (answer) {
        changed.add(entry.target);
        request();
      }
    },
  };
  const held = holdsOf(site);
  const unobserve = (target: Element) => {
    held.release(target);
    changed.delete(target);
  };
  /** Each `observeChildren` still standing, by its stop. */
  const parents = new Set<() => void>();
  const observeChildren = (
    parent: Element,
    how?: ResizeObserverOptions
  ): (() => void) => {
    const take = (child: Element) => {
      if (!held.has(child)) {
        held.observe(child, how);
      }
    };
    const went = (record: MutationRecord) => {
      for (const gone of record.removedNodes) {
        if (gone instanceof Element && gone.parentNode !== parent) {
          unobserve(gone);
        }
      }
    };
    const came = (record: MutationRecord) => {
      for (const come of record.addedNodes) {
        if (come instanceof Element && come.parentNode === parent) {
          take(come);
        }
      }
    };
    const heard = (records: MutationRecord[]) => {
      for (const record of records) {
        went(record);
        came(record);
      }
    };
    const kids = new MutationObserver(heard);
    kids.observe(parent, { childList: true });
    for (const child of parent.children) {
      take(child);
    }
    const stop = () => {
      if (!parents.delete(stop)) {
        return;
      }
      heard(kids.takeRecords());
      kids.disconnect();
      for (const child of parent.children) {
        unobserve(child);
      }
    };
    parents.add(stop);
    return stop;
  };
  return {
    observe: held.observe,
    observeChildren,
    readInFrame: () => {
      if (rendering()) {
        return false;
      }
      askedToRead.add(site);
      deliverWithRoot();
      return true;
    },
    readNext: () => readInNextDelivery(site),
    request,
    unobserve,
    disconnect: () => {
      for (const stop of [...parents]) {
        stop();
      }
      due.delete(me);
      held.releaseAll();
      changed.clear();
      askedToRead.delete(site);
    },
  };
}
