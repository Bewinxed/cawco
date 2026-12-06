<script lang="ts" module>
  import { seedSidebar } from "./sidebar-fixture";

  // The fleet, written once a page into the stores the sidebar reads, as
  // the hub's first read would write them: every frame of the sidebar, on
  // its states file's graph and on the design board, draws the same fleet.
  seedSidebar();
</script>

<script lang="ts">
  /**
   * The app's sidebar as it ships, fed a fleet shaped like the product's
   * (sidebar-fixture.ts), where the real shell stands it:
   *
   * - `desk`: the real Shell's rail (DeskRail, Sidebar) at its default
   *   width on the page's ground, the desk's sidebar toggle over its brand
   *   row (RailToggle), the frame cut to the rail's corner of the screen.
   * - `away`: the same Shell with the rail put away (its `railHidden`): the
   *   toggle in the bar's corner, the bar hosting the conversation's tabs.
   * - `sheet`: a phone, the sidebar open as its sheet from the leading edge,
   *   as the Shell opens it under the drawer's line, drawn in place (the
   *   portal off) in a phone-wide box that holds its fixed surface
   *   (`contain: layout`).
   *
   * Every press does what it does in the app, the stage's navigation
   * stubbed.
   */
  import * as Sheet from "#lib/components/ui/sheet/index.js";
  import Shell from "./Shell.svelte";
  import Sidebar from "./Sidebar.svelte";
  import { idOf } from "./sidebar-fixture";
  import { workspace } from "./workspace/workspace.svelte.js";

  let {
    at,
  }: {
    /** Where the sidebar stands: the desk's rail, put away, or the phone's sheet. */
    at: "desk" | "away" | "sheet";
  } = $props();

  // The conversation open in front and two more beside it, as the bar
  // hosts them.
  for (const n of [2, 4, 1]) {
    workspace.reveal(idOf(n));
  }
</script>

{#if at === "sheet"}
  <!-- A phone's screen: 390 wide, as the graph's phone width. -->
  <div
    class="relative h-190 w-97.5 max-w-full overflow-clip bg-(--ground) contain-layout"
    data-level="0"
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
  <!-- The screen's leading corner: the real Shell laid out a desk wide
       (`container-desk`), the frame showing the rail and the page's start
       beside it, or the bar's corner with the rail put away. -->
  <div
    class={[
      "relative w-(--frame-w) max-w-full overflow-clip contain-strict",
      at === "away" ? "h-(--away-h)" : "h-190",
    ]}
    style:--frame-w="calc(var(--spacing-rail) + var(--spacing-board-column))"
    style:--away-h="calc(var(--spacing-top-bar) + var(--spacing-space-8))"
  >
    <div
      class="absolute inset-y-0 start-0 h-190 w-(--container-desk) [&_[data-slot=shell]]:h-full!"
    >
      <Shell railHidden={at === "away"}>
        {#snippet children()}{/snippet}
      </Shell>
    </div>
  </div>
{/if}
