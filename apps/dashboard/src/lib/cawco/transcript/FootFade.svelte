<script lang="ts">
  /**
   * The transcript's foot dissolving under what stands on it: a pane draws
   * it while a composer stands over its transcript, in the transcript's own
   * layer, so the transcript's overlays ("Jump to latest") stand above it
   * and only its rows pass under. It dissolves into the ground it stands on
   * (`--ground`, the pane's).
   *
   * It is the ground whole as high as what stands on the foot, and dissolves
   * over the step the pane keeps clear above that (`--foot-dissolve`,
   * `groups` where the pane names none), so rows pass behind the tray row's
   * chips as they pass behind the pill, and nothing stands over words being
   * read. Both together are the clearance the pane names
   * (`--composer-clearance`), the very length the transcript's foot room is
   * (Transcript `FOOT_ROOM`): the last row at the tail ends where the fade
   * begins, never under it. Docked, the composer has its own place and the
   * fade is a thin edge at the scrollport's foot.
   *
   * A card on the composer's stack lifts it with the tray row
   * (composer-stack.svelte.ts `rideTray`): `el` is what is lifted. It runs
   * on a pane's height below its top, cut at the pane's foot, so lifted it
   * is still the ground down to there. The first paint lifts it too
   * (first-measure.ts), so it takes no style of its own here: hydrating one
   * would write over that.
   */
  import { fades } from "#lib/platform/arrives.js";

  let { el = $bindable() }: { el?: HTMLElement } = $props();
</script>

<div
  aria-hidden="true"
  class="pointer-events-none absolute inset-0 z-1 overflow-clip fold-flat"
  transition:fades
>
  <div
    data-slot="foot-fade"
    class="absolute inset-x-0 h-full foot-dissolve"
    bind:this={el}
  ></div>
</div>
