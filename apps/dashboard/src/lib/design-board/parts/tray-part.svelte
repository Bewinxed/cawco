<script lang="ts" module>
  import { seedParts } from "./fleet";

  // The parts' fleet, once a page (fleet.ts).
  seedParts();
</script>

<script lang="ts">
  /**
   * The delegate tray on the parts page: the real tray (DelegateTray) on
   * its row over the real composer, at the foot of a conversation's ground,
   * light beside dark. Its chips are the asking session's three delegates
   * (fleet.ts): one at work, one asking me to run a command, and one done,
   * whose chip holds for its six seen seconds and goes, as it does in the
   * app. It reports again each time the tray mounts.
   */
  import Composer from "#lib/cawco/transcript/Composer.svelte";
  import { ComposerDraft } from "#lib/cawco/transcript/composer-draft.svelte.js";
  import { composerFleet } from "#lib/cawco/transcript/composer-fleet.js";
  import { reportAgain, SESSIONS } from "./fleet";
  import SchemePair from "./SchemePair.svelte";

  const frame = $props.id();
  /** Each pane's own draft, empty. */
  const drafts = { light: new ComposerDraft(), dark: new ComposerDraft() };
  // The finished delegate reports again as the tray mounts.
  reportAgain();

  /** A press the fixture answers with nothing: sending is the conversation's. */
  const nothing = () => undefined;
</script>

<SchemePair>
  {#snippet children(scheme)}
    <div class="relative h-56 min-w-0 overflow-clip bg-bg contain-layout">
      <div class="pointer-events-none absolute inset-0 z-1">
        <Composer
          agentName="Claude Code"
          draft={drafts[scheme]}
          fleet={composerFleet}
          onstop={nothing}
          onsubmit={nothing}
          showing={`parts-tray-${frame}-${scheme}`}
          trayRows={[
            {
              delegatesOf: SESSIONS.asking,
              id: `parts-tray-${frame}-${scheme}`,
            },
          ]}
        />
      </div>
    </div>
  {/snippet}
</SchemePair>
