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
   * - `away`: the rail put away, the toggle alone in its glass in the
   *   shell's corner: the desk's collapsed sidebar.
   * - `sheet`: a phone, the sidebar open as its sheet from the leading edge
   *   over its scrim, drawn in place (the portal off) in a phone-wide box
   *   that holds its fixed surface (`contain: layout`).
   *
   * The sidebar's context is provided here as the Shell provides it. Every
   * press does what it does in the app, the stage's navigation stubbed.
   */
  import * as Sheet from "#lib/components/ui/sheet/index.js";
  import { setSidebar } from "#lib/components/ui/sidebar/context.svelte.js";
  import RailToggle from "./RailToggle.svelte";
  import Sidebar from "./Sidebar.svelte";

  let {
    at,
  }: {
    /** Where the sidebar stands: the desk's rail, put away, or the phone's sheet. */
    at: "desk" | "away" | "sheet";
  } = $props();

  /** The rail is put away: where the story stands it, until the toggle is pressed. */
  let away = $derived(at === "away");

  setSidebar({
    open: () => !away,
    setOpen: (open) => {
      away = !open;
    },
  });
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
      away ? "h-top-bar" : "h-190",
    ]}
    data-slot="shell"
    style:--frame-w="calc(var(--spacing-rail) + var(--spacing-board-column))"
  >
    {#if !away}
      <aside
        class="flex w-rail min-w-0 flex-none border-e border-e-ui bg-bg"
        data-slot="rail"
      >
        <Sidebar narrow={false} toggleRoom />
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
