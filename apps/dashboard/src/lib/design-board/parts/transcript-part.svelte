<script lang="ts" module>
  import { seedParts } from "./fleet";

  // The parts' fleet, once a page (fleet.ts).
  seedParts();
</script>

<script lang="ts">
  /**
   * A conversation on the parts page: the real conversation pane
   * (SessionPane: the transcript) and the group's composer docked over its
   * foot, laid out as a group lays them out (PaneLeaf), light beside dark.
   * The conversation is the fleet's asking session (fleet.ts): my messages,
   * the agent's prose and code with a file, a session and a machine in its
   * words, its calls, a thought, a delegate's card, a failed turn, and its
   * Bash ask waiting on me in the composer.
   */
  import { provideMarkdownFleet } from "#lib/cawco/markdown-fleet.js";
  import { liveMarkdown } from "#lib/cawco/markdown-live.js";
  import { fleetPane } from "#lib/cawco/preview/fleet-pane.svelte.js";
  import { setPaneFleet } from "#lib/cawco/preview/pane-fleet.js";
  import SessionPane from "#lib/cawco/SessionPane.svelte";
  import Composer from "#lib/cawco/transcript/Composer.svelte";
  import { composerFleet } from "#lib/cawco/transcript/composer-fleet.js";
  import {
    composerBindings,
    composerOf,
  } from "#lib/cawco/workspace/composer-dock.svelte.js";
  import { standOnPane } from "#lib/components/ui/elevated/index.js";
  import { provideHangLayer } from "#lib/components/ui/hang-card/hang-layer.js";
  import { SESSIONS } from "./fleet";
  import SchemePair from "./SchemePair.svelte";

  // As the app's layout provides them to every pane under it.
  setPaneFleet(fleetPane);
  provideMarkdownFleet(() => liveMarkdown);
  const uid = $props.id();
  const layer = provideHangLayer(uid);

  const ID = SESSIONS.asking;
  const lent = $derived(composerBindings.get(ID));

  // The pane the part stands in is the session pane (PaneLeaf).
  standOnPane();
</script>

<SchemePair>
  {#snippet children()}
    <div
      class="@container/leaf level-pane relative flex h-200 max-h-dvh min-w-0 flex-col overflow-hidden bg-(--ground) contain-layout"
      data-hang-layer={layer.id}
      data-slot="leaf"
    >
      <div
        class="relative flex min-h-0 min-w-0 flex-auto overflow-hidden"
        data-slot="stack"
      >
        <div class="absolute inset-0 flex" data-slot="pane">
          <SessionPane
            active
            browsing={null}
            browsingCwd=""
            browsingHarness="claude"
            focused
            viewId={ID}
            visible
          />
        </div>
      </div>
      {#if lent}
        <!-- The composer's box, as PaneLeaf docks it over the transcript. -->
        <div class="pointer-events-none absolute inset-0 z-1" data-slot="dock">
          <Composer
            fleet={composerFleet}
            {...composerOf(lent)}
            showing={ID}
            trayRows={[
              { delegatesOf: lent.delegatesOf, id: ID, prompts: lent.prompts },
            ]}
          />
        </div>
      {/if}
    </div>
  {/snippet}
</SchemePair>
