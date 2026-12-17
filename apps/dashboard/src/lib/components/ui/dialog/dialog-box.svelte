<script lang="ts">
  /**
   * A dialog's own element, drawn through its Content primitive's `child`:
   * bits-ui then holds the body's lock only while it is open, and lets it go
   * at once. It stands in the top layer where it renders (ui/top-layer), and
   * closing, it lets presses through to the page (floating-presence). Under
   * the phone line it is a sheet that slides its own height (`--sheet-away`,
   * the kit sheet's), and its slide waits until a frame has drawn its start
   * (`data-motion-waits`, motion/motion-wait), its scrim with it, as the kit
   * sheet's does.
   */
  import type { Snippet } from "svelte";
  import { pressable } from "#lib/components/ui/floating-presence.js";
  import { ownPresses, topLayer } from "#lib/components/ui/top-layer.js";
  import { motionWait } from "#lib/platform/motion/motion-wait.svelte.js";

  let {
    props,
    open,
    modal,
    role,
    scrim,
    children,
  }: {
    props: Record<string, unknown>;
    open: boolean;
    /** It holds the page: what it says to a screen reader. */
    modal: boolean;
    role: "dialog" | "alertdialog";
    /** Its scrim, which waits with it; none where it holds nothing. */
    scrim: HTMLElement | null;
    children: Snippet;
  } = $props();

  const moving = motionWait(
    () => open,
    () => scrim
  );
</script>

<!-- bits-ui (2.20.3) writes `aria-modal="true"` on every dialog's
     content: one that holds nothing says false, to a screen reader too. -->
<div
  {...props}
  {...{ role, "aria-modal": modal ? "true" : "false" }}
  data-motion-waits={moving.waits || undefined}
  style:pointer-events={pressable(open)}
  style:--sheet-away="translate3d(0, 100%, 0)"
  {@attach topLayer}
  {@attach ownPresses}
>
  {@render children()}
</div>
