<script lang="ts">
  /**
   * One card of the composer's stack (composer-stack.svelte.ts): its whole
   * form and its small one, on one ground. It hangs from the stack window's
   * foot, as tall as the window, so its ground runs on under the cards in
   * front of it whatever its height, and only its `translate` moves, on the
   * stack's clock (`StackEntry.moveTo`): it rises out of the pill and sinks
   * back into it behind what stands in front of it. Every card, in front or
   * behind, is the same raised card (the panel's look: a step up, its ring
   * and its lift), level with the composer it grows from; the deck reads by
   * overlap, a card behind narrowed a side step for each card in front of it.
   * The card in front is a drawer, on a phone as on a desk: by its handle or
   * its title row a hand sizes it, from the least it stands whole at to the
   * room it has, and past its least puts it away (ComposerStack `drawer`).
   * Its height is held for a question alone, else kept on this device for
   * its kind (`stackSizes`), and handed to what it draws (`holdStackCard`), which lays itself out in it.
   */
  import { askWords } from "@cawco/core/words/asks";
  import { awayNoteWords } from "@cawco/core/words/away-note";
  import { offerWords } from "@cawco/core/words/offers";
  import { planWords } from "@cawco/core/words/plan";
  import { waitingWords } from "@cawco/core/words/waiting";
  import { type Snippet, tick, untrack } from "svelte";
  import { stepVariants } from "#lib/components/ui/elevated/index.js";
  import { CardHandle } from "#lib/components/ui/resizable/index.js";
  import { IconChevronUp } from "#lib/icons.js";
  import { frameObserver, frameSize } from "#lib/platform/frame-observer.js";
  import { holdSkipped } from "#lib/platform/motion/rest.js";
  import { track } from "#lib/platform/track.js";
  import { written } from "#lib/platform/written.js";
  import type { RowDrawn } from "../decisions/host/row-drawn";
  import {
    type ComposerStack,
    focusIsLoose,
    holdStackCard,
    leastOf,
    type PutAway,
    type StackEntry,
    type StackPile,
    type StackSizeKind,
    stackSizes,
  } from "./composer-stack.svelte";
  import { askParksOf } from "./grown-ask.svelte";
  import { heightOf, type StackPlace } from "./stack-geometry";

  let {
    entry,
    pile,
    stack,
    width,
    room,
    column,
    mark,
    children,
  }: {
    entry: StackEntry;
    pile: StackPile;
    stack: ComposerStack;
    /** The pill's width, px: what a card behind is narrowed from. */
    width: number;
    /** The room the front card has, px. */
    room: number;
    /** The pane's column over the pill, px (ComposerStack `column`). */
    column: number;
    mark: Snippet;
    /** Its whole form's body, told whether its controls are the person's and the room and column it is laid out in, each a length. */
    children: Snippet<[shown: boolean, room: string, column: string]>;
  } = $props();

  const at = $derived(pile.placeOf(entry));
  /** Where it stands on a phone's screen while its pile flows: without the question that waited, which a phone folds to its bar (StackPile `foldsPlaces`). */
  const folds = $derived(pile.flows ? pile.foldsPlaceOf(entry) : at);
  /**
   * Its controls are the person's: from its rise's cue while it stands
   * whole; and, built with its pile, from its first frame where it stands in
   * front. Its words stand on it whatever this says, one piece with it,
   * covered and uncovered by the pill's edge as it moves.
   */
  const up = $derived(
    at.form === "whole" && (entry.shown || (entry.stood && !entry.placed))
  );

  /** How tall its slot in the pile's flow is in `form`: its body's height whole, the small form's row, the edge, or none. */
  const SLOTS: Record<StackPlace["form"], string> = {
    whole: "auto",
    small: "var(--spacing-row)",
    edge: "calc(var(--spacing) * 2)",
    hidden: "0px",
  };
  /** Its place in the pile's flow, front last: one waiting in the pill stands at the pile's foot, under the front. */
  const flowOrder = (place: StackPlace) =>
    place.form === "hidden" && place.top === 0 ? 999 : place.z;
  /**
   * The room and the column it is laid out in: the front's while it stands
   * whole over the pill or waits under the plan or the list of what waits,
   * the transcript keeping its room (StackPile `keeps`), and the last of
   * those while it folds, leaves, waits folded or waits in the pill under a
   * menu or find's places, so nothing over the pill changing then (a
   * minimized question's bar growing the pill, find's line unfolding in it)
   * lays a card out again that no one sees. A question's columns are
   * container queries over its whole card: its column taken on every frame
   * of find's line unfolding restyled all 282 of its elements each frame,
   * 80-120 ms at 4x (Chromium, 390).
   * One built folded is laid out in the room it will stand in, which its bar
   * on the pill gives back as it comes up: in the room the bar leaves, it
   * stood 36px short on its first rise and was measured again on its way.
   *
   * With them, the width it last stood whole at: one the composer stood
   * wider for keeps it under the plan or the list, the composer back at its
   * own width, so its height there is the one it stands at once that shuts.
   */
  let laidIn: { column: number; room: number; width: number } | null = null;
  const underLayer = $derived(pile.keeps(entry));
  const kept = $derived.by(() => {
    // Until the stack has read its room, the room and the column are the
    // layout's own (ComposerStack.svelte's pile, `--pile-room`).
    if (!stack.laid) {
      return null;
    }
    if (
      laidIn === null ||
      laidIn.room === 0 ||
      underLayer ||
      (at.form === "whole" && !entry.leaving && at.top > 0)
    ) {
      const bar = entry.barred ? pile.rowOf(entry) : 0;
      laidIn = {
        column: column + bar,
        room: room + bar,
        width: underLayer && laidIn ? laidIn.width : width,
      };
    }
    return laidIn;
  });
  /** The room it is laid out in, as a length: the stack's, or, unread, the pile's own (`--pile-room`). */
  const roomLength = $derived(kept ? `${kept.room}px` : "var(--pile-room)");
  /** The width it is held at under the plan or the list, where the composer stood wider for it, as a length (design.css `stack-stood`). */
  const widthLength = $derived(
    kept && underLayer && (entry.reads || entry.draws)
      ? `${kept.width}px`
      : undefined
  );
  /** The column it is laid out in, as a length: the stack's, or, unread, the stack's window's height. */
  const columnLength = $derived(kept ? `${kept.column}px` : "100cqb");
  /** Those with no form of their own in `places`, counted on the small form. */
  const hiddenIn = (places: Record<string, StackPlace>) =>
    Object.values(places).filter((one) => one.form === "hidden").length;
  const more = $derived(at.form === "small" ? hiddenIn(pile.places) : 0);
  /** Those counted on its small form on a phone's screen while its pile flows. */
  const moreFolds = $derived(
    pile.flows && folds.form === "small" ? hiddenIn(pile.foldsPlaces) : more
  );
  /** What its handle is read out as, by its kind. */
  const RESIZE: Record<StackSizeKind, string> = {
    ask: askWords.resizeCard,
    note: awayNoteWords.resizeCard,
    offer: offerWords.resizeCard,
    plan: planWords.resizeCard,
    waiting: waitingWords.resizeCard,
  };

  /** The most it is sized to: the room it is laid out in, never under its least. */
  const most = $derived(Math.max(entry.least, kept?.room ?? 0));
  /** The card's own Close, where it knows how it goes (`StackHold`). */
  let ownClose = $state.raw<PutAway>();
  holdStackCard({
    get first() {
      return entry.first?.needs;
    },
    get floor() {
      return entry.floor;
    },
    set floor(px: number) {
      entry.floor = px;
    },
    get floorLength() {
      return entry.floor > 0 ? `${entry.floor}px` : undefined;
    },
    get fold() {
      return entry.fold;
    },
    set fold(px: number | null) {
      entry.fold = px;
    },
    get foldLength() {
      return entry.fold === null ? undefined : `${entry.fold}px`;
    },
    get height() {
      const px = stackSizes.of(entry);
      return px === undefined ? undefined : `${px}px`;
    },
    get putAway() {
      return ownClose;
    },
    set putAway(own: PutAway | undefined) {
      ownClose = own;
    },
    get reads() {
      return entry.reads;
    },
    set reads(reads: boolean) {
      entry.reads = reads;
    },
    get seen() {
      return pile === stack.showing;
    },
    get draws() {
      return entry.draws;
    },
    set draws(draws: RowDrawn | null) {
      entry.draws = draws;
    },
  });

  /**
   * How a hand that pulls it down puts it away, as its own control does: an
   * ask that folds and the note to their bar, the plan and the list of what
   * waits by their chips, the project joined by its Close. None for a
   * permission alone or an offer: only their answer ends them.
   */
  const close = $derived.by((): PutAway | undefined => {
    const { surface } = entry;
    if (surface.kind === "ask") {
      return askParksOf(surface.ask) ? foldToBar : undefined;
    }
    if (surface.kind === "note") {
      return foldToBar;
    }
    return surface.kind === "plan" || surface.kind === "waiting"
      ? shutLayer
      : ownClose;
  });
  const foldToBar = (): void => {
    const { surface } = entry;
    if (surface.kind === "ask" || surface.kind === "note") {
      stack.foldToBar(surface);
    }
  };
  const shutLayer = (): void => {
    const { surface } = entry;
    if (surface.kind === "plan" || surface.kind === "waiting") {
      surface.layer.close();
    }
  };
  /** What sizes it: its handle and its title row, which scrolls nothing. */
  const SIZED_BY =
    '[data-slot="card-handle"], [data-ask-title], [data-sheet-grip]';
  /** Its one drawer gesture, on its body: made again only where how it is put away changes. */
  const drawer = $derived(
    stack.drawer({
      by: SIZED_BY,
      card: entry,
      most: () => most,
      pile,
      putAway: close,
    })
  );

  /** It stands whole and stays: a hand sizes it. */
  const gripped = $derived(at.form === "whole" && !entry.leaving);
  // The least a hand makes it, on the layout that has what it is worked out
  // from: its floor and its fold resize no box as the card says them.
  $effect(() => {
    const { body, floor, fold } = entry;
    track(floor, fold, kept);
    if (!(gripped && body)) {
      return;
    }
    let least = 0;
    const reading = frameObserver(
      () => {
        entry.least = least;
      },
      {
        read: () => {
          least = leastOf(body);
        },
      }
    );
    reading.readNext();
    return () => reading.disconnect();
  });
  /** It stands whole with its parts up: its controls are the person's. */
  const standing = $derived(gripped && entry.shown);
  /**
   * It goes down out of whole and has not landed (`restsWhole`): out of
   * reach, by its shield and `aria-hidden`, which style nothing, and inert
   * once it has landed.
   */
  const sinking = $derived(!standing && entry.restsWhole);
  /**
   * Out of reach: not whole with its parts up, and landed so (`restsWhole`);
   * while it goes down it is out of reach by its shield and `aria-hidden`,
   * which style nothing. Its body's `inert` is written only when this
   * changes: as an attribute of the template it was written again with every
   * new place (each frame the room changed, find's line unfolding in the
   * pill), and each write restyled the card's whole subtree, 282 elements of
   * a question, 80-120 ms a frame at 4x (Chromium, 390); written at the
   * press, a closing card's whole subtree was styled again in the press's
   * frame.
   */
  /**
   * It went down into the pill under what the person opened (`ducked`: a
   * `/` or `@` menu, find's places) while it stood whole and reachable,
   * and has not stood with its parts up since: its `inert` holds as it was,
   * so a menu opened and closed over the pill restyles none of it (a
   * changed `inert` restyles the body's whole subtree: 183 elements of a
   * question with context and four answers, 14-30 ms at 4x in Chromium, at
   * the landing and again as its parts came back up). It is out of reach
   * by its shield and `aria-hidden` on its way down and back up (`cut`),
   * and skipped while it rests in the pill (`resting`).
   */
  let ducking = $state(false);
  $effect.pre(() => {
    const { ducked } = stack;
    const whole = gripped;
    const reached = standing;
    untrack(() => {
      if (!whole) {
        ducking = false;
      } else if (ducked && !ducking && entry.body?.inert === false) {
        ducking = true;
      } else if (!ducked && reached) {
        ducking = false;
      }
    });
  });
  const unreached = $derived(!(ducking || standing || entry.restsWhole));
  /**
   * Out of reach with nothing restyled, on the card: going down out of
   * whole (`sinking`), ducked or back up from a duck before its parts are
   * up, or under what the person opened at all, its small form
   * with it (it stands beside the body). Its shield takes the pointer,
   * `aria-hidden` takes it from what is read out, and a focus coming in is
   * handed back (ComposerStack `handBack`).
   */
  const cut = $derived(sinking || (ducking && !standing) || stack.ducked);
  /**
   * Down in the pill under what the person opened, its pile's fold landed:
   * skipped (motion/rest `holdSkipped`), which no focus, find or reader
   * reaches, until the pile rises again. A card built while it waits there
   * is measured first.
   */
  const resting = $derived(stack.ducked && !pile.up && entry.height !== null);

  // What held the focus as it came up (its chip, the question's bar), which
  // it goes back to as the card goes down (ComposerStack `handBack`). Read
  // before the update that draws the change, where the press still has it.
  let opener: HTMLElement | null = null;
  /** What the focus went back to as it went down: a Tab into it while it sinks goes back there. */
  let backTo: HTMLElement | null = null;
  let wasWhole = untrack(() => gripped);
  let wasLeaving = untrack(() => entry.leaving);
  $effect.pre(() => {
    const whole = gripped;
    const { leaving } = entry;
    untrack(() => {
      const goes = leaving && !wasLeaving;
      wasLeaving = leaving;
      if (whole === wasWhole && !goes) {
        return;
      }
      wasWhole = whole;
      if (whole) {
        const now = document.activeElement;
        const from =
          now instanceof HTMLElement && !focusIsLoose(now, entry.el)
            ? now
            : null;
        opener = entry.el?.contains(from) ? null : from;
        stack.left = false;
        // Opened by the person with a control that goes as it comes up (its
        // bar, its small form), it takes the focus that control had. Come up
        // by itself it takes none, whatever had it: the next key would press
        // what the card holds.
        if (pile.wentTo(entry) && from?.matches("button")) {
          entry.keys = from.matches(":focus-visible");
          entry.takes = true;
        }
        return;
      }
      backTo = opener;
      opener = null;
      pile.gone(entry);
      stack.handBack(entry, backTo);
    });
  });

  /** A card behind stands a side step (`space-3`) in from the one in front, each side. */
  const STEP = 12;
  /** Narrowed by its scale once its pile is placed; while it flows, by its insets (`--flow-inset`), which the server can draw. */
  const narrowed = $derived(
    width > 0 && !pile.flows ? (width - 2 * STEP * at.depth) / width : 1
  );
  const INSETS = ["inset-x-0", "inset-x-3", "inset-x-6"] as const;
  /** The same, on a phone's screen while its pile flows. */
  const FOLDS_INSETS = [
    "folds-arrival:inset-x-0",
    "folds-arrival:inset-x-3",
    "folds-arrival:inset-x-6",
  ] as const;

  /** Its body cut to that narrower ground where it stands behind another: laid out as wide as the card in front, its head's controls stood past its small form. */
  const sides = (depth: number) =>
    depth > 0 ? `inset(-100vh ${STEP * depth}px)` : "none";

  // Where it stands, on the pile's clock: placed once it is measured (in
  // the room the stack has read), from where it is drawn each time after;
  // leaving, down into the pill and off the page once there.
  $effect(() => {
    const now = at;
    // Standing where the page's HTML drew it, it is the flow's to place.
    if (pile.flows) {
      return;
    }
    const move = pile.move();
    untrack(() => {
      if (entry.height === null) {
        return;
      }
      if (!(entry.placed || entry.leaving)) {
        pile.arrive(entry);
      }
      const dip = pile.dips === entry.key;
      if (dip) {
        pile.dips = null;
      }
      entry.moveTo(now.top, move, now.form === "whole", dip);
      if (entry.leaving && now.top === 0) {
        const gone = entry;
        gone.landed().then(
          () => {
            if (gone.leaving && pile.cards.get(gone.key) === gone) {
              stack.leave(pile, gone);
            }
          },
          () => undefined
        );
      }
    });
  });
  $effect(() => () => entry.stop());

  /**
   * The focus is on its way to it: from the card before it (ComposerStack
   * `handBack`), or from what the person opened it with, gone with the press.
   * Once it stands whole and its controls take a press it takes it
   * (`StackEntry.enter`), unless the person has put it somewhere since.
   */
  $effect(() => {
    if (!(entry.takes && entry.shown && at.form === "whole" && entry.el)) {
      return;
    }
    entry.takes = false;
    // Once the update that lets its body be reached has.
    tick().then(() => {
      if (entry.el && focusIsLoose(document.activeElement, entry.el)) {
        entry.enter(pile.wentTo(entry));
      }
    });
  });
