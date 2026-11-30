<script lang="ts">
  /**
   * The kit's Badge in a frame of its own (its states file's): its words in
   * the variant asked, with the Status dot or glyph its callers put before
   * them where they do. With `onPanel`, the same badge on the page and in a
   * panel side by side, so its step above each ground reads against it.
   */
  import type { Component } from "svelte";
  import type { SVGAttributes } from "svelte/elements";
  import { Elevated } from "#lib/components/ui/elevated/index.js";
  import Badge, { type BadgeSize, type BadgeVariant } from "./badge.svelte";

  let {
    variant,
    words,
    icon,
    onPanel = false,
    size,
  }: {
    /** A glyph before its words. */
    icon?: Component<SVGAttributes<SVGSVGElement>>;
    /** Drawn on the page and in a panel beside it. */
    onPanel?: boolean;
    /** Its shape, where it is not its words' (a count's `tally`). */
    size?: BadgeSize;
    /** Its look: what the badge says about its row. */
    variant?: BadgeVariant;
    /** Its words. */
    words: string;
  } = $props();
</script>

{#if onPanel}
  <div class="flex flex-wrap items-center gap-space-4">
    <Badge {icon} {size} {variant}><span>{words}</span></Badge>
    <Elevated look="panel">
      <Badge {icon} {size} {variant}><span>{words}</span></Badge>
    </Elevated>
  </div>
{:else}
  <Badge {icon} {size} {variant}><span>{words}</span></Badge>
{/if}
