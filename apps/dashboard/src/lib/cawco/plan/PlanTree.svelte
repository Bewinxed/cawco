<script lang="ts">
  /**
   * A plan's rows as a tree on the app's nesting lines, each ticked as it
   * completes (the tick draws along its stroke) or breathing while it is
   * under way; rows that arrive or move reflow in place. The board's peek
   * (PeekPane) draws a plan with it.
   */
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import { IconTick } from "#lib/icons.js";
  import { branch } from "../../platform/motion/branch.svelte";
  import { reflow } from "../../platform/motion/rows.svelte";
  import type { PlanNode } from "../plan";
  import TreeLine from "../TreeLine.svelte";
  import { flatTree, lineAttrs } from "../tree-lines";

  let { nodes }: { nodes: PlanNode[] } = $props();

  /** The plan as one flat tree on the nesting lines (tree-lines.ts). */
  const rows = $derived(
    flatTree(
      nodes,
      (node) => node.children,
      (node) => node.id
    )
  );
  const MARK = '[data-slot="plan-mark"]';
</script>

{#snippet mark(status: PlanNode["status"])}
  <span
    class="flex-none grid place-items-center w-icon-16 h-lh"
    data-slot="plan-mark"
    data-status={status}
  >
    {#if status === "completed"}
      <IconTick
        class="size-icon-16 text-success motion-safe:animate-check-draw motion-safe:dash-unit"
      />
    {:else if status === "in_progress"}
      <LiveDot data-slot="dot" />
    {:else}
      <span
        data-slot="dot"
        class="size-1.5 rounded-pill inset-ring inset-ring-tx-2"
      ></span>
    {/if}
  </span>
{/snippet}

<!-- One flat tree, every step keyed: a step's rows open from its mark as
     every tree's do (motion/branch), and rows that arrive or move reflow. Its
     lines meet each step's mark: an icon wide and a label line tall, at the
     row's start and top (design.css `kit-tree-plan`). -->
<ul
  data-slot="rows"
  class="kit-tree kit-tree-plan flex flex-col"
  style:--line-gap="var(--spacing-inside)"
  {...reflow()}
>
  {#each rows as { key, line, node } (key)}
    <li
      class="kit-tree-row"
      {...lineAttrs(line)}
      data-flip
      data-status={node.status}
      style:--line-depth={line.depth}
      in:branch={{ glyph: MARK }}
    >
      <TreeLine {line} />
      <span
        data-slot="row"
        class="relative flex items-start gap-items min-w-0 type-label text-tx"
      >
        {@render mark(node.status)}
        <span
          data-slot="text"
          class={[
            "min-w-0 wrap-anywhere",
            node.status === "completed" && "text-tx-2",
          ]}>{node.text}</span
        >
      </span>
    </li>
  {/each}
</ul>
