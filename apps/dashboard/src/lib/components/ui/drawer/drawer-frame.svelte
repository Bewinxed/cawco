<script lang="ts">
  /**
   * A drawer's own element, drawn through its Content primitive's `child`
   * (vaul-svelte patched to hand it on): bits-ui then holds the body's lock
   * only while it is open, and lets it go at once; closing, it lets presses
   * through to the page (floating-presence `pressable`). It stands in the
   * top layer where it renders (ui/top-layer), unless a host holds it
   * (`hosted`).
   *
   * `rest`: a kept drawer closed and its exit played (drawer-content
   * `keep`). It stands unseen (`visibility: hidden`), styled and laid out as
   * its content is built and changed, never painted, out of the
   * accessibility tree and the focus order (bits-ui still names it a modal
   * dialog, so `aria-hidden` says it too), out of the top layer and its
   * loops still (`data-offscreen`, ui/top-layer and design.css). What a drag
   * left on it (vaul writes the drawer's `transform` and `transition` inline
   * while a finger holds it, and leaves them when it lets go to close) is
   * taken off as it rests, so it opens from its entrance's own start.
   *
   * Its entrance and its exit (vaul's slides, or the fades with less
   * motion) wait at their start until frames come in time again
   * (`data-motion-waits`, motion/motion-wait), as the kit sheet's do: New
   * Session's sheet, built in the tap that opens it, spent vaul's
   * half-second slide on WebKit before its first frame and showed up whole
   * where it rests.
   */
  import type { Snippet } from "svelte";
  import { pressable } from "#lib/components/ui/floating-presence.js";
  import { ownPresses, topLayer } from "#lib/components/ui/top-layer.js";
  import { motionWait } from "#lib/platform/motion/motion-wait.svelte.js";

  let {
    props,
    open,
    hosted,
    rest = false,
    children,
  }: {
    props: Record<string, unknown>;
    open: boolean;
    hosted: boolean;
    rest?: boolean;
    children: Snippet;
  } = $props();

  const moving = motionWait(() => open);

  let frame = $state<HTMLElement | null>(null);
  $effect(() => {
    if (rest && frame) {
      frame.style.removeProperty("transform");
      frame.style.removeProperty("transition");
    }
  });
</script>

<div
  {...props}
  bind:this={frame}
  aria-hidden={rest || undefined}
  data-motion-waits={moving.waits || undefined}
  data-offscreen={rest || undefined}
  data-rest={rest || undefined}
  style:pointer-events={pressable(open)}
  {@attach hosted ? undefined : topLayer}
  {@attach ownPresses}
>
  {@render children()}
</div>
