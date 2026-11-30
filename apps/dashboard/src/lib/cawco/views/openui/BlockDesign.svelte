<!--
  A design in a reply's block (BlockPreview's, tsk-599): a component
  artifact of the conversation, framed the way the composer's parked pick
  frames a direction, on the design graph's own stage page at the
  artifact's origin (graph/DirectionStage): no second renderer, the real
  component mounted as the graph's stage mounts it, at the block's width,
  as tall as the stage says it drew. Its files, directions and named
  stories are read off its stage address (core stage.ts `canvasOf`).

  - `frame` names one direction, by its name, or one story, by its export:
    that one alone.
  - Two or more directions and no `frame`: each side by side, its name and
    line under it, with the graph's own pick (graph/DirectionPick), written
    to the artifact's doc as the graph's head writes it, so the head, the
    composer and the block show one pick.
  - Else its one direction, or its first file's first named story.

  Replaced, its block holds no frame: each drawing stands as a box naming
  it, and its directions take no press.
-->
<script lang="ts">
  import type { ChoiceEntry } from "@cawco/core/choices";
  import type { ParkedArtifact, ParkedDirection } from "@cawco/core/parked";
  import type { ArtifactSummary } from "@cawco/core/protocol";
  import { canvasOf } from "@cawco/core/stage";
  import { parkedWords } from "@cawco/core/words/parked";
  import { transcriptWords } from "@cawco/core/words/transcript";
  import { IconArtifactPageLinear } from "#lib/icons.js";
  import DirectionPick from "../../graph/DirectionPick.svelte";
  import DirectionStage from "../../graph/DirectionStage.svelte";
  import { blockMediaHere, type JoinedDesign } from "./block-media";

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
  const uid = $props.id();
  const stage = $derived(design.stage ?? "");
  const canvas = $derived(canvasOf(stage));
  const artifact: ParkedArtifact = $derived({
    id: design.id,
    name: design.name,
    title: design.title,
  });
  /** Each direction as the graph's head lists it, its live story the first it named. */
  const directions = $derived(
    (canvas.spec.directions ?? []).map((one): ParkedDirection => ({
      file: one.file,
      name: one.name,
      line: one.line,
      story: canvas.spec.named?.[one.file]?.[0] ?? null,
    }))
  );
  /** The one drawing it shows; null when its directions stand side by side. */
  const alone = $derived.by((): ParkedDirection | null => {
    const named = canvas.spec.named ?? {};
    if (frame) {
      const direction = directions.find(
        (one) => one.name === frame || one.file === frame
      );
      if (direction) {
        return direction;
      }
      const file =
        Object.entries(named).find(([, stories]) =>
          stories.includes(frame)
        )?.[0] ??
        canvas.files[0] ??
        "";
      return { file, name: design.title, line: "", story: frame };
    }
    if (directions.length >= 2) {
      return null;
    }
    const [first] = directions;
    if (first) {
      return first;
    }
    const file = canvas.files[0] ?? "";
    return {
      file,
      name: design.title,
      line: "",
      story: named[file]?.[0] ?? null,
    };
  });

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
      directions.some((one) => one.file === value)
      ? value
      : null;
  });

  function pick(file: string) {
    refused = joined ? joined.keep("picked", file) : parkedWords.joining;
  }

  const Drawer = $derived(media.pages?.drawer);
</script>

{#snippet drawing(direction: ParkedDirection)}
  {#if media.still}
    <!-- As tall as its name, never a screen's 16:10: a replaced block is
         folded to its first rows (InlineBlock), and an empty screen-sized
         box there left the fold blank, its name below it. -->
    <div
      class="mark-line flex w-full min-w-0 items-center gap-space-2 rounded-md bg-surface-recess px-space-3 py-space-2 text-ink-muted"
      data-slot="design-still"
    >
      <IconArtifactPageLinear class="size-icon-md flex-none" />
      <span class="min-w-0 type-meta wrap-anywhere"
        >{transcriptWords.blockDesignStill(direction.name)}</span
      >
    </div>
  {:else if Drawer}
    <Drawer {direction} />
  {:else}
    <DirectionStage
      {artifact}
      file={direction.file}
      name={direction.name}
      path={stage}
      story={direction.story}
    />
  {/if}
{/snippet}

{#if alone}
  {@render drawing(alone)}
{:else}
  <p class="sr-only" id="{uid}-ask">{design.ask || design.title}</p>
  <DirectionPick
    {artifact}
    {directions}
    {drawing}
    labelledby="{uid}-ask"
    onpick={media.pages && !media.still ? pick : undefined}
    {picked}
    still={media.still}
  />
  {#if refused}
    <p class="mt-space-2 type-meta text-status-fail-ink" role="alert">
      {parkedWords.notKept(refused)}
    </p>
  {/if}
{/if}
