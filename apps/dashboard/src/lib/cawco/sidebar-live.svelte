<script lang="ts" module>
  import { seedSidebar } from "./sidebar-fixture";

  // The fleet, written once a page into the stores the sidebar reads, as
  // the hub's first read would write them: every frame of the sidebar, on
  // its states file's graph and on the design board, draws the same fleet.
  seedSidebar();
</script>

<script lang="ts">
  /**
   * The app's sidebar as it ships (Sidebar.svelte), fed a fleet shaped like
   * the product's (sidebar-fixture.ts), in the corner of the shell that
   * holds it:
   *
   * - `desk`: the rail at its default width beside the page, the desk's
   *   sidebar toggle over its brand row (RailToggle).
   * - `away`: the rail put away, as the shell's top bar stands then: the
   *   toggle in its glass in the shell's corner, and the bar hosting the
   *   conversation's tabs after it (PaneTabs, hosted), on its shelf over
   *   the pane.
   * - `sheet`: a phone, the sidebar open as its sheet from the leading edge
   *   over its scrim, drawn in place (the portal off) in a phone-wide box
   *   that holds its fixed surface (`contain: layout`).
   *
   * Every press does what it does in the app, the stage's navigation
   * stubbed.
   */
  import { provideHangLayer } from "#lib/components/ui/hang-card/hang-layer.js";
  import { Elevated } from "#lib/components/ui/elevated/index.js";
  import * as Sheet from "#lib/components/ui/sheet/index.js";
  import RailToggle from "./RailToggle.svelte";
  import Sidebar from "./Sidebar.svelte";
  import { idOf } from "./sidebar-fixture";
  import PaneTabs from "./workspace/PaneTabs.svelte";
  import type { LeafNode } from "./workspace/workspace.svelte.js";

  let {
    at,
  }: {
    /** Where the sidebar stands: the desk's rail, put away, or the phone's sheet. */
    at: "desk" | "away" | "sheet";
  } = $props();

  /** The rail is put away: where the story stands it, until the toggle is pressed. */
  let away = $derived(at === "away");

  /** The conversation open in front and two more beside it, as the bar hosts them. */
  const drawing = $props.id();
  const leaf = $state<LeafNode>({
    id: `rail-away-${drawing}`,
    t: "l",
    tabs: [idOf(1), idOf(2), idOf(4)],
    active: idOf(1),
  });
  const layer = provideHangLayer(drawing);
</script>

{#if at === "sheet"}
  <!-- A phone's screen: 390 wide, as the graph's phone width. -->
  <div
    class="relative h-190 w-97.5 max-w-full overflow-clip bg-bg-2 contain-layout"
  >
    <Sheet.Root open>
      <Sheet.Content
        class="w-rail-sheet"
        escapeKeydownBehavior="ignore"
        interactOutsideBehavior="ignore"
        onOpenAutoFocus={(event) => event.preventDefault()}
        pad="none"
        portalProps={{ disabled: true }}
        side="left"
        title="Navigation"
        titleHidden
        trapFocus={false}
      >
        <Sidebar narrow onsearch={() => undefined} sheet />
      </Sheet.Content>
    </Sheet.Root>
  </div>
{:else}
  <!-- The shell's corner: the rail on the page's ground, as the Shell lays
       them out (its `rail` aside), the toggle over both. -->
  <div
    class={[
      "relative flex w-(--frame-w) max-w-full overflow-clip bg-bg-2",
      away ? "h-(--away-h) flex-col" : "h-190",
    ]}
    data-hang-layer={layer.id}
    data-slot="shell"
    style:--frame-w="calc(var(--spacing-rail) + var(--spacing-board-column))"
    style:--away-h="calc(var(--spacing-top-bar) + var(--spacing-space-8))"
  >
    {#if away}
      <!-- The top bar hosting the tabs: the toggle's room, then the strip,
           on the shelf (Shell `top`), the pane's ground under it. -->
      <header
        class="flex h-top-bar shrink-0 items-center shelf-hairline"
        data-slot="top"
      >
        <div
          aria-hidden="true"
          class="box-content h-control-md w-control-md flex-none ps-space-2"
          data-slot="rail-show"
        ></div>
        <div class="flex min-w-0 flex-1 self-stretch">
          <PaneTabs hosted {leaf} />
        </div>
      </header>
      <div class="level-pane flex-auto bg-(--ground)"></div>
    {:else}
      <aside
        class="box-content flex w-rail min-w-0 flex-none p-bar-inset pe-0"
        data-slot="rail"
      >
        <Elevated as="div" class="flex min-w-0 flex-1" flush look="panel">
          <Sidebar narrow={false} toggleRoom />
        </Elevated>
      </aside>
    {/if}
    <RailToggle
      {away}
      onclick={() => {
        away = !away;
      }}
    />
  </div>
{/if}
