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
   * The card in front is sized by its top edge (its grip), on a phone as on
   * a desk: from the least it stands whole at to the room it has, the
   * height kept on this device for its kind (`stackSizes`), and handed to
   * what it draws (`holdStackCard`), which lays itself out in it.
   */
  import { askWords } from "@cawco/core/words/asks";
  import { awayNoteWords } from "@cawco/core/words/away-note";
  import { offerWords } from "@cawco/core/words/offers";
  import { planWords } from "@cawco/core/words/plan";
  import { waitingWords } from "@cawco/core/words/waiting";
  import { type Snippet, untrack } from "svelte";
  import { stepVariants } from "#lib/components/ui/elevated/index.js";
  import { Grip } from "#lib/components/ui/resizable/index.js";
  import { IconChevronUp } from "#lib/icons.js";
  import { frameSize } from "#lib/platform/frame-observer.js";
  import { holdSkipped } from "#lib/platform/motion/rest.js";
  import { written } from "#lib/platform/written.js";
  import {
    type ComposerStack,
    firstControl,
    holdStackCard,
    type StackEntry,
    type StackPile,
    type StackSizeKind,
    stackSizes,
  } from "./composer-stack.svelte";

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
    /** Its whole form's body, told whether its parts are up and the room and column it is laid out in. */
    children: Snippet<[shown: boolean, room: number, column: number]>;
  } = $props();

  const at = $derived(pile.placeOf(entry));
  /**
   * Its parts are up: from its rise's cue while it stands whole; and, built
   * with its pile, from its first frame where it will stand in front, so
   * nothing in it comes up as the page settles.
   */
  const up = $derived(
    entry.stood && !entry.placed
      ? pile.ahead === entry
      : entry.shown && at.form === "whole"
  );
  /**
   * The room and the column it is laid out in: the front's while it stands
   * whole over the pill, and the last of those while it folds, leaves, waits
   * folded or waits in the pill under what the person opened, so nothing
   * over the pill changing then (a minimized question's bar growing the
   * pill, find's line unfolding in it) lays a card out again that no one
   * sees. A question's columns are container queries over its whole card:
   * its column taken on every frame of find's line unfolding restyled all
   * 282 of its elements each frame, 80-120 ms at 4x (Chromium, 390).
   */
  let laidIn = { column: 0, room: 0 };
  const kept = $derived.by(() => {
    if (
      laidIn.room === 0 ||
      (at.form === "whole" && !entry.leaving && at.top > 0)
    ) {
      laidIn = { column, room };
    }
    return laidIn;
  });
  /** Those with no form of their own, counted on the small form. */
  const more = $derived(
    at.form === "small"
      ? Object.values(pile.places).filter((one) => one.form === "hidden").length
      : 0
  );
  /** What its grip is read out as, by its kind. */
  const RESIZE: Record<StackSizeKind, string> = {
    ask: askWords.resizeCard,
    note: awayNoteWords.resizeCard,
    offer: offerWords.resizeCard,
    plan: planWords.resizeCard,
    waiting: waitingWords.resizeCard,
  };

  // How the person sized each kind, kept on this device.
  $effect(() => {
    stackSizes.load();
  });
  /** The most it is sized to: the room it is laid out in, never under its least. */
  const most = $derived(Math.max(entry.floor, kept.room));
  /** The height the person gave its kind, within its least and its room; none for its own. */
  const held = $derived.by(() => {
    const px = stackSizes.heights[entry.kind];
    return px === undefined
      ? null
      : Math.max(entry.floor, Math.min(px, kept.room));
  });
  holdStackCard({
    get floor() {
      return entry.floor;
    },
    set floor(px: number) {
      entry.floor = px;
    },
    get height() {
      return held === null ? undefined : `${held}px`;
    },
    get reads() {
      return entry.reads;
    },
    set reads(reads: boolean) {
      entry.reads = reads;
    },
  });

  /** It stands whole and stays: its top edge sizes it. */
  const gripped = $derived(at.form === "whole" && !entry.leaving);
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
   * up, or under what the person opened at all, its grip and small form
   * with it (they stand beside the body). Its shield takes the pointer,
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
  $effect.pre(() => {
    const whole = gripped;
    untrack(() => {
      if (whole === wasWhole) {
        return;
      }
      wasWhole = whole;
      if (whole) {
        const now = document.activeElement;
        opener =
          now instanceof HTMLElement &&
          now !== document.body &&
          !entry.el?.contains(now)
            ? now
            : null;
        return;
      }
      backTo = opener;
      opener = null;
      stack.handBack(entry, backTo);
    });
  });

  /** A card behind stands a side step (`space-3`) in from the one in front, each side. */
  const STEP = 12;
  const narrowed = $derived(
    width > 0 ? (width - 2 * STEP * at.depth) / width : 1
  );
  const INSETS = ["inset-x-0", "inset-x-3", "inset-x-6"] as const;

  // Where it stands, on the pile's clock: placed once it is measured (in
  // the room the stack has read), from where it is drawn each time after;
  // leaving, down into the pill and off the page once there.
  $effect(() => {
    const now = at;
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
              stack.leave(pile, gone, pile.cards.get(pile.order[0]));
            }
          },
          () => undefined
        );
      }
    });
  });
  $effect(() => () => entry.stop());

  /**
   * Its small form was pressed from the keys: once it stands whole and its
   * parts are up, the keys go to its first control, where the press's
   * button, gone with the small form, left them on the page.
   */
  let keysIn = $state(false);
  $effect(() => {
    if (!(keysIn && entry.shown && at.form === "whole" && entry.body)) {
      return;
    }
    keysIn = false;
    firstControl(entry.body)?.focus();
  });
