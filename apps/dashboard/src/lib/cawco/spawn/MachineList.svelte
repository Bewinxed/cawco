<script lang="ts">
  import { spawnWords } from "@cawco/core/words/spawn";
  import { EmptyState } from "#lib/components/ui/empty/index.js";
  import { iconTileVariants } from "#lib/components/ui/icon-tile/index.js";
  import { MachineRow } from "#lib/components/ui/machine-row/index.js";
  import { menuItemVariants } from "#lib/components/ui/menu-item/index.js";
  /**
   * The machines to pick from (§1.4, §2.5): multi-select rows, then "Connect
   * a machine…" (`onconnect`), the one way a machine is added. The machines
   * chip's popover, and the where chip's Machine tab, are each this list.
   * A picked row wears the selected wash, as the list's pill marks a single
   * pick (several may be picked, so each row carries its own); no tick.
   * The rows are drawn in place as the surface opens: the surface's own
   * entrance is the one motion (a rise per row read as the list shifting).
   */
  import { IconAdd as Add } from "#lib/icons.js";
  import type { MachineItem } from "./ns-types";

  let {
    machines,
    selected,
    ontoggle,
    onconnect,
  }: {
    machines: MachineItem[];
    selected: string[];
    ontoggle: (id: string) => void;
    /** Connect a machine… was pressed: its holder closes and opens Add machine. */
    onconnect: () => void;
  } = $props();
  const presenceOf = (row: MachineItem) => {
    if (!row.online) {
      return "off";
    }
    return row.load === spawnWords.machines.idle ? "online" : "away";
  };
  /**
   * A chosen row beside a chosen neighbour squares the corners they share,
   * so a run of chosen machines reads as one block; every other corner is
   * the row's own (The Concentric Rule).
   */
  const joins = (index: number, on: boolean) => ({
    "data-join-up":
      (on && index > 0 && selected.includes(machines[index - 1].id)) ||
      undefined,
    "data-join-down":
      (on &&
        index < machines.length - 1 &&
        selected.includes(machines[index + 1].id)) ||
      undefined,
  });
</script>

{#each machines as row, index (row.id)}
  {@const on = selected.includes(row.id)}
  <button
    data-slot="row"
    aria-pressed={on}
    class="select-none press-tint relative flex min-h-control-lg w-full items-center gap-space-3 px-space-2 py-space-2 text-start text-tx transition-[background-color,border-radius] duration-(--duration-base) ease-out aria-pressed:bg-ui rounded-xs data-join-up:rounded-t-none data-join-down:rounded-b-none disabled:cursor-not-allowed disabled:opacity-50 motion-safe:transition-[background-color,border-radius,transform]"
    data-fh="1"
    data-machine-id={row.id}
    disabled={!row.online}
    onclick={() => ontoggle(row.id)}
    {...joins(index, on)}
    type="button"
  >
    <MachineRow
      hue={row.hue}
      icon={row.icon}
      ink={on}
      meta={[row.os, row.load, row.place]}
      name={row.name}
      presence={presenceOf(row)}
    />
  </button>
{/each}
{#if !machines.some((row) => row.online)}
  <!-- Illustrated, meaningful, recoverable (L-adbeb0): none checked in, or
       every one offline; its way on is Connect a machine. -->
  <EmptyState
    actionSize="sm"
    primary={{ label: spawnWords.machines.connect, onclick: onconnect }}
    scene="machines"
    title={machines.length
      ? spawnWords.machines.noneOnline
      : spawnWords.machines.noneCheckedIn}
  />
{:else}
  <div
    data-slot="divider"
    class="mx-space-1 my-space-1 border-t border-ui"
  ></div>
  <button
    data-slot="row"
    data-add
    class={menuItemVariants({
      class:
        "select-none press-tint relative flex h-control-lg w-full items-center gap-space-3 px-space-2 py-space-2 text-start text-tx-2 hover:text-tx disabled:cursor-not-allowed disabled:opacity-50",
    })}
    data-fh="1"
    data-menu-item
    onclick={onconnect}
    type="button"
  >
    <span data-slot="tile" class={iconTileVariants({ empty: true })}
      ><Add class="size-icon-16" /></span
    >
    <span class="type-label">{spawnWords.machines.connect}</span>
  </button>
{/if}
