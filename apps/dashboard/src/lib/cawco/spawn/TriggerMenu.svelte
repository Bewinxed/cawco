<script lang="ts">
  import { spawnWords } from "@cawco/core/words/spawn";
  import type { AnchorSpot } from "#lib/components/ui/anchored.svelte.js";
  import { iconTileVariants } from "#lib/components/ui/icon-tile/index.js";
  /**
   * The `@` / `/` menu (§2.3): caret-anchored, keyboard-driven, 300px wide.
   * Its rows are the kit's menu rows (ui/menu-item), the one the arrow keys
   * or the pointer last reached lit (`data-row-lit`), as a kit menu's is.
   */
  import { menuItemVariants } from "#lib/components/ui/menu-item/index.js";
  import NsPopover from "./NsPopover.svelte";
  import type { MenuItem } from "./ns-types";

  let {
    id,
    open,
    anchor,
    items,
    none,
    index,
    onpick,
    onactive,
    onchange,
  }: {
    id: string;
    open: boolean;
    anchor: AnchorSpot | null;
    items: MenuItem[];
    /** Said in place of rows when there are none. */
    none: string;
    index: number;
    onpick: (item: MenuItem) => void;
    /** The pointer reached a row: it is the active one. */
    onactive: (index: number) => void;
    onchange: (open: boolean) => void;
  } = $props();
</script>

<NsPopover
  {anchor}
  aria-label={spawnWords.form.insert}
  gap={2}
  {id}
  {onchange}
  {open}
  takeFocus={false}
  width={300}
>
  {#each items as item, at (item.key)}
    {const Icon = $derived(item.icon)}
    <button
      data-slot="row"
      class={menuItemVariants({
        class:
          "select-none press-tint relative flex h-control-md items-center gap-items text-start text-tx",
      })}
      data-menu-item
      data-row-lit={at === index}
      onmousedown={(event) => {
        event.preventDefault();
        onpick(item);
      }}
      onpointermove={() => {
        if (at !== index) {
          onactive(at);
        }
      }}
      tabindex="-1"
      type="button"
    >
      <span data-slot="tile" class={iconTileVariants()} style:color={item.hue}
        ><Icon class="size-icon-16" /></span
      >
      <span
        data-slot="trigger-menu-label"
        class="type-label min-w-0 flex-1 truncate">{item.label}</span
      >
      <span data-slot="kind" class="type-meta whitespace-nowrap text-tx-2"
        >{item.kind}</span
      >
    </button>
  {/each}
  {#if items.length === 0}
    <div class="type-meta px-inset py-items text-tx-2">
      {none}
    </div>
  {/if}
</NsPopover>
