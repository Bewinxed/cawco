<script lang="ts" module>
  import {
    deliverWithRoot,
    type FrameObserver,
    frameObserver,
  } from "#lib/platform/frame-observer.js";
  import { runApart } from "#lib/platform/run-apart.js";

  /**
   * What rows ask of the next frame's callbacks (whether virtua has drawn
   * them, `look`; an arrival's first report, `onFirstLayout`), run together
   * in one: a scroll mounts rows by the dozen, and a frame request of each
   * one's own was a dozen requests a wheel.
   */
  const due = new Set<() => void>();
  let dueFrame = 0;
  function nextFrame(run: () => void): () => void {
    due.add(run);
    if (dueFrame === 0) {
      dueFrame = requestAnimationFrame(() => {
        dueFrame = 0;
        const now = [...due];
        due.clear();
        for (const each of now) {
          runApart(each);
        }
      });
    }
    return () => due.delete(run);
  }

  /**
   * THE ARRIVAL OPENS FROM THE HEIGHT THE FRAME LAID THE ROW OUT AT. A row
   * that arrives is heard in the shared size observer's delivery, on the
   * layout the frame has just done, and its opening is set going there,
   * before the frame paints: read in the frame's callbacks instead, its
   * height laid the page out under the rows the update had just written
   * (`open@Row.svelte`, a reply's long frames). The opening resizes the row
   * and its list item after their depth was delivered, so the root reports
   * in that delivery (`deliverWithRoot`): what it resized is delivered
   * again in the same frame, virtua measures the row at its opening height
   * and the pin follows, all before the paint. Both are asked for in the
   * frame's callbacks, as motion/rows' `heard` asks: a row mounted inside a
   * delivery (the pin's flush) that asked for the root there left it
   * undelivered, the root being shallower than what that delivery reached.
   */
  const arriving = new Map<Element, (height: number) => void>();
  let arrivalSizes: FrameObserver | null = null;
  function onFirstLayout(
    row: HTMLElement,
    start: (height: number) => void
  ): () => void {
    let asked = false;
    const unask = nextFrame(() => {
      asked = true;
      firstLayoutOf(row, start);
    });
    return () => {
      unask();
      if (asked && arriving.delete(row)) {
        arrivalSizes?.unobserve(row);
      }
    };
  }
  function firstLayoutOf(
    row: HTMLElement,
    start: (height: number) => void
  ): void {
    arrivalSizes ??= frameObserver(null, {
      inside: (entries) => {
        const writes: (() => void)[] = [];
        for (const entry of entries) {
          const take = arriving.get(entry.target);
          // Its own height, its content's: the row stands held at the
          // height it opens from (`holdPlace`), its content laid out whole
          // inside it.
          const height = entry.target.scrollHeight;
          if (take) {
            arriving.delete(entry.target);
            arrivalSizes?.unobserve(entry.target);
            writes.push(() => take(height));
          }
        }
        return writes.length > 0
          ? () => {
              for (const write of writes) {
                runApart(write);
              }
            }
          : undefined;
      },
    });
    arriving.set(row, start);
    arrivalSizes.observe(row, { box: "border-box" });
    deliverWithRoot();
  }
</script>

