<script lang="ts" module>
  import { seedParts } from "./fleet";

  // The parts' fleet, once a page (fleet.ts).
  seedParts();
</script>

<script lang="ts">
  /**
   * Home on the parts page: the real home (Home, the phone's home page and
   * a desk's board) in the shell's content, as the session surface holds
   * it, light beside dark, over the fleet (fleet.ts): its status line and
   * every session in Recent. Home with no machine is home-empty-part's.
   */
  import Home from "#lib/cawco/home/Home.svelte";
  import SchemePair from "./SchemePair.svelte";
</script>

<SchemePair>
  {#snippet children()}
    <!-- The shell's content: its ground, a screen's height, the page
         scrolling inside it as the shell's main does. -->
    <div
      class="flex h-190 max-h-dvh min-w-0 flex-col overflow-y-auto overscroll-contain bg-(--ground) contain-layout"
      data-slot="shell-content"
    >
      <Home variant="page" />
    </div>
  {/snippet}
</SchemePair>
