<script lang="ts" module>
  import { page } from "$app/state";

  // The fleet board is the page in front: Home stands where no tab is.
  Object.assign(page, {
    url: new URL(
      "/session",
      globalThis.location?.origin ?? "http://localhost/"
    ),
  });
</script>

<script lang="ts">
  /**
   * Home with no machine yet, in the app's shell (Shell, the real one): on
   * a phone the home page, on a desk the detail area beside the rail, each
   * drawing the machines guide (MachinesEmpty) as it ships, over a fleet
   * with its projects and no machine, which the story's `beforeEach` writes
   * (HomeNoMachine.stories.ts). The guide's block stands as One measure,
   * centred in its room as his pin asked ("CENTERED container, centered
   * illustration, left aligned copy"): the picture centred over the 60ch
   * measure, the words and the ways on its start edge. Written here over
   * the kit's EmptyState by its slots for the shaping; the build moves it
   * into EmptyState itself and DESIGN.md's Empty states line.
   */
  import Shell from "#lib/cawco/Shell.svelte";

  let {
    again = 0,
  }: {
    /** Start over: the guide drawn again. */
    again?: number;
  } = $props();
</script>

<div class="flex h-dvh w-dvw min-w-0 [&_[data-slot=empty-measure]]:mx-auto">
  {#key again}
    <Shell homePage>
      {#snippet children()}{/snippet}
    </Shell>
  {/key}
</div>
