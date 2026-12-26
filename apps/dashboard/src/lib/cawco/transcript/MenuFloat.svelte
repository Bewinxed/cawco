<script lang="ts">
  /**
   * The float a card's composer stands its `/` and `@` menus in
   * (menu-float.svelte.ts): the kit's popover on the composer whole, its
   * attachments and what it says over its field included, so it covers none
   * of what is being written, at the composer's width. The field keeps the
   * focus, and the keys are the menus' own. Kept built, as the menus in it
   * are, so a `/` only shows it.
   */
  import * as Popover from "#lib/components/ui/popover/index.js";
  import { frameSize } from "#lib/platform/frame-observer.js";
  import type { MenuFloat } from "./menu-float.svelte";

  let {
    float,
    on,
  }: {
    float: MenuFloat;
    /** What it stands on: the composer's column. */
    on: HTMLElement | undefined;
  } = $props();

  /** The composer's width, px: the float's, before it is ever placed. On a phone the float spans the screen less its gutters, as every kit popover does. */
  let width = $state(0);
  $effect(() => {
    if (on) {
      return (
        frameSize(
          (node: HTMLElement) => node.offsetWidth,
          (value) => {
            width = value;
          }
        )(on) ?? undefined
      );
    }
  });
</script>

<Popover.Root
  onOpenChange={(open) => {
    if (!open) {
      float.putAway();
    }
  }}
  onOpenChangeComplete={(open) => {
    if (open) {
      float.stood();
    } else {
      float.closed();
    }
  }}
  bind:open={() => float.open, () => undefined}
>
  <Popover.Content
    align="start"
    customAnchor={on}
    data-composer-menus
    forceMount
    gap="none"
    height="available"
    morphs={{ keeps: true }}
    onCloseAutoFocus={(event) => event.preventDefault()}
    onOpenAutoFocus={(event) => event.preventDefault()}
    overflow="clip"
    pad="none"
    role="presentation"
    side="top"
    sideOffset={8}
    style="--pop-w: {width}px"
    width="room"
  >
    <div
      class="flex min-h-0 flex-col scroll-py-inside overflow-x-hidden overflow-y-auto fold-flat"
      data-coming-in={float.coming || undefined}
      {@attach (node: HTMLElement) => {
        float.host = node;
        return () => {
          if (float.host === node) {
            float.host = null;
          }
        };
      }}
      {@attach float.sized}
    ></div>
  </Popover.Content>
</Popover.Root>
