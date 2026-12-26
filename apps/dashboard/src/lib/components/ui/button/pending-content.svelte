<script lang="ts" module>
  /**
   * While its work runs a pending button keeps its focus, so it is never
   * disabled: its press handler swallows the press instead, including a
   * form's implicit submit (the synthetic click is cancelled).
   */
  export function whileIdle<E extends Event>(
    pending: () => boolean,
    run: ((event: E) => void) | null | undefined
  ): (event: E) => void {
    return (event) => {
      if (pending()) {
        event.preventDefault();
        return;
      }
      run?.(event);
    };
  }
</script>

<script lang="ts">
  import type { Component, Snippet } from "svelte";
  import type { SVGAttributes } from "svelte/elements";
  import { tickVariants } from "#lib/components/ui/checkbox/checkbox.svelte";
  import {
    type GlyphSide,
    GlyphSwap,
  } from "#lib/components/ui/glyph-swap/index.js";
  import MorphText from "#lib/components/ui/morph-text/morph-text.svelte";
  import { Spinner } from "#lib/components/ui/spinner/index.js";
  import { IconClose, IconTick } from "#lib/icons.js";
  /**
   * What a button that runs something draws inside itself: the icon slot (its
   * icon at rest, the spinner while the work runs, a drawn check when it
   * ends well, on the house's glyph swap in one cell, GlyphSwap) and the
   * label, which beside a rest icon morphs to `pendingLabel` and back. Every
   * wording the label can say stands unseen in one cell, holding it as wide
   * as the widest with the slot's room beside it, so the button keeps its
   * width in every state; the slot and the words drawn stand in that cell as
   * one row, centred by the row's own layout, so they stay centred together
   * as the words change. A button with no rest icon keeps no slot: what the
   * slot shows stands over its label's start while the words fade out, and
   * its pending wording is its name alone, never drawn, so its label's cell
   * is the label's own and stands at the button's centre. The kit Button
   * draws it; a button in another skin (the new-session dialog) draws it in
   * its own element, sets --btn-gap and --btn-icon to its gap and icon
   * size, and takes presses through `whileIdle`. An icon-only button passes
   * no `label`: only its icon slot changes, and its name stays its
   * aria-label.
   *
   * Work that counts (`progress`, the share done): once any of it is done the
   * spinner gives way to a ring, the spinner's own track with its arc filled
   * from the top to the share and easing to each new one over
   * --duration-slow (DESIGN.md, the TaskRing recipe), the two cross-fading
   * where they stand. Whole, it gives way to the check when the work ends
   * well; ended failed, it holds where it got to. `arrivals` is drawn in the
   * slot over the ring: what lands in it (a forget's session tiles, each
   * flying in from its row).
   */
  import { Unfold } from "../collapsible/index.js";
  import { holdMs } from "./timing.js";

  let {
    label,
    labelStill = false,
    icon: Icon,
    pending = false,
    pendingLabel,
    pendingGlyph = "loading",
    failed: failedFlag = false,
    reason = null,
    progress,
    arrivals,
    confirm,
    armed = false,
    holdsIcon = false,
    iconFrom = "start",
    doneLabel,
    failedLabel,
    words = [],
    align = "center",
  }: {
    label?: string;
    /** This change of `label` lands without a morph (Button `labelStill`). */
    labelStill?: boolean;
    /** The icon in the slot at rest. */
    icon?: Component<SVGAttributes<SVGSVGElement>>;
    pending?: boolean;
    /** What the label says while pending ("Saving…"); unchanged if unset. */
    pendingLabel?: string;
    /** The glyph its slot plays while pending: the spinner's comet, or a send's arrow flying out. */
    pendingGlyph?: "loading" | "sending";
    /** The work that just ended failed: no check. */
    failed?: boolean;
    /**
     * Why the work just ended failed, said under the label (a menu item that
     * runs something: PendingSelect's `reason`). Implies `failed`.
     */
    reason?: string | null;
    /** The share of the work done (0 to 1): above 0, the ring in the spinner's place. */
    progress?: number;
    /** Drawn in the slot over its icon: what lands there. */
    arrivals?: Snippet;
    /** What the label says while armed ("Press again to delete"). */
    confirm?: string;
    /** A first press armed it: the label says `confirm`. */
    armed?: boolean;
    /**
     * Its icon comes and goes: the slot keeps its room while the icon is
     * away, so the button's width never changes and nothing beside it moves
     * (owner's pick, 2026-11-24: "Hold the width, slide inside").
     */
    holdsIcon?: boolean;
    /**
     * The side its rest icon slides in from when it comes into an empty
     * slot, and leaves to: the start (default) or the end (a pin; owner,
     * 2026-11-24). Every icon moves on the same clock (design.css
     * `icon-swap`).
     */
    iconFrom?: GlyphSide;
    /** What the label says while the work's good end is shown ("Sent"). */
    doneLabel?: string;
    /** What the label says while the work's failure is shown ("Not sent"). */
    failedLabel?: string;
    /**
     * Every wording the label takes in the run (Button `words`): each
     * stands unseen in the label's cell, so the cell is as wide as the
     * widest of them and the button never changes width as its words do.
     */
    words?: readonly string[];
    /**
     * Where the slot and the words drawn stand in the label's cell, which
     * is as wide as its widest wording: centred in it (a button, whose
     * content is centred), or at its start (a menu item, whose mark and
     * words stand on the same lines as its siblings', every wording
     * starting where the drawn one does, and an empty slot keeping its
     * room as an unmarked row's inset does).
     */
    align?: "center" | "start";
  } = $props();

  const failed = $derived(failedFlag || Boolean(reason));

  /**
   * How the work that just ended went, held for two loops (holdMs): a drawn
   * check when it went well, a cross when it failed (unless the ring holds
   * where it got to), then the slot's icon again.
   */
  /**
   * Derived as the work ends, in the same pass that sees `pending` turn
   * false: set from an effect instead, the slot drew its rest icon for one
   * pass in between and swapped a glyph in and straight out again. What an
   * effect says is that work was drawn running (`ran`), until its end has
   * been held.
   */
  let ran = $state(false);
  const ended = $derived.by<"done" | "failed" | null>(() => {
    if (pending || !ran) {
      return null;
    }
    return failed ? "failed" : "done";
  });
  $effect(() => {
    if (pending) {
      ran = true;
      return;
    }
    if (!ran) {
      return;
    }
    const held = setTimeout(() => {
      ran = false;
    }, holdMs());
    return () => clearTimeout(held);
  });

  const phase = $derived.by(() => {
    if (pending) {
      return "pending";
    }
    return ended ?? "idle";
  });
  /**
   * The label has a pending wording of its own. Beside a rest icon both
   * stand in one cell, so the button is as wide as the wider of them from
   * the start and never changes width as the work starts or ends, and they
   * morph on one transition. With no rest icon the pending wording is
   * never drawn (DESIGN.md, Pending), so only a reader is given it: the
   * label's cell is the label's own.
   */
  const swapsLabel = $derived(
    pendingLabel !== undefined && pendingLabel !== label
  );
  /**
   * The slot keeps its room while it is empty: its icon comes and goes
   * (`holdsIcon`), or a button with no icon says its work in words of its
   * own, so the spinner and the end's glyph have room beside the words.
   */
  const roomy = $derived(
    holdsIcon ||
      (Icon === undefined &&
        (pendingLabel !== undefined ||
          doneLabel !== undefined ||
          failedLabel !== undefined))
  );
  /** A slot beside the words: an icon in it, or room kept for one. */
  const beside = $derived(Icon !== undefined || roomy);
  /** It asks before it acts, in words of its own while armed. */
  const asks = $derived(confirm !== undefined && confirm !== label);
  /**
   * The wordings that share the label's cell, each unseen in it and the
   * cell as wide as the widest, so the button never changes width as one
   * gives way to another: its own, its pending one beside a rest icon (with
   * none, the spinner stands over its words instead), its armed one, and
   * every wording its caller says the run takes (`words`).
   */
  const wordings = $derived([
    { key: "rest", text: label ?? "" },
    ...(swapsLabel && beside
      ? [{ key: "pending", text: pendingLabel ?? "" }]
      : []),
    ...(asks ? [{ key: "armed", text: confirm ?? "" }] : []),
    ...(doneLabel ? [{ key: "done", text: doneLabel }] : []),
    ...(failedLabel ? [{ key: "failed", text: failedLabel }] : []),
    ...[...new Set(words)].map((text) => ({ key: `run:${text}`, text })),
  ]);
  const drawnText = $derived(
    wordings.find((one) => one.key === drawn)?.text ?? label ?? ""
  );
  /**
   * The clock the words morph on, the slot's arrival's own
   * (--duration-slow), so the row they stand in with the slot re-centres
   * as one with them.
   */
  const clock = {
    duration: "--duration-slow",
    ease: "--ease-spring",
  } as const;
  const drawn = $derived.by(() => {
    if (pending && swapsLabel && beside) {
      return "pending";
    }
    if (ended === "done" && doneLabel) {
      return "done";
    }
    if (ended === "failed" && failedLabel) {
      return "failed";
    }
    return armed && asks && !pending ? "armed" : "rest";
  });

  /**
   * The ring stands in the slot: some of the work is done and it is still
   * running, or it ended failed and holds where it got to.
   */
  const ringShown = $derived(
    (progress ?? 0) > 0 && (phase === "pending" || (phase !== "done" && failed))
  );
  const share = $derived(Math.min(1, Math.max(0, progress ?? 0)));
  /**
   * A button with no rest icon has no slot of its own: the spinner, ring or
   * check stands over its label's start while the words fade, so the button
   * never changes width.
   */
  const covered = $derived(!beside && (phase !== "idle" || ringShown));
  /**
   * A glyph the slot shows: its rest icon, by the icon itself, so a caller
   * that gives the button another icon swaps one for the other on the
   * glyph swap as a phase's glyph does; or a phase's own.
   */
  type Glyph =
    | Component<SVGAttributes<SVGSVGElement>>
    | "spinner"
    | "ring"
    | "done"
    | "failed";
  /** What the slot shows: one glyph at a time, or none. */
  const shows = $derived.by<Glyph | null>(() => {
    if (ringShown) {
      return "ring";
    }
    if (phase !== "idle") {
      return phase === "pending" ? "spinner" : phase;
    }
    return Icon ?? null;
  });
  const sideOf = (glyph: Glyph): GlyphSide =>
    typeof glyph === "string" ? "start" : iconFrom;
  /** The spinner stopping to fill as a ring is one glyph changing, in place. */
  const inPlace = (from: Glyph | null, to: Glyph | null) =>
    from === "spinner" && to === "ring";
