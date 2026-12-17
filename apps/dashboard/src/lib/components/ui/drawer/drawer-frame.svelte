<script lang="ts">
  /**
   * A drawer's own element, drawn through its Content primitive's `child`
   * (vaul-svelte patched to hand it on): bits-ui then holds the body's lock
   * only while it is open, and lets it go at once; closing, it lets presses
   * through to the page unless a scrim stands over it (pass-through). It
   * stands in the top layer where it renders (ui/top-layer), unless a host
   * holds it (`hosted`).
   *
   * Its entrance and its exit (vaul's slides, or the fades with less
   * motion) wait until a frame has drawn their start (`data-motion-waits`,
   * motion/motion-wait), as the kit sheet's do: New Session's sheet, built
   * in the tap that opens it, spent vaul's half-second slide on WebKit
   * before it was seen and showed up whole where it rests.
   */
  import type { Snippet } from "svelte";
  import { passThrough } from "#lib/components/ui/pass-through.svelte.js";
  import { ownPresses, topLayer } from "#lib/components/ui/top-layer.js";
  import { motionWait } from "#lib/platform/motion/motion-wait.svelte.js";

  let {
    props,
    open,
    hosted,
    scrim,
    children,
  }: {
    props: Record<string, unknown>;
    open: boolean;
    hosted: boolean;
    /** Its scrim, which waits with it: the dim never fades in ahead of the sheet it dims for. */
    scrim: HTMLElement | null;
    children: Snippet;
  } = $props();

  const moving = motionWait(
    () => open,
    () => scrim
  );
  let frame = $state<HTMLElement | null>(null);
  /** Closing, presses pass through it to the page, unless a scrim stands over it. */
  const presses = passThrough(
    () => open,
    () => frame
  );
</script>

<div
  {...props}
  bind:this={frame}
  data-motion-waits={moving.waits || undefined}
  style:pointer-events={presses.value}
  {@attach hosted ? undefined : topLayer}
  {@attach ownPresses}
>
  {@render children()}
</div>
