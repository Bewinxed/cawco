<script lang="ts" module>
  import { seedParts } from "./fleet";

  // The parts' fleet, once a page (fleet.ts).
  seedParts();
</script>

<script lang="ts">
  /**
   * Caw on the parts page, where the real Shell stands him at the frame's
   * width (shell-screen.svelte): on a desk his floating panel
   * (CawDeskPanel); under the drawer's line his card (CawPanel) under the
   * top bar's glass; each pressed open from his head (NeedsCaw) as a person
   * opens it. Both read
   * the fleet's live feed (caw-feed.svelte.ts). The Shell is one to a page,
   * so the story draws one, in the scheme the graph sets.
   */
  import ShellScreen from "#lib/cawco/fixtures/shell-screen.svelte";
</script>

<ShellScreen opens={'[data-glass-opens="caw"]'} />
