<script lang="ts" module>
  import { seedParts } from "./fleet";

  // The parts' fleet, once a page (fleet.ts).
  seedParts();
</script>

<script lang="ts">
  /**
   * The delegate tray on the parts page: the real tray (DelegateTray) on
   * its row over the real composer, at the foot of a conversation's ground,
   * drawn once, in the graph's scheme. Its chips are the asking session's three delegates
   * (fleet.ts): two at work (one has asked its parent to run a command,
   * which waits in the parent's composer, not on its chip) and one done,
   * whose chip holds for its six seen seconds and goes, as it does in the
   * app. It reports again each time the tray mounts.
   */
  import Composer from "#lib/cawco/transcript/Composer.svelte";
  import { ComposerDraft } from "#lib/cawco/transcript/composer-draft.svelte.js";
  import { composerFleet } from "#lib/cawco/transcript/composer-fleet.js";
  import { reportAgain, SESSIONS } from "./fleet";
  import PartFrame from "./PartFrame.svelte";

  const frame = $props.id();
  /** The composer's draft, empty. */
  const draft = new ComposerDraft();
  // The finished delegate reports again as the tray mounts.
  reportAgain();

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
        showing={`parts-tray-${frame}`}
        trayRows={[
          {
            delegatesOf: SESSIONS.asking,
            id: `parts-tray-${frame}`,
          },
        ]}
      />
    </div>
  </div>
</PartFrame>
