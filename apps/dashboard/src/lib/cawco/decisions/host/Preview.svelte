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
  folder's preview or a sheet stands on an origin of its own the hub opened
  for it (hub server.ts `embedAt`), open in the panel or not, named in the
  page's media, loaded on its turn among the page's frames and alone in it
  (one dashboard's load at a time, the one in view first, embed-turns.ts),
  holding that turn
  until its app has mounted (core `EMBED_DRAWN`), and shown once its frame
  has loaded and its app shows something (that same word: a dev server's
  app mounts seconds after its frame's load), its wait saying so until then,
  or, `DRAW_MS` past its load, the last file its server sent it (core
  `EMBED_ARRIVING`) and the last second its server held a request of it
  (core `previewHeld`): a cold dev server still compiling, or holding the
  page's modules or data, is still opening, that it showed nothing. A
  design graph's Preview draws the stories its `stories` names (every one
  when it names none) as the component alone, each at the width it names,
  else in its own window as the graph's, from the design's build (core stage-build.ts
  `builtUrl`): content-hashed files the hub keeps and serves `immutable`, so
  every frame after a page's first takes them from the browser's cache, its
  machine asked nothing, and the build held shown while its machine is
  away; its address names its stories' keys, so it loads again only when
  one of them was built anew. While its first build is made it waits; one
  that can't be made says why. A design folder's stage serves its pages
  itself (core `canvasEmbedUrl`). It says how tall it stands and how wide
  its widest story is (runtime.ts `sayShape`), so its frame is that wide and
  that tall. Every frame takes its turn as the page opens, wherever it
  stands: a few boot at once, the nearest the view first (embed-turns.ts),
  so the page draws whole soon after it opens, what is in view first; once
  booted a frame stays until the page is left, so what
  was done in it survives a scroll and a scroll back finds it drawn. Each stands in its well, which hugs it
  and scrolls it sideways where it is wider (Well.svelte). While a screen's
  origin is asked and its turn waited for, the well holds its shape as a
  skeleton for the whole wait; a canvas waiting its turn or loading holds its
  skeleton at its picture's own shape as the page's media knows it (what an
  embed of its stories said, in any browser, else its stories as the stage
  drew them; the kit's picture where none was ever drawn) until it stands
  drawn, never an empty box. Every one not yet drawn says so past the wait
  grace, one muted line after the live dot at its box's top (BrowserView.svelte's
  wait; DESIGN.md, Skeleton; The Claim Of Nothing Rule): waiting its
  turn, or opening. One that can't stand says why in
  one line in its place and shape, with Try again: an origin unreached, the
  proxy's own page in its frame (`cawco:down`: its workspace not running,
  its server stopped, its session closed it, its server answered the page
  with an error status) or its overlay's word that the page threw before it
  loaded and shows nothing (`crashed`), a canvas that says it can't
  draw what it names (core `CANVAS_EMBED_FAILED`), a design whose build
  can't be made, or one whose frame loaded that says neither its shape nor
  why within `DRAW_MS`. One the hub knows can't
  be shown now (the page's media name it `unavailable`: its machine away,
  its workspace retired, its version gone) draws that down state in its
  place before any frame, and asks its origin nothing; a design graph's
  build the hub holds is never one. One the hub no longer
  holds says so in words where it would stand.
