<script lang="ts" module>
  import { seedParts } from "./fleet";

  // The parts' fleet, once a page (fleet.ts).
  seedParts();
</script>

<script lang="ts">
  /**
   * Caw on the parts page, where the real Shell stands him at the frame's
   * width (shell-screen.svelte): on a desk his column (CawColumn), the Shell's
   * trailing column on the page's ground beside the pane; under the
   * drawer's line his panel (CawPanel) hung open from the top bar's glass,
   * pressed open from his head (NeedsCaw) as a person opens it. Both read
   * the fleet's live feed (caw-feed.svelte.ts). The Shell is one to a page,
   * so the story draws one, in the scheme the graph sets.
   */
  import ShellScreen from "#lib/cawco/fixtures/shell-screen.svelte";
</script>

<ShellScreen opens={'[data-glass-opens="caw"]'} />
