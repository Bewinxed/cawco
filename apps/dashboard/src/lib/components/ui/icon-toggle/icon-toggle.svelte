<script lang="ts" generics="K extends string">
  /**
   * A ghost icon button with a tooltip whose glyph names the state it
   * stands in, one of two or more: `shows` names the state, `glyphs` draws
   * each, and a press is the caller's to turn to the next. The glyphs give
   * way to one another on the house's glyph swap (GlyphSwap). The kit's one
   * per-feature switch: the theme's three states, a sound's two.
   */
  import type { Component } from "svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import { GlyphSwap } from "#lib/components/ui/glyph-swap/index.js";
  import Tip from "#lib/components/ui/tooltip/tip.svelte";

  let {
    shows,
    glyphs,
    label,
    ariaLabel,
    pressed,
    onclick,
  }: {
    /** The state the control stands in. */
    shows: K;
    /** The glyph for each state. */
    glyphs: Record<K, Component<{ class?: string }>>;
    /** Tooltip copy describing the current state or action. */
    label: string;
    /** Accessible name when it differs from the tooltip. */
    ariaLabel?: string;
    /** Sets `aria-pressed` when the control is a boolean toggle. */
    pressed?: boolean;
    onclick: () => void;
  } = $props();
</script>

<Tip {label}>
  {#snippet children(tip)}
    <Button
      {...tip}
      aria-label={ariaLabel ?? label}
      aria-pressed={pressed}
      {onclick}
      size="icon-sm"
      variant="ghost"
    >
      <GlyphSwap class="size-btn-icon" {shows}>
        {#snippet glyph(state)}
          {const Glyph = $derived(glyphs[state])}
          <Glyph class="size-btn-icon" />
        {/snippet}
      </GlyphSwap>
    </Button>
  {/snippet}
</Tip>