</script>

<!-- The ask taking the front's place stands by the layout, hung from the
     pill's top at its body's height, until it is measured and placed
     (StackPile `taking`); the one it covers is not drawn meanwhile, nor
     once covered, as it goes down into the pill. -->
<!-- biome-ignore lint/a11y/useSemanticElements: a fieldset carries the browser's own box and min-width, which the card's slot in the pile cannot -->
<div
  data-slot="stack-card"
  data-form={at.form}
  data-kind={entry.kind}
  data-key={entry.key}
  data-resting={resting || undefined}
  data-taking={entry === pile.taking || undefined}
  data-offscreen={resting || undefined}
  aria-hidden={cut || undefined}
  aria-label={entry.surface.says}
  role="group"
  tabindex="-1"
  class="group/stack-card pointer-events-auto outline-none relative z-(--stack-z) stack-slot data-resting:content-visibility-hidden data-taking:absolute data-taking:inset-x-0 data-taking:bottom-0 data-covered:opacity-0"
  style:--stack-z={at.z}
  style:--flow-slot={pile.flows || entry === pile.taking
    ? SLOTS[at.form]
    : undefined}
  data-covered={entry.covered ||
    (pile.taking && entry === pile.holding) ||
    undefined}
  style:--flow-slot-folds={pile.flows ? SLOTS[folds.form] : undefined}
  style:--flow-order={pile.flows ? flowOrder(at) : undefined}
  style:--flow-order-folds={pile.flows ? flowOrder(folds) : undefined}
  onpointerdowncapture={() => entry.press(false)}
  onclickcapture={(event) => {
    if (entry.done) {
      event.preventDefault();
      event.stopPropagation();
    }
  }}
  onpointerdown={() => pile.settle()}
  onkeydowncapture={(event) => {
    if (entry.stale(event)) {
      event.preventDefault();
      event.stopPropagation();
    }
  }}
  onfocusout={(event) => {
    const to = event.relatedTarget;
    if (to instanceof Node && !event.currentTarget.contains(to)) {
      entry.within = false;
      stack.left = true;
    }
  }}
  onfocusin={() => {
    if (!entry.within) {
      entry.came();
    }
    entry.within = true;
    if (cut) {
      stack.handBack(entry, backTo);
    } else {
      pile.settle();
    }
  }}
  {@attach holdSkipped(resting, { kept: true })}
  {@attach (node: HTMLElement) => {
    entry.el = node;
    return () => {
      if (entry.el === node) {
        entry.el = null;
      }
    };
  }}
