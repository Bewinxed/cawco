<!--
  A block's Preview in a reply (tsk-330, tsk-599): an artifact its
  conversation made, found by the name the agent gave it among the
  session's artifacts, live in the block. A design (a component artifact)
  is framed on its graph's own stage (BlockDesign); an HTML page
  (artifact_create with `html`) as follows. Either stands in one frame
  with its caption under it, and carries one act floating as glass over
  its top trailing corner, opening it in the session's panel, a design on its design graph,
  where he pins it. A name the list doesn't hold yet reads the list again
  once (an artifact made for the reply, `inline`, is listed as it is made). The page
  stands at its own address on the origin that serves it (`/__cawco/page/
  <id>/`, preview/page-source.ts, as the Decisions tab and Files load a
  page): another origin than the dashboard's, so its HTML runs in its own
  sandbox, as every page artifact does. Its frame is greeted as every host
  greets a page (`cawco:hello`, the dashboard's theme), and a frame its
  origin turns away goes through the entry once, which lands it at its page.

  It loads only once its block draws (TranscriptBlock draws a block as it
  nears the view). Sized by its agent it takes that room, unsized the
  reply's measure (block-size.ts), at a screen's 16:10, the page scrolling
  inside it; until its frame has loaded the well holds the page's bones,
  the frame mounted under them. Replaced, its block holds no live page: it stands as the
  picture kept of it as the block's version was written (KeptStill).
  A name no page of the conversation has, or a page that can't open, says
  so in one line in its place; a page nothing serves any more (the proxy's
  own page in its frame) draws every frame's down state over it.

  A kept block draws a Preview with the decision page's own
  (decisions/host/Preview.svelte), which the page's media resolve.
-->
<script lang="ts">
  import { isRecord } from "@cawco/core/is-record";
  import { PREVIEW_LOCKED_MESSAGE } from "@cawco/core/preview/routes";
  import type { ArtifactSummary } from "@cawco/core/protocol";
  import { transcriptWords } from "@cawco/core/words/transcript";
  import { BarGlass, BarItem } from "#lib/components/ui/bar-glass/index.js";
  import pageBones from "#lib/components/ui/skeleton/bones/files-page.bones.json";
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";
  import { IconExternal } from "#lib/icons.js";
  import { theme } from "#lib/theme.svelte.js";
  import { bareWells } from "../../graph/DirectionWell.svelte";
  import FrameDown from "../../preview/FrameDown.svelte";
  import { type Down, hearDown } from "../../preview/frame-down";
  import { entryTo, turnedAwayWords } from "../../preview/pass";
  import { blockActsHere } from "../../transcript/block-acts.svelte";
  import BlockDesign from "./BlockDesign.svelte";
  import { blockMediaHere } from "./block-media";
  import { pickHere } from "./block-pick";
  import { BLOCK_ROOM, blockSize, MEASURE_ROOM } from "./block-size";
  import KeptStill from "./KeptStill.svelte";
  import type { OpenUIRenderProps } from "./OpenUiRenderer.svelte";

  const uid = $props.id();

  let {
    props,
  }: OpenUIRenderProps<{
    artifact: unknown;
    caption?: unknown;
    size?: unknown;
    frame?: unknown;
  }> = $props();

  const media = blockMediaHere();
  /** It shows an option inside its tile (BlockOption): the drawing alone. */
  const inTile = pickHere() !== undefined;
  /** A design's directions drawn as a Pick's own tiles, with no frame (block-media.ts `look`). */
  const asPick = !inTile && media.look === "pick";
  if (inTile || asPick) {
    // The tile's picture is the drawing's well (OptionGroupItem, under glass).
    bareWells();
  }
  const asked = $derived(String(props.artifact ?? ""));
  const caption = $derived(props.caption ? String(props.caption) : "");
  const size = $derived(blockSize(props.size) ?? "medium");
  /** Its conversation's artifacts; undefined while they are read. */
  const listed = $derived(media.pages?.list());
  /** The page or design it names, by its name or its id; null when none of the conversation's is. */
  const found = $derived.by((): ArtifactSummary | null | undefined => {
    if (listed === undefined) {
      return undefined;
    }
    return (
      listed.find(
        (one) =>
          (one.kind === "page" || one.kind === "component") &&
          (one.name === asked || one.id === asked)
      ) ?? null
    );
  });
  const page = $derived(found?.kind === "page" ? found : null);
  const design = $derived(found?.kind === "component" ? found : null);
  const frameAsked = $derived(props.frame ? String(props.frame) : null);
  /** Its design's directions as a Pick's tiles: a design drawn whole, not one frame of it. */
  const tiled = $derived(asPick && design !== null && frameAsked === null);
  const title = $derived(found?.title || asked);

  // A name its list doesn't hold: read again once, an artifact made for this reply among it.
  $effect(() => {
    if (found === null) {
      media.pages?.seek(asked);
    }
  });

  /** Why Open in panel didn't open it; null once it did. */
  let openRefused = $state<string | null>(null);
  async function openInPanel() {
    if (!(found && media.pages)) {
      return;
    }
    openRefused = await media.pages.open(found);
  }
  /** Open in panel can stand: a live block whose session can open it. */
  const canOpen = $derived(Boolean(found && media.pages?.open && !media.still));
  /**
   * In an inline block, Open in panel stands in the block's own glass group
   * beside it (block-acts.svelte.ts); only outside one does it float over
   * the drawing's corner.
   */
  const acts = blockActsHere();
  const opens = $derived(canOpen && !acts);
  $effect(() => {
    if (!(acts && canOpen)) {
      return;
    }
    return acts.add({
      icon: IconExternal,
      label: transcriptWords.blockOpenInPanel,
      run: openInPanel,
    });
  });

  let frame = $state<HTMLIFrameElement>();
  let served = $state<{ origin: string; src: string } | null>(null);
  let problem = $state<string | null>(null);
  let loaded = $state(false);
  /** The proxy's own page stands in its frame (`cawco:down`, frame-down.ts): nothing serves the page. */
  let down = $state<Down | null>(null);

  // Where the page is served, asked once it is found, for a live block.
  $effect(() => {
    const shown = page;
    const { pages, still: stands } = media;
    served = null;
    problem = null;
    loaded = false;
    down = null;
    if (!(shown && pages) || stands) {
      return;
    }
    let live = true;
    pages.frame(shown).then((answer) => {
      if (!live) {
        return;
      }
      if ("problem" in answer) {
        ({ problem } = answer);
      } else {
        served = answer;
      }
    });
    return () => {
      live = false;
    };
  });

  /** Greets the page as every host does, in the dashboard's theme. */
  function hello() {
    loaded = true;
    if (!(served && page)) {
      return;
    }
    frame?.contentWindow?.postMessage(
      {
        type: "cawco:hello",
        theme: theme.resolved,
        artifact: { id: page.id, kind: "page", name: page.name },
        sync: `/__cawco/artifact/${page.id}`,
        inset: { bottom: 0 },
      },
      served.origin
    );
  }

  // The dashboard's theme turning tells the page.
  $effect(() => {
    const scheme = theme.resolved;
    if (loaded && served) {
      frame?.contentWindow?.postMessage(
        { type: "cawco:theme", theme: scheme },
        served.origin
      );
    }
  });

  // Its frame's down page, from whatever origin answered it.
  $effect(() =>
    hearDown(
      () => frame,
      (heard) => {
        down = heard;
      }
    )
  );

  // Turned away by its origin, it goes through the entry once, which lands it at its page.
  $effect(() => {
    const at = served;
    if (!at) {
      return;
    }
    let entered = false;
    const heard = (event: MessageEvent) => {
      if (
        event.source !== frame?.contentWindow ||
        event.origin !== at.origin ||
        !isRecord(event.data) ||
        event.data.type !== PREVIEW_LOCKED_MESSAGE
      ) {
        return;
      }
      if (entered) {
        problem = turnedAwayWords(at.origin);
        return;
      }
      entered = true;
      entryTo(at.origin, new URL(at.src).pathname).then((entry) => {
        if ("refused" in entry) {
          problem = entry.refused;
        } else if (frame) {
          frame.src = entry.url;
        }
      });
    };
    window.addEventListener("message", heard);
    return () => window.removeEventListener("message", heard);
  });
</script>

{#snippet drawing()}
  {#if design}
    <BlockDesign
      askedBy={tiled ? `${uid}-ask` : undefined}
      {design}
      frame={frameAsked}
      look={tiled ? "pick" : "framed"}
    />
  {:else if problem}
    <p
      class="m-0 px-space-2 py-space-2 type-meta text-tx-2 wrap-anywhere"
      data-slot="media-gone"
    >
      {transcriptWords.blockPageFailed(title, problem)}
    </p>
  {:else if media.still}
    {#if page}
      <KeptStill artifact={page} file={page.name} name={title} />
    {/if}
  {:else}
    <div class="relative aspect-16/10 w-full overflow-clip rounded-sm recess">
      <SkeletonOf
        bones={pageBones}
        class="absolute inset-0"
        fill
        loading={!(loaded || down)}
        mounted
        place="files:block-preview"
      >
        {#if served}
          <!-- biome-ignore lint/a11y/noNoninteractiveElementInteractions: its load greets the page. -->
          <!-- biome-ignore lint/security/useIframeSandbox: a page CawCo serves on its own preview origin, which needs scripts and that origin to run; with both a sandbox holds nothing back. -->
          <iframe
            bind:this={frame}
            class="block size-full border-0 bg-transparent"
            loading="lazy"
            onload={hello}
            src={served.src}
            title={transcriptWords.blockPageFrame(title)}
          ></iframe>
        {/if}
      </SkeletonOf>
      {#if down}
        <!-- Nothing serves the page: every frame's down state, over its frame. -->
        <FrameDown
          class="absolute inset-0"
          down={down.down}
          onretry={() => {
            down = null;
            if (frame && served) {
              frame.src = served.src;
            }
          }}
          why={down.why}
        />
      {/if}
    </div>
  {/if}
{/snippet}

<!-- One framed unit: a panel one step above the reply (`surface-flow`)
     holding the drawing in its well, inset one step so the well's corner
     nests in the panel's, the caption under it on the well's text inset,
     and Open in panel floating as glass over the drawing's corner. A name no artifact of
     the conversation has stands as a line, with no frame to hold nothing. -->
{#if found === null}
  <p class="m-0 type-meta text-tx-2 wrap-anywhere" data-slot="media-gone">
    {transcriptWords.blockArtifactMissing(asked)}
  </p>
{:else if tiled}
  <!-- A Pick's look: its ask over the directions' tiles, each drawing
       inside its tile, no frame round them (the Pick's own, BlockPick);
       Open in panel floats as glass over the tiles' top trailing corner,
       as it floats over a framed drawing's, and its caption under them. -->
  <div
    class={["flex min-w-0 flex-col gap-space-2", MEASURE_ROOM]}
    data-slot="block-preview"
  >
    <p
      class="m-0 max-w-measure type-label text-balance text-tx wrap-anywhere"
      id="{uid}-ask"
    >
      {design?.ask || title}
    </p>
    <div class="relative grid min-w-0">
      {@render drawing()}
      {#if opens}
        <div class="absolute end-space-3 top-space-3 z-1">
          <BarGlass form="group">
            <BarItem
              icon={IconExternal}
              label={transcriptWords.blockOpenInPanel}
              onclick={openInPanel}
            />
          </BarGlass>
        </div>
      {/if}
    </div>
    {#if caption}
      <p class="m-0 type-meta text-pretty text-tx-2 wrap-anywhere">{caption}</p>
    {/if}
    {#if openRefused}
      <p class="m-0 type-meta text-danger wrap-anywhere" role="alert">
        {transcriptWords.blockOpenFailed(title, openRefused)}
      </p>
    {/if}
  </div>
{:else if inTile}
  <!-- Inside an option's tile: the drawing alone, at the tile's width,
       with no frame, caption or act of its own: the tile is its frame and
       its press the answer. -->
  <div class="grid min-w-0" data-slot="block-preview">{@render drawing()}</div>
{:else}
  <!-- mark-line: the drawing stands over its caption, in a column -->
  <!-- A design drawn whole stands its directions straight in the reply, no
       frame round them: each is already its own well and name (the owner's
       pins on the preview pick: "try removing this wrapper", "the fuck?").
       One page, picture or single frame keeps the frame its caption joins. -->
  <figure
    class={[
      "relative m-0 flex max-w-full min-w-0 flex-col gap-space-1 [&>[data-slot=direction-well]]:grow",
      design && frameAsked === null
        ? "gap-space-2"
        : "rounded-lg p-space-1 surface-flow",
      BLOCK_ROOM[size],
    ]}
    data-slot="block-preview"
  >
    {@render drawing()}
    {#if caption}
      <figcaption
        class="min-w-0 ps-space-2 pb-space-1 type-meta text-pretty text-tx-2 wrap-anywhere"
      >
        {caption}
      </figcaption>
    {/if}
    {#if opens}
      <!-- Open in panel: the kit's glass symbol floating over the drawing's
           top trailing corner (a layer's Close's material, LayerClose), its
           name in its tooltip; it takes no row of its own. -->
      <div class="absolute end-space-3 top-space-3 z-1">
        <BarGlass form="group">
          <BarItem
            icon={IconExternal}
            label={transcriptWords.blockOpenInPanel}
            onclick={openInPanel}
          />
        </BarGlass>
      </div>
    {/if}
    {#if openRefused}
      <p
        class="m-0 ps-space-2 type-meta text-danger wrap-anywhere"
        role="alert"
      >
        {transcriptWords.blockOpenFailed(title, openRefused)}
      </p>
    {/if}
  </figure>
{/if}
