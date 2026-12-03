<script lang="ts" module>
  import { seedParts } from "./fleet";

  // The parts' fleet, once a page (fleet.ts).
  seedParts();
</script>

<script lang="ts">
  /**
   * The composer on the parts page with its recall wheel up: the real
   * composer (Composer), docked at the foot of a conversation's ground,
   * brought up as a person brings it up, ↑ in the empty field, over what
   * they sent in that conversation (fleet.ts `RECALLED`). Its buttons fold
   * under Send while the wheel is up, Send's glyph the one that shows.
   * Light beside dark.
   */
  import Composer from "#lib/cawco/transcript/Composer.svelte";
  import { ComposerDraft } from "#lib/cawco/transcript/composer-draft.svelte.js";
  import { composerFleet } from "#lib/cawco/transcript/composer-fleet.js";
  import { standOnPane } from "#lib/components/ui/elevated/index.js";
  import { RECALLED } from "./fleet";
  import SchemePair from "./SchemePair.svelte";

  const frame = $props.id();
  const drafts = { light: new ComposerDraft(), dark: new ComposerDraft() };
  /** A press the fixture answers with nothing: sending is the conversation's. */
  const nothing = () => undefined;

  /**
   * Presses ↑ in the empty field once it is laid out, as a person does:
   * the composer brings its wheel up.
   */
  const recall = (node: HTMLElement) => {
    let frameId = requestAnimationFrame(() => {
      frameId = requestAnimationFrame(() => {
        const field = node.querySelector<HTMLElement>("[contenteditable]");
        if (!field) {
          return;
        }
        field.focus();
        field.dispatchEvent(
          new KeyboardEvent("keydown", { bubbles: true, key: "ArrowUp" })
        );
      });
    });
    return () => cancelAnimationFrame(frameId);
  };

  // The pane the part stands in is the session pane (PaneLeaf).
  standOnPane();
</script>

<SchemePair>
  {#snippet children(scheme)}
    <figure class="flex min-w-0 flex-col gap-space-2">
      <div
        class="level-pane relative h-110 min-w-0 overflow-clip bg-(--ground) contain-layout"
        {@attach recall}
      >
        <div class="pointer-events-none absolute inset-0 z-1">
          <Composer
            agentName="Claude Code"
            draft={drafts[scheme]}
            fleet={composerFleet}
            mentionsFrom={RECALLED}
            onstop={nothing}
            onsubmit={nothing}
            recallOf={RECALLED}
            showing={`parts-recall-${frame}-${scheme}`}
          />
        </div>
      </div>
      <figcaption class="text-tx-2 type-meta max-phone:ps-space-4">
        The recall wheel open
      </figcaption>
    </figure>
  {/snippet}
</SchemePair>
