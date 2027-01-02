<script lang="ts">
  /**
   * One card of the composer's stack (composer-stack.svelte.ts): its whole
   * form and its small one, on one ground. It is a slot in its pile's
   * column (ComposerStack.svelte), laid out by the page: the front as tall
   * as its body, within the room the stack has (`--stack-room`, container
   * units of the stack's window); the one behind its small form's row over
   * it; one more an edge over that; the rest nothing, in the pill. Script
   * says only its place in the order (`StackPile.placeOf`). A card behind
   * draws its own ground, from its top down past the pill's, narrowed a
   * side step for each card in front of it; the front's ground is its
   * pile's outline (`stack-outline`), which its slot tells where it stands
   * (`StackPile.frontSize`). Every card is the same raised card
   * (the panel's look: a step up, its ring and its lift), level with the
   * composer it grows from. The card in front is a drawer, on a phone as on
   * a desk: by its handle or its title row a hand sizes it, from the least
   * it stands whole at to the room it has, and past its least puts it away
   * (ComposerStack `drawer`). Its height is held for a question alone, else
   * kept on this device for its kind (`stackSizes`), and handed to what it
   * draws (`holdStackCard`), which lays itself out in it.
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
  import { holdSkipped } from "#lib/platform/motion/rest.js";
  import { written } from "#lib/platform/written.js";
  import type { RowDrawn } from "../decisions/host/row-drawn";
  import {
    type ComposerStack,
    focusIsLoose,
    holdStackCard,
    type PutAway,
    rangeOf,
    type StackEntry,
    type StackPile,
    type StackSizeKind,
    stackSizes,
  } from "./composer-stack.svelte";
  import { askParksOf } from "./grown-ask.svelte";
  import type { StackPlace } from "./stack-geometry";

  let {
    entry,
    pile,
    stack,
    mark,
    children,
  }: {
    entry: StackEntry;
    pile: StackPile;
    stack: ComposerStack;
    mark: Snippet;
    /** Its whole form's body, told whether its controls are the person's and the room and column it is laid out in, each a length. */
    children: Snippet<[shown: boolean, room: string, column: string]>;
  } = $props();

  const at = $derived(pile.placeOf(entry));
  /** Where it stands on a phone's screen while a question that waited stands: without it, which a phone folds to its bar (StackPile `foldsPlaces`). */
  const folds = $derived(pile.arrives ? pile.foldsPlaceOf(entry) : at);
  /** It folds into the pill with its pile, as it stood, out of reach (StackPile `folding`). */
  const sinking = $derived(pile.folding === entry);
  /** It stands whole in front and stays. */
  const gripped = $derived(at.form === "whole" && !entry.leaving && !sinking);
  /**
   * Its controls are the person's: it stands whole in front from the frame
   * it is drawn there, nothing the person opened over the pill in front of
   * it. A press on it counts only once the finger went down after that
   * frame (stray-tap.ts).
   */
  const up = $derived(gripped && !stack.ducked);

  /** How tall its slot in the pile's column is in `form`: its body's height whole, the small form's row, the edge, or none. */
  const SLOTS: Record<StackPlace["form"], string> = {
    whole: "auto",
    small: "var(--spacing-row)",
    edge: "calc(var(--spacing) * 2)",
    hidden: "0px",
  };
  /** Its place in the pile's column, front last: one waiting in the pill stands at the pile's foot, under the front. */
  const flowOrder = (place: StackPlace) =>
    place.form === "hidden" ? 999 : place.z;
  /** The room it is laid out in, as a length: the front's (`StackPile.roomLength`), on a phone's screen by its own while a question that waited stands. */
  const roomLength = "var(--pile-room)";
  /** Those with no form of their own in `places`, counted on the small form. */
  const hiddenIn = (places: Record<string, StackPlace>) =>
    Object.values(places).filter((one) => one.form === "hidden").length;
  const more = $derived(at.form === "small" ? hiddenIn(pile.places) : 0);
  /** Those counted on its small form on a phone's screen while a question that waited stands. */
  const moreFolds = $derived(
    pile.arrives && folds.form === "small" ? hiddenIn(pile.foldsPlaces) : more
  );
  /** What its handle is read out as, by its kind. */
  const RESIZE: Record<StackSizeKind, string> = {
    ask: askWords.resizeCard,
    note: awayNoteWords.resizeCard,
    offer: offerWords.resizeCard,
    plan: planWords.resizeCard,
    waiting: waitingWords.resizeCard,
  };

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
      pile,
      putAway: close,
    })
  );

  /**
   * What its handle tells a reader and the keys step from: its height, its
   * least and its most, px, read as the handle takes the focus and after
   * each step the keys make, never before.
   */
  let sizes = $state({ max: 0, min: 0, value: 0 });
  const readSizes = (): void => {
    const { body } = entry;
    if (body) {
      const [min, max] = rangeOf(body);
      sizes = { max, min, value: body.offsetHeight };
    }
  };

  /**
   * It went down into the pill under what the person opened (`ducked`: a
   * `/` or `@` menu, find's places) while it stood whole and reachable,
   * and has not stood with its parts up since: its `inert` holds as it was,
   * so a menu opened and closed over the pill restyles none of it (a
   * changed `inert` restyles the body's whole subtree: 183 elements of a
   * question with context and four answers, 14-30 ms at 4x in Chromium, at
   * the landing and again as its parts came back up). It is out of reach
   * by its shield and `aria-hidden` while the pile is down (`cut`), and
   * skipped while it rests in the pill (`resting`).
   */
  let ducking = $state(false);
  $effect.pre(() => {
    const { ducked } = stack;
    const whole = gripped;
    untrack(() => {
      if (!whole) {
        ducking = false;
      } else if (ducked && !ducking && entry.body?.inert === false) {
        ducking = true;
      } else if (!ducked) {
        ducking = false;
      }
    });
  });
  /**
   * Out of reach, its body `inert`: not whole in front, nor ducked from
   * there. One leaving or folding with its pile keeps its body as it was: it
   * is out of reach by its shield and `aria-hidden`, which style nothing,
   * and is taken off the page, or made inert, once it is down. Its body's `inert` is written only when
   * this changes: as an attribute of the template it was written again with
   * every new place, and each write restyled the card's whole subtree, 282
   * elements of a question, 80-120 ms a frame at 4x (Chromium, 390);
   * written at the press, a closing card's whole subtree was styled again
   * in the press's frame.
   */
  const unreached = $derived(!(gripped || ducking || entry.leaving || sinking));
  /**
   * Out of reach with nothing restyled, on the card: leaving, folding into
   * the pill with its pile, or under what the person opened, its small form with it (it stands beside the
   * body). Its shield takes the pointer, `aria-hidden` takes it from what is
   * read out, and a focus coming in is handed back (ComposerStack
   * `handBack`).
   */
  const cut = $derived(entry.leaving || sinking || stack.ducked);
  /**
   * Down in the pill under what the person opened, its pile's fold landed:
   * skipped (motion/rest `holdSkipped`), which no focus, find or reader
   * reaches, until the pile rises again.
   */
  const resting = $derived(stack.ducked && !pile.up);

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

  const INSETS = ["inset-x-0", "inset-x-3", "inset-x-6"] as const;
  /** The same, on a phone's screen while a question that waited stands. */
  const FOLDS_INSETS = [
    "folds-arrival:inset-x-0",
    "folds-arrival:inset-x-3",
    "folds-arrival:inset-x-6",
  ] as const;
  /** A card behind stands a side step (`space-3`) in from the one in front, each side. */
  const STEP = 12;
  /** Its body cut to that narrower ground where it stands behind another: laid out as wide as the card in front, its head's controls stood past its small form. */
  const sides = (depth: number) =>
    depth > 0 ? `inset(-100vh ${STEP * depth}px)` : "none";

  /**
   * The focus is on its way to it: from the card before it (ComposerStack
   * `handBack`), or from what the person opened it with, gone with the press.
   * Once it stands whole in front it takes it (`StackEntry.enter`), unless
   * the person has put it somewhere since.
   */
  $effect(() => {
    if (!(entry.takes && up && entry.el)) {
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

<!-- biome-ignore lint/a11y/useSemanticElements: a fieldset carries the browser's own box and min-width, which the card's slot in the pile cannot -->
<div
  data-slot="stack-card"
  data-form={at.form}
  data-kind={entry.kind}
  data-key={entry.key}
  data-resting={resting || undefined}
  data-offscreen={resting || undefined}
  aria-hidden={cut || undefined}
  aria-label={entry.surface.says}
  role="group"
  tabindex="-1"
  class="group/stack-card pointer-events-auto outline-none relative z-(--stack-z) stack-slot data-resting:content-visibility-hidden"
  style:--stack-z={at.z * 2}
  style:--flow-slot={SLOTS[at.form]}
  style:--flow-slot-folds={pile.arrives ? SLOTS[folds.form] : undefined}
  style:--flow-order={flowOrder(at)}
  style:--flow-order-folds={pile.arrives ? flowOrder(folds) : undefined}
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
  {@attach at.form === "whole" ? pile.frontSize(false) : undefined}
  {@attach pile.arrives && folds.form === "whole"
    ? pile.frontSize(true)
    : undefined}
  {@attach (node: HTMLElement) => {
    entry.el = node;
    return () => {
      if (entry.el === node) {
        entry.el = null;
      }
    };
  }}
>
  <!-- Its ground while it stands behind another, from its top down past
       the pill's, where the window cuts it: as tall as the window
       (`100cqb`), whatever its slot. In front, its pile's outline is its
       ground once its slot has told it where it stands (ComposerStack.svelte);
       until then, as the server draws it, its own. -->
  <div
    aria-hidden="true"
    data-front={at.form === "whole" || undefined}
    data-front-folds={folds.form === "whole" || undefined}
    class={[
      "absolute top-0 box-content h-stack-column pb-sections stack-ground motion-safe:transition-[inset] motion-safe:duration-(--duration-slow) motion-safe:ease-drawer",
      INSETS[at.depth],
      FOLDS_INSETS[folds.depth],
    ]}
  >
    <div class="absolute inset-0 rounded-lg surface-flow-ring">
      <div
        aria-hidden="true"
        class="pointer-events-none absolute inset-0 -z-1 lift-layer"
      ></div>
    </div>
  </div>
  <!-- Its body, as tall as it lays out: the height the card stands, and
       its slot in the pile's column while it stands whole there. It is what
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
        "relative isolate rounded-t-lg group-focus-visible/stack-card:outline-2 group-focus-visible/stack-card:-outline-offset-2 group-focus-visible/stack-card:outline-accent group-focus-visible/stack-card:outline-solid",
        at.depth + folds.depth > 0 &&
          "clip-path-(--sides) folds-arrival:clip-path-(--sides-folds)",
      ],
    })}
    style:--sides={sides(at.depth)}
    style:--sides-folds={sides(folds.depth)}
    style:--stack-room={roomLength}
    style:--stack-most={roomLength}
    {@attach written("inert", () => unreached)}
    {@attach (node: HTMLElement) => {
      entry.body = node;
      return () => {
        if (entry.body === node) {
          entry.body = null;
        }
      };
    }}
    {@attach drawer}
  >
    {@render children(up, roomLength, "100cqb")}
    <!-- None on the edge a third card shows, which is as deep as the handle. -->
    <div
      class="absolute inset-x-0 top-0 z-3 mx-auto w-fit"
      hidden={at.form === "edge"}
      onfocusin={readSizes}
    >
      <CardHandle
        held={entry.sized}
        label={RESIZE[entry.kind]}
        max={sizes.max}
        min={sizes.min}
        onreset={() => {
          stack.size(entry, null);
          tick().then(readSizes);
        }}
        onresize={(px) => {
          stack.size(entry, px);
          tick().then(readSizes);
        }}
        value={sizes.value}
      />
    </div>
  </div>
  <!-- What takes the pointer while it is out of reach that way (`cut`):
       one box over it and its small form, so nothing in it is pressed on
       its way out and nothing in it is styled again for it: from its top
       down past the pill's, as its ground. -->
  <div class="absolute inset-x-0 top-0 z-2 h-stack-column" hidden={!cut}></div>
  {#if at.form === "small" || folds.form === "small"}
    <!-- Its small form: as wide as the card it names, in by the step its
         depth takes, one kit row tall; while a question that waited stands,
         on the screen it is small on alone. It covers the head of the card
         it names, which stands whole under it, in the card's own ground
         (`ground-above`), and a head's controls that stand lower than its
         row: its ground runs on under that row, behind the card in front. -->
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