<script lang="ts">
  /**
   * One row of the transcript — or one call inside a run of them — and the only
   * place a row's arrival is played.
   *
   * Whether it plays is not decided here. The transcript's ledger decided it
   * when the data changed (see `arrivals.svelte.ts`); this takes the answer as
   * it mounts. While the arrival is still playing, a remount — virtua dropping
   * the row for a frame as the follow carries it in — takes the same ticket and
   * plays on from where the arrival has got to. Once the entrance has run the
   * ticket is spent, and the reader scrolling back to the row, or a pane
   * coming back into view, finds none.
   *
   * THE ARRIVAL: THE PLACE OPENS, UNCOVERING WHAT STANDS IN IT. Every row
   * that arrives opens its place — from nothing, or from the height of the
   * row it took over, to its own measured height over --duration-base on
   * --ease-out — and a rail row's rail, being its own background, draws down
   * with that opening as one stroke. The content fades up (--duration-fast,
   * 8px) on the opening's clock, from its first frame: --ease-out opens most
   * of the place in its first frames, and every frame of it shows the words
   * that stand there. A rail row's content is what stands on the rail — its
   * children — so the rail is never faded with it; any other row's content
   * is the row. The rows above make room on that one clock instead of
   * jumping by the row's height in the frame it lands: the transcript pins
   * its bottom to the opening edge for as long as it runs. Without motion
   * nothing opens: the content fades in over --duration-fast.
   *
   * The reader's own message (`emerge`) opens on the composer's clock instead
   * (--duration-fast, --ease-out: the field's own collapse), because the room it
   * takes is the room the composer gives back in the same moment. It opens
   * unclipped and plays no fade: its words are in flight from the composer
   * into it.
   *
   * A row leaving the list (the turn's indicator, a finished tool's glance, a
   * replaced send) folds shut where it stands instead of vanishing, over
   * --duration-slow on --ease-out — unless another row takes its place in the
   * update that draws it (`handoff`): then the taker starts at the height it
   * took over and tweens to its own, one height on one clock, and the row it
   * replaced stays on top of the place, out of the flow, fading as the taker
   * opens under it. There is never a frame with the place empty.
   *
   * Every height here is a measured `block-size` animated on the row itself:
   * a place opens from the height of the row it took over as often as from
   * nothing, and a fold takes over from wherever that has the row, neither
   * of which a stylesheet has.
   */
  import { type Snippet, untrack } from "svelte";
  import type { Attachment } from "svelte/attachments";
  import { dur, ease, motionOk } from "#lib/platform/motion/curves.svelte.js";
  import { restOffscreen } from "#lib/platform/motion/rest.js";
  import { styleRan } from "#lib/platform/motion/style-ran.js";
  import {
    type Handoff,
    type Motion,
    type Ticket,
    useLedger,
  } from "./arrivals.svelte";

  let {
    id,
    rowKey,
    motion = "draw",
    continues = false,
    leaving = false,
    handoff,
    onleft,
    marked,
    measured,
    heightOf,
    children,
  }: {
    /**
     * What this row is to the ledger. Absent for a row that never arrives as a
     * whole — a run of tool calls, whose calls arrive one by one.
     */
    id?: string;
    /**
     * The row's key in the transcript's list — what a slide finds it by
     * (Transcript's FLIP). Absent on a call inside a run, which moves with it.
     */
    rowKey?: string;
    motion?: Motion;
    /** Continues the rail above it: abut it, and paint the rail's body. */
    continues?: boolean;
    /** Leaving the tail: fold shut, then say so. */
    leaving?: boolean;
    /** The place this row took in the update that drew it. */
    handoff?: Handoff;
    onleft?: () => void;
    /**
     * The record the conversation was opened at (open-at.svelte.ts): `on`
     * while it is held, `off` as it fades once the reader has moved on.
     */
    marked?: "on" | "off";
    /** Hears the row's box as each frame lays it out (Transcript's `measureRow`): a row of the list. */
    measured?: Attachment<HTMLElement>;
    /** The row's height as the last frame laid it out, from what `measured` heard; none before any frame has. */
    heightOf?: (row: HTMLElement) => number | undefined;
    children: Snippet<[Ticket | null]>;
  } = $props();

  const ledger = useLedger();
  /**
   * The row's identity to the ledger, read once at mount. The entrance
   * reports back to the ledger when its animation finishes, which can be
   * after the row has unmounted; by then the prop is a value its parent no
   * longer keeps, so it is not read again.
   */
  const ledgerId = untrack(() => id);
  /** Taken at mount. See the component note. */
  const ticket = untrack(() =>
    ledgerId && ledger ? ledger.take(ledgerId) : null
  );
  const emerges = untrack(() => motion) === "emerge";
  /**
   * Where the entrance starts: its place in the burst, less however long the
   * arrival has already been playing on an earlier mount — a negative delay
   * resumes it mid-way instead of restarting it.
   */
  const lead =
    ticket?.kind === "arrive" && ticket.start !== null
      ? ticket.lead - (Number(document.timeline.currentTime) - ticket.start)
      : 0;
  let node = $state<HTMLElement>();
  /**
   * The height tween running on the row, if any, and the heights it runs
   * between: a fold takes over from where it has the row.
   */
  let growing: { animation: Animation; from: number; to: number } | null = null;

  /**
   * The list has drawn this row where it stands: virtua has measured it, so
   * its item is no longer hidden. From then on its item ignores virtua's
   * hiding and inherits the list's visibility (Transcript's `[data-drawn]`,
   * written on the item here: asked as `:has()` of the row, every node put
   * in anywhere under the row walked up and restyled its item, Chromium
   * copying that walk's flag to each inserted element and never resetting
   * it, has_invalidation_flags.h, style_engine.cc `ForInsertion`), so a
   * hidden page or pane above still hides it. virtua keeps sizes by index and
   * hides an item at an index it has no size for, so a row drawn long ago
   * that a row put in above moves down an index was hidden and shown again
   * in the same frame, as virtua measured it there. Visibility inherits, so
   * a streamed answer's 2,400 word spans were restyled twice for a change
   * no frame ever painted: the first time inside the pane's layout (it is a
   * size container), a 77ms frame each time a reply's reasoning landed
   * above its answer. Only a row's first measuring is virtua's to hide.
   *
   * What it waits for is virtua taking `visibility: hidden` off the item's
   * inline style, so that write is what it listens for. Asked again every
   * frame until then, a row virtua never measured (a pane out of view, a
   * list held hidden) asked for ever: seven such rows made every frame of
   * the page a main-thread frame, 435 callbacks a second at rest.
   */
  /** The item marked drawn: it stays marked for as long as this row lives. */
  let drawnOn: HTMLElement | null = null;
  $effect(() => () => drawnOn?.removeAttribute("data-drawn"));
  $effect(() => {
    const row = node;
    if (!(row && rowKey !== undefined)) {
      return;
    }
    let unlook: () => void = () => undefined;
    // Its item's style changed: looked at in the next frame's callbacks, as
    // the first look is.
    const styled = new MutationObserver(() => {
      unlook();
      unlook = nextFrame(look);
    });
    // Read in the frame's callbacks: an inline style, no layout.
    const look = (): void => {
      const item = row.parentElement;
      if (item?.style.visibility === "hidden") {
        styled.observe(item, { attributes: true, attributeFilter: ["style"] });
        return;
      }
      styled.disconnect();
      if (drawnOn !== item) {
        drawnOn?.removeAttribute("data-drawn");
        drawnOn = item;
      }
      item?.setAttribute("data-drawn", "");
    };
    unlook = nextFrame(look);
    return () => {
      unlook();
      styled.disconnect();
    };
  });

  /** The entrance has run: the ticket is spent. */
  function spent(): void {
    if (ledgerId) {
      ledger?.done(ledgerId);
    }
  }
  /** The entrance still owed: this mount plays it once. */
  let toDraw = ticket?.kind === "arrive";

  /**
   * What fades up as the place opens. A rail row's content is what
   * stands on its rail (its children), found through the single-child
   * wrappers a row can sit in (the live row's face); a rail row says so
   * (`data-tx-rail`), and a surface that draws its own frame (`data-frame`)
   * is the same. Anything else is the row.
   */
  function contentOf(row: HTMLElement): Element[] {
    const STANDS = "[data-tx-rail], [data-frame]";
    let element = row.firstElementChild;
    while (
      element &&
      !element.matches(STANDS) &&
      element.childElementCount === 1
    ) {
      element = element.firstElementChild;
    }
    if (element?.matches(STANDS)) {
      return [...element.children];
    }
    return row.firstElementChild ? [row.firstElementChild] : [];
  }

  interface Draw {
    /** Clipped to the height it has got to. */
    clip: boolean;
    /** Its content fades up as the place opens. */
    content: boolean;
    /** Starts after this long; negative resumes an arrival mid-way. */
    delay: number;
    /** The height the place opens from. */
    from: number;
    /** The duration token the place opens over. */
    over: "--duration-base" | "--duration-fast";
    /** The row's own height, as the frame laid it out (`onFirstLayout`). */
    own: number;
  }

  /** The row's place from `from` to `own`, its own height. */
  function open(
    row: HTMLElement,
    from: number,
    own: number,
    timing: KeyframeAnimationOptions,
    clip: boolean
  ): Animation | null {
    if (Math.abs(own - from) <= 0.5) {
      return null;
    }
    growing?.animation.cancel();
    const cut = clip ? { overflow: "hidden" } : {};
    // CSS can't: it opens to its content's height from wherever it stands, on a list that reads its clock.
    const tween = row.animate(
      [
        { blockSize: `${from}px`, ...cut },
        { blockSize: `${own}px`, ...cut },
      ],
      timing
    );
    growing = { animation: tween, from, to: own };
    const done = () => {
      if (growing?.animation === tween) {
        growing = null;
      }
    };
    tween.finished.then(() => {
      tween.cancel();
      done();
    }, done);
    return tween;
  }

  /**
   * Where the height tween running on the row has it now, read off its
   * clock and its two heights: no layout read. Null when none applies.
   */
  function grownTo(): number | null {
    const progress = growing?.animation.effect?.getComputedTiming().progress;
    if (!growing || progress === null || progress === undefined) {
      return null;
    }
    return growing.from + (growing.to - growing.from) * progress;
  }

  /**
   * The one arrival: the place opens as the content fades up in it.
   * Null when nothing plays; else resolves once the last of it is over, to
   * whether it ran to its end with the row still in the page.
   */
  function draw(
    row: HTMLElement,
    { from, own, delay, content, clip, over }: Draw
  ): Promise<boolean> | null {
    const easing = ease("--ease-out");
    const moving = motionOk.current;
    const opening = moving ? dur(over) : 0;
    const place = moving
      ? open(
          row,
          from,
          own,
          { duration: opening, easing, delay, fill: "backwards" },
          clip
        )
      : null;
    const ran = (run: Animation | null) =>
      run?.finished.then(
        () => true,
        () => false
      ) ?? null;
    if (!content) {
      return ran(place);
    }
    // On the place's clock, resumed mid-way as it is; with nothing to open, whole.
    const after = place ? delay : Math.max(delay, 0);
    const arrives = contentOf(row);
    row.style.setProperty("--content-after", `${after}ms`);
    for (const element of arrives) {
      element.setAttribute("data-content-arrives", "");
    }
    const [first] = arrives;
    return first
      ? styleRan(first).then(() => {
          for (const element of arrives) {
            element.removeAttribute("data-content-arrives");
          }
          row.style.removeProperty("--content-after");
          return row.isConnected;
        })
      : ran(place);
  }

  /**
   * The row this one took the place of, on top of the place and out of the
   * flow, fading as this one opens under it — inside this row, so the
   * opening's own clip holds it and it never reaches past the list's end.
   */
  function fadeGhost(row: HTMLElement, ghost: HTMLElement): void {
    row.style.position = "relative";
    Object.assign(ghost.style, {
      position: "absolute",
      insetBlockStart: "0",
      insetInline: "0",
      margin: "0",
      pointerEvents: "none",
    });
    row.append(ghost);
    const gone = () => {
      ghost.remove();
      row.style.position = "";
    };
    ghost.classList.add("animate-fade-out");
    styleRan(ghost).then(gone);
  }

  /**
   * It takes the place it was handed: no entrance of its own. A new row fades
   * up in that place as it opens; a row that was already the object
   * on screen (a settled answer, a run taking its call in) only resizes.
   */
  function takePlace(row: HTMLElement, given: Handoff, own: number): void {
    const arrives = toDraw;
    toDraw = false;
    if (!ledger?.watched) {
      spent();
      return;
    }
    if (given.ghost && motionOk.current) {
      fadeGhost(row, given.ghost);
    }
    const played = draw(row, { ...placeOf(given), own, content: arrives });
    if (!arrives) {
      return;
    }
    if (played) {
      played.then(spent);
    } else {
      spent();
    }
  }

  /**
   * How the place opens: from the height of the place it was handed, at
   * once; or from nothing, at its place in the burst.
   */
  function placeOf(given: Handoff | null): Omit<Draw, "content" | "own"> {
    return given
      ? { from: given.from, delay: 0, clip: true, over: "--duration-base" }
      : {
          from: 0,
          delay: lead,
          clip: !emerges,
          over: emerges ? "--duration-fast" : "--duration-base",
        };
  }

  /** Its own entrance, from nothing. */
  function arrive(row: HTMLElement, own: number): void {
    toDraw = false;
    const played = draw(row, { ...placeOf(null), own, content: !emerges });
    if (played) {
      played.then((whole) => {
        // Taken down before it had run, a remount plays on from its ticket.
        if (whole) {
          spent();
        }
      });
    } else {
      spent();
    }
  }

  // Set going in the delivery of the frame that first lays the row out
  // (`onFirstLayout`), never in the update that drew it (a socket message's:
  // a height read there laid the transcript out inside it, once a row) nor
  // in the frame's callbacks (read there, it laid out what the update had
  // just written). The opening is written before that frame paints.
  //
  // Until then the row stands at the height it opens from (`holdPlace`), its
  // content laid out whole inside it and cut, so no frame lays it out at its
  // own height before its entrance holds it. Laid out whole for the frames
  // before its first delivery, a burst of turns arriving at the tail took
  // its whole height in virtua's sizes and gave it back as each row's
  // opening started from nothing: the view pinned there went up by the
  // burst and came down again (485px up, 352px down, at six turns), every
  // row on screen with it. The hold is an animation that ends by itself by
  // the time the opening would have, so a delivery that never comes (a
  // callback that threw before it in the shared one, a pane never shown)
  // leaves the row standing at its own height.
  $effect(() => {
    const row = node;
    const given = handoff;
    const handing = given && !given.taken ? given : null;
    if (!(row && (handing || toDraw))) {
      return;
    }
    const letGo = holdPlace(
      row,
      untrack(() => placeOf(handing))
    );
    const unask = onFirstLayout(row, (own) =>
      untrack(() => {
        letGo();
        if (handing && !handing.taken) {
          handing.taken = true;
          takePlace(row, handing, own);
        } else if (toDraw) {
          arrive(row, own);
        }
      })
    );
    return () => {
      unask();
      letGo();
    };
  });

  /**
   * The row held at the height its place opens from, its content cut there,
   * until its entrance takes it over, and no longer than that entrance
   * would have run. Returns what lets it go.
   */
  function holdPlace(
    row: HTMLElement,
    { from, delay, over }: Omit<Draw, "content" | "own">
  ): () => void {
    const lasts = motionOk.current ? delay + dur(over) : 0;
    if (lasts <= 0) {
      return () => undefined;
    }
    const held = { blockSize: `${from}px`, overflow: "hidden" };
    // CSS can't: the height it is held at is the one the row it took over was measured at.
    const hold = row.animate([held, held], { duration: lasts });
    return () => hold.cancel();
  }

  $effect(() => {
    if (!(node && leaving)) {
      return;
    }
    const row = node;
    let fold: Animation | null = null;
    let standing = true;
    // Read as the fold starts, while this row is still the one it names: the
    // list can move under it before the fold ends (Transcript's `leaver`).
    const report = untrack(() => onleft);
    if (!untrack(() => motionOk.current && ledger?.watched)) {
      report?.();
      return;
    }
    const drawnAt = untrack(() => heightOf);
    // From where any tween still running has it (its clock), else the
    // height the last frame laid it out at (the list's size observer,
    // `heightOf`), the fold takes the row over, in the next frame's
    // callbacks. Read off the row there, its box laid out what the update
    // that let it go had just written (Row.svelte:413, a reply's frames). A
    // row no frame has laid out has nothing on screen to fold.
    const frame = requestAnimationFrame(() => {
      const height = grownTo() ?? drawnAt?.(row);
      if (height === undefined) {
        report?.();
        return;
      }
      growing?.animation.cancel();
      growing = null;
      row.style.overflow = "hidden";
      // Folded, it stands so until the list takes it out.
      row.style.blockSize = "0px";
      row.style.opacity = "0";
      // CSS can't: it takes the row over from where its opening's run has it drawn, a height read off that run.
      fold = row.animate(
        [
          { blockSize: `${height}px`, opacity: 1 },
          { blockSize: "0px", opacity: 0 },
        ],
        {
          duration: dur("--duration-slow"),
          easing: ease("--ease-out"),
        }
      );
      fold.finished.then(
        () => {
          fold?.cancel();
          if (standing) {
            report?.();
          }
        },
        () => {
          /* taken down before its fold finished: see the cleanup */
        }
      );
    });
    // A fold outlives nothing. The row taken down mid-fold — virtua dropping
    // the item, the tail changing under it — cancels it rather than letting
    // it finish on a detached element and report a row that no longer
    // exists; a row still leaving when it is drawn again folds again. One
    // that finished just before it was taken down has its report already
    // queued: `standing` answers that one.
    return () => {
      standing = false;
      cancelAnimationFrame(frame);
      if (fold) {
        fold.cancel();
        row.style.overflow = "";
        row.style.blockSize = "";
        row.style.opacity = "";
      }
    };
  });
