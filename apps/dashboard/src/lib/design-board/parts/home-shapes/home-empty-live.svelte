<script lang="ts">
  /**
   * Home with no machine yet, in the app's shell (Shell, the real one): on
   * a phone the home page, on a desk the detail area beside the rail, each
   * drawing the machines guide (MachinesEmpty) as it ships, over a fleet
   * with its projects and no machine, which the story's `beforeEach` writes
   * (HomeEmptyMeasure.stories.ts). The guide's block is placed as he
   * picked (One measure, ask_90af9aad): centred in its room as his pin
   * asked ("CENTERED container, centered illustration, left aligned
   * copy"), the picture centred over the 60ch measure, the words and the
   * ways on the measure's start edge. Written here over the kit's
   * EmptyState by its slots for the shaping; the build moves it into
   * EmptyState itself and DESIGN.md's Empty states line.
   */
  import Shell from "#lib/cawco/Shell.svelte";

  let {
    again = 0,
  }: {
    /**
     * The graph's dials set the shapes' situation on every direction: with
     * no machine nothing waits on anyone, so `waiting` changes nothing here,
     * and Start over draws the guide again.
     */
    waiting?: "all" | "one" | "none";
    again?: number;
  } = $props();
</script>

<div class="flex h-dvh w-dvw min-w-0 [&_[data-slot=empty-measure]]:mx-auto">
  {#key again}
    <Shell>
      {#snippet children()}{/snippet}
    </Shell>
  {/key}
</div>
