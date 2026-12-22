<script lang="ts">
  /**
   * One direction of a design, drawn where a view only shows it (a reply's
   * block, the composer's parked pick): through the decision page's own
   * Preview (decisions/host/Preview.svelte), so it draws from the design's
   * build (core stage-build.ts) with the same frame, boot order (three at
   * once, the nearest the view first) and sizing (as wide and as tall as
   * its story draws) as every Preview. The media it reads are what `follow`
   * hears of the design (graph/design-drawing.ts), its frame on the
   * artifact's origin at the direction's states file; it draws the
   * direction's story (else its file's first as the build holds it) with
   * the args the direction sets. Until the design's media are first heard
   * its well says it is on its way; a design that can't be drawn says why,
   * with Try again. A frame its origin turns away (no pass in this browser
   * yet, `cawco:locked`) has the browser enter that origin once, in a frame
   * of its own off the page that loads nothing of the design's (preview/
   * pass.ts `entryTo`), and the Preview loads again; turned away twice, it
   * says why.
   */
  import { isRecord } from "@cawco/core/is-record";
  import { PREVIEW_LOCKED_MESSAGE } from "@cawco/core/preview/routes";
  import {
    canvasOf,
    canvasPath,
    type EmbedShape,
    fileStoryRef,
  } from "@cawco/core/stage";
  import { BUILT_PATH } from "@cawco/core/stage-build";
  import { setContext } from "svelte";
  import { track } from "#lib/platform/track.js";
  import { theme } from "#lib/theme.svelte.js";
  import Preview from "../decisions/host/Preview.svelte";
  import {
    type MediaArtifact,
    PREVIEW_SOURCE,
    type PreviewSource,
    type ToldShape,
  } from "../decisions/host/page.svelte.js";
  import Well from "../decisions/host/Well.svelte";
  import { entryTo, turnedAwayWords } from "../preview/pass";
  import DirectionWell, {
    type DirectionDrawing as DirectionDrawingState,
  } from "./DirectionWell.svelte";
  import type { DesignDrawn } from "./design-drawing";

  let {
    artifact,
    path,
    name,
    file,
    args,
    story = null,
    size,
    follow,
    tell,
  }: {
    /** The design's artifact id. */
    artifact: string;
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
    /** The shape its frame said at rest, kept for the next view of it. */
    tell: (told: ToldShape) => void;
  } = $props();

  let drawn = $state<DesignDrawn | null>(null);
  /** Try again's presses: each follows the design afresh. */
  let tries = $state(0);

  /** The entry its origin's pass is set through, loading off the page; null while none is. */
  let entering = $state<string | null>(null);
  /** Each entry made: the Preview loads again after it. */
  let entered = $state(0);
  /** Why it can't be drawn past its media: turned away twice, or no ticket given. */
  let refused = $state<string | null>(null);
  let turnedAway = 0;
  /** What holds its Preview: only its own frame's words are heard, for every direction of a design stands on one origin. */
  let held = $state<HTMLElement>();

  $effect(() => {
    track(tries);
    drawn = null;
    refused = null;
    turnedAway = 0;
    return follow((heard) => {
      drawn = heard;
    });
  });

  /** The origin its frame loads from, once heard. */
  const origin = $derived(drawn && "media" in drawn ? drawn.origin : null);

  // Its frame turned away by its origin: the browser enters it once, then the Preview loads again.
  $effect(() => {
    const at = origin;
    if (!at) {
      return;
    }
    const heard = async (event: MessageEvent) => {
      if (
        event.origin !== at ||
        ![...(held?.querySelectorAll("iframe") ?? [])].some(
          (frame) => frame.contentWindow === event.source
        ) ||
        !isRecord(event.data) ||
        event.data.type !== PREVIEW_LOCKED_MESSAGE ||
        entering !== null
      ) {
        return;
      }
      turnedAway += 1;
      if (turnedAway > 1) {
        refused = turnedAwayWords(at);
        return;
      }
      const entry = await entryTo(at, `${BUILT_PATH}${artifact}/f/`);
      if ("refused" in entry) {
        ({ refused } = entry);
      } else {
        entering = entry.url;
      }
    };
    addEventListener("message", heard);
    return () => removeEventListener("message", heard);
  });

  /** Its frame's address: the artifact's origin at its canvas, cut to the direction's states file. */
  const embed = $derived.by(() => {
    if (!(drawn && "media" in drawn)) {
      return;
    }
    return `${drawn.origin}${canvasPath([file], canvasOf(path).spec)}`;
  });

  /** The story it draws: the one named, else its file's first as the build holds it; none for a design folder's page, whose file is its one drawing. */
  const stories = $derived.by((): string[] => {
    if (story) {
      return [fileStoryRef(file, story)];
    }
    const build = drawn && "media" in drawn ? drawn.media.build : undefined;
    if (build?.state !== "built") {
      return [];
    }
    const [first] = Object.keys(build.stories[file] ?? {});
    // A file the build holds no story of: named so, the Preview says the build holds none.
    return [fileStoryRef(file, first ?? "")];
  });

  const source: PreviewSource = {
    media: (id): MediaArtifact | undefined =>
      drawn && "media" in drawn && id === drawn.media.id
        ? { ...drawn.media, ...(embed ? { embed } : {}) }
        : undefined,
    scheme: () => theme.resolved,
    tellShape: (_id, told) => tell(told),
  };
  setContext(PREVIEW_SOURCE, source);

  /** Its well's state while no Preview stands: why it can't be drawn, else on its way. */
  const waitOrFault = $derived.by((): DirectionDrawingState => {
    const why = refused ?? (drawn && "problem" in drawn ? drawn.problem : null);
    return why === null ? { state: "loading" } : { state: "failed", why };
  });
</script>

{#snippet nothing(_value: unknown)}{/snippet}

{#if entering}
  <!-- The entry, off the page: it sets this browser's pass on the origin and lands on nothing of the design's. -->
  <!-- biome-ignore lint/a11y/noNoninteractiveElementInteractions: its load is the entry done, so the Preview loads again. -->
  <!-- biome-ignore lint/security/useIframeSandbox: the entry sets a cookie on its own origin, which an opaque sandboxed origin never keeps. -->
  <iframe
    class="hidden"
    onload={() => {
      entering = null;
      entered += 1;
    }}
    src={entering}
    title={name}
  ></iframe>
{/if}
{#if drawn && "media" in drawn && refused === null}
  <div bind:this={held} class="contents">
    {#key entered}
      <Preview
        props={{
          artifact,
          stories,
          ...(args ? { args: $state.snapshot(args) } : {}),
        }}
        renderNode={nothing}
      />
    {/key}
  </div>
{:else}
  <!-- On its way it stands at the size it will; why it can't be drawn is read at its tile's own width. -->
  <Well
    picture={waitOrFault.state === "loading"
      ? (size?.w ?? undefined)
      : undefined}
  >
    <DirectionWell
      drawing={waitOrFault}
      {name}
      onretry={() => {
        tries += 1;
      }}
      {size}
    />
  </Well>
{/if}