-->
<script lang="ts">
  import { isRecord } from "@cawco/core/is-record";
  import { named as called } from "@cawco/core/named";
  import {
    type FrameSays,
    type PageHeard,
    pageSaid,
  } from "@cawco/core/page-wire";
  import {
    askHubReach,
    PREVIEW_REACH_PATH,
    type PreviewWays,
    previewHeld,
    probePreview,
    unreachedOf,
  } from "@cawco/core/preview/reach";
  import { reservedShape, storiesRoom } from "@cawco/core/reserved-shape";
  import {
    CANVAS_EMBED_FAILED,
    CANVAS_EMBED_SEEN,
    CANVAS_EMBED_SIZE,
    canvasEmbedUrl,
    EMBED_ARRIVING,
    EMBED_DRAWN,
    EMBEDDED,
    type EmbedShape,
    FORMS,
    PAGE_EMBED_LAID,
    PAGE_EMBED_MEASURE,
    screenHeight,
    storiesKey,
  } from "@cawco/core/stage";
  import { builtUrl } from "@cawco/core/stage-build";
  import { commonWords } from "@cawco/core/words/common";
  import { decisionsWords } from "@cawco/core/words/decisions";
  import {
    previewsNeedWords,
    previewUnreachedWords,
  } from "@cawco/core/words/preview-reach";
  import { waitWords } from "@cawco/core/words/waits";
  import { Button } from "#lib/components/ui/button/index.js";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import embedBones from "#lib/components/ui/skeleton/bones/decisions-embed.bones.json";
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";
  import { IconRefresh } from "#lib/icons.js";
  import {
    dur,
    reveal,
    revealHere,
  } from "#lib/platform/motion/curves.svelte.js";
  import { track } from "#lib/platform/track.js";
  import FrameDown from "../../preview/FrameDown.svelte";
  import { type Down, downIn } from "../../preview/frame-down";
  import type { OpenUIRenderProps } from "../../views/openui/OpenUiRenderer.svelte";
  import { type EmbedTurn, embedTurn, scrollerOf } from "./embed-turns.js";
  import { bridge, pieceName, previewSourceHere } from "./page.svelte.js";
  import Well from "./Well.svelte";

  let {
    props,
  }: OpenUIRenderProps<{
    artifact: unknown;
    /** The args a direction sets over the stories it draws (a reply's block's direction); none where it sets none. */
    args?: unknown;
    caption?: unknown;
    stories?: unknown;
    width?: unknown;
  }> = $props();
  /**
   * The kit's image edge (theme.css `image-edge`), drawn inside the box:
   * on the frame, or on its box where the frame is wider than the box and
   * its far side would stand cut off.
   */
  const IMAGE_EDGE = "outline-1 -outline-offset-1 outline-image-edge";
  /** Where it finds what it draws and tells its shape: the decision page's media, or a reply's block's (page.svelte.ts `PreviewSource`). */
  const source = previewSourceHere();
  const id = $derived(String(props.artifact ?? ""));
  const held = $derived(source.media(id));
  const args = $derived(isRecord(props.args) ? props.args : undefined);
  /** A machine's preview's or a component canvas's address on its own origin, loaded on its turn; a page's is {@link pageAddress}. */
  const embedAddress = $derived(
    held?.kind === "page" ? undefined : held?.embed
  );
  /** What the page calls it, on screen and to a reader: never its artifact's name (page.svelte.ts `pieceName`). */
  const named = pieceName(() => props.caption, "preview");
  const stories = $derived(
    Array.isArray(props.stories) ? props.stories.map(String) : []
  );
  /** The width the program names for it, px; null where it names none. */
  const namedWidth = $derived(
    typeof props.width === "number" ? props.width : null
  );
  /** The key its at-rest shape is kept by (core `storiesKey`). */
  const shapeKey = $derived(storiesKey(stories, namedWidth, args));
  let frame = $state<HTMLIFrameElement>();
  /** The box the frame and its wait stand in: where the picture is on the page, for its turn (embed-turns.ts). */
  let box = $state<HTMLDivElement>();
  let tall = $state<number | null>(null);
  /** A component canvas's widest story, as it says it: its frame is that wide. */
  let saidWidth = $state<number | null>(null);
  /**
   * Its picture's shape from its first paint, from the page's media, by the
   * one rule every view of a design reserves by (core reserved-shape.ts
   * `reservedShape`): each story as its build drew it, else as a view last
   * said it, else as the stage last drew it; the frame and its skeleton
   * stand at it, so nothing moves when it draws. Null where none has been
   * drawn anywhere: the kit's picture stands in.
   */
  const known = $derived(reservedShape(held, stories, namedWidth, args));
  /**
   * The design's own width, px: the program's `width`, or the canvas's
   * widest story (as it says it, else as the page's media knows it) where
   * that is wider. Its frame stands at it, 1 CSS px per px; none, it takes the
   * well's width. Only a frame stands at it: a line saying the piece can't be
   * opened or is gone takes the card's width, never a picture's it no longer
   * shows.
   */
  const picture = $derived.by(() => {
    const widths = [
      typeof props.width === "number" ? props.width : 0,
      saidWidth ?? known?.w ?? 0,
    ];
    const widest = Math.max(...widths);
    return framed && widest > 0 ? widest : undefined;
  });
  /**
   * The width its frame's window stands at, px, where that is wider than its
   * picture (core reserved-shape.ts `storiesRoom`): its stories lay out in the
   * window their graph lays them out in, and the box shows the part of the window its picture is, the
   * crop's (core stage.ts `StoryCrop`). A frame as narrow as its crop laid a
   * dialog's popover out against a 530px window, 443px wide and 40px taller
   * than it draws at its own 1440. Null: the frame is its picture's width.
   */
  const room = $derived.by(() => {
    const at =
      held?.kind === "component"
        ? storiesRoom(held, stories, namedWidth)
        : null;
    return at !== null && picture !== undefined && at > picture ? at : null;
  });
  /** A page taller than its frame: more is above or below what it shows (the edge fade's cue). */
  let more = $state({ above: false, below: false });
  /** It stands at a screen's shape, known before it serves: a dev server's preview or a sheet, not a component canvas, which says its own height. */
  const screen = $derived(held?.kind !== "component");
  /**
   * A page-sized design: a page, a dev server's or a folder's preview, or a
   * sheet, a whole screen that lays itself out to its frame, where a
   * component canvas is its stories at their own sizes.
   */
  const pageSized = $derived(!!held && held.kind !== "component");
  /**
   * A page-sized design's height, px, where it names its own width: that
   * screen's own (core `screenHeight`), real px whatever the page's window,
   * so a phone is judged at a phone's height and a desk at a desk's; null
   * where it names none, which stands at a screen's 16:10 under the media cap.
   */
  const screenTall = $derived(
    pageSized && picture !== undefined ? screenHeight(picture) : null
  );
  /**
   * A canvas's frame's height until it says its own: the shape it reserves
   * ({@link known}), which it draws at, so nothing moves; with none known,
   * a screen's at its width, under its skeleton and clipped to its box, so
   * it boots in a viewport like a screen's. At no height it drew in a
   * viewport 0 tall, and the browser holds a frame of no area's animation
   * frames.
   */
  const bootHeight = $derived.by(() => {
    if (screen) {
      return;
    }
    if (known) {
      return `calc(${known.parts.reduce((all, part) => all + part.h, 0)}px + ${known.parts.length - 1} * var(--spacing-items))`;
    }
    return `${screenHeight(namedWidth ?? FORMS.desk)}px`;
  });
  /** The frame's height: its screen's own, or as tall as it says it is; none until then, its class's 16:10. */
  const framedHeight = $derived.by(() => {
    const height = screenTall ?? tall;
    return height === null ? undefined : `${height}px`;
  });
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
  /** Its frame's place among the page's frames waiting to boot (embed-turns.ts), held until it says its shape, its app has drawn, or why it can't. */
  let turn: EmbedTurn | undefined;
  /** Where its frame stands among the page's boots: waiting its turn, booting, or booted. */
  let turnState = $state<"waiting" | "booting" | "booted">("waiting");

  /**
   * The shape its canvas said at rest, told beside the page's own address
   * (hub preview.ts `PAGE_SHAPE_PATH`) where the media knew another: kept
   * for every next Preview of these stories at this width, in any browser.
   * Only the at-rest one (core `CANVAS_EMBED_SIZE`'s `rest`): after a list
   * opened and closed at 1540, the closed list's 506 was kept, and the next
   * load held its wells there and grew them 289px as the frames drew.
   * Unheard, the next stands at what the media knew; nothing waits on it.
   */
  const tellShape = (heard: EmbedShape) => {
    const had = held?.shapes?.said[shapeKey];
    if (had?.h === heard.h && had.w === heard.w) {
      return;
    }
    source.tellShape(id, {
      stories,
      width: namedWidth,
      ...(args ? { args } : {}),
      ...heard,
    });
  };

  /** What a whole screen's overlay says of the document its frame holds, heard: true for its words, false for any other. */
  /** Its frame's page has said anything at all: its origin answered, so no probe words a failure to reach it. */
  let frameSpoke = $state(false);
  const heardScreen = (type: unknown): boolean => {
    // A new document in its frame (its overlay's first word, each load): a
    // dev server's reload after an edit or a restart shows nothing of its
    // own until it mounts again, so its wait stands over it until then,
    // never the frame's empty page.
    if (type === EMBEDDED) {
      appDrawn = false;
      arrived += screen ? 1 : 0;
      return true;
    }
    // Its server still sends what the page loads (a cold dev server
    // compiling its modules as they are asked for): still opening, so its
    // clock starts again ({@link DRAW_MS}).
    if (type === EMBED_ARRIVING) {
      arrived += screen ? 1 : 0;
      return true;
    }
    // A whole screen's app has mounted (its overlay saw it show something of its own): the page's turn is the next screen's.
    if (type === EMBED_DRAWN) {
      appDrawn = true;
      turnState = "booted";
      turn?.done();
      return true;
    }
    return false;
  };

  /** A component canvas's own height and widest story, as it says them (agent canvas runtime `by=embed`): its frame is as tall and as wide. */
  $effect(() => {
    const heard = (event: MessageEvent) => {
      if (event.source !== frame?.contentWindow) {
        return;
      }
      frameSpoke = true;
      // The proxy's own page stands in its frame: nothing serves it.
      const down = downIn(event, frame);
      if (down) {
        failed = { kind: "down", ...down };
        turn?.done();
        return;
      }
      const said = pageSaid(event.data);
      // A page's layout, as its overlay tells it: as tall as it, and the edge fade where more stands past.
      if (said?.type === PAGE_EMBED_LAID) {
        tall = said.height;
        more = { above: said.above, below: said.below };
        return;
      }
      const why = failureIn(said);
      if (why !== null) {
        fail(why);
        return;
      }
      if (heardScreen(event.data?.type)) {
        return;
      }
      if (said?.type === CANVAS_EMBED_SIZE) {
        tall = said.height;
        saidWidth = said.width;
        turnState = "booted";
        turn?.done();
        if (said.rest === true) {
          tellShape({ h: tall, w: saidWidth });
        }
      }
    };
    addEventListener("message", heard);
    return () => removeEventListener("message", heard);
  });

  /** How often a screen's server is asked whether it still holds a request of the page, while its clock runs ({@link DRAW_MS}). Our call. */
  const PING_MS = 1000;
  /**
   * How long a frame has to say anything before its origin is probed, to
   * word why it hasn't: the frame's own load is the probe, and nothing
   * waits on this one. The brief's "about 2 s" (tsk-396).
   */
  const PROBE_AFTER_MS = 2000;
  /** `--duration-loop` in ms, in the unit host.css writes it (motion `dur`: its minifier writes `1000ms` as `1s`): a wait shows nothing before it (DESIGN.md, The Real Wait Rule). */
  const grace = () => dur("--duration-loop");
  /**
   * The address its frame loads: at once on its turn, with no ping before
   * it. A machine's preview is waited on by the proxy, which answers with
   * its own page naming the hop that failed (`cawco:down`); a frame whose
   * page says nothing within {@link PROBE_AFTER_MS} has its origin probed,
   * to say why this browser didn't reach it.
   */
  let ready = $state<string | null>(null);
  /** The ready frame finished loading: until then the wait stands over it, so no empty box shows. */
  let drawn = $state(false);
  /**
   * A whole screen's app shows something of its own (core `EMBED_DRAWN`,
   * its overlay's word), in the document its frame holds now: each new one
   * (core `EMBEDDED`) starts without. Its frame's load is not that: a dev
   * server's app (a dashboard) shows nothing at its load and mounts once its
   * modules compile and run, which on a cold dev server takes seconds; shown
   * at its load, it stood as an empty box in the page's colour all that
   * while, and so did every reload of it once its first document had drawn.
   */
  let appDrawn = $state(false);
  /**
   * Each word that its screen is still arriving: a new document in its frame
   * (core `EMBEDDED`), or a file it loads come from its server (core
   * `EMBED_ARRIVING`). Its {@link DRAW_MS} runs from the last.
   */
  let arrived = $state(0);
  /** The frame stood unseen under its wait (its skeleton), so its showing is the skeleton's reveal. */
  let underWait = false;
  /**
   * It stands at its own shape: a screen once its frame has loaded and its
   * app shows something ({@link appDrawn}); a component canvas once it has said its height (every Preview of a canvas
   * by that one rule, the first as the rest), never at a screen's 16:10
   * while it hasn't. Until then its wait stands.
   */
  const shaped = $derived(screen ? drawn && appDrawn : tall !== null);
  /** What its frame's shape is now, for a reader: a screen's 16:10, drawn at the height its canvas said, or waiting for that. */
  const shape = $derived.by(() => {
    if (!shaped) {
      return "waiting";
    }
    return tall === null ? "screen" : "drawn";
  });
  /**
   * Why it can't stand: its origin unreached, in the shared classifier's
   * words (core `previewUnreachedWords`); the proxy's own page in its frame,
   * naming the hop that didn't answer (`cawco:down`), drawn as every frame
   * draws it (FrameDown); or its frame's own failure, one line
   * (`decisionsWords.previewFailed`): the canvas's own why, or a draw that
   * never came ({@link DRAW_MS}).
   */
  let failed = $state<
    | { cause: string; kind: "unreached" }
    | ({ kind: "down" } & Down)
    | { kind: "failed"; line: string }
    | null
  >(null);
  /** It can't stand, for `why` (plain words, after "This preview didn't load:"): its wait ends, and its turn with it. */
  const fail = (why: string) => {
    failed = { kind: "failed", line: decisionsWords.previewFailed(why) };
    turn?.done();
  };
  /** Why a canvas says it can't draw what this Preview names (core `CANVAS_EMBED_FAILED`), in its own words; null for any other message. */
  const failureIn = (said: PageHeard | null): string | null =>
    said?.type === CANVAS_EMBED_FAILED ? said.why : null;
  /** Its draw's wait ({@link drawing}) has outlasted `--duration-loop`: the failure may show. */
  let slow = $state(false);
  /** Each Try again asks the origin again from the start. */
  let attempt = $state(0);
  /** How this hub's previews are reached, as its reach answer says it (core `PreviewWays`); unknown until the hub was asked. */
  let ways: PreviewWays | null = null;
  /** What previews need from this browser: a host-mode name stands on another host than this page's; a port on this one. */
  const previewsNeed = (at: URL) =>
    at.hostname === location.hostname
      ? previewsNeedWords({
          byHost: false,
          hostname: at.hostname,
          ports: ways?.ports ?? null,
          hostMode: ways?.hostMode ?? false,
        })
      : previewsNeedWords({ byHost: true, host: at.host });
  /** Its box stood in the view: a canvas has its frames from then (runtime.ts `settledHeight`), so its {@link DRAW_MS} runs from then. */
  let seen = $state(false);
  // A canvas's frame told its box stood in the view, once it has loaded: standing at no height until it says its shape, it can't see that itself.
  $effect(() => {
    if (seen && drawn && held?.kind === "component") {
      frame?.contentWindow?.postMessage(
        { type: CANVAS_EMBED_SEEN } satisfies FrameSays,
        "*"
      );
    }
  });
  /** Watches its card until it comes within `margin` of its scroller's view, then calls `came` once. */
  const watchNear = (place: Element, margin: string, came: () => void) => {
    const comes = new IntersectionObserver(
      (entries) => {
        if (entries.some((one) => one.isIntersecting)) {
          came();
          comes.disconnect();
        }
      },
      { root: scrollerOf(place), rootMargin: margin }
    );
    comes.observe(place);
    return () => comes.disconnect();
  };
  $effect(() => {
    const place = box;
    if (!place || seen || !embedAddress) {
      return;
    }
    return watchNear(place, "0px", () => {
      seen = true;
    });
  });
  /**
   * How long a canvas may take, once its frame has loaded and its box has
   * stood in the view, to say its shape or why it can't before its Preview
   * says it didn't load: what is left is evaluating its build and mounting
   * its stories. It says its shape once its
   * stories have settled over their frames (runtime.ts `settledHeight`),
   * which a browser gives a cross-origin frame off the page's screen only
   * once it is scrolled to, so the clock runs from {@link seen}. Our call:
   * past any page's evaluation, short of a wait nobody reads as loading. A
   * frame that says neither (a page that isn't the canvas, an import that
   * never settles) is otherwise an empty box for good. A whole screen has
   * as long to show something ({@link appDrawn}) from its frame's load, and
   * again from each new document in it and each file its server sent it
   * since ({@link arrived}): a dev server woken from sleep answers the
   * document at once and compiles the app's modules as the page asks for
   * them, which on a cold start (its install, its dependencies bundled, its
   * reload once they are) passes 30 s, and the Preview said the page
   * "showed nothing" while it was still arriving (owner, 2026-11-07). Its
   * server may also hold what the page asked for, with nothing arriving: a
   * cold Vite holds every module that imports a dependency until it has
   * scanned and bundled them, and a route waits on its data; so its clock
   * starts again too each second the server holds a request of the page
   * (core `previewHeld`, the machine's listener's word). So it says so only
   * of a page that showed nothing for 30 s with nothing more coming and
   * nothing held; until then it is opening.
   */
  const DRAW_MS = 30_000;
  /** Its draw's clock runs: its frame loaded, its box in the view ({@link seen}). */
  const awaited = $derived(seen && drawn);
  $effect(() => {
    track(arrived);
    if (!awaited || shaped || failed) {
      return;
    }
    const late = setTimeout(() => {
      fail(
        screen
          ? decisionsWords.previewBlank(DRAW_MS / 1000)
          : decisionsWords.previewLate(DRAW_MS / 1000)
      );
    }, DRAW_MS);
    return () => clearTimeout(late);
  });
  // While a screen's clock runs, its server is asked each second whether it
  // still holds a request of the page ({@link DRAW_MS}).
  $effect(() => {
    const embed = embedAddress;
    if (!(embed && screen && awaited) || shaped || failed) {
      return;
    }
    const { origin } = new URL(embed);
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
  /**
   * The address its frame loads: a whole screen's origin; a design graph's
   * build of the stories it names, at their keys (core stage-build.ts
   * `builtUrl`), so it loads again only when one of them was built anew; a
   * design folder's stage, which serves its pages itself. None while its
   * build's first is being made, and a fault where it can't be made or
   * holds none of its stories.
   */
  const frameAt = $derived.by((): { at: string } | { why: string } | null => {
    const embed = embedAddress;
    if (!(embed && held)) {
      return null;
    }
    if (held.kind !== "component") {
      return { at: embed };
    }
    const { build } = held;
    if (!build) {
      return { at: canvasEmbedUrl(embed, stories, namedWidth, args) };
    }
    if (build.state === "building") {
      return null;
    }
    if (build.state === "failed") {
      return { why: build.why };
    }
    const at = builtUrl(
      embed,
      held.id,
      build.stories,
      stories,
      namedWidth,
      args
    );
    return at === null ? { why: decisionsWords.previewUnbuilt } : { at };
  });
  /**
   * Its frame's address and why it can't have one, as text: the media a page
   * takes again (another piece moved, another story of its design built
   * anew) leaves them as they were, so its frame stays loaded.
   */
  const frameUrl = $derived(frameAt && "at" in frameAt ? frameAt.at : null);
  const frameFault = $derived(frameAt && "why" in frameAt ? frameAt.why : null);
  /** A whole screen's frame, which boots alone (embed-turns.ts). */
  const bootsAlone = $derived(held?.kind !== "component");
  $effect(() => {
    const at = frameUrl;
    const why = frameFault;
    const alone = bootsAlone;
    track(attempt);
    ready = null;
    drawn = false;
    appDrawn = false;
    failed = null;
    if (why !== null) {
      fail(why);
      return;
    }
    if (at === null) {
      return;
    }
    let gone = false;
    // Every frame of the page takes its place among its boots as it nears the view, the one in view first (embed-turns.ts); a whole screen boots alone.
    turnState = "waiting";
    turn = embedTurn(
      () => box,
      () => {
        if (!gone) {
          turnState = "booting";
          ready = at;
        }
      },
      alone
    );
    return () => {
      gone = true;
      turn?.done();
      turn = undefined;
    };
  });

  // Its frame loading and silent for PROBE_AFTER_MS of standing in the
  // view: its origin is probed, and one this browser doesn't reach says why
  // in its place. Off the view a frame is silent by design (a browser gives a
  // cross-origin frame there no rendering steps), so its silence there says
  // nothing of its origin: it is never probed, and its time out of the view
  // never counts.
  $effect(() => {
    const address = ready;
    const embed = embedAddress;
    const place = box;
    track(attempt);
    frameSpoke = false;
    if (!(address && embed && place)) {
      return;
    }
    const at = new URL(embed);
    let gone = false;
    let late: ReturnType<typeof setTimeout> | undefined;
    const inView = new IntersectionObserver(
      (entries) => {
        clearTimeout(late);
        if (entries.at(-1)?.isIntersecting) {
          late = setTimeout(probe, PROBE_AFTER_MS);
        }
      },
      { root: scrollerOf(place) }
    );
    inView.observe(place);
    const probe = async () => {
      if (frameSpoke) {
        return;
      }
      const hubReach = (origin: string) =>
        askHubReach(
          `${PREVIEW_REACH_PATH}?origin=${encodeURIComponent(origin)}`,
          (heard) => {
            ways = heard;
          }
        );
      const why = unreachedOf(await probePreview(at.origin, hubReach));
      // Its server down or still starting is the origin reached: the
      // proxy's page in the frame says that hop (`cawco:down`).
      if (
        gone ||
        frameSpoke ||
        !why ||
        why.cause === "down" ||
        why.cause === "status"
      ) {
        return;
      }
      if (!ways) {
        // An answered probe never asked the hub, whose answer names how its
        // previews are reached: asked once, for the words' fix.
        await hubReach(at.origin);
      }
      if (!gone) {
        failed = {
          kind: "unreached",
          cause: previewUnreachedWords(at.host, why, previewsNeed(at)),
        };
        turn?.done();
      }
    };
    return () => {
      gone = true;
      inView.disconnect();
      clearTimeout(late);
    };
  });

  /** Its draw has begun, as the page opens: a failure shows only once this has outlasted the grace. */
  const drawing = $derived(!!embedAddress);
  $effect(() => {
    track(attempt);
    slow = false;
    if (!drawing) {
      return;
    }
    const after = setTimeout(() => {
      slow = true;
    }, grace());
    return () => clearTimeout(after);
  });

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
  /** It has a frame to wait for: a page, or an embed the hub opened an origin for. */
  const framed = $derived(pageAddress !== null || !!embedAddress);
  /** It stands drawn: a page or a screen once its frame has loaded, a canvas once it has also said its shape. */
  const standing = $derived.by(() => {
    if (pageAddress !== null) {
      return pageLoaded === pageAddress;
    }
    return screen ? shaped : shaped && drawn;
  });
  /**
   * What its status says while it isn't drawn: an embed waiting for its turn
   * among the page's frames, or
   * opening on its turn; a page opening from the moment it mounts; nothing
   * once it stands drawn or failed. Its line arrives after `--duration-loop`
   * by CSS (`animate-fade-in anim-delay-loop`), from the moment it mounts, so every
   * Preview not yet drawn says so, wherever it is in the queue.
   */
  const waitLine = $derived.by(() => {
    if (!framed || standing || failed) {
      return "";
    }
    return pageAddress === null && turnState === "waiting"
      ? decisionsWords.previewQueued(named())
      : decisionsWords.previewOpening(named());
  });
  /** The failure stands once the grace is over: inside it the wait shows nothing of its own. */
  const fault = $derived(slow ? failed : null);
  /**
   * The box's least height where a fault stands in it: the picture's own as
   * its wait held it (its said height, else its stories' as the media knows
   * them, `12px` between), so the card keeps its place and shape when
   * the picture fails, or a named width's screen height; null for a screen
   * naming no width, or a canvas never drawn anywhere, which hold the kit
   * picture's.
   */
  const heldHeight = $derived.by(() => {
    if (screen) {
      return screenTall === null ? null : `${screenTall}px`;
    }
    if (tall !== null) {
      return `${tall}px`;
    }
    if (!known) {
      return null;
    }
    const sum = known.parts.reduce((all, part) => all + part.h, 0);
    return `calc(${sum}px + ${known.parts.length - 1} * var(--spacing-items))`;
  });
  /**
   * A component canvas's box holds its picture's shape from its first paint
   * ({@link heldHeight}, else the kit picture's 16:10), whatever stands in
   * it: its skeleton is a layer over the box, never in its flow, so while
   * the skeleton goes in its reveal and the frame comes at its own height,
   * the two never stand one under the other (the box stood at both, 795
   * over 819, for the reveal's 400 ms, and the page moved under it twice).
   */
  const reserved = $derived(!(screen || fault));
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
  caption={props.caption ? String(props.caption) : undefined}
  fills={pageSized && picture === undefined}
  {picture}
  said={refusal}
  status={framed && !fault ? wait : undefined}
>
  {#if pageAddress !== null}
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
          tall === null && screenTall === null && "aspect-16/10",
          !standing && "opacity-0",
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
    </div>
  {:else if held?.unavailable}
    {@const unavailable = held.unavailable}
    <!-- The hub knows it can't be shown now (its machine away or paused, its workspace retired, its version gone): every frame's down state in the picture's place and shape, no frame loaded. The page takes its media again as the hub's word moves (Host.svelte's `cawco:revision`), and it frames then. -->
    <FrameDown
      class={[
        "w-full rounded-xs",
        heldHeight === null ? "aspect-16/10 max-h-vb-80" : "min-h-(--held-h)",
      ].join(" ")}
      down={unavailable.down}
      names={unavailable.machine
        ? { machine: called(unavailable.machine) }
        : undefined}
      style="--held-h: {heldHeight}"
      why={unavailable.why}
    />
  {:else if embedAddress}
    <!-- One box for the frame and its wait, at the frame's own height as soon as that is known. A dev server's preview or a sheet is a screen: it holds a screen's 16:10 from the start, a skeleton of it until the wait outlasts its grace, so nothing moves when it answers. A component canvas's height is known only once it says it (CANVAS_EMBED_SIZE), so its box holds its picture's own shape as the page's media knows it from its first paint (the kit's picture where none was ever drawn), its skeleton a layer over it until it stands drawn (said and loaded), its frame loading at no height under that layer, then at its own height. Past the grace the wait's line stands at the box's top over the skeleton, until it stands drawn; then the row stands over the frame, empty. An origin that can't be reached, a frame the proxy's own page stands in, a canvas that says it can't draw, or one that says nothing within DRAW_MS says why in its place and shape past the grace, with Try again: never an empty box. The live region is the row's one line throughout. -->
    <div
      bind:this={box}
      class={[
        "relative",
        picture === undefined ? "w-full" : "flex-none",
        reserved && (heldHeight === null ? "aspect-16/10" : "min-h-(--held-h)"),
        (room !== null || !(screen || tall !== null)) &&
          "overflow-clip fold-flat",
        // A frame wider than its box draws its edge on the box, the part it shows: on the frame, its far side stood cut off.
        room !== null && drawn && shaped && ["rounded-xs", IMAGE_EDGE],
      ]}
      data-cawco-embed-place={id}
      style:--held-h={reserved ? heldHeight : undefined}
      style:inline-size={picture === undefined ? undefined : `${picture}px`}
    >
      {#if fault?.kind === "down"}
        <!-- Every frame's down state, in the picture's own place and shape (`heldHeight`, else the kit picture's 16:10), at the picture's height whatever it says. -->
        <FrameDown
          class={[
            "w-full rounded-xs",
            heldHeight === null
              ? "aspect-16/10 max-h-vb-80"
              : "h-(--held-h) overflow-y-auto fold-room-0",
          ].join(" ")}
          down={fault.down}
          onretry={() => {
            attempt += 1;
          }}
          style="--held-h: {heldHeight}"
          why={fault.why}
        />
      {:else if fault}
        <!-- In the picture's own place and shape (`heldHeight`, else the kit picture's 16:10), never a box that says nothing: what happened in one line, then Try again. Its height is the picture's, never its words': a picture shorter than them scrolls them, and nothing on the page moves when it fails. -->
        <div
          class={[
            "flex w-full flex-col items-center justify-center-safe gap-items px-inset pt-inset fold-room-inset text-center",
            heldHeight === null
              ? "aspect-16/10 max-h-vb-80"
              : "h-(--held-h) overflow-y-auto",
          ]}
          data-slot="embed-fault"
          role="alert"
          style:--held-h={heldHeight}
        >
          {#if fault.kind === "unreached"}
            <p class="type-label text-tx wrap-anywhere">
              {decisionsWords.previewUnreached(named())}
            </p>
            <p
              class="type-meta text-danger wrap-anywhere"
              data-slot="embed-cause"
            >
              {fault.cause}
            </p>
          {:else}
            <p class="type-label text-tx wrap-anywhere" data-slot="embed-cause">
              {fault.line}
            </p>
          {/if}
          <Button
            icon={IconRefresh}
            label={commonWords.tryAgain}
            onclick={() => {
              attempt += 1;
            }}
            size="sm"
            variant="neutral"
          />
        </div>
      {:else}
        {#if ready}
          <!-- It loads the moment its turn starts (embed-turns.ts), never lazily: a lazy frame below the view stayed blank while it held one of the page's few boot places until its boot ran out, and every frame after it waited. -->
          <!-- biome-ignore lint/a11y/noNoninteractiveElementInteractions: load says the frame is drawn, so the wait stands until then. -->
          <!-- biome-ignore lint/security/useIframeSandbox: the previewed app runs on its own origin (the preview proxy's), which is the boundary; a sandbox would take the forms, popups and downloads it is being tried with. -->
          <iframe
            bind:this={frame}
            class={[
              "block rounded-xs border-0 ground-here transition-opacity duration-(--duration-base)",
              room === null && ["w-full", IMAGE_EDGE],
              tall === null &&
                screenTall === null &&
                (screen
                  ? "aspect-16/10 max-h-vb-80"
                  : "pointer-events-none absolute inset-x-0 top-0"),
              !(drawn && shaped) && "opacity-0",
            ]}
            data-cawco-artifact={id}
            data-drawn={drawn || undefined}
            data-shape={shape}
            data-slot="embed"
            data-turn={turnState}
            onload={() => {
              drawn = true;
            }}
            src={ready}
            style:block-size={framedHeight ?? bootHeight}
            style:inline-size={room === null ? undefined : `${room}px`}
            title={named()}
            {@attach (node) => {
              if (!(drawn && shaped)) {
                underWait = true;
              } else if (underWait) {
                underWait = false;
                revealHere(node);
              }
            }}
          ></iframe>
          {#if !shaped && screen}
            <!-- The screen's skeleton over the frame still loading, for the whole wait; it goes in its reveal. -->
            <div class="absolute inset-0" out:reveal>
              {@render screenWait()}
            </div>
          {/if}
        {:else if screen}
          {@render screenWait()}
        {/if}
        {#if !(screen || (shaped && drawn))}
          <!-- A canvas waiting its turn or loading: its bones at its picture's own shape as the page's media knows it (`known`: what an embed of these stories said, else each story as drawn, one under another; the kit's picture where none was ever drawn), over its frame once that holds its height; it goes in its reveal as the frame comes. -->
          <div class="absolute inset-0" data-slot="embed-wait" out:reveal>
            {#if tall === null && known}
              <div class="flex flex-col items-start gap-items">
                {#each known.parts as part, at (at)}
                  {@render bonesIn(part.w === null ? "w-full" : "", {
                    h: `${part.h}px`,
                    w: part.w === null ? undefined : `${part.w}px`,
                  })}
                {/each}
              </div>
            {:else if tall === null}
              {@render bonesIn("aspect-16/10 w-full")}
            {:else}
              {@render bonesIn("w-full", { h: `${tall}px` })}
            {/if}
          </div>
        {/if}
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
