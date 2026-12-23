<!--
  A block's Preview in a reply (tsk-330, tsk-599): an artifact its
  conversation made, found by the name the agent gave it among the
  session's artifacts, live in the block. A design (a component artifact)
  is framed on its graph's own stage (BlockDesign); an HTML page
  (artifact_create with `html`) as follows. Either stands in one frame
  with its caption under it, and carries one act floating as glass over
  its top trailing corner, opening it in the session's panel, a design on its design graph,
  where he pins it. Shown by a Pick's Option it stands alone in the
  option's well, and the option's open act over it opens it in the panel
  (BlockOption). A name the list doesn't hold yet reads the list again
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
  import { designDrawings } from "@cawco/core/block-stills";
  import { isRecord } from "@cawco/core/is-record";
  import { PREVIEW_LOCKED_MESSAGE } from "@cawco/core/preview/routes";
  import type { ArtifactSummary } from "@cawco/core/protocol";
  import { transcriptWords } from "@cawco/core/words/transcript";
  import { waitWords } from "@cawco/core/words/waits";
  import { untrack } from "svelte";
  import { BarGlass, BarItem } from "#lib/components/ui/bar-glass/index.js";
  import { elevatedVariants } from "#lib/components/ui/elevated/index.js";
  import pageBones from "#lib/components/ui/skeleton/bones/files-page.bones.json";
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";
  import { wellVariants } from "#lib/components/ui/well/index.js";
  import { IconExternal } from "#lib/icons.js";
  import { track } from "#lib/platform/track.js";
  import { theme } from "#lib/theme.svelte.js";
  import { cn } from "#lib/utils.js";
  import FrameDown from "../../preview/FrameDown.svelte";
  import { type Down, hearDown } from "../../preview/frame-down";
  import { entryTo, turnedAwayWords } from "../../preview/pass";
  import { blockActsHere } from "../../transcript/block-acts.svelte";
  import BlockDesign from "./BlockDesign.svelte";
  import { blockMediaHere } from "./block-media";
  import { optionHere, pickHere } from "./block-pick";
  import { BLOCK_ROOM, blockSize } from "./block-size";
  import KeptStill from "./KeptStill.svelte";
  import type { OpenUIRenderProps } from "./OpenUiRenderer.svelte";

  let {
    props,
  }: OpenUIRenderProps<{
    artifact: unknown;
    caption?: unknown;
    size?: unknown;
    frame?: unknown;
  }> = $props();

  const media = blockMediaHere();
  /** It shows a Pick's option (BlockOption): the drawing alone, in its well, over the option's bare name, the option's open act opening it in the panel. */
  const option = optionHere();
  const inTile = pickHere() !== undefined;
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
  const pageId = $derived(page?.id ?? null);
  const design = $derived(found?.kind === "component" ? found : null);
  const frameAsked = $derived(props.frame ? String(props.frame) : null);
  /** A design's directions to pick between: they stand in the kit's option card (DirectionPick), which is their frame. */
  const carded = $derived(
    design !== null &&
      !designDrawings(design.stage ?? "", design.title, frameAsked).alone
  );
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
  // A Pick's option opens it in the panel from the open act over its own
  // picture (OptionShown), never from the block's acts, where two options'
  // Open in panel stood as two like glyphs beside the block (the owner,
  // 2026-12-01: "there's multiple duplicate icons").
  $effect(() => {
    if (inTile && canOpen) {
      return option?.opens(openInPanel);
    }
  });
  $effect(() => {
    if (inTile || !(acts && canOpen)) {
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

  /** Each asks where the page is served again: an HTML page's address is one load's alone (core page-writes.ts), and another load takes another. */
  let loads = $state(0);
  /** The window this address was first loaded in: another is the frame moved in the page, which loads it again. */
  let heldBy: Window | null = null;

  // Where the page is served, asked once it is found, for a live block.
  $effect(() => {
    track(loads);
    heldBy = null;
    // By the page it is, not by the row read for it: its conversation's list
    // read again holds the same page anew, which is no reason to load it.
    track(pageId);
    const shown = untrack(() => page);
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
    const holds = frame?.contentWindow ?? null;
    if (heldBy && holds !== heldBy) {
      loads += 1;
      return;
    }
    heldBy = holds;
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

{#snippet openAct()}
  {#if opens}
    <!-- Open in panel: the kit's glass symbol floating over the drawing's
         top trailing corner (a layer's Close's material, LayerClose), its
         name in its tooltip; it takes no row of its own. -->
    <div class="absolute end-inset top-inset z-1">
      <BarGlass form="group">
        <BarItem
          icon={IconExternal}
          label={transcriptWords.blockOpenInPanel}
          onclick={openInPanel}
        />
      </BarGlass>
    </div>
  {/if}
{/snippet}

{#snippet drawing()}
  {#if design}
    <BlockDesign {design} frame={frameAsked} />
  {:else if problem}
    <p
      class="m-0 px-items py-items type-meta text-tx-2 wrap-anywhere"
      data-slot="media-gone"
    >
      {transcriptWords.blockPageFailed(title, problem)}
    </p>
  {:else if media.still}
    {#if page}
      <KeptStill artifact={page} file={page.name} name={title} />
    {/if}
  {:else}
    <div
      class={wellVariants({
        flush: true,
        class: "relative aspect-16/10 w-full sc-concentric-sm",
      })}
    >
      <SkeletonOf
        label={waitWords.preview}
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
            class="block size-full border-0"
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
            loads += 1;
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
{:else if inTile}
  <!-- A Pick's option: the drawing alone in its well, at the option's
       width, with no frame or caption of its own: the Pick's frame holds
       it, its option's open act opens it, and why it didn't open stands
       under it. Its one column is never wider than the tile (`grid-cols-1`):
       an auto one grows to the drawing's own width, and the well, as wide as
       what holds it, had nothing to scroll in. -->
  <div class="grid min-w-0 grid-cols-1 gap-inside" data-slot="block-preview">
    {@render drawing()}
    {#if openRefused}
      <p class="m-0 type-meta text-danger wrap-anywhere" role="alert">
        {transcriptWords.blockOpenFailed(title, openRefused)}
      </p>
    {/if}
  </div>
{:else if carded}
  <!-- A design's directions: the option card is their frame, the caption
       under it on the card's text edge. -->
  <div
    class={["relative flex min-w-0 flex-col gap-inside", BLOCK_ROOM[size]]}
    data-slot="block-preview"
  >
    {@render drawing()}
    {#if caption}
      <p class="m-0 ps-inset type-meta text-pretty text-tx-2 wrap-anywhere">
        {caption}
      </p>
    {/if}
    {@render openAct()}
    {#if openRefused}
      <p class="m-0 ps-inset type-meta text-danger wrap-anywhere" role="alert">
        {transcriptWords.blockOpenFailed(title, openRefused)}
      </p>
    {/if}
  </div>
{:else}
  <!-- mark-line: the drawing stands over its caption, in a column -->
  <!-- `data-bleeds`: on a phone a drawing wider than the frame's inside reaches the frame's edges as far as it does (Well.svelte), as a decision page's reaches the screen's: a phone's reply keeps its acts' room beside the block (the owner's pick, 2026-12-04: "Beside the block") and a drawing keeps its real size, so the frame's padding is what gives way. -->
  <figure
    class={elevatedVariants({
      look: "preview",
      class: cn(
        "m-0 flex max-w-full min-w-0 flex-col gap-inside preview-bleed-room [&>[data-slot=direction-well]]:grow",
        BLOCK_ROOM[size]
      ),
    })}
    data-bleeds=""
    data-slot="block-preview"
  >
    {@render drawing()}
    {#if caption}
      <figcaption class="min-w-0 type-meta text-pretty text-tx-2 wrap-anywhere">
        {caption}
      </figcaption>
    {/if}
    {@render openAct()}
    {#if openRefused}
      <p class="m-0 type-meta text-danger wrap-anywhere" role="alert">
        {transcriptWords.blockOpenFailed(title, openRefused)}
      </p>
    {/if}
  </figure>
{/if}
