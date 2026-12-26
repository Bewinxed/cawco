<script lang="ts">
  /**
   * The one way the product swaps words in place: torph's TextMorph, as its
   * maintainers publish it but for its stylesheet, which stays in the page
   * from torph's load (patches/torph@0.2.0.patch, lochie/torph#77: WebKit
   * restyled the whole page as it came and went with the first and last
   * morph on screen), the old words morphing into the new ones when
   * `text` changes. It runs on the house's clock, --duration-base on
   * --ease-out unless `clock` names another, and with less motion it lands
   * without a morph (torph's own `respectReducedMotion`). The first draw
   * never morphs: the text is just the text. torph eases its own box from
   * the old words' size to the new ones', so what stands beside it in a
   * line moves with it on the same clock, unless it is `steady`. At rest
   * torph holds the words as plain text, one text node, and splits them
   * into boxes only while a morph runs.
   * Its box stands on its line's baseline, where the words it replaces
   * would: torph aligns it to the line's top (`vertical-align: top` in a
   * stylesheet of its own, outside every layer, so `!`), and WebKit takes a
   * trimmed line's top at its trim (`lead-words`), which hung a dialog's
   * title 5px under its line.
   *
   * Where its room is narrower than its words, they end in "…", once they
   * rest: the box is an inline-block, which the line it stands in cuts mid
   * letter, as an ellipsis there is only ever the line's own text's. While
   * a morph runs the letters stand in boxes of their own, some past the
   * box's edge, and nothing is cut but by what holds it.
   *
   * `steady`: a figure beside other words (a count, a reading) that never
   * moves them. torph publishes no option to hold its box, so the
   * box is held from outside it: the old words and the new stand unseen in
   * one grid cell (as the kit Button's wordings do), holding it as wide as
   * the wider of them while the morph runs, and torph draws over them in a
   * row that takes no width of its own (`contain`), so its easing box never
   * reaches the cell's edge. As the morph's clock ends the old words go and
   * the cell settles at the new width at once. What stands beside it moves
   * at most once, in that one frame, and never slides.
   *
   * `wrap`: the text is a paragraph that wraps, a block of its own. torph
   * sets a morph's words in one line that never breaks (its root is
   * `white-space: nowrap`, a line ending only where the text holds a line
   * break), so a paragraph lands without a morph and wraps as plain text.
   * One that stood as a line before keeps torph's root, whose stylesheet
   * stands outside every layer, so what makes it a paragraph is `!`.
   *
   * `still`: this change lands without a morph (a figure that changed because
   * the clock moved, not because something happened). So does a change in
   * a list nobody sees (motion/rows `skippedAt`: a closed sheet's rail, the
   * home board put away), and one that lands as such a list is shown: the
   * phone's rail holds its figures while its sheet is closed and takes them
   * in the tap that opens it (rail-build `railHeld`), where each count it
   * caught up on morphed as the sheet came in.
   */
  import { untrack } from "svelte";
  import type { Attachment } from "svelte/attachments";
  import { TextMorph } from "torph/svelte";
  import {
    CURVE,
    dur,
    ease,
    motionOk,
  } from "#lib/platform/motion/curves.svelte.js";
  import { skippedAt } from "#lib/platform/motion/rows.svelte.js";
  import { track } from "#lib/platform/track.js";
  import type { DurationToken, EaseToken } from "#lib/tokens/token-names.js";
  import { browser } from "$app/env";

  let {
    text,
    wrap = false,
    still = false,
    clock,
    steady = false,
  }: {
    text: string;
    wrap?: boolean;
    still?: boolean;
    /**
     * The clock the morph runs on, when what moves beside it runs on
     * another (a button's slot): its duration and easing tokens. Unset:
     * --duration-base on --ease-out.
     */
    clock?: {
      duration: DurationToken;
      ease: EaseToken;
    };
    /** Holds its width through a morph, so its neighbours never slide. */
    steady?: boolean;
  } = $props();

  /** The box no wider than its room, its words at rest (torph's `torph-item` boxes are a running morph's) ending in "…" where they are. */
  const CUT =
    "max-w-full not-has-[[torph-item]]:overflow-x-clip not-has-[[torph-item]]:text-ellipsis";

  /**
   * The text's element, where it is mounted, named as the kit's part: torph
   * types its element's attributes as its own options alone.
   */
  let host: Element | null = null;
  const hold: Attachment = (node) => {
    host = node;
    node.setAttribute("data-slot", "morph-text");
    return () => {
      host = null;
    };
  };
  /**
   * Whether the change landing now goes without a morph, asked again only
   * as the text changes: torph takes a changed option into its next morph
   * (its `MorphController.configure`), and `still` or `wrap` turning while
   * the words stand changes nothing anyone sees, so it waits for the next
   * change of the words.
   */
  const disabled = $derived.by(() => {
    track(text);
    return untrack(() => still || wrap || (host !== null && skippedAt(host)));
  });

  /**
   * The words a steady figure held before, each kept unseen in its cell
   * until the morph that replaced it has run its clock. Set before the DOM
   * takes the new text (`$effect.pre`), so the cell is never narrower than
   * the old words for a frame.
   */
  let held = $state<{ words: string; at: number }[]>([]);
  let shown = text;
  let holds = 0;
  const clears = new Set<ReturnType<typeof setTimeout>>();
  $effect.pre(() => {
    const now = text;
    untrack(() => {
      const was = shown;
      shown = now;
      if (!steady || was === now || disabled || !motionOk.current) {
        return;
      }
      holds += 1;
      const at = holds;
      held = [...held, { words: was, at }];
      const clear = setTimeout(() => {
        clears.delete(clear);
        held = held.filter((one) => one.at > at);
      }, morphMs);
      clears.add(clear);
    });
  });
  $effect(() => () => {
    for (const clear of clears) {
      clearTimeout(clear);
    }
  });

  /**
   * The morph's clock, read off the root from the first render, so torph
   * builds its morph once as it mounts (a server render draws no morph).
   */
  const morphMs = $derived(
    browser ? dur(clock?.duration ?? "--duration-base") : 0
  );
  const morphEase = $derived(
    browser ? ease(clock?.ease ?? "--ease-out") : CURVE.out
  );
