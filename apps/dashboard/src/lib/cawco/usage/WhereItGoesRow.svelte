<script lang="ts" module>
  /** A drawn row: everything it shows, so a leaving copy draws as it was. */
  export interface Item {
    href?: string;
    id: string;
    label: string;
    machineId: string;
    /** The machine row's OS mark. */
    os?: string;
    share: number;
    tip: string;
    value: string;
  }
</script>

<script lang="ts">
  import * as Tooltip from "#lib/components/ui/tooltip/index.js";
  import OsMark from "../OsMark.svelte";

  /**
   * One line of Where it goes: a name and its share of the range's spend as a
   * bar and a figure. `live` is the line as it runs (a link, a tooltip); a
   * leaving copy draws plain.
   */
  let { item, live }: { item: Item; live: boolean } = $props();
</script>

<div
  data-bones-row
  data-slot="row"
  class="grid min-h-row-compact grid-cols-(--row-cols) items-center gap-space-3 max-phone:grid-cols-1 max-phone:gap-space-1 max-phone:py-space-1"
  style:--row-cols="minmax(0, 2fr) minmax(0, 3fr)"
>
  {#if item.href && live}
    <a
      data-slot="name"
      class="type-body truncate text-tx no-underline hover:underline"
      href={item.href}
      title={item.label}>{item.label}</a
    >
  {:else if item.os}
    <span
      data-slot="name"
      class="mark-line type-body flex items-center gap-space-2 truncate text-tx"
    >
      <OsMark class="size-icon-16 shrink-0" os={item.os} />
      <span>{item.label}</span>
    </span>
  {:else}
    <span data-slot="name" class="type-body truncate text-tx" title={item.label}
      >{item.label}</span
    >
  {/if}
  {#if live}
    <Tooltip.Root>
      <Tooltip.Trigger>
        {#snippet child({ props })}
          <span {...props} class="flex min-w-0 items-center gap-space-2">
            <span
              data-slot="fill"
              class="h-space-2 w-(--fill-w) min-w-space-1 flex-none rounded-xs bg-tx-2 motion-safe:transition-[inline-size] motion-safe:duration-(--duration-base) motion-safe:ease-drawer"
              style:--share={item.share}
              style:--fill-w={"calc(var(--share) * (100% - calc(var(--spacing) * 22)))"}
            ></span>
            <span
              data-where-it-goes-value
              data-slot="num"
              class="type-meta num flex-none text-tx">{item.value}</span
            >
          </span>
        {/snippet}
      </Tooltip.Trigger>
      <Tooltip.Content>{item.tip}</Tooltip.Content>
    </Tooltip.Root>
  {:else}
    <span class="flex min-w-0 items-center gap-space-2">
      <span
        data-slot="fill"
        class="h-space-2 w-(--fill-w) min-w-space-1 flex-none rounded-xs bg-tx-2 motion-safe:transition-[inline-size] motion-safe:duration-(--duration-base) motion-safe:ease-drawer"
        style:--fill-w={"calc(var(--share) * (100% - calc(var(--spacing) * 22)))"}
        style:--share={item.share}
      ></span>
      <span
        data-where-it-goes-value
        data-slot="num"
        class="type-meta num flex-none text-tx">{item.value}</span
      >
    </span>
  {/if}
</div>
