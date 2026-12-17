<script lang="ts">
  /**
   * A finger from the screen's edge pulls a sheet out: a press in the edge's
   * strip, under the bar, that travels inward more than 24px, and more than
   * it travels down, opens it. The sidebar from the left edge (Shell); a
   * mouse is not a finger, and goes by.
   *
   * The strip ends over the composer standing at the screen's foot
   * (`composer`, its height as it reports it: composer-presence), so a
   * press on the composer, its send or its chips row is theirs: the strip
   * stands over the pane's whole card (it moves on the deck, so nothing in
   * it, the composer's dock included, stands over the strip), and it took
   * the trailing 4px of the plan's chip and the composer's edge. Its foot
   * is the composer's at rest, the safe area's inset over the screen's foot,
   * or the keyboard's overlap where the keyboard covers more
   * (`data-keyboard-clear`, platform/keyboard.svelte.ts).
   */
  let {
    side,
    composer,
    onpull,
  }: {
    side: "left" | "right";
    /** How tall the composer on screen stands over its foot, in px; 0 with none. */
    composer: number;
    /** The pull passed the threshold: open the sheet. */
    onpull: () => void;
  } = $props();

  function press(event: PointerEvent & { currentTarget: HTMLElement }) {
    if (event.pointerType === "mouse") {
      return;
    }
    const zone = event.currentTarget;
    const x0 = event.clientX;
    const y0 = event.clientY;
    zone.setPointerCapture(event.pointerId);
    const move = (e: PointerEvent) => {
      const inward = side === "left" ? e.clientX - x0 : x0 - e.clientX;
      if (inward > 24 && inward > Math.abs(e.clientY - y0)) {
        onpull();
        stop();
      }
    };
    const stop = () => {
      zone.removeEventListener("pointermove", move);
      zone.removeEventListener("pointerup", stop);
      zone.removeEventListener("pointercancel", stop);
    };
    zone.addEventListener("pointermove", move);
    zone.addEventListener("pointerup", stop);
    zone.addEventListener("pointercancel", stop);
  }
</script>

<!-- The screen's edge under the row: a press there is the pull's, not the
     page's. A finger that goes down the edge scrolls the page under it; one
     that goes inward is the pull's. -->
<div
  data-slot="edge-pull"
  aria-hidden="true"
  class="absolute start-0 end-auto top-control-lg bottom-0 data-composer:bottom-edge-pull-foot z-(--layer-stage) w-4 touch-pan-y side-right:start-auto side-right:end-0"
  data-side={side}
  data-composer={composer > 0 || undefined}
  data-safe-bottom
  data-keyboard-clear
  onpointerdown={press}
  style:--composer-standing={composer > 0 ? `${composer}px` : undefined}
></div>
