<script lang="ts">
  /**
   * Caw's card open from his head on the bar's glass, in a `shell` container
   * frame of the width asked for (bar-glass-frame), drawn in place as the
   * Shell draws it (ShellCards): it holds `children`, and `page` stands
   * under the bar behind it. Caw's head opens and shuts it when `oncaw` is
   * given.
   */
  import type { Snippet } from "svelte";
  import BarGlassFrame from "#lib/components/ui/bar-glass/bar-glass-frame.svelte";
  import * as Popover from "#lib/components/ui/popover/index.js";

  let {
    width,
    height,
    open = true,
    oncaw,
    page,
    children,
  }: {
    /** The frame's width, px: the shell container's. */
    width: number;
    /** The frame's least height, px: room for the card under the bar. */
    height: number;
    /** The card stands open. */
    open?: boolean;
    /** Caw's head pressed: the card opens or shuts. */
    oncaw?: () => void;
    /** What stands under the bar, behind the card. */
    page?: Snippet;
    /** What the card holds. */
    children: Snippet;
  } = $props();

  let shell = $state<HTMLElement | null>(null);
  const glass = $derived(
    shell?.querySelector<HTMLElement>("[data-bar-group]") ?? null
  );
</script>

<BarGlassFrame
  caw={oncaw ? { expanded: open, onclick: oncaw } : undefined}
  {height}
  {width}
  bind:shell
>
  {@render page?.()}
  {#if glass}
    <Popover.Root {open}>
      <Popover.Content
        align="end"
        customAnchor={glass}
        height="available"
        interactOutsideBehavior="ignore"
        onOpenAutoFocus={(event) => event.preventDefault()}
        width="panel"
      >
        {@render children()}
      </Popover.Content>
    </Popover.Root>
  {/if}
</BarGlassFrame>