</script>

<div
  data-slot="stack-card"
  data-form={at.form}
  data-kind={entry.kind}
  data-resting={resting || undefined}
  data-offscreen={resting || undefined}
  aria-hidden={cut || undefined}
  class="pointer-events-auto absolute inset-x-0 top-full z-(--stack-z) h-full data-resting:content-visibility-hidden"
  style:--stack-z={at.z}
  onpointerdown={() => pile.settle()}
  onfocusin={() => {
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
  <div
    aria-hidden="true"
    class="absolute inset-0 origin-top scale-x-(--stack-narrowed) motion-safe:transition-[scale] motion-safe:duration-(--duration-slow) motion-safe:ease-drawer data-still:transition-none"
    style:--stack-narrowed={narrowed}
    data-still={pile.still || undefined}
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
        class="pointer-events-none absolute inset-0 lift-layer opacity-100 data-moving:opacity-0 data-moving:transition-none motion-safe:transition-opacity motion-safe:duration-(--duration-fast) motion-safe:ease-out"
        data-moving={entry.moving || undefined}
      ></div>
    </div>
  </div>
  <!-- Its body, as tall as it lays out: the height the card stands. Its
       own layers stay inside it (`isolate`), under the grip on its top
       edge: the plan's header (`z-2`) stood over the grip, and its top edge
       sized nothing. -->
  <div
    class={stepVariants({
      step: "up",
      class: "absolute inset-x-0 top-0 isolate",
    })}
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
        (node: HTMLElement) => node.offsetHeight,
        (value) => {
          entry.height = value;
        }
      )}
  >
    {@render children(up, kept.room, kept.column)}
  </div>
  <!-- What takes the pointer while it is out of reach that way (`cut`):
       one box over it, its grip and its small form, so nothing in it is
       pressed on its way into the pill or back up and nothing in it is
       styled again for it. -->
  <div class="absolute inset-0 z-2" hidden={!cut}></div>
  <!-- Its top edge, which sizes it: a finger or a pointer that lands on it
       holds the edge, never the card's swipe nor the transcript's scroll
       (`touch-none`, `data-own-drag`). Built with the card and kept for its
       life, put away (`away`: no press, no focus, nothing read out) while
       it is not whole: mounted at each open, every open added the grip's
       own listeners and every close took them away. -->
  <Grip
    axis="y"
    away={!(gripped && entry.height !== null)}
    class="absolute inset-x-0 top-0 z-1"
    data-own-drag
    grows="back"
    label={RESIZE[entry.kind]}
    look="edge"
    max={most}
    min={entry.floor}
    onreset={() => stack.size(entry, null)}
    onresize={(px, done) => stack.size(entry, px, done)}
    value={entry.height ?? 0}
  />
  {#if at.form === "small"}
    <!-- Its small form: as wide as the card it names, in by the step its
         depth takes, one kit row tall. -->
    <div
      class={stepVariants({
        step: "up",
        class: ["absolute top-0", INSETS[at.depth]],
      })}
    >
      <button
        type="button"
        aria-label={entry.surface.label}
        class={[
          "press-tint focus-inset flex h-row w-full items-center gap-items rounded-t-lg border-none bg-transparent px-inset py-0 text-start type-label",
          entry.surface.waits ? "text-needs" : "text-tx-2",
        ]}
        onclick={(event) => {
          // A press from the keys says no point: `detail` counts clicks.
          keysIn = event.detail === 0;
          pile.bring(entry.key);
        }}
      >
        <span
          aria-hidden="true"
          class="inline-grid size-4 flex-none place-items-center"
          >{@render mark()}</span
        >
        <span class="min-w-0 flex-auto truncate">{entry.surface.says}</span>
        {#if more > 0}
          <span class="flex-none font-normal num">+{more}</span>
        {/if}
        <IconChevronUp aria-hidden="true" class="size-icon-16 flex-none" />
      </button>
    </div>
  {/if}
</div>
