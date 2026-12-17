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
   * (sidebar-fixture.ts), in the real Shell at the frame's width
   * (shell-screen.svelte): on a desk the Shell's rail (DeskRail, Sidebar) on
   * the page's ground, its toggle over the brand row (RailToggle); on a
   * phone the Shell's bar with the sidebar opened as its sheet, pressed open
   * from the bar's toggle as a person opens it. `away`: the rail put away
   * (the Shell's `railHidden`), the frame the screen's top band: the toggle
   * in the bar's corner, the bar hosting the conversation's tabs; on a
   * phone the bar alone, the sheet shut. Every press does what it does in
   * the app, the stage's navigation stubbed.
   */
  import ShellScreen from "./fixtures/shell-screen.svelte";
  import { idOf, openInFront } from "./sidebar-fixture";
  import { workspace } from "./workspace/workspace.svelte.js";

  let {
    away = false,
  }: {
    /** The sidebar put away behind its toggle. */
    away?: boolean;
  } = $props();

  openInFront();
  // The conversation open in front and two more beside it, as the bar
  // hosts them.
  for (const n of [2, 4, 1]) {
    workspace.reveal(idOf(n));
  }
</script>

{#if away}
  <ShellScreen
    band="calc(var(--spacing-top-bar) + var(--spacing-space-8))"
    railHidden
  />
{:else}
  <ShellScreen opens={'[data-slot="burger"]'} />
{/if}
