<script lang="ts">
  /**
   * A menu from a glass in a frame of its own (bar-glass.stories.ts): a drawing's
   * surface as wide as the canvas draws it, its tools in one glass
   * (BarGlass `form="group"`) floating over its foot (`foot`, the artifact
   * panel's) or over its top (`top`, a head's group), and the menu of one
   * of its items open, over it or under it. Stand-in rows, no store read.
   */
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.js";
  import { IconFolder, IconMore, IconRefresh } from "#lib/icons.js";
  import { BarGlass, BarItem } from "./index.js";

  let {
    stands,
    label,
    rows,
    width = "regular",
    height = 560,
  }: {
    /** Where the glass floats on the drawing: over its foot, so its menu opens over it, or over its top, so it opens under it. */
    stands: "foot" | "top";
    /** The open menu's name, and its item's. */
    label: string;
    /** The menu's rows, each its words and its shortcut, if it has one. */
    rows: readonly { words: string; keys?: string }[];
    /** The menu's width, the kit menu's. */
    width?: "compact" | "regular" | "wide";
    /** The frame's least height, px: room for the menu over or under the glass. */
    height?: number;
  } = $props();

  const atFoot = $derived(stands === "foot");
</script>

{#snippet tools()}
  <BarGlass form="group">
    <DropdownMenu.Root open>
      <DropdownMenu.Trigger>
        {#snippet child({ props })}
          <BarItem icon={IconFolder} {label} {props} tip={false} />
        {/snippet}
      </DropdownMenu.Trigger>
      <DropdownMenu.Content
        aria-label={label}
        onOpenAutoFocus={(event) => event.preventDefault()}
        side={atFoot ? "top" : "bottom"}
        trapFocus={false}
        {width}
      >
        {#each rows as row (row.words)}
          <DropdownMenu.Item>
            {row.words}
            {#if row.keys}
              <DropdownMenu.Shortcut>{row.keys}</DropdownMenu.Shortcut>
            {/if}
          </DropdownMenu.Item>
        {/each}
      </DropdownMenu.Content>
    </DropdownMenu.Root>
    <BarItem icon={IconRefresh} label="Reload" tip={false} />
    <BarItem icon={IconMore} label="More" tip={false} />
  </BarGlass>
{/snippet}

<div
  class="@container/shell relative min-h-(--frame-h) w-full contain-layout p-space-3"
  style:--frame-h={`${height}px`}
>
  <div
    aria-hidden="true"
    class="absolute inset-space-3 rounded-lg ground-here edge-flat"
  ></div>
  <div
    class={[
      "absolute inset-x-0 flex justify-center",
      atFoot ? "bottom-space-4" : "top-space-4",
    ]}
  >
    {@render tools()}
  </div>
</div>