</script>

<!-- The row's box is its whole height, its content's margins inside it
     (flow-root): what is measured, handed on and tweened is what the list
     lays out, and clipping it for a tween changes nothing. Continuation is
     published, not reached for: rail blocks read --rail-head and --rail-gap
     wherever they sit (`rail-row`), `initial` being the rail at rest. A row
     marked is the record a conversation was opened at: the selection tint
     laid over the whole row, a well's step past its edges and on its radius, so a message
     in the reader's well and a line on the rail read the same. It fades in
     where it stands and out once the reader has moved on; with less motion
     it is simply there, then gone. The fade in is a keyframes animation on
     the tint (`--mark-in`), which runs as the tint is drawn. Not
     `@starting-style`: on the `::before` it ran nothing in iOS 27.2 Safari,
     the tint standing at full opacity on the first read, while the
     keyframes read 0.24, 0.76, 0.94 over the first 100ms (probe-kit
     ios-safari-motion, 2026-10-23). -->
<div
  data-slot="row"
  data-continues={continues || undefined}
  class="flow-root data-marked:relative data-marked:before:pointer-events-none data-marked:before:absolute data-marked:before:-inset-x-2 data-marked:before:inset-y-0 data-marked:before:rounded-sm data-marked:before:bg-highlight motion-safe:data-marked:before:animate-(--mark-in) marked-off:before:opacity-0 motion-safe:data-marked:before:transition-opacity motion-safe:data-marked:before:duration-(--duration-slow) motion-safe:data-marked:before:ease-out"
  data-marked={marked}
  data-row={rowKey}
  bind:this={node}
  {@attach measured}
  {@attach restOffscreen}
  style:--mark-in={marked
    ? "fade-in var(--duration-slow) var(--ease-out)"
    : undefined}
  style:--rail-head={continues ? "initial" : undefined}
  style:--rail-gap={continues ? "0" : undefined}
>
  {@render children(ticket)}
</div>
