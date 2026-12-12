<script lang="ts">
  /**
   * What a drop hovering a group would do, as the box it would fill: half
   * the group when a split is on offer, the whole of it when the drop would
   * join its tabs, nothing when no drop is over it (dnd.svelte.ts
   * `dropHint`). The workspace's groups (PaneLeaf) and a conversation's
   * views (session-side ViewGroup) draw the same one. Graphite and a
   * hairline, never the accent: a drop preview is structure being
   * proposed, not something asking for the person.
   */
  import type { TransitionConfig } from "svelte/transition";
  import { edgeVariants } from "#lib/components/ui/elevated/index.js";
  import { dur, easeOut } from "#lib/platform/motion/curves.svelte.js";
  import { dropHint } from "./dnd.svelte";

  let { leafId }: { leafId: string } = $props();

  /** The box a drop fills, as its four sides: half the group at an edge, all of it to join. */
  const BOXES = {
    left: "inset-y-0 left-0 right-1/2",
    right: "inset-y-0 left-1/2 right-0",
    top: "inset-x-0 top-0 bottom-1/2",
    bottom: "inset-x-0 top-1/2 bottom-0",
  } as const;
  const box = $derived.by(() => {
    const edge = dropHint.splits(leafId);
    if (edge) {
      return BOXES[edge];
    }
    return dropHint.joins(leafId) ? "inset-0" : null;
  });
  /** The preview fades at the control tier. Opacity only, so it runs with or without motion. */
  function fade(_node: Element): TransitionConfig {
    return {
      duration: dur("--duration-fast"),
      easing: easeOut,
      css: (t) => `opacity: ${0.9 * t}`,
    };
  }
</script>

{#if box}
  <div
    data-slot="drop-preview"
    aria-hidden="true"
    class={[
      "pointer-events-none absolute z-3 bg-ui opacity-90 motion-safe:transition-[inset] motion-safe:duration-(--duration-base) motion-safe:ease-in-out",
      box,
      edgeVariants({ rise: "flat" }),
    ]}
    transition:fade
  ></div>
{/if}
