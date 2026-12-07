<script lang="ts" module>
  import { seedParts } from "./fleet";

  // The parts' fleet, once a page (fleet.ts).
  seedParts();
</script>

<script lang="ts">
  /**
   * The New Session dialog: the real popover (on a phone its bottom sheet)
   * over the parts' fleet, its machines, projects and harnesses.
   */
  import NewSessionFrame from "./new-session-frame.svelte";
  import PartFrame from "./PartFrame.svelte";
</script>

<PartFrame>
  <NewSessionFrame />
</PartFrame>
