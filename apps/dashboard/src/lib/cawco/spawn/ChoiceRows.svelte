<script lang="ts" module>
  import type { Component } from "svelte";

  /** One option: the value it picks, its name and line, its mark and the mark's hue. */
  export interface ChoiceOption<V> {
    desc: string;
    hue: string;
    icon: Component<{ class?: string; style?: string }>;
    name: string;
    value: V;
  }
</script>

<script lang="ts" generics="T">
  import { iconTileVariants } from "#lib/components/ui/icon-tile/index.js";
  import { menuItemVariants } from "#lib/components/ui/menu-item/index.js";
  /**
   * A few options for one way a session starts, each a row with its tile, its
   * name and what it does, the chosen one ticked: a choice chip's popover
   * (ChoiceChip), and each group of the session options' (OptionsChip).
   * `from` is the first row's place in the stagger of the surface it is in.
   */
  import { IconSuccess as Check } from "#lib/icons.js";
  import { staggered } from "#lib/platform/motion/curves.svelte.js";

  let {
    options,
    value,
    onpick,
    from = 0,
  }: {
    options: readonly ChoiceOption<T>[];
    value: T;
    onpick: (value: T) => void;
    from?: number;
  } = $props();
</script>

{#each options as option, index (option.name)}
  {@const Icon = option.icon}
  {@const on = option.value === value}
  <button
    data-slot="row"
    aria-pressed={on}
    class={menuItemVariants({
      class:
        "select-none ns-in press-tint relative flex min-h-control-lg w-full items-center gap-space-3 px-space-2 py-space-2 text-start text-tx",
    })}
    data-fh="1"
    data-menu-item
    onclick={() => onpick(option.value)}
    style:--delay={staggered(from + index)}
    type="button"
  >
    <span
      data-slot="tile"
      class={iconTileVariants({ class: "text-(--hue)" })}
      style:--hue={option.hue}><Icon class="size-icon-16" /></span
    >
    <span data-slot="text" class="min-w-0 flex-1">
      <span data-slot="name" class="type-label block">{option.name}</span>
      <span data-slot="meta" class="type-meta block text-pretty text-tx-2"
        >{option.desc}</span
      >
    </span>
    {#if on}
      <Check class="ns-check size-icon-16 flex-none text-accent" />
    {/if}
  </button>
{/each}
