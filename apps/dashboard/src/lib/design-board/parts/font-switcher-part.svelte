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
   * font set and see every part turn (lib/platform/font-set.svelte.ts). The
   * canvas page is not the app's own (app.html links the picked set's
   * sheet there), so this links the set in use the way app.html does, once,
   * and the menu's pick swaps it as it does in the app.
   */
  import Shell from "#lib/cawco/Shell.svelte";
  import { FACE_SHEETS } from "#lib/platform/face-sheets.js";
  import { FACE_SHEET_ID, fontSet } from "#lib/platform/font-set.svelte.js";

  $effect(() => {
    if (document.getElementById(FACE_SHEET_ID)) {
      return;
    }
    const sheet = document.createElement("link");
    sheet.id = FACE_SHEET_ID;
    sheet.rel = "stylesheet";
    sheet.href = FACE_SHEETS[fontSet.current];
    document.head.append(sheet);
  });
</script>

<!-- A desk's screen: the shell a desk window tall, never the window's own
     height. -->
<div class="relative h-225 w-full overflow-clip contain-strict">
  <div class="absolute inset-0 [&_[data-slot=shell]]:h-full!">
    <Shell>
      {#snippet children()}{/snippet}
    </Shell>
  </div>
</div>
