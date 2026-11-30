<script lang="ts">
  /**
   * The kit's Toggle in a frame of its own (its states file's): its glyph
   * and words, pressed or not.
   */
  import type { Component } from "svelte";
  import Toggle from "./toggle.svelte";

  let {
    icon: Icon,
    words,
    pressed = false,
    variant,
    size,
    disabled = false,
  }: {
    /** Its glyph. */
    icon?: Component;
    /** Its words; none draws the glyph alone, named by them for the screen reader. */
    words: string;
    /** It is on. */
    pressed?: boolean;
    /** Edged. */
    variant?: "default" | "outline";
    /** Its size. */
    size?: "default" | "xs" | "sm" | "lg";
    /** Can't be pressed. */
    disabled?: boolean;
  } = $props();
</script>

<Toggle aria-label={words} {disabled} {pressed} {size} {variant}>
  {#if Icon}
    <!-- The glyph turns in a cell of its own: Chrome runs no independent
         `rotate` on an svg on the compositor
         (SVG_TARGET_HAS_INDEPENDENT_TRANSFORM_PROPERTY), so turned on the
         svg itself it ran on the main thread; the cell is an HTML box, the
         mark box's mark (`mark-icon`), and the svg fills it. -->
    <span class="glyph-turn mark-icon" data-icon="inline-start"
      ><Icon class="block size-full" /></span
    >
  {/if}
  {words}
</Toggle>
