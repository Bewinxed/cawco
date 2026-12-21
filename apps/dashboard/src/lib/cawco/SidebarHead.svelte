<script lang="ts">
  /**
   * A heading in the sidebar: a part's name (SidebarPart) or a first-level
   * group's in a list (Recent's days, Projects' areas). It takes no level
   * of the tree under it: its name in the muted ink at the meta size, on
   * the rows' own left edge, no glyph before it. One that folds
   * (`ontoggle`) is folded from its name, a plain chevron after it saying
   * which way, down while its rows are out and right while they are folded,
   * turning between the two; nothing at rest, the chevron only under the
   * pointer, for keyboard focus and always under a finger (the owner,
   * 2026-12-07: "plain chevron but only on hover"). Folded, it may say what
   * it keeps out of sight (`hides`), at its name's end. A plain fact about
   * what it heads (`note`) ends on the rows' own trailing edge, where their
   * ages and counts end. Its controls (`actions`) stand at its
   * end, each the xs control (Button `icon-xs`, 24px), so they stand inside
   * its 32px row as a session row's own controls do, their fill ending
   * where a row's does (`row-inset-end`).
   */
  import type { Snippet } from "svelte";
  import { IconChevronRight } from "#lib/icons.js";

  let {
    label,
    open = true,
    ontoggle,
    hides,
    note,
    actions,
  }: {
    label: string;
    /** What it heads is out. */
    open?: boolean;
    /** Folds or unfolds what it heads, from its name. */
    ontoggle?: () => void;
    /** What it keeps out of sight while it is folded: its counts, at its name's end. */
    hides?: Snippet;
    /** A fact about what it heads, at its end ("2 online"). */
    note?: string;
    /** Its controls, at its end (a grouping, a filter): xs buttons. */
    actions?: Snippet;
  } = $props();
</script>

<div
  class="row-inset flex min-h-control-sm min-w-0 items-center gap-inside"
  data-slot="sidebar-head"
>
  {#if ontoggle}
    <button
      aria-expanded={open}
      class="group/fold flex min-w-0 flex-auto items-center gap-inside rounded-xs border-none bg-transparent p-0 type-meta text-tx-2 focus-inset hover:text-tx"
      onclick={ontoggle}
      type="button"
    >
      <span class="min-w-0 overflow-clip text-ellipsis whitespace-nowrap"
        >{label}</span
      >
      <IconChevronRight
        aria-hidden="true"
        class={[
          "size-icon-16 flex-none opacity-0 group-hover/fold:opacity-100 group-focus-visible/fold:opacity-100 coarse:opacity-100 motion-safe:transition-[rotate,opacity] motion-safe:duration-(--duration-base) motion-safe:ease-out",
          open && "rotate-90",
        ]}
      />
      {#if hides && !open}
        <span class="ms-auto flex flex-none">{@render hides()}</span>
      {/if}
    </button>
  {:else}
    <span
      class="min-w-0 flex-auto overflow-clip type-meta text-ellipsis whitespace-nowrap text-tx-2"
      >{label}</span
    >
  {/if}
  {#if note}
    <span class="num flex-none type-meta whitespace-nowrap text-tx-2"
      >{note}</span
    >
  {/if}
  {#if actions}
    <!-- Its controls stand closer than their tap areas are wide, so each
         area stops at the middle of the gap between them (design.css
         `touch-area`): no press on one lands on its neighbour. -->
    <div
      class="row-inset-end flex flex-none items-center gap-inside hit-gap-x-inside"
    >
      {@render actions()}
    </div>
  {/if}
</div>
