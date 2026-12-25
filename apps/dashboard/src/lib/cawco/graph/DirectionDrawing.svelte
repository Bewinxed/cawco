<script lang="ts">
  /**
   * One direction of a design, drawn where a view only shows it (a reply's
   * block, the composer's parked pick): through the decision page's own
   * Preview (decisions/host/Preview.svelte), so it draws from the design's
   * build (core stage-build.ts) as every Preview does, on its way and
   * turned away as every piece outside its page is (FollowedDrawing). The
   * media it reads are what `follow` hears of the design
   * (graph/design-drawing.ts), its frame on the artifact's origin at the
   * direction's states file; it draws the direction's story (else its
   * file's first as the build holds it) with the args the direction sets.
   */
  import { drawnStory } from "@cawco/core/block-stills";
  import { canvasOf, canvasPath, type EmbedShape } from "@cawco/core/stage";
  import Preview from "../decisions/host/Preview.svelte";
  import type {
    AnswerHeard,
    ToldShape,
  } from "../decisions/host/page.svelte.js";
  import type { DesignDrawn } from "./design-drawing";
  import FollowedDrawing from "./FollowedDrawing.svelte";

  let {
    artifact,
    bare,
    path,
    name,
    file,
    args,
    story = null,
    size,
    follow,
    onanswer,
    onstood,
    tell,
    width,
  }: {
    /** The design's artifact id. */
    artifact: string;
    /** It stands with no edge drawn round it. */
    bare?: boolean | undefined;
    /** The design graph's stage page on the artifact's origin (its canvas address), whose spec its frame keeps. */
    path: string;
    /** The direction's name: its well is read by it. */
    name: string;
    /** Its states file, as the canvas names it. */
    file: string;
    /** The args it sets over the story, where the design's directions are arg values over one states file. */
    args?: Record<string, unknown> | undefined;
    /** Its live story; null for the file's first. */
    story?: string | null;
    /** The size it draws at, as the hub knows it: its well stands at it from the first paint, until the design's media are heard. */
    size?: EmbedShape | undefined;
    /** Follows the design: `heard` hears its media as they stand and as they move; returns its stop. */
    follow: (heard: (drawn: DesignDrawn) => void) => () => void;
    /** Its story answered the design's pick, and whether the browser says the person pressed there; none where the pick takes no answer here. */
    onanswer?: AnswerHeard | undefined;
    /** Hears whether it stands drawn. */
    onstood?: ((drawn: boolean) => void) | undefined;
    /** The shape its frame said at rest, kept for the next view of it. */
    tell: (told: ToldShape) => void;
    /** The width it is laid out at, px; none: its story's own window. */
    width?: number | undefined;
  } = $props();
</script>

{#snippet nothing(_value: unknown)}{/snippet}

<FollowedDrawing
  {artifact}
  {bare}
  follow={(heard) =>
    follow((drawn) => {
      // Its frame's address: the artifact's origin at its canvas, cut to the direction's states file.
      heard(
        "media" in drawn
          ? {
              media: {
                ...drawn.media,
                embed: `${drawn.origin}${canvasPath([file], canvasOf(path).spec)}`,
              },
            }
          : drawn
      );
    })}
  {name}
  {onanswer}
  {onstood}
  {size}
  {tell}
>
  {#snippet children(media)}
    <Preview
      props={{
        artifact,
        stories: [drawnStory({ file, story }, media?.build)],
        ...(args ? { args: $state.snapshot(args) } : {}),
        ...(width === undefined ? {} : { width }),
      }}
      renderNode={nothing}
    />
  {/snippet}
</FollowedDrawing>
