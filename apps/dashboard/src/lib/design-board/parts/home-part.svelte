<script lang="ts" module>
  import { seedParts } from "./fleet";

  // The parts' fleet, once a page (fleet.ts).
  seedParts();
</script>

<script lang="ts">
  /**
   * Home on the parts page: the real home (Home) in the shell's content, as
   * the session surface holds it, over the fleet (fleet.ts): on a desk the
   * fleet beside the rail (its status line, the limits and each machine),
   * on a phone its status line, the limits and every session in Recent.
   * Home with no machine is home-empty-part's.
   */
  import Home from "#lib/cawco/home/Home.svelte";
  import { screenLine } from "#lib/platform/screen-line.svelte.js";
  import PartFrame from "./PartFrame.svelte";
</script>

<PartFrame>
  <!-- The shell's content: its ground, a screen's height, the page
         scrolling inside it as the shell's main does. -->
  <div
    class="flex h-190 max-h-dvh min-w-0 flex-col overflow-y-auto fold-room-0 overscroll-contain ground-here contain-layout"
    data-slot="shell-content"
  >
    <!-- Wide past the app's narrow line, as the session surface draws it
         (SessionSurface `homePage`): a desk's Home is the fleet beside the
         rail, a phone's the Recent page with Start session at its foot. -->
    <Home variant="page" wide={screenLine.narrow === false} />
  </div>
</PartFrame>