</script>

{#snippet morph()}
  {#if browser}
    <TextMorph
      class={wrap
        ? "block! whitespace-normal!"
        : ["align-baseline!", !steady && CUT].filter(Boolean).join(" ")}
      {disabled}
      duration={morphMs}
      ease={morphEase}
      {text}
      {@attach hold}
    />
  {:else}
    <!-- The server's draw: the words as torph holds them at rest, one text
         node in its root's box (its stylesheet: an inline-block, unbroken),
         for torph's root draws them only once it mounts.
         Drawn empty, every button's and every name's words stood at no
         width in the first paint and pushed what stood beside them along
         as the page hydrated. The page's first render puts torph in its
         place, holding the same words. -->
    <span
      class={wrap
        ? "block"
        : ["relative inline-block whitespace-nowrap", !steady && CUT]}
      >{text}</span
    >
  {/if}
{/snippet}

{#if steady && !wrap}
  <!-- The run the mark line trims is the outer span; the cell inside it
       (as the kit Button's words stand in theirs). -->
  <span
    ><span class="inline-grid" data-steady
      >{#each held as one (one.at)}<span
          aria-hidden="true"
          class="invisible col-start-1 row-start-1 whitespace-nowrap"
          >{one.words}</span
        >{/each}<span
        aria-hidden="true"
        class="invisible col-start-1 row-start-1 whitespace-nowrap">{text}</span
      ><span
        class="col-start-1 row-start-1 contain-inline-size whitespace-nowrap"
        >{@render morph()}</span
      ></span
    ></span
  >
{:else}
  {@render morph()}
{/if}
