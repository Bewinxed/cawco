<script lang="ts">
  /**
   * A part drawn whole at the frame's width and shown cut to one area of it:
   * the element a parts-review call is about and a little round it, as the
   * call's screenshot was cut. The part lays out as on the screen (its
   * stage the frame's width), and the frame is as big as the area plus
   * `room` on each side, measured again whenever the part moves or grows.
   */
  import type { Snippet } from "svelte";
  import { frameObserver } from "#lib/platform/frame-observer.js";

  let {
    area,
    room = 8,
    children,
  }: {
    /** The area to show, in viewport px, read off the drawn part; null until it is drawn. */
    area: (stage: HTMLElement) => DOMRect | null;
    /** The room round the area, in px. */
    room?: number;
    children: Snippet;
  } = $props();

  /** The cut, in the stage's px. */
  let cut = $state<{ x: number; y: number; w: number; h: number } | null>(null);

  const watch = (stage: HTMLElement) => {
    let frame = 0;
    const measure = () => {
      frame = 0;
      const at = area(stage);
      if (!at || at.width === 0 || at.height === 0) {
        return;
      }
      const from = stage.getBoundingClientRect();
      const next = {
        x: Math.round(at.left - from.left - room),
        y: Math.round(at.top - from.top - room),
        w: Math.round(at.width + 2 * room),
        h: Math.round(at.height + 2 * room),
      };
      if (
        !cut ||
        cut.x !== next.x ||
        cut.y !== next.y ||
        cut.w !== next.w ||
        cut.h !== next.h
      ) {
        cut = next;
      }
    };
    const soon = () => {
      frame ||= requestAnimationFrame(measure);
    };
    const sizes = frameObserver(measure);
    sizes.observe(stage);
    const changes = new MutationObserver(soon);
    changes.observe(stage, {
      attributes: true,
      childList: true,
      subtree: true,
    });
    soon();
    return () => {
      cancelAnimationFrame(frame);
      sizes.disconnect();
      changes.disconnect();
    };
  };
</script>

<div
  data-slot="crop"
  class="relative h-(--crop-h) w-(--crop-w) max-w-full overflow-clip bg-bg"
  style:--crop-w={cut ? `${cut.w}px` : "100%"}
  style:--crop-h={cut ? `${cut.h}px` : "100dvh"}
>
  <div
    class="absolute start-(--crop-x) top-(--crop-y) w-screen"
    style:--crop-x={cut ? `${-cut.x}px` : "0px"}
    style:--crop-y={cut ? `${-cut.y}px` : "0px"}
    {@attach watch}
  >
    {@render children()}
  </div>
</div>
