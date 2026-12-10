<script lang="ts" module>
  import { seedParts } from "./fleet";

  // The parts' fleet, once a page (fleet.ts).
  seedParts();
</script>

<script lang="ts">
  /**
   * The delegate tray of a session whose task attempts its project's
   * Advisor checks before they land (hub acceptance-check.ts): the real
   * tray (DelegateTray) over the real composer. One
   * attempt is being checked, one fixes the criterion its check found
   * unmet, one is still at work (fleet.ts `CHECKED`).
   */
  import Composer from "#lib/cawco/transcript/Composer.svelte";
  import { ComposerDraft } from "#lib/cawco/transcript/composer-draft.svelte.js";
  import { composerFleet } from "#lib/cawco/transcript/composer-fleet.js";
  import { CHECKED } from "./fleet";
  import PartFrame from "./PartFrame.svelte";

  const frame = $props.id();
  /** The composer's draft, empty. */
  const draft = new ComposerDraft();

  /** A press the fixture answers with nothing: sending is the conversation's. */
  const nothing = () => undefined;
</script>

<PartFrame>
  <div class="relative h-56 min-w-0 overflow-clip ground-here contain-layout">
    <div class="pointer-events-none absolute inset-0 z-1">
      <Composer
        agentName="Claude Code"
        {draft}
        fleet={composerFleet}
        onstop={nothing}
        onsubmit={nothing}
        showing={`parts-checked-${frame}`}
        trayRows={[
          {
            delegatesOf: CHECKED.asker,
            id: `parts-checked-${frame}`,
          },
        ]}
      />
    </div>
  </div>
</PartFrame>
