<script lang="ts" module>
  import type { Component } from "svelte";

  /** One of a segment switch's answers: its glyph in its own hue, its word while picked, its name. */
  export interface SegmentOption {
    icon: Component<{ class?: string }>;
    /** Its glyph's label hue (`text-label-cyan`), picked or not. */
    ink: string;
    /** What it is, whole: its tooltip and, picked, the control's name. */
    name: string;
    value: string;
    /** Said beside its glyph while it is the one picked. */
    word: string;
  }
</script>

<script lang="ts">
  import {
    segmentedLens,
    segmentedVariants,
  } from "#lib/components/ui/segmented/index.js";
  /**
   * A setting's few answers as one segmented control of glyphs (the kit's
   * track and gliding lens, segmentedVariants), at a chip's height: each
   * segment its glyph in its own label hue, the picked one with its word
   * beside it, the others named by their tooltip. Its width follows the
   * word through the house morph.
   *
   * Two answers flip as one toggle: a press anywhere on it, or Space or
   * Enter on it, takes the other answer, so it is one button named for its
   * setting and the answer it holds ("Lifetime: Persistent"). Three or more
   * are a toggle group: a press on a segment picks it, the arrows walk them.
   */
  import * as ToggleGroup from "#lib/components/ui/toggle-group/index.js";
  import Tip from "#lib/components/ui/tooltip/tip.svelte";
  import { morph } from "#lib/platform/motion/morph.svelte.js";
  import { cn } from "#lib/utils.js";

  let {
    label,
    options,
    value,
    onchange,
    class: className,
  }: {
    /** The setting it answers ("Lifetime"). */
    label: string;
    options: SegmentOption[];
    value: string;
    onchange: (value: string) => void;
    class?: string;
  } = $props();

  const { group, lens: lensLook } = segmentedVariants();
  /**
   * A flipping switch's segment: its glyph and, picked, its word, centred
   * in the room each side that the lens draws round them (a grid track, so
   * the track's own inset is the one padding): a glyph alone square at the
   * chips' height, glyph and word `segment-word` from the lens's ends. It draws
   * nothing itself; the lens draws the pick, and a press anywhere flips.
   */
  const SEGMENT =
    "relative grid h-control-sm grid-cols-[var(--seg-room)_auto_var(--seg-room)] items-center font-sans text-base leading-none font-medium whitespace-nowrap text-tx-2 [--seg-room:var(--spacing-items)] data-[state=on]:text-tx data-[state=on]:[--seg-room:var(--spacing-segment-word)] [&_svg]:pointer-events-none [&_svg]:size-icon-16 [&_svg]:shrink-0";
  const flips = $derived(options.length === 2);
  const picked = $derived(options.find((one) => one.value === value));

  /** A tooltip trigger's props on a segment that is drawing alone: out of the tab order, the button holding the focus. */
  const drawing = ({ tabindex: _, ...rest }: Record<string, unknown>) => rest;

  let root = $state<HTMLElement | null>(null);
  let lens = $state<HTMLSpanElement>();
  $effect(() => {
    if (flips && root && lens) {
      return segmentedLens(root, lens, {
        picked: '[data-slot="segment-switch-segment"][data-state="on"]',
        segments: '[data-slot="segment-switch-segment"]',
        flips: true,
      });
    }
  });
</script>

{#snippet face(option: SegmentOption, on: boolean)}
  {const Icon = $derived(option.icon)}
  <Icon class={option.ink} />
  {#if on}<span>{option.word}</span>{/if}
{/snippet}
{#snippet flipFace(option: SegmentOption, on: boolean)}
  <span class="col-start-2 flex items-center gap-items"
    >{@render face(option, on)}</span
  >
{/snippet}

{#if flips}
  <!-- One button: what it is and holds is its name; each segment is
       drawing, out of the tab order, its tooltip for the pointer alone. -->
  <button
    aria-label={`${label}: ${picked?.name ?? ""}`}
    class={cn(group(), "w-max flex-none press-tint", className)}
    data-slot="segment-switch"
    onclick={() => {
      const other = options.find((one) => one.value !== value);
      if (other) {
        onchange(other.value);
      }
    }}
    type="button"
    bind:this={root}
    {@attach morph({ width: true })}
  >
    <span aria-hidden="true" class={lensLook()} bind:this={lens}></span>
    {#each options as option (option.value)}
      {const on = $derived(option.value === value)}
      <Tip disabled={on} label={option.name}>
        {#snippet children(tip)}
          <span
            {...drawing(tip)}
            aria-hidden="true"
            class={SEGMENT}
            data-slot="segment-switch-segment"
            data-state={on ? "on" : "off"}>{@render flipFace(option, on)}</span
          >
        {/snippet}
      </Tip>
    {/each}
  </button>
{:else}
  <ToggleGroup.Root
    aria-label={label}
    class={cn("flex-none", className)}
    onValueChange={(next) => {
      if (next) {
        onchange(next);
      }
    }}
    type="single"
    {value}
    {@attach morph({ width: true })}
  >
    {#each options as option (option.value)}
      {const on = $derived(option.value === value)}
      <Tip disabled={on} label={option.name}>
        {#snippet children(tip)}
          <ToggleGroup.Item
            {...tip}
            aria-label={option.name}
            value={option.value}>{@render face(option, on)}</ToggleGroup.Item
          >
        {/snippet}
      </Tip>
    {/each}
  </ToggleGroup.Root>
{/if}
