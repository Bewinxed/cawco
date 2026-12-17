<script lang="ts">
  /**
   * A trackpad's pinch on a graph canvas, zooming as far as the fingers
   * spread, round the pointer (motion/pinch `wheelPinch`). Svelte Flow reads
   * it as a mouse's wheel off macOS, so fingers spread to twice as far zoomed
   * by a tenth (github.com/xyflow/xyflow/issues/4416, open in 2.1.0). A wheel
   * with Ctrl or ⌘ held is left to Svelte Flow.
   */
  import { useSvelteFlowStore } from "@xyflow/svelte";
  import { on } from "svelte/events";
  import { wheelPinch } from "#lib/platform/motion/pinch.js";

  let {
    onpinch,
  }: {
    /** The person pinched: the view is theirs. */
    onpinch: () => void;
  } = $props();
  const store = useSvelteFlowStore();

  const pinch = (event: WheelEvent) => {
    const { domNode, panZoom, viewport } = store;
    const spread = wheelPinch(event);
    if (spread === null || !(domNode && panZoom)) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    onpinch();
    const zoom = Math.min(
      store.maxZoom,
      Math.max(store.minZoom, viewport.zoom * spread)
    );
    const by = zoom / viewport.zoom;
    const box = domNode.getBoundingClientRect();
    const x = event.clientX - box.left;
    const y = event.clientY - box.top;
    panZoom.setViewportConstrained(
      { x: x - (x - viewport.x) * by, y: y - (y - viewport.y) * by, zoom },
      [
        [0, 0],
        [store.width, store.height],
      ],
      store.translateExtent
    );
  };

  // Heard on the way down, before Svelte Flow's own wheel listener inside.
  $effect(() => {
    const { domNode } = store;
    if (domNode) {
      return on(domNode, "wheel", pinch, { capture: true, passive: false });
    }
  });
</script>
