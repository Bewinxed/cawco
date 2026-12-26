<script lang="ts">
  /**
   * A raised row that is the way somewhere, pressable whole, with a chevron
   * at its end: a control a step up among rows that lie flat, so what leads
   * on is told from what is only said. It leads to an address, as a link, or
   * does what its press says. It says its own width to what it holds
   * (`@container/raised-row`), and stands as wide as its room. Its edge takes
   * its width off its padding, so its words stand on the lines of what is
   * round it.
   */
  import type { Snippet } from "svelte";
  import { IconChevronRight } from "#lib/icons.js";

  let {
    children,
    to,
    ...rest
  }: {
    children: Snippet;
    [key: `data-${string}`]: unknown;
    /** Where it leads: an address, or what a press does. */
    to: string | (() => void);
  } = $props();

  const LOOK =
    "@container/raised-row control press-tint focus-inset flex w-full items-start gap-items rounded-sm control-row-room text-start type-body text-tx no-underline";
</script>

{#snippet row()}
  {@render children()}
  <span class="grid h-lh flex-none place-items-center">
    <IconChevronRight aria-hidden="true" class="size-icon-16 text-tx-2" />
  </span>
{/snippet}

{#if typeof to === "string"}
  <a class={LOOK} href={to} {...rest}>{@render row()}</a>
{:else}
  <button class={LOOK} onclick={to} type="button" {...rest}>
    {@render row()}
  </button>
{/if}
