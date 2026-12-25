<script lang="ts">
  /**
   * A conversation in the app's shell, whose connection comes and goes: the
   * real Shell (its rail, tabs and band), the conversation's pane and the
   * composer docked over it, on the page's own client and socket. The hub it
   * stands on is its story's (connection-hub-fixture.ts), stood before this mounts;
   * nothing of the connection is held or drawn here.
   */
  import { fleetPane } from "../preview/fleet-pane.svelte";
  import { setPaneFleet } from "../preview/pane-fleet";
  import Shell from "../Shell.svelte";

  // What the app's layout gives the pages under it: the fleet a preview reads.
  setPaneFleet(fleetPane);
</script>

<!-- The frame is the window: the shell fills it, below the room the stage's
     floating head takes over the window's top (`--stage-room`). -->
<div
  class="flex h-dvh w-dvw min-w-0 contain-layout [&_[data-slot=app-shell]]:top-stage-room [&_[data-slot=app-shell]]:h-stage-window"
>
  <Shell>
    {#snippet children()}{/snippet}
  </Shell>
</div>
