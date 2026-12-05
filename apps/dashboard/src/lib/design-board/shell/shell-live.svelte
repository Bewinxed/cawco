<script lang="ts" module>
  import { SESSIONS, seedParts } from "../parts/fleet";

  // The parts' fleet, once a page (fleet.ts): four projects, studio-mac and
  // build-box online with nimbus-build-02 away, a session in every state.
  seedParts();
</script>

<script lang="ts">
  /**
   * CawCo's own screen, the real Shell mounted whole over the parts' fleet
   * at a desk's height: the top bar, the sidebar, the pane and Caw's
   * column. `open` names what stands in the pane: a conversation, three
   * more beside it as tabs, or a project's page in its tab. Every press
   * does what it does in the app, the stage's navigation stubbed.
   */
  import { untrack } from "svelte";
  import Shell from "#lib/cawco/Shell.svelte";
  import { workspace } from "#lib/cawco/workspace/workspace.svelte.js";
  import type { SpaceStep } from "./space-steps";
  import { FONT_SETS, type FontSet } from "./type-faces";

  // Each dial's prop takes the product's own value by default: the stage
  // can hand a dial's arg over as undefined, and an undefined step wrote
  // an invalid length into the sidebar's room.
  let {
    open = "conversation",
    railPadX = "space-2",
    railPadY = "space-1",
    fontSet = "Timeless Sans + Fragment Mono · today's set",
  }: {
    /** What the pane shows: a conversation in front, or caw-landing's page. */
    open?: "conversation" | "project";
    /** The room beside each part of the sidebar's rows: a step of the spacing ladder. */
    railPadX?: SpaceStep;
    /** The room above and below each part of the sidebar: a step of the spacing ladder. */
    railPadY?: SpaceStep;
    /** The faces of the words, the titles and the code, as one set. */
    fontSet?: FontSet;
  } = $props();

  const faces = $derived(FONT_SETS[fontSet]);

  $effect.pre(() => {
    const showing = open;
    untrack(() => {
      for (const id of [SESSIONS.asking, SESSIONS.unread, SESSIONS.long]) {
        workspace.reveal(id);
      }
      if (showing === "project") {
        workspace.openProject("p-landing");
      } else {
        workspace.reveal(SESSIONS.working);
      }
    });
  });
</script>

<!-- A desk's screen: the shell a desk window tall, in the font set the dial
     picks (theme.css `data-face-body`, `data-face-title`,
     `data-face-code`, `data-face-meta`). -->
<div
  class="relative h-225 w-full overflow-clip contain-strict"
  data-face-body={faces.body}
  data-face-title={faces.title}
  data-face-code={faces.code}
  data-face-meta={faces.meta}
  style:--spacing-rail-pad-x="var(--spacing-{railPadX})"
  style:--spacing-rail-pad-y="var(--spacing-{railPadY})"
>
  <div class="absolute inset-0 [&_[data-slot=shell]]:h-full!">
    <Shell>
      {#snippet children()}{/snippet}
    </Shell>
  </div>
</div>
