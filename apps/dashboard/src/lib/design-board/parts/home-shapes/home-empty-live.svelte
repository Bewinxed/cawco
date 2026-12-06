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
   * (HomeNoMachine.stories.ts). Two placements of the guide's block for the
   * owner's pick, both centred in their room as his pin asked ("CENTERED
   * container, centered illustration, left aligned copy"):
   *
   * - `measure`: the picture centred over the 60ch measure, the words and
   *   the ways on the measure's start edge.
   * - `edge`: the picture on that start edge too, so picture and words
   *   share one left edge.
   *
   * Both are written here over the kit's EmptyState by its slots, as a
   * throwaway for the pick; the build moves the picked placement into
   * EmptyState itself and DESIGN.md's Empty states line.
   */
  import Shell from "#lib/cawco/Shell.svelte";

  let {
    edge,
    again = 0,
  }: {
    edge: "measure" | "edge";
    /**
     * The graph's dials set the shapes' situation on every direction: with
     * no machine nothing waits on anyone, so `waiting` changes nothing here,
     * and Start over draws the guide again.
     */
    waiting?: "all" | "asks" | "one" | "none";
    again?: number;
  } = $props();
</script>

<div
  class={[
    "flex h-dvh w-dvw min-w-0 [&_[data-slot=empty-measure]]:mx-auto",
    edge === "edge" && "[&_[data-slot=empty-figure]]:justify-self-start",
  ]}
  data-empty-edge={edge}
>
  {#key again}
    <Shell>
      {#snippet children()}{/snippet}
    </Shell>
  {/key}
</div>
