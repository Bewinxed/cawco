<script lang="ts">
  /**
   * Fleet's Machines section as Home draws it on a desk (home/Home.svelte):
   * its heading over the list, reading the fleet its story wrote into the
   * stores.
   */
  import MachinesList from "./MachinesList.svelte";
</script>

<section
  aria-label="Machines"
  class="flex flex-col gap-items px-inset py-inset"
>
  <h2 class="m-0 px-items type-label text-tx">Machines</h2>
  <MachinesList />
</section>
