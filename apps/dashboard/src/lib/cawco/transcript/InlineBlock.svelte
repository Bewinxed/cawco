<script lang="ts">
  import { transcriptWords } from "@cawco/core/words/transcript";
  /**
   * A block an agent drew inside its reply: an OpenUI Lang program over the
   * block library, drawn in the transcript (tsk-330). It shows what the
   * agent saw when it wrote it; nothing in it updates in place.
   *
   * It has no head: a title is the program's own, where the agent wants one.
   * Its act, Keep as artifact, is a bare symbol in one capsule of glass
   * standing beside the block, level with its top, in the room the block
   * keeps at its trailing side (theme.css `block-acts`: the capsule's
   * width, its one item's `control-md`, and `space-2` from the block),
   * never over its content past the phone line (on a phone the
   * block takes the whole width and its acts float over its top trailing
   * corner) and never taking a line of the reply's height: the reply has room beside a block, not above it (the
   * owner, 2026-12-01: "there's plenty of space on the side of any
   * artifact that we don't need to take up useless vertical space"). The
   * room is kept from its first word, while it is still written, so
   * nothing moves when the capsule comes. Its body is the
   * program's own surfaces (a ledger, stat tiles) standing in the reply: the
   * block draws no card of its own round them (The Frame Recesses Rule),
   * save a replaced one's frame, which holds what it was (`fossil`).
   *
   * - `latest`: the newest version under its name, with Keep as artifact.
   * - `fossil`: a newer version under the same name came later in the
   *   conversation. It stands in one frame, its first rows greyed and
   *   folded under the house edge fade (no veil and no blur, so a long
   *   transcript of replaced blocks scrolls with no filter to redraw), and
   *   Jump to latest version, glass floating on the frame over its fade,
   *   takes him to the newest.
   * - `promoted`: the block was kept as an artifact. It stays whole and live
   *   as the newest draws (the owner's pin on MovedToArtifact: "moving a
   *   panel to an artifact doesn't justify that it gets removed from the
   *   block"); only its act changes, Keep as artifact giving way to Open
   *   (its symbol, the artifact's title in its name and tooltip, as a
   *   preview's Open in panel is), which opens the kept page in the panel. A
   *   kept block a later version replaces folds as any replaced one does.
   *
   * It is as wide as what it shows, never wider (a Diagram hugs its
   * drawing), save a Table, which stands its room (its ledger asks no width
   * of its own).
   *
   * A folded block draws its program once, then stands as that drawing in
   * plain markup (`frozen`, handed back by `onfreeze` once it has settled):
   * a transcript of replaced blocks holds no live renderer.
   *
   * Its pictures, clips, sounds, pages, designs and Picks read through what
   * the transcript gives (block-media.ts), each Pick's question by this
   * block's name. Folded, they stand as stills: no player and no frame, so
   * its clip playing stops as it is replaced, and its frozen drawing holds
   * none; its Picks stand at rest, unmarked, taking no press.
   */
  import type { OpenUIError, ParseResult } from "@openuidev/lang-core";
  import OutputBlock from "#lib/components/features/tool-cards/OutputBlock.svelte";
  import { BarGlass, BarItem } from "#lib/components/ui/bar-glass/index.js";
  import { Elevated } from "#lib/components/ui/elevated/index.js";
  import { IconArtifactPage, IconExternal } from "#lib/icons.js";
  import { fontsReady } from "#lib/platform/fonts-ready.js";
  import { animatedCaw } from "../home/FaultCaw.svelte";
  import {
    blockSourcesHere,
    provideBlockMedia,
  } from "../views/openui/block-media";
  import { BLOCK_LIBRARY } from "../views/openui/library";
  import OpenUiRenderer from "../views/openui/OpenUiRenderer.svelte";
  import { provideBlockActs } from "./block-acts.svelte";

  let {
    name,
    source,
    mode = "latest",
    streaming = false,
    artifact = null,
    frozen,
    marked,
    keeping = false,
    said = "",
    onjump,
    onkeep,
    onopen,
    onfreeze,
    phoneActs = "over",
  }: {
    /**
     * Where its acts stand on a phone, while the owner picks on the parts
     * page's calls (design-board/parts/PartsCalls.stories.ts): over its top
     * trailing corner as today, in the room it keeps beside it as on a desk
     * (`room`), or on a row of their own above it (`row`).
     */
    phoneActs?: "over" | "room" | "row";
    /** The block's name: a later block under it is its newer version, and its accessible name. */
    name: string;
    /** The program as the agent wrote it. */
    source: string;
    /** What it is now: the newest under its name, replaced, or kept. */
    mode?: "latest" | "fossil" | "promoted";
    /** The agent is still writing it. */
    streaming?: boolean;
    /** The artifact it moved into, once promoted. */
    artifact?: { title: string } | null;
    /** Its folded drawing as plain markup, cloned in instead of drawing the program again. */
    frozen?: Element;
    /** Jumped to: the selection tint over it, fading in, then out (`off`). */
    marked?: "on" | "off";
    /** Keep as artifact is on its way. */
    keeping?: boolean;
    /** Why Keep as artifact didn't keep it, in the hub's words. */
    said?: string;
    onjump?: () => void;
    onkeep?: () => void;
    onopen?: () => void;
    /** Its folded drawing, once it has settled: the host keeps it and hands it back as `frozen`. */
    onfreeze?: (drawn: Element) => void;
  } = $props();

  const still = $derived(mode === "fossil");

  const sources = blockSourcesHere();
  provideBlockMedia({
    src: (file) => sources?.src(file) ?? null,
    open: (shots, index) => sources?.open(shots, index),
    ...(sources?.pages ? { pages: sources.pages } : {}),
    ...(sources?.picks ? { picks: sources.picks } : {}),
    get block() {
      return name;
    },
    get source() {
      return source;
    },
    get still() {
      return still;
    },
  });

  /** It doesn't parse into anything it can draw: it stands as the code it is. */
  let unparsed = $state(false);
  /** Its act stands (Keep as artifact, or Open once kept): a block not replaced, written whole and read. */
  const actShown = $derived(!(still || streaming || unparsed));
  /** What its pieces hand up to its glass group (a Preview's Open in panel). */
  const handed = provideBlockActs();
  function parsed(result: ParseResult | null) {
    unparsed = !result?.root;
  }

  /** Parts of the program the library lacks, named under it as a view's are. */
  let dropped = $state<string[]>([]);
  function reported(errors: OpenUIError[]) {
    dropped = [
      ...new Set(
        errors
          .filter((error) => error.code === "unknown-component")
          .map((error) => ("component" in error ? String(error.component) : ""))
          .filter(Boolean)
      ),
    ];
  }

  /** How long a drawing stands with nothing changing before it counts as settled, and the most a settle waits. */
  const QUIET_MS = 250;
  const SETTLE_MAX_MS = 3000;

  /**
   * Hands its folded drawing to `onfreeze` once it has settled: the house
   * faces loaded and nothing in it changing for {@link QUIET_MS} (a Diagram
   * draws a moment after the rest), at most {@link SETTLE_MAX_MS}. The
   * markup handed on carries no mark of a live renderer.
   */
  function freezeWhenSettled(body: HTMLElement) {
    if (!onfreeze) {
      return;
    }
    let gone = false;
    let quiet: ReturnType<typeof setTimeout> | undefined;
    const give = () => {
      if (gone) {
        return;
      }
      gone = true;
      watch.disconnect();
      clearTimeout(cap);
      const drawn = body.cloneNode(true);
      if (!(drawn instanceof Element)) {
        return;
      }
      for (const live of drawn.querySelectorAll(
        "[data-open-ui-renderer-class]"
      )) {
        live.removeAttribute("data-open-ui-renderer-class");
      }
      onfreeze?.(drawn);
    };
    const again = () => {
      clearTimeout(quiet);
      quiet = setTimeout(give, QUIET_MS);
    };
    const watch = new MutationObserver(again);
    const cap = setTimeout(give, SETTLE_MAX_MS);
    fontsReady().then(() => {
      watch.observe(body, {
        childList: true,
        subtree: true,
        attributes: true,
        characterData: true,
      });
      again();
    });
    return () => {
      gone = true;
      watch.disconnect();
      clearTimeout(quiet);
      clearTimeout(cap);
    };
  }

  /** Stands its frozen drawing in, a copy each time it is drawn. */
  const standFrozen = (drawn: Element) => (box: HTMLElement) => {
    box.replaceChildren(drawn.cloneNode(true));
  };
