<script lang="ts">
  /**
   * A heading in the sidebar: a part's name (SidebarPart) or a first-level
   * group's in a list (Recent's days, Projects' areas). It takes no level
   * of the tree under it: its name in the muted ink at the meta size, on
   * the rows' own left edge, no glyph before it. One that folds
   * (`ontoggle`) is folded from its name, a small square glyph after it
   * saying which way (minus, shown under the pointer, while its rows are
   * out; plus while they are folded). Its controls (`actions`) stand at its
   * end, each the xs control (Button `icon-xs`, 24px), so they stand inside
   * its 28px row as a session row's own controls do.
   */
  import type { Snippet } from "svelte";
  import { IconSectionFold, IconSectionUnfold } from "#lib/icons.js";

  let {
    label,
    open = true,
    ontoggle,
    actions,
  }: {
    label: string;
    /** What it heads is out. */
    open?: boolean;
    /** Folds or unfolds what it heads, from its name. */
    ontoggle?: () => void;
    /** Its controls, at its end (a grouping, a filter): xs buttons. */
    actions?: Snippet;
  } = $props();
</script>

<div
  class="flex h-row-compact min-w-0 items-center gap-space-1 ps-space-2"
  data-slot="sidebar-head"
>
  {#if ontoggle}
    <button
      aria-expanded={open}
      class="group/fold flex min-w-0 flex-auto items-center gap-space-1 rounded-xs border-none bg-transparent p-0 type-meta text-tx-2 focus-inset hover:text-tx"
      onclick={ontoggle}
      type="button"
    >
      <span class="min-w-0 overflow-clip text-ellipsis whitespace-nowrap"
        >{label}</span
      >
      {#if open}
        <IconSectionFold
          aria-hidden="true"
          class="size-icon-md flex-none opacity-0 group-hover/fold:opacity-100 group-focus-visible/fold:opacity-100"
        />
      {:else}
        <IconSectionUnfold aria-hidden="true" class="size-icon-md flex-none" />
      {/if}
    </button>
  {:else}
    <span
      class="min-w-0 flex-auto overflow-clip type-meta text-ellipsis whitespace-nowrap text-tx-2"
      >{label}</span
    >
  {/if}
  {#if actions}
    <div class="flex flex-none items-center gap-space-1">
      {@render actions()}
    </div>
  {/if}
</div>