</script>

<!-- The icon slot: its icon at rest, the spinner while its work runs, the
     ring for work that counts, the check or the cross when it ends. Beside
     the words it keeps its room, and while it stands empty (an icon that
     comes and goes, or a button that says its work in words of its own)
     the row it leads stands back by half that room (`data-slot-empty`), so
     the words stand centred alone; as a glyph comes the row slides on the
     morph's clock to centre the two, its `translate` the compositor's, and
     nothing is laid out again. The button's width is the cell's and never
     changes. With no icon at rest and no room kept it
     stays out of the row for good and draws what it shows over the button
     while the label fades. -->
{#snippet slot(inRow: boolean)}
  <GlyphSwap
    class={[
      "w-btn-icon flex-none",
      inRow &&
        (align === "start"
          ? "mark-room text-tx-2 group-data-[variant=destructive]/context-menu-item:text-inherit"
          : "ms-slot-trim me-slot-trim-end"),
      !inRow && "data-over:absolute data-over:inset-0 data-over:w-auto",
    ]}
    data-over={!beside || undefined}
    data-slot="btn-slot"
    {inPlace}
    {shows}
    side={sideOf}
  >
    {#snippet glyph(key)}
      {#if typeof key !== "string"}
        <!-- A rest icon, the slot's key: one that leaves stays drawn in
             its cell while it goes (GlyphSwap keeps each glyph it showed). -->
        {const Rest = $derived(key)}
        <Rest class="size-btn-icon" />
      {:else if key === "spinner"}
        <Spinner
          aria-hidden="true"
          class="size-btn-icon"
          role="presentation"
          status={pendingGlyph}
        />
      {:else if key === "ring"}
        <svg
          aria-hidden="true"
          class="size-btn-icon"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <circle cx="12" cy="12" opacity="0.25" r="9" stroke-width="2.5" />
          <circle
            class="origin-center -rotate-90 transition-[stroke-dasharray] duration-(--duration-slow) ease-out transform-view motion-reduce:transition-off"
            data-slot="ring-arc"
            cx="12"
            cy="12"
            pathLength="100"
            r="9"
            stroke-dasharray="{share * 100} 100"
            stroke-linecap="round"
            stroke-width="2.5"
          />
        </svg>
      {:else if key === "done"}
        <!-- Drawn while shown: mounted shown, @starting-style starts its
             stroke undrawn, so it draws in either way. -->
        <IconTick
          data-slot="tick"
          class={[
            tickVariants({ clock: "morph" }),
            "size-btn-icon motion-safe:starting:[&_path]:[stroke-dashoffset:1.1]",
          ]}
          data-on={shows === "done"}
        />
      {:else}
        <IconClose class="size-btn-icon text-danger" data-slot="cross" />
      {/if}
    {/snippet}
    {#if arrivals}
      <span aria-hidden="true" class="pointer-events-none relative size-full"
        >{@render arrivals()}</span
      >
    {/if}
  </GlyphSwap>
{/snippet}

{#if label === undefined}
  <!-- Icon only: nothing to morph. -->
  {@render slot(false)}
{:else}
  {#if !beside}
    {@render slot(false)}
  {/if}
  <!-- The words: a block, the reason a block under the label. Beside a
       rest icon the slot stands in the words' row, its footprint the cap
       height's width (`--slot-trim` each side, as the mark box takes a
       mark), `--btn-gap` from the words; in a menu it stands as a row's
       mark does (`mark-inside`), its line's room and `inside` from them,
       whatever the row's height, in a lead glyph's muted ink. Where the words meet a round end
       (always at the end; at the start with no slot beside them) they take
       the corner the curve takes from them (design.css `--mark-optical`). -->
  <span class={["pe-mark-optical", !beside && "ps-mark-optical"]}
    ><span
      data-slot="label-text"
      class="transition-[opacity] duration-(--duration-base) ease-out covered-true:opacity-0"
      data-covered={covered}
      >{#if wordings.length > 1 || roomy}
        <!-- Every wording stands unseen in one grid cell with the slot's
             room beside it (kept for a slot that stands empty at times),
             holding the cell as wide as the widest
             (DESIGN.md, Buttons: Pending). The slot and the wording drawn
             stand over them as one row, centred in the cell by the row's
             own layout (at its start in a menu, `align`), the words
             morphing into the next (MorphText, torph: shared letters stay
             and slide, the rest leave and arrive). The row takes no width of its own (`contain`), so a
             morph's box never widens the cell; the row's items share the
             unseen wordings' baseline. -->
        <span class="inline-grid items-baseline" data-slot="words"
          >{#each wordings as one (one.key)}<span
              aria-hidden="true"
              class={[
                "invisible col-start-1 row-start-1",
                beside &&
                  (align === "start" ? "ps-slot-row-room" : "ps-slot-room"),
              ]}>{one.text}</span
            >{/each}<span
            class={[
              "col-start-1 row-start-1 flex items-baseline contain-inline-size",
              align === "start"
                ? "justify-start gap-inside"
                : "justify-center transition-[translate] duration-(--duration-slow) ease-spring motion-reduce:transition-off data-slot-empty:-translate-x-slot-room-half rtl:data-slot-empty:translate-x-slot-room-half",
            ]}
            data-slot-empty={(beside && shows === null) || undefined}
            >{#if beside}{@render slot(true)}{/if}<span
              ><MorphText {clock} still={labelStill} text={drawnText} /></span
            ></span
          ></span
        >
      {:else}
        <span class="inline-flex items-baseline"
          >{#if beside}{@render slot(true)}{/if}<span
            ><MorphText still={labelStill} text={label} /></span
          ></span
        >
      {/if}{#if swapsLabel && !beside}
        <!-- No rest icon: its pending wording is never drawn (the spinner
             stands over the label's start instead), so it never stands in
             the label's cell to widen it; a reader is still told it. -->
        <span class="sr-only" aria-hidden={!pending || undefined}
          >{pendingLabel}</span
        >
      {/if}</span
    >
    {#if reason}
      <Unfold as="span"
        ><span
          class="block max-w-ch-32 wrap-anywhere whitespace-normal text-danger type-meta"
          data-reason
          role="alert">{reason}</span
        ></Unfold
      >
    {/if}</span
  >
{/if}
