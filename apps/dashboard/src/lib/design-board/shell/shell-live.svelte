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
  import {
    CODE_FACES,
    type CodeFaceName,
    FACES,
    type FaceName,
    ROUNDNESS,
    type Roundness,
    TITLE_WEIGHTS,
    type TitleWeight,
  } from "./type-faces";

  // Each dial's prop takes the product's own value by default: the stage
  // can hand a dial's arg over as undefined, and an undefined step wrote
  // an invalid length into the sidebar's room.
  let {
    open = "conversation",
    railPadX = "space-2",
    railPadY = "space-1",
    bodyFace = "Timeless Sans",
    titleFace = "Timeless Sans",
    roundness = "Friendly",
    titleWeight = "SemiBold",
    codeFace = "Fragment Mono",
  }: {
    /** What the pane shows: a conversation in front, or caw-landing's page. */
    open?: "conversation" | "project";
    /** The room beside each part of the sidebar's rows: a step of the spacing ladder. */
    railPadX?: SpaceStep;
    /** The room above and below each part of the sidebar: a step of the spacing ladder. */
    railPadY?: SpaceStep;
    /** The words' face: every role but the titles. */
    bodyFace?: FaceName;
    /** The titles' face: the title and figure roles. */
    titleFace?: FaceName;
    /** Allo's roundness, wherever it is put. */
    roundness?: Roundness;
    /** An Allo title's weight. */
    titleWeight?: TitleWeight;
    /** The code's face: the code role, code and pre. */
    codeFace?: CodeFaceName;
  } = $props();

  const titleAllo = $derived(FACES[titleFace] === "allo");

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

<!-- A desk's screen: the shell a desk window tall, in the faces the dials
     put to its words and titles (theme.css `data-face-body`,
     `data-face-title`). -->
<div
  class="relative h-225 w-full overflow-clip contain-strict"
  data-face-body={FACES[bodyFace]}
  data-face-title={FACES[titleFace]}
  data-face-code={CODE_FACES[codeFace]}
  style:--spacing-rail-pad-x="var(--spacing-{railPadX})"
  style:--spacing-rail-pad-y="var(--spacing-{railPadY})"
  style:--allo-round={ROUNDNESS[roundness]}
  style:--type-title-weight={titleAllo ? TITLE_WEIGHTS[titleWeight] : undefined}
>
  <div class="absolute inset-0 [&_[data-slot=shell]]:h-full!">
    <Shell>
      {#snippet children()}{/snippet}
    </Shell>
  </div>
</div>
