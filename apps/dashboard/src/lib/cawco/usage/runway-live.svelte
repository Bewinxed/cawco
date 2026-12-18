<script lang="ts" module>
  import { seedSidebar } from "../sidebar-fixture";

  // The fleet the sidebar reads, as the sidebar's own states file seeds it.
  seedSidebar();
</script>

<script lang="ts">
  /**
   * The sidebar's usage meter (usage/Runway) where it ships: the real sidebar at its own
   * width beside the page on a desk, and in the phone's sheet over its
   * scrim (RailSheet). Drawn in place, out of the top layer (`data-layer-frame`).
   * `opened` presses the meter; `alone` draws its row by itself.
   */
  import { BitsConfig } from "bits-ui";
  import { MediaQuery } from "svelte/reactivity";
  import * as Sheet from "#lib/components/ui/sheet/index.js";
  import { DRAWER_QUERY } from "#lib/hooks/is-mobile.svelte.js";
  import { pressShown } from "../fixtures/press-shown";
  import Sidebar from "../Sidebar.svelte";
  import SidebarPart from "../SidebarPart.svelte";
  import Runway from "./Runway.svelte";

  let {
    opened = false,
    alone = false,
  }: {
    /** The meter pressed open on its accounts. */
    opened?: boolean;
    /** The meter's row by itself, at the sidebar's width. */
    alone?: boolean;
  } = $props();

  const drawer = new MediaQuery(DRAWER_QUERY);
  /** Where what the sidebar still portals stands: in the frame. */
  let layer = $state<HTMLElement | null>(null);
</script>

{#if alone}
  <div class="w-rail" data-slot="meter-room">
    <SidebarPart><Runway /></SidebarPart>
  </div>
{:else}
  <div
    data-layer-frame
    class={[
      "relative w-full overflow-clip fold-flat contain-strict",
      // A phone's whole screen, whose foot its bottom sheet stands on.
      drawer.current ? "h-211" : "h-190",
    ]}
    {@attach opened && pressShown("[data-meter]", { pointer: true })}
  >
    {#if layer}
      <BitsConfig defaultPortalTo={layer}>
        {#if drawer.current}
          <Sheet.Root open>
            <Sheet.Content
              class="w-rail-sheet"
              escapeKeydownBehavior="ignore"
              interactOutsideBehavior="ignore"
              onOpenAutoFocus={(event) => event.preventDefault()}
              side="left"
              title="Navigation"
              titleHidden
              trapFocus={false}
            >
              <Sidebar narrow sheet />
            </Sheet.Content>
          </Sheet.Root>
        {:else}
          <div class="flex h-full w-rail">
            <Sidebar narrow={false} />
          </div>
        {/if}
      </BitsConfig>
    {/if}
    <div bind:this={layer}></div>
    <!-- What the frame shows (the states file's crop): the sidebar and the
       room its popover opens in. -->
    <div
      aria-hidden="true"
      class="pointer-events-none absolute inset-y-0 start-0 w-100 max-w-full"
      data-slot="meter-room"
    ></div>
  </div>
{/if}
