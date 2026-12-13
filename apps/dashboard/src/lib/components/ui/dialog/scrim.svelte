<script lang="ts">
  /**
   * The scrim's own element, drawn through its overlay primitive's `child`
   * (dialog's, alert dialog's, sheet's, drawer's): fading out, it lets
   * presses through to the page (floating-presence); open or closing, it is
   * said on the root for the screen's edges (page-marks), and it is the one
   * scrim only while none stands under it (scrim-stack). It renders where
   * its surface opens, in the top layer under it (ui/top-layer): shown or
   * raised, it stands its surface over it again (`data-kit-scrim`, top-layer
   * `stand`).
   *
   * `rest`: kept between opens with its sheet, shut and its exit played
   * (sheet-content `keep`). It stands unseen and says nothing on the root
   * (`data-offscreen`: page-marks, top-layer), and keeps its place in the
   * top layer under its sheet once it has opened, so an open shows nothing
   * anew.
   */
  import { untrack } from "svelte";
  import { pressable } from "#lib/components/ui/floating-presence.js";
  import { raise, topLayer } from "#lib/components/ui/top-layer.js";
  import { scrimMark } from "#lib/platform/page-marks.js";
  import { scrimStack } from "./scrim-stack.js";

  let {
    props,
    open,
    rest = false,
  }: {
    props: Record<string, unknown>;
    open: boolean;
    rest?: boolean;
  } = $props();

  let node = $state<HTMLElement | null>(null);
  // Kept in the page while shut (a kept sheet's), it opens over every
  // float shown since it mounted (top-layer.ts); one that mounts open
  // stands where it was shown, under its surface.
  let wasOpen = untrack(() => open);
  $effect(() => {
    if (open && !wasOpen && node) {
      raise(node);
    }
    wasOpen = open;
  });
</script>

<div
  {...props}
  bind:this={node}
  data-kit-scrim
  data-offscreen={rest || undefined}
  style:pointer-events={pressable(open)}
  {@attach topLayer}
  {@attach scrimMark}
  {@attach scrimStack}
></div>
