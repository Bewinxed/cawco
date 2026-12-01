<script lang="ts" module>
  import type { SuggestCandidate } from "../suggest.svelte";

  /** A suggestion as its chip shows it: what it names, and how likely it is needed. */
  export interface SuggestionChip {
    candidate: SuggestCandidate;
    noul: number;
  }
</script>

<script lang="ts">
  /**
   * The suggested skills, tools and MCP servers as chips, most likely first,
   * each tinted by how likely, and the keyboard's way in (SuggestionChips
   * asks for them; /dev/bones draws this with mock chips).
   */
  import { flip } from "svelte/animate";
  import { chipVariants } from "#lib/components/ui/chip/index.js";
  import { Kbd, KbdGroup } from "#lib/components/ui/kbd/index.js";
  import { IconToolGeneric, IconToolMcp, IconToolSkill } from "#lib/icons.js";
  import {
    dur,
    easeDrawer,
    easeOut,
    lifting,
    motionOk,
    pinnedAtBox,
  } from "#lib/platform/motion/curves.svelte.js";
  import { suggestionLine } from "../suggest.svelte";

  let {
    chips,
    onchoose,
  }: {
    chips: SuggestionChip[];
    onchoose: (candidate: SuggestCandidate) => void;
  } = $props();

  /** The hub only returns nouls at or above this; the tint spans from it to 1. */
  const TINT_FLOOR = 0.6;
  const confidence = (noul: number): number =>
    (noul - TINT_FLOOR) / (1 - TINT_FLOOR);

  /**
   * A chip arrives rising 4px out of 0.96, one after another 30ms apart;
   * reduced motion keeps only its fade.
   */
  function arrive(_node: HTMLElement, { i }: { i: number }) {
    return {
      delay: i * (dur("--duration-fast") / 2),
      duration: dur("--duration-slow"),
      easing: easeOut,
      css: (t: number, u: number) =>
        motionOk.current
          ? `opacity: ${t}; transform: translateY(calc(var(--spacing-space-2) * ${u})) scale(${0.96 + 0.04 * t})`
          : `opacity: ${t}`,
    };
  }

  /**
   * A leaving chip steps out of flow at its last box, so the survivors glide
   * into the gap straight away instead of waiting for it to go.
   */
  function leave(node: HTMLElement) {
    return lifting(node, pinnedAtBox(node), {
      duration: dur("--duration-fast"),
      easing: easeOut,
      css: (t: number) =>
        motionOk.current
          ? `opacity: ${t}; transform: scale(${0.96 + 0.04 * t});`
          : `opacity: ${t}`,
    });
  }
</script>

<div class="relative flex flex-nowrap items-center gap-space-2">
  {#each chips as { candidate, noul }, i (candidate.id)}
    <!-- Tinted by confidence: `--conf` runs 0 → 1 across the shown range
         (noul 0.6 → 1), and the accent's share of the fill runs 8% → 32%
         with it. The border takes the fill's share at 1.5×, mixed in
         sRGB so the accent reads as if laid over the surface; a
         confidence that moves in place re-tints over --duration-slow. -->
    <button
      data-slot="suggest-chip"
      class={chipVariants({
        variant: "tray",
        class:
          "h-control-sm gap-space-2 max-w-full ps-space-2 pe-space-3 text-tx text-base font-medium whitespace-nowrap flex-none motion-safe:transition-suggest-chip before:bg-suggest-tint can-hover:hover:before:bg-suggest-tint-hover mark-line touch-hit hit-edge-hair",
      })}
      onclick={() => onchoose(candidate)}
      title={`Likely needed · ${Math.round(noul * 100)}%${candidate.description ? `\n${candidate.description}` : ""}`}
      type="button"
      style:--conf={confidence(noul)}
      style:--tint="calc(8% + var(--conf) * 24%)"
      in:arrive={{ i }}
      out:leave
      animate:flip={{
        duration: motionOk.current ? dur("--duration-slow") : 0,
        easing: easeDrawer,
      }}
    >
      {#if candidate.kind === "skill"}
        <IconToolSkill
          data-suggestion-chips-glyph
          aria-hidden="true"
          class="size-icon-md flex-none text-tx-2"
        />
      {:else if candidate.kind === "tool"}
        <IconToolGeneric
          data-suggestion-chips-glyph
          aria-hidden="true"
          class="size-icon-md flex-none text-tx-2"
        />
      {:else}
        <IconToolMcp
          data-suggestion-chips-glyph
          aria-hidden="true"
          class="size-icon-md flex-none text-tx-2"
        />
      {/if}
      <span data-slot="name" class="min-w-0 overflow-clip text-ellipsis"
        >{candidate.name}</span
      >
      <!-- The keyboard's way in: Tab on the first chip, Shift+Tab for all
           of them. A touch screen has no Tab key, so neither hint shows
           there. -->
      {#if i === 0}
        <Kbd aria-hidden="true" data-box reach="keyboard">Tab</Kbd>
      {/if}
      <span class="sr-only"
        >— add “{suggestionLine(candidate)}” to the message</span
      >
    </button>
  {/each}
  {#if chips.length > 1}
    <span
      aria-hidden="true"
      class="inline-flex items-center gap-space-1 text-tx-2 text-sm font-normal whitespace-nowrap flex-none pointer-events-auto coarse:hidden"
      ><KbdGroup keys="⇧ Tab" /> all</span
    >
  {/if}
</div>
