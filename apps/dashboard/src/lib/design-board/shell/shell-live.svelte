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

  let {
    open,
    railPadX,
    railPadY,
  }: {
    /** What the pane shows: a conversation in front, or caw-landing's page. */
    open: "conversation" | "project";
    /** The room beside each part of the sidebar's rows, in px; none: the token's. */
    railPadX?: number;
    /** The room above and below each part of the sidebar, in px; none: the token's. */
    railPadY?: number;
  } = $props();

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

<!-- A desk's screen: the shell a desk window tall. -->
<div
  class="relative h-225 w-full overflow-clip contain-strict"
  style:--spacing-rail-pad-x={railPadX === undefined
    ? undefined
    : `${railPadX}px`}
  style:--spacing-rail-pad-y={railPadY === undefined
    ? undefined
    : `${railPadY}px`}
>
  <div class="absolute inset-0 [&_[data-slot=shell]]:h-full!">
    <Shell>
      {#snippet children()}{/snippet}
    </Shell>
  </div>
</div>
