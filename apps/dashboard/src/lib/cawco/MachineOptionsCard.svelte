<script lang="ts">
  /** A decision's drawing: the machines card (ShellCards), and on a phone, whose sidebar lists the machines, its problems alone in a sheet. */
  import MachineProblems from "./MachineProblems.svelte";
  import MachinesList from "./MachinesList.svelte";
  import OpenedCard from "./OpenedCard.svelte";

  let {
    phone,
    room,
  }: {
    phone: boolean;
    /** The frame has the room beside the sidebar the card takes in the app; without it, the card is as wide as the sidebar. */
    room: boolean;
  } = $props();
</script>

<OpenedCard
  card="machines"
  dialog={{ bodyPad: "flush" }}
  label="Machines"
  popover={{
    height: "available",
    pad: "none",
    width: room ? "wide" : "narrow",
  }}
  sheet={phone}
>
  <div class="my-inside">
    {#if phone}
      <MachineProblems edges />
    {:else}
      <MachinesList edges />
    {/if}
  </div>
</OpenedCard>
