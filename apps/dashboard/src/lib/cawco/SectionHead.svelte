<script lang="ts">
  /**
   * A rail section's head (Recent, Projects, Machines): the fold of the
   * section, its name in the muted ink after a small square glyph (minus
   * while its rows are out, plus while they are folded), the section's own
   * controls at its end (`actions`). It stands in the root glyphs' column
   * of the tree under it, a list row's height, and draws the start of the
   * rail its rows hang from under its glyph while they are out (design.css
   * `kit-tree-hang`), so the list stands right under it.
   */
  import type { Snippet } from "svelte";
  import * as Sidebar from "#lib/components/ui/sidebar/index.js";
  import { IconSectionFold, IconSectionUnfold } from "#lib/icons.js";
  import TreeLine from "./TreeLine.svelte";
  import TreeMark from "./TreeMark.svelte";

  let {
    label,
    open,
    ontoggle,
    actions,
  }: {
    label: string;
    /** Its rows are out. */
    open: boolean;
    /** Folds or unfolds the section. */
    ontoggle: () => void;
    /** The section's own controls, at the head's end (a grouping, a filter). */
    actions?: Snippet;
  } = $props();

  const LINE = {
    depth: 0,
    first: true,
    last: true,
    pos: 1,
    rails: [],
    size: 1,
  };
</script>

<ul
  class="kit-tree kit-tree-rail flex w-full flex-col"
  data-slot="section-head"
>
  <li
    class="kit-tree-row group/menu-item flex items-center gap-space-1"
    data-line-row
    style:--line-depth="0"
    style:--line-start-shown={open ? "block" : undefined}
  >
    <TreeLine line={LINE} />
    <Sidebar.MenuButton isActive={false} row="list">
      {#snippet child({ props })}
        <button
          {...props}
          aria-expanded={open}
          class="{props.class} text-tx-2"
          onclick={ontoggle}
          type="button"
        >
          <TreeMark faceAlways>
            {#snippet face()}
              {#if open}
                <IconSectionFold aria-hidden="true" class="size-icon-sm" />
              {:else}
                <IconSectionUnfold aria-hidden="true" class="size-icon-sm" />
              {/if}
            {/snippet}
          </TreeMark>
          <span
            class="min-w-0 flex-auto overflow-clip text-ellipsis whitespace-nowrap"
            >{label}</span
          >
        </button>
      {/snippet}
    </Sidebar.MenuButton>
    {#if actions}
      <div class="flex flex-none items-center gap-space-1">
        {@render actions()}
      </div>
    {/if}
  </li>
</ul>
