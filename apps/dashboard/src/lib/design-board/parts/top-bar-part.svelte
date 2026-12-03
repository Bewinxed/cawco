<script lang="ts" module>
  import { workspace } from "#lib/cawco/workspace/workspace.svelte.js";
  import { SESSIONS, seedParts } from "./fleet";

  // The parts' fleet, once a page (fleet.ts), and three more of its
  // conversations open as tabs beside the one in front, as a person keeps
  // them: the bar hosts them on a desk.
  seedParts();
  for (const id of [SESSIONS.asking, SESSIONS.unread, SESSIONS.long]) {
    workspace.reveal(id);
  }
  workspace.reveal(SESSIONS.working);
</script>

<script lang="ts">
  /**
   * The top bar on the parts page. The bar is the shell's own (Shell.svelte,
   * its `top` header), with no component of its own, so the real shell is
   * mounted whole over the fleet (fleet.ts), a conversation open in front,
   * and the frame shows the screen's top band: the rail's corner and its
   * toggle, the bar hosting the conversation's tabs on a desk, and its glass
   * (Files, Jump, the machines, Caw's head); on a phone the sidebar's toggle
   * and Caw's glass over the conversation's own tab row.
   *
   * The shell is one to a page (its hang layer, its bar's tab columns and
   * the workspace it lays out are the page's), so it is drawn once, in the
   * scheme the graph's View sets, never light beside dark as the other
   * parts are.
   */
  import Shell from "#lib/cawco/Shell.svelte";
</script>

<!-- The screen's top band: the shell a screen tall in a box that shows its
     first rows. It is the shell's own height here, never the window's
     (`h-dvh`, or its floor's inline height). -->
<div
  class="relative h-(--band) w-full overflow-clip bg-bg-2 contain-strict"
  style:--band="calc(var(--spacing-top-bar) * 2 + var(--spacing-space-6))"
>
  <div class="absolute inset-x-0 top-0 h-190 [&_[data-slot=shell]]:h-full!">
    <Shell>
      {#snippet children()}{/snippet}
    </Shell>
  </div>
</div>