</script>

<!-- No title of its own: what the block is called is the program's to say
     (a Text in it), as any heading in the reply is the agent's. Its name is
     the key a later version replaces it by, and its accessible name. A block
     jumped to wears the row's mark (Row.svelte): the selection tint over it,
     a well's step past its edges, fading in and out. -->
<figure
  aria-label={name}
  data-slot="inline-block"
  data-state={mode}
  data-marked={marked}
  data-acts={still ? undefined : ""}
  data-phone-acts={phoneActs}
  style:--mark-in={marked
    ? "fade-in var(--duration-slow) var(--ease-out)"
    : undefined}
  class="group/block relative my-space-4 data-acts:phone:block-acts-room data-[phone-acts=room]:data-acts:block-acts-room data-[phone-acts=row]:max-phone:flex data-[phone-acts=row]:max-phone:flex-col w-fit max-w-full min-w-0 has-data-[slot=ledger]:w-auto data-marked:before:pointer-events-none data-marked:before:absolute data-marked:before:-inset-space-2 data-marked:before:rounded-sm data-marked:before:bg-highlight motion-safe:data-marked:before:animate-(--mark-in) marked-off:before:opacity-0 motion-safe:data-marked:before:transition-opacity motion-safe:data-marked:before:duration-(--duration-slow) motion-safe:data-marked:before:ease-out"
