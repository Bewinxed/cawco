<script lang="ts">
  /**
   * Caw's card open from his head on a phone's top bar, in a `shell`
   * container of the width asked for: his head is the bar's own bare item,
   * as the Shell draws it, the card the kit's popover on it (OpenedCard),
   * holding `children`, and `page` stands under the bar behind it.
   */
  import type { Snippet } from "svelte";
  import * as Popover from "#lib/components/ui/popover/index.js";
  import NeedsCaw from "../NeedsCaw.svelte";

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
  const head = $derived(
    shell?.querySelector<HTMLElement>('[data-glass-opens="caw"]') ?? null
  );
</script>

<div
  bind:this={shell}
  class="@container/shell contain-layout min-h-(--frame-h) w-(--frame-w) pbe-space-8"
  style:--frame-h="{height}px"
  style:--frame-w="{width}px"
>
  <div
    class="flex h-top-bar items-center justify-end pe-space-4 pt-top-bar-drop max-desk:pe-space-3 max-desk:pt-space-2"
    style:--bar-room="var(--spacing-bare-bar-room)"
  >
    <NeedsCaw {open} toggle={() => oncaw?.()} />
  </div>
  {@render page?.()}
  {#if head}
    <Popover.Root {open}>
      <Popover.Content
        align="end"
        customAnchor={head}
        height="available"
        interactOutsideBehavior="ignore"
        onOpenAutoFocus={(event) => event.preventDefault()}
        stands="step"
        width="panel"
      >
        {@render children()}
      </Popover.Content>
    </Popover.Root>
  {/if}
</div>