>
  <!-- Its ground, from its top down past the pill's, where the window
       cuts it: as tall as the window (`100cqb`), whatever its slot, and by
       the room over the stack a hand may pull it up into past its most
       (`sections`, ComposerStack `drawer`). -->
  <div
    aria-hidden="true"
    class={[
      "absolute top-0 box-content h-stack-column origin-top pb-sections scale-x-(--stack-narrowed) motion-safe:transition-[scale] motion-safe:duration-(--duration-slow) motion-safe:ease-drawer data-still:transition-none",
      pile.flows ? [INSETS[at.depth], FOLDS_INSETS[folds.depth]] : "inset-x-0",
    ]}
    style:--stack-narrowed={narrowed}
    data-still={pile.still || !entry.placed || undefined}
    {@attach (node: HTMLElement) => {
      entry.ground = node;
      return () => {
        if (entry.ground === node) {
          entry.ground = null;
        }
      };
    }}
  >
    <!-- Its lift is a layer of its own, unseen while the card moves and
         faded in as it lands (the plan's 4.5); its ring stays on the
         ground, moving with it (theme.css `surface-flow-ring`). -->
    <div class="absolute inset-0 rounded-lg surface-flow-ring">
      <div
        aria-hidden="true"
        class="pointer-events-none absolute inset-0 -z-1 lift-layer opacity-100 data-moving:opacity-0 data-moving:transition-none motion-safe:transition-opacity motion-safe:duration-(--duration-fast) motion-safe:ease-out"
        data-moving={entry.moving || undefined}
      ></div>
    </div>
  </div>
  <!-- Its body, as tall as it lays out: the height the card stands, and
       its slot in the pile's flow while it stands whole there. It is what
       the drawer gesture holds, open while the card stands whole
       (`data-state`), its handle in it, so they go with the hand as one. Its
       own layers stay inside it (`isolate`), under the handle: the plan's
       header (`z-2`) runs to the card's top. -->
  <div
    data-state={gripped ? "open" : "closed"}
    class={stepVariants({
      step: "up",
      class: [
        // The card holding the focus itself wears its ring, on no control.
        "relative isolate rounded-t-lg stack-stood group-focus-visible/stack-card:outline-2 group-focus-visible/stack-card:-outline-offset-2 group-focus-visible/stack-card:outline-accent group-focus-visible/stack-card:outline-solid",
        at.depth + folds.depth > 0 &&
          "clip-path-(--sides) folds-arrival:clip-path-(--sides-folds)",
      ],
    })}
    style:--sides={sides(at.depth)}
    style:--sides-folds={sides(folds.depth)}
    style:--stack-room={roomLength}
    style:--stack-stood={widthLength}
    {@attach written("inert", () => unreached)}
    {@attach (node: HTMLElement) => {
      entry.body = node;
      return () => {
        if (entry.body === node) {
          entry.body = null;
        }
      };
    }}
    {@attach stack.laid &&
      frameSize(
        (node: HTMLElement) => ({
          height: heightOf(node),
          on: entry.readings,
        }),
        ({ height, on }) => {
          if (on === entry.readings) {
            entry.height = height;
          }
        }
      )}
    {@attach drawer}
  >
    {@render children(up, roomLength, columnLength)}
    <!-- None on the edge a third card shows, which is as deep as the handle. -->
    <div
      class="absolute inset-x-0 top-0 z-3 mx-auto w-fit"
      hidden={at.form === "edge"}
    >
      <CardHandle
        held={entry.sized}
        label={RESIZE[entry.kind]}
        max={most}
        min={entry.least}
        onreset={() => stack.size(entry, null)}
        onresize={(px) => stack.size(entry, px)}
        value={entry.height ?? 0}
      />
    </div>
  </div>
  <!-- What takes the pointer while it is out of reach that way (`cut`):
       one box over it and its small form, so nothing in it is
       pressed on its way into the pill or back up and nothing in it is
       styled again for it: from its top down past the pill's, as its
       ground. -->
  <div class="absolute inset-x-0 top-0 z-2 h-stack-column" hidden={!cut}></div>
  {#if at.form === "small" || folds.form === "small"}
    <!-- Its small form: as wide as the card it names, in by the step its
         depth takes, one kit row tall; while its pile flows, on the screen
         it is small on alone. It covers the head of the card it names, which
         stands whole under it, in the card's own ground (`ground-above`), and a head's controls that
         stand lower than its row: its ground runs on under that row, behind
         the card in front, seen only while the two move apart. -->
    <div
      class={stepVariants({
        step: "up",
        class: [
          "absolute top-0 rounded-t-lg ground-above pb-items",
          INSETS[at.depth],
          at.form !== "small" && "hidden",
          folds !== at && [
            FOLDS_INSETS[folds.depth],
            folds.form === "small"
              ? "folds-arrival:block"
              : "folds-arrival:hidden",
          ],
        ],
      })}
    >
      <button
        type="button"
        aria-label={entry.surface.label}
        class={[
          "press-tint focus-inset flex h-row w-full items-center gap-items rounded-t-lg border-none bg-transparent px-inset py-0 text-start type-label",
          entry.surface.waits ? "text-needs" : "text-tx-2",
        ]}
        onclick={() => pile.bring(entry.key)}
      >
        <span
          aria-hidden="true"
          class="inline-grid size-4 flex-none place-items-center"
          >{@render mark()}</span
        >
        <span class="min-w-0 flex-auto truncate">{entry.surface.says}</span>
        {#if more > 0 || moreFolds > 0}
          <span
            class={[
              "flex-none font-normal num",
              more === 0 && "hidden",
              moreFolds !== more && "folds-arrival:hidden",
            ]}>+{more}</span
          >
          {#if moreFolds !== more && moreFolds > 0}
            <span class="hidden flex-none font-normal num folds-arrival:inline"
              >+{moreFolds}</span
            >
          {/if}
        {/if}
        <IconChevronUp aria-hidden="true" class="size-icon-16 flex-none" />
      </button>
    </div>
  {/if}
</div>
