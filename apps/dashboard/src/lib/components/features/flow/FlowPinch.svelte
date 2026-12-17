<script lang="ts">
  /**
   * A trackpad's pinch on a graph canvas, zooming as far as the fingers
   * spread, round the pointer. A browser says a pinch as a Ctrl-wheel with no
   * Ctrl down, its `deltaY` -100 × ln(scale) (Chromium's
   * touchpad_pinch_event_queue.cc). Svelte Flow reads it as a mouse's wheel
   * off macOS, so fingers spread to twice as far zoomed by a tenth
   * (github.com/xyflow/xyflow/issues/4416, open in 2.1.0). A wheel with Ctrl
   * or ⌘ held is left to Svelte Flow.
   */
  import { useSvelteFlowStore } from "@xyflow/svelte";
  import { on } from "svelte/events";

  let {
    onpinch,
  }: {
    /** The person pinched: the view is theirs. */
    onpinch: () => void;
  } = $props();
  const store = useSvelteFlowStore();
  /**
   * A single event this large is a mouse wheel's notch (100 or 120), whose
   * Ctrl went down where this page could not hear it (inside a frame): no
   * fingers spread by two thirds between two events.
   */
  const NOTCH = 50;

  const pinch = (event: WheelEvent) => {
    const { domNode, panZoom, viewport } = store;
    if (
      !(event.ctrlKey && domNode && panZoom) ||
      store.zoomActivationKeyPressed ||
      event.deltaMode !== WheelEvent.DOM_DELTA_PIXEL ||
      Math.abs(event.deltaY) >= NOTCH
    ) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    onpinch();
    const zoom = Math.min(
      store.maxZoom,
      Math.max(store.minZoom, viewport.zoom * Math.exp(-event.deltaY / 100))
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
