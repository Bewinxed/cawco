<script lang="ts" module>
  import { seedParts } from "./fleet";

  // The parts' fleet, once a page: nimbus-build-02 is away.
  seedParts();
</script>

<script lang="ts">
  /**
   * The away machine's menu (MachineMenu) open on its row, as a right-click
   * on the machines' list opens it; `ask`: Remove machine picked, the menu
   * itself turned to its question (the kit's AskFirst), the sessions the
   * removal reaches named under its words.
   */
  import { machineLabel } from "@cawco/core/machine-names";
  import MachineMenu from "#lib/cawco/MachineMenu.svelte";
  import { boardStore } from "#lib/cawco/stores/board.svelte.js";
  import { standOnPane } from "#lib/components/ui/elevated/index.js";
  import {
    MachineRow,
    machineHue,
    machineIcon,
  } from "#lib/components/ui/machine-row/index.js";

  let { ask = false }: { ask?: boolean } = $props();

  standOnPane();

  const machine = $derived(
    boardStore.machines.find((one) => one.hostname === "nimbus-build-02")
  );

  /** The menu item named `words`, once the menu has drawn it. */
  const itemNamed = (words: string): HTMLElement | undefined =>
    [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
      (one) => one.textContent?.trim() === words
    );

  let row = $state<HTMLElement>();

  // Asked: Remove machine is picked as soon as the menu has drawn it.
  $effect(() => {
    if (!ask) {
      return;
    }
    const pick = (): boolean => {
      const item = itemNamed("Remove machine…");
      item?.click();
      return !!item;
    };
    if (pick()) {
      return;
    }
    const watch = new MutationObserver(() => {
      if (pick()) {
        watch.disconnect();
      }
    });
    watch.observe(document.body, { childList: true, subtree: true });
    return () => watch.disconnect();
  });
</script>

<!-- Room beside and under the row for the menu and its question. -->
<div class="level-pane h-140 w-120 max-w-full bg-(--ground) p-space-4">
  {#if machine}
    <!-- Open at the row's foot, where a right-click on it puts the menu. -->
    <MachineMenu anchor={row} {machine} open={!!row}>
      <div
        bind:this={row}
        class="flex w-full min-h-space-8 items-center rounded-sm py-space-1 text-tx"
        data-slot="row"
      >
        <MachineRow
          hue={machineHue(2, false)}
          icon={machineIcon(machine.os ?? "")}
          meta={["0 live", "unreachable"]}
          name={machineLabel(machine.hostname)}
          presence="off"
        />
      </div>
    </MachineMenu>
  {/if}
</div>
