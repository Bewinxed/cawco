<!--
  A design in a reply's block (BlockPreview's, tsk-599): a component
  artifact of the conversation, drawn as the composer's parked pick draws a
  direction (graph/DirectionDrawing): from the design's build, through the
  decision page's own Preview, its frame booting in the same order and
  standing at the size its story draws; the dev server serves only the
  design graph open in a panel. What it draws is read off its stage
  address (core block-stills.ts `designDrawings`):

  - `frame` names one direction, by its name, or one story, by its export:
    that one alone.
  - Two or more directions and no `frame`: the kit's option card, its ask
    heading it, each direction side by side, its name and line under it,
    with the graph's own pick (graph/DirectionPick), written
    to the artifact's doc as the graph's head writes it, so the head, the
    composer and the block show one pick; each direction's open act opens
    the design on its graph in the panel.
  - Directions that are answers of one live story, and no `frame`: that
    story once, in the same card, picked by pressing in it.
  - Else its one direction, or its first file's first named story.

  Replaced, its block holds no frame: each drawing stands as the still the
  hub kept of it as this version was written (KeptStill), and its
  directions are a record, taking no press.
-->
<script lang="ts">
  import { designDrawings, drawingOf } from "@cawco/core/block-stills";
  import type { ChoiceEntry } from "@cawco/core/choices";
  import type { ParkedArtifact, ParkedDirection } from "@cawco/core/parked";
  import type { ArtifactSummary } from "@cawco/core/protocol";
  import { canvasOf } from "@cawco/core/stage";
  import { parkedWords } from "@cawco/core/words/parked";
  import { transcriptWords } from "@cawco/core/words/transcript";
  import type { AnswerHeard } from "../../decisions/host/page.svelte.js";
  import DirectionDrawing from "../../graph/DirectionDrawing.svelte";
  import DirectionPick from "../../graph/DirectionPick.svelte";
  import { blockMediaHere, type JoinedDesign } from "./block-media";
  import KeptStill from "./KeptStill.svelte";

  let {
    design,
    frame = null,
  }: {
    /** The component artifact, as the conversation lists it. */
    design: ArtifactSummary;
    /** One direction by its name, or one story by its export; null for the design whole. */
    frame?: string | null;
  } = $props();

  const media = blockMediaHere();
  const stage = $derived(design.stage ?? "");
  const artifact: ParkedArtifact = $derived({
    id: design.id,
    name: design.name,
    title: design.title,
  });
  /** What it draws (core block-stills.ts): one drawing alone, or its directions side by side. */
  const shown = $derived(designDrawings(stage, design.title, frame));
  const alone = $derived(
    shown.alone && !shown.answered ? (shown.drawings[0] ?? null) : null
  );
  const directions = $derived(shown.answered ?? shown.drawings);
  /** Its directions are there to compare: they stand side by side, and no press picks one. */
  const compared = $derived(canvasOf(stage).spec.pick === "none");

  /** Its doc's picks, as they stand now: the graph's `picked` among them. */
  let choices = $state<Record<string, ChoiceEntry>>({});
  let joined: JoinedDesign | null = null;
  /** Why the last pick here wasn't kept; null once one was. */
  let refused = $state<string | null>(null);

  // Its directions side by side in a live block: its doc joined, so the pick stands as the graph holds it.
  $effect(() => {
    const { pages, still } = media;
    if (alone || still || !pages) {
      return;
    }
    const held = pages.join(design, (next) => {
      choices = next;
    });
    joined = held;
    return () => {
      held.destroy();
      if (joined === held) {
        joined = null;
      }
    };
  });

  const picked = $derived.by(() => {
    const value = choices.picked?.value;
    return typeof value === "string" &&
      !compared &&
      directions.some((one) => one.key === value)
      ? value
      : null;
  });

  function pick(key: string) {
    refused = joined ? joined.keep("picked", key) : parkedWords.joining;
  }

  /** Why the design didn't open in the panel; null once it did. */
  let openRefused = $state<string | null>(null);
  /** A direction's open act: its design on its graph in the panel, as the block's Open in panel opens it. */
  async function openInPanel() {
    if (media.pages) {
      openRefused = await media.pages.open(design);
    }
  }

  const Drawer = $derived(media.pages?.drawer);
</script>

{#snippet drawing(
  direction: ParkedDirection,
  onanswer: AnswerHeard | undefined
)}
  {#if media.still}
    <KeptStill
      artifact={design}
      file={drawingOf(direction)}
      name={direction.name}
    />
  {:else if Drawer}
    <Drawer {direction} />
  {:else if media.pages}
    {const pages = $derived(media.pages)}
    <DirectionDrawing
      args={direction.args}
      artifact={design.id}
      file={direction.file}
      follow={(heard) => pages.follow(design, heard)}
      name={direction.name}
      {onanswer}
      path={stage}
      story={direction.story}
      tell={(told) => pages.tell(design, told)}
    />
  {/if}
{/snippet}

{#if alone}
  {@render drawing(alone, undefined)}
{:else}
  <DirectionPick
    {artifact}
    {directions}
    {drawing}
    onopen={media.pages && !media.still ? openInPanel : undefined}
    onpick={media.pages && !(media.still || compared) ? pick : undefined}
    onunpicked={(why) => {
      refused = why;
    }}
    {picked}
    question={design.ask || design.title}
    still={media.still}
  >
    {#snippet foot()}
      {#if refused}
        <p class="m-0 type-meta text-danger" role="alert">
          {parkedWords.notKept(refused)}
        </p>
      {/if}
      {#if openRefused}
        <p class="m-0 type-meta text-danger wrap-anywhere" role="alert">
          {transcriptWords.blockOpenFailed(design.title, openRefused)}
        </p>
      {/if}
    {/snippet}
  </DirectionPick>
{/if}
