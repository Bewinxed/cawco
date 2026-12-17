<script lang="ts">
  /**
   * Home with no machine on the parts page: the real home (Home) in the
   * shell's content, over a fleet with its projects and
   * no machine, which its story's `beforeEach` writes in a runner of its
   * own (ShellParts.stories.ts): the home guides the reader to add one
   * (MachinesEmpty).
   */
  import Home from "#lib/cawco/home/Home.svelte";
  import { screenLine } from "#lib/platform/screen-line.svelte.js";
  import PartFrame from "./PartFrame.svelte";
</script>

<PartFrame>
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
