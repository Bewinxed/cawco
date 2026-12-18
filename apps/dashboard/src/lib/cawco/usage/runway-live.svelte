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
   * `opened` presses the meter; `alone` draws its row by itself; `look`
   * draws what each account has left, and `pointed` rests a pointer on one.
   */
  import { BitsConfig } from "bits-ui";
  import { untrack } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import * as Sheet from "#lib/components/ui/sheet/index.js";
  import { DRAWER_QUERY } from "#lib/hooks/is-mobile.svelte.js";
  import { pointShown } from "../fixtures/point-shown";
  import { pressShown } from "../fixtures/press-shown";
  import Sidebar from "../Sidebar.svelte";
  import SidebarPart from "../SidebarPart.svelte";
  import * as accounts from "../stores/accounts.svelte";
  import * as board from "../stores/board.svelte";
  import * as limits from "../stores/usage.svelte";
  import * as forecast from "./forecast.svelte";
  import Runway from "./Runway.svelte";
  import type { MeterLook } from "./runway";
  import { type FleetKind, standFleet } from "./runway-fleet";

  let {
    opened = false,
    alone = false,
    fleet,
    look = null,
    pointed = false,
  }: {
    /** The meter pressed open on its accounts. */
    opened?: boolean;
    /** The meter's row by itself, at the sidebar's width. */
    alone?: boolean;
    /** The accounts it stands on, set again as the person steps to another story; none, as the story's own `beforeEach` left them. */
    fleet?: FleetKind;
    /** What each account has left, in place of its five hours. */
    look?: MeterLook | null;
    /** A pointer rests on one account. */
    pointed?: boolean;
  } = $props();

  $effect.pre(() => {
    const kind = fleet;
    if (kind) {
      untrack(() => standFleet(kind, { accounts, board, forecast, limits }));
    }
  });

  const drawer = new MediaQuery(DRAWER_QUERY);
  /** Where what the sidebar still portals stands: in the frame. */
  let layer = $state<HTMLElement | null>(null);
</script>

{#if alone}
  <div class="w-rail" data-slot="meter-room">
    <SidebarPart><Runway {look} /></SidebarPart>
  </div>
{:else}
  <div
    data-layer-frame
    class={[
      "relative w-full overflow-clip fold-flat contain-strict",
      // A phone's whole screen, whose foot its bottom sheet stands on.
      drawer.current ? "h-211" : "h-190",
    ]}
    {@attach opened &&
      pressShown("[data-meter]", { pointer: true, release: true })}
    {@attach pointed &&
      pointShown("[data-meter-bar]:nth-child(2), .dm-lane-reach", 0.05)}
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
              <Sidebar meterLook={look} narrow sheet />
            </Sheet.Content>
          </Sheet.Root>
        {:else}
          <div class="flex h-full w-rail">
            <Sidebar meterLook={look} narrow={false} />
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
    <!-- The sidebar's foot alone, and the room the meter's tip stands in. -->
    <div
      aria-hidden="true"
      class={[
        "pointer-events-none absolute start-0 bottom-0 h-40",
        drawer.current ? "w-rail-sheet" : "w-rail",
      ]}
      data-slot="meter-foot"
    ></div>
  </div>
{/if}
