<!--
  Another artifact of the session's, live in a frame, at its real size: 1
  CSS px per px, never scaled (the owner's rule for every preview). A
  page-sized design (a page, a dev server's or a folder's preview, a sheet:
  a whole screen, the owner's "too narrow and small for me to view how the
  graph/timeline looks") naming no width takes its card's whole width
  (`fills`: its card's options stand one to a row), a screen's 16:10 of it
  under the media cap, and lays itself out to it. Naming its own layout
  width it stands at that width and that screen's own height (core
  `screenHeight`: upright under a desk's width, 16:10 from there up), the
  media cap aside: wider than its well it scrolls sideways, as a story does.
  Open full size opens it where a chip of it opens (the host's
  `openReference`, asked through the overlay's `cawco.open`), as Canvas's
  Open to draw does. Each draws the version the page's media
  names, the artifact's newest, whatever version its panel keeps open. A
  page stands on an origin of its own the hub opened for it, never this
  page's, so its script reaches nothing of this page and only the person's
  presses pick here; it is loaded at once with no turn, a screen's skeleton
  standing over it until its frame has loaded; naming no width it is as tall as
  its content up to the media cap, as its overlay tells it (core
  `PAGE_EMBED_LAID`). One taller than its frame scrolls inside
  it, the house edge fade over its head and foot while more is past them,
  so nothing is cut off without a way to see it. A dev server's or a
  folder's preview, a design folder's page or a sheet stands on an origin of
  its own the hub opened for it (hub server.ts `embedAt`), open in the panel
  or not, named in the page's media, loaded on its turn among the page's
  frames and alone in it (one dashboard's load at a time, the one in view
  first, embed-turns.ts), holding that turn until its app has mounted (core
  `EMBED_DRAWN`), and shown once its app shows something (that same word: a
  dev server's app mounts seconds after its frame's load), its wait saying so
  until then, or, `DRAW_MS` past its load, the last file its server sent it
  (core `EMBED_ARRIVING`) and the last second its server held a request of
  it (core `previewHeld`): a cold dev server still compiling, or holding the
  page's modules or data, is still opening, that it showed nothing.

  A design graph's Preview draws the stories its `stories` names (every one
  when it names none) from the design's build (core stage-build.ts): files
  the hub keeps and serves `immutable`, its machine asked nothing, and the
  build held shown while its machine is away or a newer one is made. On a
  decision page each is the project's component in the page itself
  (StoryInPage.svelte), but one that needs a window of its own (hub
  artifacts/drawn-in-page.ts). Those, and every one in a reply's block or
  the composer, stand in frames: stories laid out at one width share one
  document, one under another (core `storyRuns`, StoryFrame.svelte). While
  its first build is made it waits; one that can't be made says why.

  Every frame takes its turn as the page opens, wherever it stands: a few
  boot at once, the nearest the view first (embed-turns.ts), so the page
  draws whole soon after it opens, what is in view first; once booted a
  frame stays until the page is left, so what was done in it survives a
  scroll and a scroll back finds it drawn. Each stands in its well, which
  hugs it and scrolls it sideways where it is wider (Well.svelte), and holds
  its shape as a skeleton for the whole wait. A page or a screen not yet
  drawn, and a design whose first build isn't made, says so past the wait
  grace, one muted line after the live dot at its box's top
  (BrowserView.svelte's wait; DESIGN.md, Skeleton; The Claim Of Nothing
  Rule): waiting its turn, or opening. One that can't stand says why in its
  place and shape, with Try again (EmbedFault.svelte). One the hub knows can't
  be shown now (the page's media name it `unavailable`: its machine away,
  its workspace retired, its version gone) draws that down state in its
  place before any frame, and asks its origin nothing; a design graph's
  build the hub holds is never one. One the hub no longer
  holds says so in words where it would stand.
-->
<script lang="ts">
  import { isRecord } from "@cawco/core/is-record";
  import { named as called } from "@cawco/core/named";
  import { type FrameSays, pageSaid } from "@cawco/core/page-wire";
  import { previewHeld } from "@cawco/core/preview/reach";
  import {
    reservedShape,
    storiesMissing,
    storyRuns,
  } from "@cawco/core/reserved-shape";
  import {
    answersOf,
    canvasOf,
    designPageUrl,
    EMBED_ARRIVING,
    EMBED_DRAWN,
    EMBEDDED,
    type EmbedShape,
    PAGE_EMBED_LAID,
    PAGE_EMBED_MEASURE,
    saidKey,
    screenHeight,
    storyRefOf,
  } from "@cawco/core/stage";
  import { builtFilesBase, builtKeys, builtUrl } from "@cawco/core/stage-build";
  import { commonWords } from "@cawco/core/words/common";
  import { decisionsWords } from "@cawco/core/words/decisions";
  import { graphWords } from "@cawco/core/words/graph";
  import { waitWords } from "@cawco/core/words/waits";
  import { SvelteMap } from "svelte/reactivity";
  import { Button } from "#lib/components/ui/button/index.js";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import embedBones from "#lib/components/ui/skeleton/bones/decisions-embed.bones.json";
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";
  import { IconRefresh } from "#lib/icons.js";
  import { reveal, revealOn } from "#lib/platform/arrives.js";
  import { track } from "#lib/platform/track.js";
  import FrameDown from "../../preview/FrameDown.svelte";
  import { FrameAgain } from "../../preview/frame-again.svelte";
  import { type Down, downIn } from "../../preview/frame-down";
  import type { OpenUIRenderProps } from "../../views/openui/OpenUiRenderer.svelte";
  import EmbedFault from "./EmbedFault.svelte";
  import {
    DRAW_MS,
    EmbedBoot,
    IMAGE_EDGE,
    onceInView,
    UNSHOWN,
  } from "./embed-boot.svelte.js";
  import { bridge, pieceName, previewSourceHere } from "./page.svelte.js";
  import StoryFrame from "./StoryFrame.svelte";
  import StoryInPage from "./StoryInPage.svelte";
  import { viewerHere } from "./viewer.js";
  import Well from "./Well.svelte";

  let {
    props,
    screen = false,
  }: OpenUIRenderProps<{
    artifact: unknown;
    /** The args a direction sets over the stories it draws (a reply's block's direction); none where it sets none. */
    args?: unknown;
    caption?: unknown;
    stories?: unknown;
    width?: unknown;
  }> & {
    /** A page naming no width stands at a screen's 16:10, as a reply's block frames it, however tall its content is. */
    screen?: boolean;
  } = $props();
  /** Where it finds what it draws and tells its shape: the decision page's media, or a reply's block's (page.svelte.ts `PreviewSource`). */
  const source = previewSourceHere();
  const id = $derived(String(props.artifact ?? ""));
  const held = $derived(source.media(id));
  const args = $derived(isRecord(props.args) ? props.args : undefined);
  /** What the page calls it, on screen and to a reader: never its artifact's name (page.svelte.ts `pieceName`). */
  const named = pieceName(() => props.caption, "preview");
  const stories = $derived(
    Array.isArray(props.stories) ? props.stories.map(String) : []
  );
  /** The width the program names for it, px; null where it names none. */
  const namedWidth = $derived(
    typeof props.width === "number" ? props.width : null
  );

  /* --- A design graph, drawn from its build -------------------------------- */

  /** A design graph's build; none for a design folder, whose stage serves its pages itself, or any other kind. */
  const build = $derived(held?.kind === "component" ? held.build : undefined);
  /** The states file whose story answers the design's pick, and what it may answer: it is handed `answer` wherever it is drawn. None for a design picked any other way. */
  const answering = $derived.by(() => {
    const directions = held?.embed
      ? canvasOf(held.embed).spec.directions
      : undefined;
    const answers = answersOf(directions);
    return answers.length > 0
      ? { answers, file: directions?.[0]?.file ?? "" }
      : null;
  });
  /** Each document its stories draw in, or each story the page draws in itself: its address in the build, and the stories it draws as this view names them. */
  const drawings = $derived.by(() => {
    const embed = held?.embed;
    if (!(held && embed && build?.state === "built")) {
      return [];
    }
    // Args set over a story may draw what its read at rest, which says it stands in the page, never saw.
    const runs = storyRuns(build, stories, namedWidth, args ? [] : held.inPage);
    return runs.map((run) => {
      // The names its shape is kept by: this view's own where it is one document.
      const drew = runs.length === 1 ? stories : run.stories;
      return {
        address: builtUrl(embed, held.id, run.keys, {
          ...run,
          answers: run.stories.some(
            (one) => storyRefOf(one).file === answering?.file
          )
            ? answering?.answers
            : undefined,
          args,
        }),
        built: builtKeys(build.stories, drew),
        inPage: run.inPage,
        key: run.keys.join("."),
        known: reservedShape(held, {
          args,
          by: viewerHere(),
          stories: drew,
          width: namedWidth,
        }),
        stories: drew,
        width: run.width,
      };
    });
  });
  /** The stories it names that its build doesn't hold, said over the ones it draws. */
  const missing = $derived(
    build?.state === "built" && drawings.length > 0
      ? storiesMissing(build, stories)
      : []
  );
  /** Why its build draws nothing: none could be made, or it holds none of its stories. */
  const unbuilt = $derived.by(() => {
    if (build?.state === "failed") {
      return build.why;
    }
    return build?.state === "built" && drawings.length === 0
      ? decisionsWords.previewUnbuilt
      : null;
  });
  /** The shape its media knows it by, which it holds while its first build is made. */
  const known = $derived(
    build &&
      reservedShape(held, {
        args,
        by: viewerHere(),
        stories,
        width: namedWidth,
      })
  );
  /** How wide each drawing's picture is, px, by its place; null until that is known. */
  const widths = new SvelteMap<number, number | null>();
  /**
   * The shape its stories stood at at rest, told beside the page's own
   * address (hub preview.ts `PAGE_SHAPE_PATH`) where the media knew another:
   * kept for the next Preview of these stories at this width in a browser
   * like this one (viewer.ts), in place of what the last said. Only the
   * at-rest one (core `EMBED_STANDS`): after a list opened
   * and closed at 1540, the closed list's 506 was kept, and the next load
   * held its wells there and grew them 289px as the frames drew. Unheard,
   * the next stands at what the media knew; nothing waits on it.
   */
  const tellShape = (
    { built, stories: drew }: { built: string; stories: string[] },
    heard: EmbedShape
  ) => {
    const by = viewerHere();
    const had = held?.shapes?.said[saidKey(by, drew, namedWidth, args)];
    if (had?.built !== built || had.h !== heard.h || had.w !== heard.w) {
      source.tellShape(id, {
        built,
        by,
        stories: drew,
        width: namedWidth,
        ...(args ? { args } : {}),
        ...heard,
      });
    }
  };

  /* --- A page, or a whole screen ------------------------------------------- */

  let frame = $state<HTMLIFrameElement>();
  /** The box a screen's frame and its wait stand in: where the picture is on the page, for its turn (embed-turns.ts). */
  let box = $state<HTMLDivElement>();
  /** A page's own height, as its overlay tells it. */
  let tall = $state<number | null>(null);
  /** A page taller than its frame: more is above or below what it shows (the edge fade's cue). */
  let more = $state({ above: false, below: false });
  /**
   * A page's address on an origin of its own, never this page's (hub
   * artifact-documents.ts `storedPiece`), which its frame loads at once (it
   * takes no turn): its script reaches nothing of this page, so only the
   * person's presses pick here. Null for any other kind, and for a page no
   * port opened for (`unopened`).
   */
  const pageAddress = $derived(
    held?.kind === "page" ? (held.embed ?? null) : null
  );
  /** The page address its frame last finished loading: it stands drawn while that is the one it shows. */
  let pageLoaded = $state<string | null>(null);
  /** The proxy's own page stands in its frame: nothing serves the page. */
  let pageDown = $state<Down | null>(null);
  /** The page in it said something. */
  let pageSpoke = $state(false);
  /** How often it was loaded afresh. */
  let pageLoads = $state(0);
  /** Its frame has stood in the view, which it loads as it nears. */
  let pageInView = $state(false);
  $effect(() => {
    track(pageAddress);
    pageDown = null;
    pageSpoke = false;
    pageAgain.afresh();
  });
  $effect(() => {
    if (pageAddress !== null && frame) {
      return onceInView(frame, () => {
        pageInView = true;
      });
    }
  });
  /** The page loaded afresh. */
  function loadPage() {
    pageDown = null;
    pageSpoke = false;
    pageLoads += 1;
    pageLoaded = null;
    if (frame && pageAddress !== null) {
      frame.src = pageAddress;
    }
  }
  const pageAgain = new FrameAgain({
    awaits: () =>
      pageInView && !(pageSpoke || pageDown)
        ? `${pageLoads} ${pageAddress}`
        : null,
    hop: () => pageDown,
    load: (elsewhere) => {
      if (elsewhere) {
        // The page's media taken again, its address where it is served now among them.
        dispatchEvent(new CustomEvent("cawco:revision", { cancelable: true }));
      }
      loadPage();
    },
    origin: () => (pageAddress === null ? null : new URL(pageAddress).origin),
    seen: () => true,
    stands: () => pageSpoke && pageDown === null,
  });
  /** A whole screen's address: a dev server's or a folder's preview's, a sheet's, or a design folder's page's own on its stage. */
  const screenAddress = $derived.by(() => {
    if (!held?.embed || held.kind === "page" || build) {
      return null;
    }
    return held.kind === "component"
      ? designPageUrl(held.embed, stories)
      : held.embed;
  });
  /**
   * A page-sized design: a page, or a whole screen that lays itself out to
   * its frame, where a design graph is its stories at their own sizes.
   */
  const pageSized = $derived(!!held && !build);
  /** It has a frame to wait for. */
  const framed = $derived(
    pageAddress !== null || screenAddress !== null || !!(build && held?.embed)
  );
  /**
   * The design's own width, px: the program's `width`, or its widest story's
   * where that is wider. It stands at it, 1 CSS px per px; none, it takes the
   * well's width. Only what is framed stands at it: a line saying the piece
   * can't be opened or is gone takes the card's width, never a picture's it no
   * longer shows.
   */
  const picture = $derived.by(() => {
    const across = drawings.map(
      (one, at) => widths.get(at) ?? one.known?.w ?? 0
    );
    const widest = Math.max(
      namedWidth ?? 0,
      ...(drawings.length > 0 ? across : [known?.w ?? 0])
    );
    return framed && widest > 0 ? widest : undefined;
  });
  /**
   * A page-sized design's height, px, where it names its own width: that
   * screen's own (core `screenHeight`), real px whatever the page's window,
   * so a phone is judged at a phone's height and a desk at a desk's; null
   * where it names none, which stands at a screen's 16:10 under the media cap.
   */
  const screenTall = $derived(
    pageSized && namedWidth !== null ? screenHeight(namedWidth) : null
  );
  /** The frame's height: its screen's own, or as tall as it says it is (never where it stands at a `screen`'s); none until then, its class's 16:10. */
  const framedHeight = $derived.by(() => {
    const height = screenTall ?? (screen ? null : tall);
    return height === null ? undefined : `${height}px`;
  });

  /**
   * Which boot of its frame a whole screen's app last showed something of its
   * own in (core `EMBED_DRAWN`, its overlay's word), in the document its
   * frame holds now: each new one (core `EMBEDDED`) starts without. Its
   * frame's load is not that: a dev server's app (a dashboard) shows nothing
   * at its load and mounts once its modules compile and run, which on a cold
   * dev server takes seconds; shown at its load, it stood as an empty box in
   * the page's colour all that while, and so did every reload of it once its
   * first document had drawn.
   */
  let appDrawn = $state<number | null>(null);
  /**
   * Each word that its screen is still arriving: a new document in its frame
   * (core `EMBEDDED`), a file it loads come from its server (core
   * `EMBED_ARRIVING`), or a second its server held a request of it (core
   * `previewHeld`). Its {@link DRAW_MS} runs from the last: a dev server woken
   * from sleep answers the document at once and compiles the app's modules as
   * the page asks for them, which on a cold start (its install, its
   * dependencies bundled, its reload once they are) passes 30 s, and the
   * Preview said the page "showed nothing" while it was still arriving
   * (owner, 2026-11-07); and a cold Vite holds every module that imports a
   * dependency until it has scanned and bundled them, with nothing arriving.
   */
  let arrived = $state(0);
  const boot = new EmbedBoot({
    address: () => (screenAddress === null ? null : { at: screenAddress }),
    alone: true,
    late: () => decisionsWords.previewBlank(DRAW_MS / 1000),
    moves: () => arrived,
    place: () => box,
    shown: () => shaped,
  });
  /** It stands at its own shape: its frame has loaded and its app shows something. */
  const shaped = $derived(boot.loaded && appDrawn === boot.boot);
  /** The frame stood unseen under its wait (its skeleton), so its showing is the skeleton's reveal. */
  let underWait = false;

  /** What a whole screen's overlay says of the document its frame holds. */
  const heardScreen = (type: unknown): void => {
    // A new document in its frame (its overlay's first word, each load): a
    // dev server's reload after an edit or a restart shows nothing of its
    // own until it mounts again, so its wait stands over it until then,
    // never the frame's empty page.
    if (type === EMBEDDED) {
      appDrawn = null;
      arrived += 1;
    } else if (type === EMBED_ARRIVING) {
      arrived += 1;
    } else if (type === EMBED_DRAWN) {
      appDrawn = boot.boot;
      boot.booted();
    }
  };
  $effect(() => {
    const heard = (event: MessageEvent) => {
      if (event.source !== frame?.contentWindow) {
        return;
      }
      boot.heard();
      // The proxy's own page stands in its frame: nothing serves it.
      const down = downIn(event, frame);
      if (down) {
        if (pageAddress === null) {
          boot.down(down);
        } else {
          pageDown = down;
        }
        return;
      }
      pageSpoke = true;
      const said = pageSaid(event.data);
      // A page's layout, as its overlay tells it: as tall as it, and the edge fade where more stands past.
      if (said?.type === PAGE_EMBED_LAID) {
        tall = said.height;
        more = { above: said.above, below: said.below };
        return;
      }
      heardScreen(event.data?.type);
    };
    addEventListener("message", heard);
    return () => removeEventListener("message", heard);
  });

  /** How often a screen's server is asked whether it still holds a request of the page, while its clock runs. Our call. */
  const PING_MS = 1000;
  $effect(() => {
    if (screenAddress === null || !boot.awaited || shaped || boot.failed) {
      return;
    }
    const { origin } = new URL(screenAddress);
    let gone = false;
    const ask = async () => {
      if ((await previewHeld(origin)) && !gone) {
        arrived += 1;
      }
      if (!gone) {
        next = setTimeout(ask, PING_MS);
      }
    };
    let next = setTimeout(ask, PING_MS);
    return () => {
      gone = true;
      clearTimeout(next);
    };
  });

  /* --- What it says -------------------------------------------------------- */

  /** What a press on Open full size was refused, in the hub's words. */
  let refusal = $state("");
  let opening = $state(false);
  /** The preview in front of a panel at its whole size: where a chip of it opens (the host's `openReference`), as Canvas's Open to draw. */
  async function openFull() {
    opening = true;
    refusal = "";
    try {
      refusal = (await bridge()?.open(id)) ?? "";
    } finally {
      opening = false;
    }
  }
  /** What it still waits on: a turn among the page's frames, what it frames opening, or a design's first build; null once it stands drawn or says why it can't, and for a design whose build is in, which needs no words. */
  const waits = $derived.by((): "opening" | "turn" | null => {
    if (pageAddress !== null) {
      return pageLoaded === pageAddress ? null : "opening";
    }
    if (screenAddress !== null) {
      if (shaped || boot.failed) {
        return null;
      }
      return boot.turn === "waiting" ? "turn" : "opening";
    }
    return drawings.length === 0 && unbuilt === null ? "opening" : null;
  });
  /**
   * What its status says while it isn't drawn. Its line arrives after
   * `--duration-loop` by CSS (`animate-fade-in anim-delay-loop`), from the
   * moment it mounts, so every Preview not yet drawn says so, wherever it is
   * in the queue.
   */
  const waitLine = $derived.by(() => {
    if (!framed || waits === null) {
      return "";
    }
    return waits === "turn"
      ? decisionsWords.previewQueued(named())
      : decisionsWords.previewOpening(named());
  });
  /**
   * The least height of what stands in its frame's place (a down state, a
   * fault): the picture's own, so the card keeps its place and shape; null
   * for one never drawn anywhere, or a screen naming no width, which hold the
   * kit picture's.
   */
  const heldHeight = $derived.by(() => {
    if (screenTall !== null) {
      return `${screenTall}px`;
    }
    if (!known) {
      return null;
    }
    const sum = known.parts.reduce((all, part) => all + part.h, 0);
    return `calc(${sum}px + ${known.parts.length - 1} * var(--spacing-items))`;
  });
</script>

<!-- The frame's bones filling a box the frame's own size: its well's picture
     takes the box's height. -->
{#snippet bonesIn(box: string, size?: { h: string; w?: string })}
  <div class={box} style:block-size={size?.h} style:inline-size={size?.w}>
    <SkeletonOf
      label={waitWords.preview}
      bones={embedBones}
      fill
      loading
      place="decisions:embed"
    />
  </div>
{/snippet}

{#snippet screenWait()}
  <!-- At the frame's own box: a screen's 16:10 under the same media cap, so the page stands as tall as it will when the frame comes. -->
  {@render bonesIn(
    screenTall === null ? "aspect-16/10 max-h-vb-80 w-full" : "w-full",
    screenTall === null ? undefined : { h: `${screenTall}px` }
  )}
{/snippet}

{#snippet wait()}
  <!-- The well's wait (BrowserView.svelte's wait): one muted meta line at the well's top, `16px` in, after the live dot, arriving after the wait grace. The well stands it over its piece and holds it at the page's top while any of the piece is in view (Well.svelte `status`), so a frame taller than the view says it however far it is scrolled, never from a middle below the fold or under the page's foot. The live region stands throughout; its line comes and goes inside it. -->
  <p class="m-0 p-inset text-tx-2 type-meta" data-slot="wait-row" role="status">
    {#if waitLine}
      <span
        class="mark-line flex items-start gap-items animate-fade-in anim-delay-loop"
        ><span class="mark-cell"><LiveDot /></span><span
          class="min-w-0 wrap-anywhere">{waitLine}</span
        ></span
      >
    {/if}
  </p>
{/snippet}

{#snippet full()}
  <Button
    data-open-full
    disabled={opening}
    onclick={openFull}
    size="sm"
    variant="ghost">{decisionsWords.openFull}</Button
  >
{/snippet}

<Well
  action={pageSized ? full : undefined}
  artifact={id}
  caption={props.caption ? String(props.caption) : undefined}
  fills={pageSized && namedWidth === null}
  {picture}
  said={refusal}
  status={framed && waits !== null ? wait : undefined}
>
  {#if pageAddress !== null}
    {const standing = $derived(pageLoaded === pageAddress && !pageAgain.coming)}
    <!-- A page taller than its frame scrolls inside it, under the house edge fade (its 40px, `--spacing-row`) at its head and foot while more is past them. Wider than its well, its well scrolls it sideways. Until its frame has loaded it holds a screen's skeleton at the frame's own box, and past the grace the wait's line stands over it (`status`), as a screen's embed does: never a blank box. -->
    <div
      class={["relative", picture === undefined ? "w-full" : "flex-none"]}
      data-cawco-embed-place={id}
    >
      <!-- biome-ignore lint/a11y/noNoninteractiveElementInteractions: load asks the page how it is laid out, so the frame is as tall as it, and says it stands drawn. -->
      <!-- biome-ignore lint/security/useIframeSandbox: the page runs on an origin of its own, apart from this page's, which is the boundary; its scripts and its origin's pass (a SameSite cookie, which an opaque sandboxed origin never sends) are what it needs to run. -->
      <iframe
        bind:this={frame}
        class={[
          IMAGE_EDGE,
          "block rounded-xs border-0 ground-here transition-opacity duration-(--duration-base) not-data-more-below:data-more-above:mask-(--fade-above) not-data-more-above:data-more-below:mask-(--fade-below) data-more-above:data-more-below:mask-(--fade-both)",
          screenTall === null && "max-h-vb-80",
          picture === undefined ? "w-full" : "flex-none",
          framedHeight === undefined && "aspect-16/10",
          !standing && UNSHOWN,
        ]}
        data-cawco-artifact={id}
        data-drawn={standing || undefined}
        data-more-above={more.above || undefined}
        data-more-below={more.below || undefined}
        data-slot="embed"
        loading="lazy"
        onload={(event) => {
          const loaded = event.currentTarget.getAttribute("src");
          pageLoaded = loaded;
          // Its overlay tells how its page is laid out, now and as it moves (core `PAGE_EMBED_LAID`): this page reads nothing of another origin's.
          if (loaded) {
            frame?.contentWindow?.postMessage(
              { type: PAGE_EMBED_MEASURE } satisfies FrameSays,
              new URL(loaded).origin
            );
          }
        }}
        src={pageAddress}
        style:--fade="var(--spacing-row)"
        style:--fade-above={"linear-gradient(transparent, var(--color-tx) var(--fade))"}
        style:--fade-below={"linear-gradient(var(--color-tx) calc(100% - var(--fade)), transparent)"}
        style:--fade-both={"linear-gradient(transparent, var(--color-tx) var(--fade), var(--color-tx) calc(100% - var(--fade)), transparent)"}
        style:block-size={framedHeight}
        style:inline-size={picture === undefined ? undefined : `${picture}px`}
        title={named()}
      ></iframe>
      {#if !standing}
        <!-- The screen's skeleton over the page still loading; it goes in its reveal. -->
        <div class="absolute inset-0" out:reveal>
          {@render screenWait()}
        </div>
      {/if}
      {#if pageAgain.down}
        <!-- Nothing serves the page: every frame's down state, over its frame. -->
        <FrameDown
          class="absolute inset-0 rounded-xs"
          hop={pageAgain.down}
          onretry={() => {
            pageAgain.afresh();
            loadPage();
          }}
        />
      {/if}
    </div>
  {:else if held?.unavailable}
    {const unavailable = $derived(held.unavailable)}
    <!-- The hub knows it can't be shown now (its machine away or paused, its workspace retired, its version gone): every frame's down state in the picture's place and shape, no frame loaded. The page takes its media again as the hub's word moves (Host.svelte's `cawco:revision`), and it frames then. -->
    <FrameDown
      class={[
        "w-full rounded-xs",
        // Its words stand whole: a box narrower than they need grows past the shape it holds.
        heldHeight === null
          ? "aspect-16/10 max-h-vb-80 overflow-visible"
          : "min-h-(--held-h)",
      ].join(" ")}
      hop={unavailable}
      names={unavailable.machine
        ? { machine: called(unavailable.machine) }
        : undefined}
      style="--held-h: {heldHeight}"
    />
  {:else if build && held?.embed}
    <div
      class={[
        "flex flex-col items-start gap-items",
        picture === undefined ? "w-full" : "flex-none",
      ]}
      style:inline-size={picture === undefined ? undefined : `${picture}px`}
    >
      {#if missing.length > 0}
        <p class="type-meta w-full text-danger wrap-anywhere" role="alert">
          {graphWords.storiesMissing(
            canvasOf(held.embed).spec.name ?? "This canvas",
            missing
          )}
        </p>
      {/if}
      {#each drawings as one, at (at)}
        {#if one.inPage && build.state === "built" && build.page}
          <StoryInPage
            answers={answering !== null &&
              storyRefOf(one.stories[0] ?? "").file === answering.file}
            {args}
            artifact={id}
            known={one.known}
            least={namedWidth}
            mount={`${held.files ?? builtFilesBase(held.id)}${build.page.mount}`}
            name={named()}
            onacross={(across) => widths.set(at, across)}
            scheme={source.scheme()}
            story={one.stories[0] ?? ""}
            storyKey={one.key}
            width={one.width}
          />
        {:else}
          <StoryFrame
            address={one.address}
            artifact={id}
            bare={source.bare}
            known={one.known}
            least={namedWidth}
            name={named()}
            onanswer={source.answered}
            ondrawn={source.stood}
            onrest={(shape) => tellShape(one, shape)}
            onacross={(across) => widths.set(at, across)}
            scheme={source.scheme()}
            width={one.width}
          />
        {/if}
      {:else}
        <!-- Its first build is being made, or can't be: at the shape its media knows, else the kit picture's. -->
        <div
          class={["w-full", heldHeight === null && "aspect-16/10"]}
          data-cawco-embed-place={id}
          style:block-size={heldHeight}
        >
          {#if unbuilt === null}
            {@render bonesIn("size-full")}
          {:else}
            <EmbedFault
              fault={{
                kind: "failed",
                line: decisionsWords.previewFailed(unbuilt),
              }}
              name={named()}
              onretry={() =>
                dispatchEvent(
                  new CustomEvent("cawco:revision", { cancelable: true })
                )}
            />
          {/if}
        </div>
      {/each}
    </div>
  {:else if screenAddress !== null}
    <!-- One box for the frame and its wait, at the frame's own height from the start: a screen's 16:10, or its named width's screen, a skeleton of it until its app shows something, so nothing moves when it answers. -->
    <div
      bind:this={box}
      class={[
        "relative",
        picture === undefined ? "w-full" : "flex-none",
        screenTall === null && "aspect-16/10 max-h-vb-80",
      ]}
      data-cawco-embed-place={id}
      style:block-size={framedHeight}
      style:inline-size={picture === undefined ? undefined : `${picture}px`}
    >
      {#if boot.now && !boot.stopped}
        {#key boot.now.boot}
          <!-- It loads the moment its turn starts (embed-turns.ts), never lazily: a lazy frame below the view stayed blank while it held one of the page's few boot places until its boot ran out, and every frame after it waited. -->
          <!-- biome-ignore lint/a11y/noNoninteractiveElementInteractions: load says the frame is drawn, so the wait stands until then. -->
          <!-- biome-ignore lint/security/useIframeSandbox: the previewed app runs on its own origin (the preview proxy's), which is the boundary; a sandbox would take the forms, popups and downloads it is being tried with. -->
          <iframe
            bind:this={frame}
            class={[
              "block size-full rounded-xs border-0 ground-here transition-opacity duration-(--duration-base)",
              IMAGE_EDGE,
              !shaped && UNSHOWN,
            ]}
            data-cawco-artifact={id}
            data-drawn={shaped || undefined}
            data-shape={shaped ? "screen" : "waiting"}
            data-slot="embed"
            data-turn={boot.turn}
            onload={() => {
              boot.loaded = true;
            }}
            src={boot.now.at}
            title={named()}
            {@attach (node) => {
              if (!shaped) {
                underWait = true;
              } else if (underWait) {
                underWait = false;
                revealOn(node, "in");
              }
            }}
          ></iframe>
        {/key}
        {#if !shaped}
          <!-- The screen's skeleton over the frame still loading, for the whole wait; it goes in its reveal. -->
          <div class="absolute inset-0" out:reveal>{@render screenWait()}</div>
        {/if}
      {:else if !boot.stopped}
        {@render screenWait()}
      {/if}
      {#if boot.fault}
        <!-- Over the frame too: a server still down stands while its page loads again. -->
        <div class="absolute inset-0 rounded-xs ground-here">
          <EmbedFault
            fault={boot.fault}
            name={named()}
            names={{ server: held?.server }}
            onretry={() => boot.again()}
          />
        </div>
      {/if}
    </div>
  {:else if held?.unopened}
    <!-- The hub opened no origin for it as it served the page (every preview port in use): its words, and Try again serves the page's media again in place (Host.svelte's `cawco:revision`). -->
    <div
      data-slot="embed-unopened"
      class="flex flex-wrap items-center gap-items w-full"
      role="alert"
    >
      <p class="flex-1 min-w-0 m-0 type-meta text-danger wrap-anywhere">
        {held.unopened}
      </p>
      <Button
        icon={IconRefresh}
        label={commonWords.tryAgain}
        onclick={() => {
          dispatchEvent(
            new CustomEvent("cawco:revision", { cancelable: true })
          );
        }}
        size="sm"
        variant="neutral"
      />
    </div>
  {:else}
    <!-- One line in its well where the preview would stand, never a slab of its size. -->
    <p data-slot="media-gone" class="type-meta w-full text-tx-2 wrap-anywhere">
      {held
        ? `The ${held.kind} this card shows can't be opened here now.`
        : "What this card showed is gone."}
    </p>
  {/if}
</Well>
