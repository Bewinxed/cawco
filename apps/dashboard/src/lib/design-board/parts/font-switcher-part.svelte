<script lang="ts" module>
  import { workspace } from "#lib/cawco/workspace/workspace.svelte.js";
  import { SESSIONS, seedParts } from "./fleet";

  // The parts' fleet, once a page (fleet.ts), a conversation open in front
  // with three more as tabs, as a person keeps them.
  seedParts();
  for (const id of [SESSIONS.asking, SESSIONS.unread, SESSIONS.long]) {
    workspace.reveal(id);
  }
  workspace.reveal(SESSIONS.working);
</script>

<script lang="ts">
  /**
   * The whole screen with the rail's Font menu in its settings, to flip the
   * font set and see every part turn (lib/platform/font-set.svelte.ts); the
   * stories' preview links the set in use (.storybook/preview.ts).
   */
  import Shell from "#lib/cawco/Shell.svelte";
</script>

<!-- A desk's screen: the shell a desk window tall, never the window's own
     height. -->
<div class="relative h-225 w-full overflow-clip fold-flat contain-strict">
  <div class="absolute inset-0 [&_[data-slot=app-shell]]:h-full!">
    <Shell>
      {#snippet children()}{/snippet}
    </Shell>
  </div>
</div>
