<script lang="ts">
  /**
   * BarGlass in a frame of its own (its states file's): a `shell` container
   * of the width asked for, or the frame's own without one, the bar's
   * trailing edge in it, and stand-ins for
   * what the bar hands the glass, so no store is read. The head is a circle
   * in an item's box where Caw's head stands; Jump's glyph is the one
   * control, gone on the phone as the bar's is.
   *
   * What hangs from the glass (`children`, HangCard's frame) stands in the
   * same shell, drawn in place: the shell is its fixed place's box
   * (`contain: layout`, which a container has already, so the card's fixed
   * box stands in it), as tall as `height` asks.
   */
  import type { Snippet } from "svelte";
  import { IconSearch, IconServer } from "#lib/icons.js";
  import BarGlass from "./bar-glass.svelte";
  import BarItem from "./bar-item.svelte";

  let {
    width,
    height,
    joined = false,
    shell = $bindable(null),
    children,
    caw,
  }: {
    /** Caw's head pressed: what hangs from the glass opens or folds; its state, `expanded`. None: the head is a stand-in that does nothing. */
    caw?: { expanded: boolean; onclick: () => void };
    /** The frame's width, px: the shell container's. None: the room it is given, so the glass takes the form the app gives it at the frame's width. */
    width?: number;
    /** The frame's least height, px: room for what hangs from the glass. */
    height?: number;
    joined?: boolean;
    /** The shell container. */
    shell?: HTMLElement | null;
    /** What hangs from the glass, in the shell. */
    children?: Snippet;
  } = $props();
</script>

<div
  bind:this={shell}
  class={[
    "@container/shell contain-layout min-h-(--frame-h) bg-bg-2 pbe-space-8",
    width === undefined ? "w-full" : "w-(--frame-w)",
  ]}
  style:--frame-h={height === undefined ? undefined : `${height}px`}
  style:--frame-w={width === undefined ? undefined : `${width}px`}
>
  <div
    class="flex h-control-lg items-center pe-space-6 @max-desk/shell:pe-space-3"
  >
    <div class="ms-auto flex min-w-0 items-center @max-desk/shell:self-stretch">
      <BarGlass {joined}>
        {#snippet head()}
          <BarItem
            expanded={caw?.expanded}
            label="Caw"
            onclick={caw?.onclick}
            tip={false}
          >
            <span
              data-slot="bar-symbol"
              aria-hidden="true"
              class="block rounded-pill bg-tx-2"
            ></span>
          </BarItem>
        {/snippet}
        <BarItem label="Jump to session" layout="desk" tip={false}>
          <IconSearch aria-hidden="true" class="size-icon-md text-tx-2" />
        </BarItem>
        <BarItem icon={IconServer} label="Machines" layout="desk" tip={false} />
      </BarGlass>
    </div>
  </div>
  {@render children?.()}
</div>
