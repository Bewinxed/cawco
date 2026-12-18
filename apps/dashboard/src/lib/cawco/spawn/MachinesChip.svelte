<script lang="ts">
  import { spawnWords } from "@cawco/core/words/spawn";
  import { chipVariants } from "#lib/components/ui/chip/index.js";
  /**
   * Machines chip + popover (§1.4, §2.5): the machine list (MachineList),
   * whose "Connect a machine…" closes the popover and opens Add machine
   * (connect/), focus coming back to the chip as it closes. With no machine
   * picked, the one pick Start waits on, the chip leads with the needs-you
   * mark (DESIGN.md, Status: `needs` waits on you).
   */
  import {
    IconChevronDown as Down,
    IconServerSquare as Server,
  } from "#lib/icons.js";
  import { connect } from "../connect/installs.svelte";
  import MachineList from "./MachineList.svelte";
  import NeedsDot from "./NeedsDot.svelte";
  import NsPopover from "./NsPopover.svelte";
  import type { MachineItem } from "./ns-types";

  let {
    machines,
    selected,
    open,
    onchange,
    ontoggle,
    pressed = false,
  }: {
    machines: MachineItem[];
    selected: string[];
    open: boolean;
    onchange: (open: boolean) => void;
    ontoggle: (id: string) => void;
    /**
     * Start was pressed (NewSessionForm `pressed`): with no machine picked
     * the chip then reads failed, beside the foot's line saying why. Before
     * a press its needs-you mark asks for the pick.
     */
    pressed?: boolean;
  } = $props();
  const picked = $derived(machines.filter((row) => selected.includes(row.id)));
  const label = $derived.by(() => {
    if (picked.length === 0) {
      return spawnWords.machines.select;
    }
    return picked.length === 1
      ? picked[0].name
      : spawnWords.machines.count(picked.length);
  });
  /** Add machine, its focus coming back to this chip as it closes. */
  function addMachine() {
    onchange(false);
    connect.openNew(
      document.querySelector<HTMLElement>(
        '[aria-controls="session-machines-popover"]'
      )
    );
  }
</script>

<NsPopover
  id="session-machines"
  label={spawnWords.machines.chip(label)}
  {onchange}
  {open}
  rows="[data-fh]"
  triggerClass={chipVariants({
    variant: "setting",
    tone: pressed && picked.length === 0 ? "fail" : undefined,
    // Never wider than its row: a long name ends in its ellipsis.
    class: "min-w-0",
  })}
>
  {#snippet trigger()}
    {#if picked.length === 0}
      <NeedsDot failed={pressed} />
    {:else}
      <Server class="text-label-cyan" />
    {/if}
    <span data-slot="chip-label">{label}</span>
    <Down data-slot="chevron" />
  {/snippet}
  <MachineList {machines} onconnect={addMachine} {ontoggle} {selected} />
</NsPopover>