>
  {#if still}
    <!-- Replaced: one frame on the page's ground (`edge-flat`) holding its
         first rows as they were drawn, inert and greyed as a control that
         takes no press is (DESIGN.md, Buttons: 50%), folded at 10rem under
         the house edge fade where more stands below. The way to the newest
         version floats as glass on the frame, over the fade at its foot,
         taking no row of its own, so the frame says what stood here and
         where it went. -->
    <Elevated class="min-w-0" data-slot="block-body" look="panel">
      <div
        class="kit-edge-fade-block max-h-40 min-w-0 overflow-hidden"
        data-slot="fossil-fold"
      >
        {#if frozen}
          <div
            class="opacity-50"
            data-frozen
            inert
            {@attach standFrozen(frozen)}
          ></div>
        {:else}
          <div class="opacity-50" inert {@attach freezeWhenSettled}>
            <OpenUiRenderer
              caw={animatedCaw}
              class="min-w-0"
              label={`block "${name}"`}
              library={BLOCK_LIBRARY}
              onError={reported}
              response={source}
            />
          </div>
        {/if}
      </div>
      <div
        class="absolute start-space-3 bottom-space-3"
        data-slot="fossil-jump"
      >
        <BarGlass form="group">
          <BarItem
            form="words"
            label={transcriptWords.jumpToLatestVersion}
            onclick={onjump}
            tip={false}
          >
            {transcriptWords.jumpToLatestVersion}
          </BarItem>
        </BarGlass>
      </div>
    </Elevated>
  {:else}
    <div data-block-gallery data-slot="block-body" class="min-w-0">
      <OpenUiRenderer
        caw={animatedCaw}
        class="min-w-0"
        isStreaming={streaming}
        label={`block "${name}"`}
        library={BLOCK_LIBRARY}
        onError={reported}
        onParseResult={parsed}
        response={source}
      />
      {#if unparsed && !streaming}
        <div class="not-prose" data-block-unparsed>
          <OutputBlock language="openui" text={source} />
        </div>
      {/if}
    </div>
    <!-- Its act floats beside the block's top trailing edge (The Title Bars
         Follow Liquid Glass Rule: "A panel opened by its name carries none,
         its actions floating over its content"), in the room the block keeps
         at its side, so it never stands on what the block holds; that room
         is the block's own box, so the hover holds on the way to it. There
         under a hover or focus on a desk, always under a finger. -->
    {#if actShown}
      <div
        class="absolute end-0 top-0 flex flex-col gap-space-2 opacity-0 transition-opacity duration-(--duration-base) group-hover/block:opacity-100 focus-within:opacity-100 coarse:opacity-100 group-data-[phone-acts=row]/block:max-phone:static group-data-[phone-acts=row]/block:max-phone:order-first group-data-[phone-acts=row]/block:max-phone:mb-space-2 group-data-[phone-acts=row]/block:max-phone:flex-row group-data-[phone-acts=row]/block:max-phone:self-end"
      >
        <BarGlass form="group">
          {#if mode === "promoted"}
            <BarItem
              icon={IconExternal}
              label={transcriptWords.openArtifact(artifact?.title ?? name)}
              onclick={onopen}
            />
          {:else}
            <BarItem
              aria-busy={keeping || undefined}
              icon={IconArtifactPage}
              label={transcriptWords.keepAsArtifact}
              onclick={onkeep}
            />
          {/if}
        </BarGlass>
        <!-- What its pieces hand up (a Preview's Open in panel): each its own
             capsule under the first, so the room at its side stays one
             capsule wide. -->
        {#each handed.list as act (act)}
          <BarGlass form="group">
            <BarItem icon={act.icon} label={act.label} onclick={act.run} />
          </BarGlass>
        {/each}
      </div>
    {/if}
  {/if}
  {#if !streaming && dropped.length > 0}
    <figcaption
      class="mt-space-2 type-meta text-tx-2 wrap-anywhere"
      data-block-dropped={dropped.join(", ")}
    >
      {transcriptWords.blockDropped(dropped)}
    </figcaption>
  {/if}
  {#if said}
    <p class="mt-space-2 type-meta text-danger wrap-anywhere" role="status">
      {said}
    </p>
  {/if}
</figure>
