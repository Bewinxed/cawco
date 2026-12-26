<script lang="ts" module>
  /** A skeleton's bones: its own box, or a grid's box of copies. */
  const BONES = "[data-bones-box]";

  /**
   * The bones the server drew in the page's HTML, found as this module first
   * loads in the browser, before the page hydrates: painted in the first
   * frame, so seen, whatever an intersection observer has yet to report.
   */
  const drawnByServer = new WeakSet<Element>(
    typeof document === "undefined" ? [] : document.querySelectorAll(BONES)
  );

  /**
   * The page has no skeleton of the server's left to hydrate: none stood in
   * its HTML as this module loaded, or a skeleton's effects have run once.
   * Until then every skeleton builds every captured layer, as the server
   * drew them in the HTML it hydrates, its sheet's container queries showing
   * the one its box fits.
   */
  let hydrated =
    typeof document !== "undefined" && document.querySelector(BONES) === null;
</script>

<script lang="ts">
  /**
   * The skeleton of a piece, drawn in the server's HTML in the shape the
   * piece will take, so it stands in the first paint and nothing moves when
   * the content lands (owner's decisions of 2026-11-25).
   *
   * Its bones are captured from the piece itself at build time (`bun run
   * bones`: boneyard reads the piece's fixture on /dev/bones at every box
   * width where its layout changes), and drawn here (bones/draw.ts): the
   * every captured layout, a container query on the bones' own box showing
   * the one that fits, and once its box is measured in this browser only
   * that one (shape.ts `fittedLayer`). The shape is the typical one its
   * screen passes in, as captured at build time: nothing of a last visit
   * is read (owner's pick, design-system page d646f8d3).
   *
   * The screen imports its piece's bones itself and hands them over
   * (`bones`, and a list's empty state as `empty`), so they load with the
   * screen that draws them, for its server render and its hydration, and
   * with no other page:
   *
   *   import rows from "#lib/components/ui/skeleton/bones/kit-rows.bones.json";
   *   <SkeletonOf bones={rows} label={waitWords.machines} place="fleet:machines" {loading}>…
   *
   * Content landed with `loading` false draws no bones and reads none.
   *
   * Every wait has a spoken name (`label`, "Loading diff", from core's
   * waits words): a polite status, visually hidden, says it while the data
   * is coming and falls silent once it has landed. The bones themselves are
   * hidden from assistive technology.
   *
   * - `fill`: the piece's height is its place's (an embedded page's frame,
   *   a remote browser's view, a well as tall as what it will hold). The
   *   skeleton takes its container's block size (`h-full`, or what `class`
   *   gives it), and its bones' box is a size container: the part the
   *   piece marks to stretch (`data-bones-stretch`) takes the box's height
   *   less the captured layer's, what stands below it moves down by as
   *   much, and what spans it grows, in container units, so the server's
   *   HTML draws it with no script. The content fills the same box;
   *   `inset` keeps the bones clear of room at its edges (a composer over
   *   the box's foot).
   * - `grid`: the piece is one item of a grid of `typical.count` (a member card, a
   *   masonry's card), captured alone; the bones are drawn as that many
   *   copies in a CSS grid laid out by `grid`, the classes the real list's
   *   grid uses, each copy picking its layer from its own cell's width. A
   *   grid with no items draws `empty`, as a list does.
   * - `mounted`: the content stands mounted while it waits, laid out under
   *   the bones in their box and unseen (an image that must be in the page
   *   to load, rows measured before they show), and is handed over with the
   *   bones' fade when `loading` turns false.
   * - `deferred`: the bones stand outside the first view (a transcript's
   *   room before its rows, above the screen it opens on): the server draws
   *   each layer's room and none of its bones, and the bones are drawn once
   *   the box has fitted its one layer in this browser. Drawn in the HTML,
   *   the room's three turns at every captured width were 1.9 MB of a
   *   conversation's 2.6 MB page, none of it seen.
   * - `column`: the skeleton's own box is a flex column that may shrink
   *   (`flex min-h-0 flex-col`), which the content takes part in as if it
   *   stood there itself (the content's own box is the same column once it
   *   has landed), so a pane's column of parts reaches the content's
   *   children. Where the box stands in its parent (its share, its place)
   *   is the caller's `class`, which places it and nothing more, as on
   *   every kit part.
   *
   * The look: 1px outlines at each element's own radius, the piece's own
   * faintest, the shapes it holds firmer, content outlines full, all under
   * one strength (--line-alpha); words as rows of faint Braille glyphs at
   * their ink's height; marks as line icons; a picture's well as the
   * dot-matrix's square LEDs, breathing, fading to its edges. One band of coral light sweeps
   * each layer (two composited translates), from the first frame.
   *
   * When the data lands, each bone fades while the content under it
   * sharpens from a 4px blur over --duration-base, in reading order a step
   * apart, the blur a pane over each part fading with its bone (only
   * opacity animates); with reduced motion there is no light and no blur,
   * and the hand-over is a fade. Bones nobody saw are not handed over: if
   * the content lands before the bones were first drawn in view (data at
   * hand as a panel opens), or while they stand out of view, they go at
   * once and the content is simply there.
   */
  import type { Snippet } from "svelte";
  import { untrack } from "svelte";
  import { keepDevicePixel } from "#lib/platform/device-ratio.svelte.js";
  import { frameObserver, frameSize } from "#lib/platform/frame-observer.js";
  import { drawsServed } from "#lib/platform/served-root/served-root.js";
  import { cn } from "#lib/utils.js";
  import {
    draw,
    type Item,
    layerStyle,
    isList as listOf,
    type PieceBones,
  } from "./bones/draw.js";
  import {
    fittedLayer,
    PLACE_KEY,
    rememberSkeletonLayer,
    type SkeletonShape,
  } from "./shape.js";

  /** A box that is its parent grid's columns over again, each of its own children across them all. */
  const SHARED = "col-span-full grid grid-cols-subgrid *:col-span-full";

  let {
    bones,
    empty,
    label,
    place,
    loading,
    typical = {},
    fill = false,
    inset,
    column = false,
    grid,
    mounted = false,
    deferred = false,
    class: className,
    children,
  }: {
    /** The piece's captured bones, imported by the screen from `bones/<name>.bones.json`. */
    bones: PieceBones;
    /** A list's (or a grid's) empty state's bones, `bones/<name>.empty.bones.json`, drawn where it last held nothing. */
    empty?: PieceBones;
    /** The wait's spoken name, said while the data is coming ("Loading diff"). */
    label: string;
    /** This skeleton's place on its screen, a stable key: the layer its box fits is kept under it in this browser. */
    place: string;
    /** The piece's data is still coming. */
    loading: boolean;
    /** The shape the bones are drawn in: the screen's typical rows and lines. */
    typical?: SkeletonShape;
    /** Its height is its place's: the part the piece marks `data-bones-stretch` takes the room. */
    fill?: boolean;
    /**
     * With `fill`, the room at the box's edges the bones stand clear of while
     * the content keeps the whole box (a CSS `inset`, e.g. a composer's
     * clearance at the foot: `0 0 var(--composer-clearance)`); none by default.
     */
    inset?: string;
    /** The piece is one item of a grid of `typical.count`, laid out by these classes (the real list's own grid). */
    grid?: string;
    /** The content stands mounted, unseen, under the bones while it waits. */
    mounted?: boolean;
    /** The bones stand outside the first view: drawn once the box has fitted its layer, never in the server's HTML. */
    deferred?: boolean;
    /** The skeleton's own box is a flex column that may shrink, which the content's children stand in; `shared`, a part of its parent's grid, whose columns they stand on. */
    column?: boolean | "shared";
    /** Where the skeleton's box stands in its parent: placement only. */
    class?: string;
    /** The piece itself, drawn once it has its data (from the start, unseen, with `mounted`). */
    children?: Snippet;
  } = $props();

  if (!PLACE_KEY.test(untrack(() => place))) {
    throw new Error(
      `A skeleton's place key holds only letters, digits and : . / _ - ("${untrack(() => place)}")`
    );
  }

  const shape = $derived(typical);
  keepDevicePixel();
  /** Its rows or items are counted: a list, or a grid's items. */
  const isList = $derived(grid !== undefined || listOf(bones));
  const nothing = $derived(isList && shape.count === 0 ? empty : undefined);
  /** A grid's copies of its item; none where it draws one piece. */
  const cells = $derived(
    grid === undefined || nothing
      ? null
      : Array.from({ length: Math.max(0, shape.count ?? 1) }, (_, k) => k)
  );
  // Drawn only while it is shown: content landed from the start reads no
  // bones.
  const drawing = $derived(
    nothing ? draw(nothing, {}, place) : draw(bones, shape, place)
  );
  /** The sheet that shows the layer that fits (bones/draw.ts `layerStyle`). */
  const sheet = $derived(layerStyle(drawing));
  /** A layer's key: its capture set and its first captured width. */
  const keyOf = (layer: { set: number; from: number }) =>
    `${layer.set}:${layer.from}`;
  /**
   * The layer a box `width` wide fits: the capture set whose media query
   * holds (the one with none where no other does), then the last of its
   * layers whose start the width reaches, as the sheet's container queries
   * pick it.
   */
  const layerAt = (width: number) => {
    const set = drawing.media.findIndex(
      (media) => media !== null && matchMedia(media).matches
    );
    const inSet = drawing.layers.filter(
      (l) => l.set === (set === -1 ? drawing.media.indexOf(null) : set)
    );
    return inSet.findLast((layer) => layer.at <= width) ?? inSet[0];
  };
  /**
   * The layer this place's box fits, as its first frame reads it
   * (`fitLayer`): until then, in a skeleton mounted once the page has
   * hydrated, the one it fitted last in this browser (empty: none yet);
   * null, every layer, while it draws the server's HTML, which drew them
   * all: the page's own hydration, and a served region's (served-root
   * `drawsServed`), which hydrates after the page's has run its skeletons'
   * effects.
   */
  let fits = $state<string | null>(
    untrack(() =>
      hydrated && !drawsServed() ? (fittedLayer(place) ?? "") : null
    )
  );
  $effect(() => {
    hydrated = true;
  });
  /**
   * The layers built: over the server's HTML all of them, else one: the one
   * that fits, or, where this place has fitted none of this drawing's yet,
   * the one the window's width does. Its first frame corrects either before
   * it paints (`fitLayer`), so no mount brings a sheet: one added
   * or taken away restyles the whole document in WebKit, and each place's
   * first wait did both (the command palette's first open, 330 ms of it).
   */
  const built = $derived.by(() => {
    if (fits === null) {
      return drawing.layers;
    }
    const one =
      drawing.layers.find((l) => keyOf(l) === fits) ?? layerAt(innerWidth);
    return one ? [one] : drawing.layers;
  });
  /**
   * A drawing of one layer in one capture set that every media takes: its
   * sheet would show that layer at every width, which it does with none.
   * Drawn with its sheet, each mount and each hand-over added or took away a
   * `<style>` of the page's, and WebKit restyles the whole document for
   * either (a session card's tail in the rail: 0.9 s at 400 extra rows).
   */
  const sheetless = $derived(
    drawing.layers.length === 1 &&
      drawing.media.length === 1 &&
      drawing.media[0] === null
  );
  /**
   * One layer built stands alone: no sheet picks it, and it is shown
   * whatever its box's width, until the box's first frame builds the one it
   * fits (`fitLayer`). Its key is not the sheets' (`data-from`), so another
   * skeleton's sheet of the same bones on the page leaves it shown too.
   */
  const lone = $derived(
    built.length === 1 && (drawing.layers.length > 1 || sheetless)
  );
  /**
   * Builds the layer the bones' box fits at its width (`layerAt`), read as
   * the box is first laid out and drawn in that frame (`frameSize`), so a
   * layer guessed or remembered wrong is never painted. A box that resizes
   * past its layer builds the one it fits now in the next frame.
   */
  const fitLayer = frameSize(
    (node: HTMLElement) => node.getBoundingClientRect().width,
    (width) => {
      const fit = layerAt(width);
      if (fit) {
        const key = keyOf(fit);
        rememberSkeletonLayer(place, key);
        if (key !== fits) {
          fits = key;
        }
      }
    }
  );
  /** The bones are drawn: always, but where `deferred` holds them until one layer fits. */
  const drawsPieces = $derived(!deferred || fits !== null);
  /** Each copy's steps in the hand-over start after the copy before's. */
  const cellSteps = $derived(
    Math.max(0, ...drawing.layers.flatMap((l) => l.items.map((it) => it.at))) +
      1
  );

  /** The hand-over has ended; null where the content was here from the start. */
  let ended = $state<boolean | null>(null);
  $effect.pre(() => {
    if (loading) {
      ended = false;
    }
  });

  /**
   * The bones' width as they waited, held through their fade: once the
   * content stands, the box may take the content's own width (a
   * shrink-to-fit parent), and the fading bones keep the drawing they had.
   * Read as the box is sized while it waits, never at the hand-over, when
   * the content is already laid out; and inside a delivery, from its first
   * report on, since nothing is drawn from it while it waits: read as it
   * mounted, each skeleton laid the page out in the flush that mounted it.
   */
  let waited = $state<number | undefined>(undefined);
  const keepWidth = (node: HTMLElement) => {
    let width: number | undefined;
    const sized = frameObserver(
      () => {
        if (width !== undefined && untrack(() => loading)) {
          waited = width;
        }
      },
      {
        read: () => {
          ({ width } = node.getBoundingClientRect());
        },
      }
    );
    sized.observe(node);
    return () => sized.disconnect();
  };
  const held = $derived(
    loading || waited === undefined ? undefined : `${waited}px`
  );
  const bonesShown = $derived(loading || ended === false);

  /** The bones' box (a grid's: the box holding its copies), whose fades the hand-over reads. */
  let layersBox = $state<HTMLElement | null>(null);

  /**
   * The bones have been drawn in view and stand there: an intersection
   * observer reports after the frame's layout, so its first report in view
   * comes once they are painted; bones the server drew were painted before
   * the page hydrated. Content that lands before (data at hand as a panel
   * opens) or while they stand out of view is not handed over.
   */
  let inView = false;

  /**
   * Each kind's look: outlines weighted by nesting (the piece's own
   * faintest, the shapes it holds firmer, content outlines full), firmer
   * where the reader asks for less transparency.
   */
  const LOOK: Record<Item["kind"], string> = {
    frame: "sketch-bone sketch-frame",
    shape: "sketch-bone sketch-shape",
    outline: "sketch-bone sketch-outline",
    rule: "sketch-bone sketch-rule",
    well: "sketch-bone sketch-shape sketch-well loops",
    words:
      "sketch-bone sketch-words font-mono text-(length:--sketch-glyph) tracking-(--sketch-track)",
    mark: "sketch-bone",
  };
  /**
   * The bones' own box's look, a grid's and each copy's alike. A size
   * container's intrinsic width is the one its `contain-intrinsic` size
   * names, at its least and at its most alike: here the piece's least width
   * (min-content), so an auto track or a shrink-to-fit box asks no more room
   * of the skeleton than of the piece; its natural width comes from NATURAL
   * beside it.
   */
  const CONTAINER =
    "pointer-events-none relative text-sketch forced-color-adjust-none [--sketch-extra:0px] [contain-intrinsic-inline-size:var(--sketch-least)] forced-colors:text-[CanvasText]";
  /**
   * Beside the bones' own box, an empty row that is as wide as the piece's
   * natural width where a shrink-to-fit box asks its most (max-content) and
   * no width where it asks its least: a grid track `minmax(0, natural)`
   * grows to its limit under a max-content constraint and holds its base
   * under a min-content one (css-grid-1 §11.6, "Maximize Tracks"). In a box
   * of definite width it asks nothing, and the bones take the box's width
   * as the piece does.
   */
  const NATURAL = "grid h-0 grid-cols-[minmax(0,var(--sketch-natural))]";
  /** Once the content stands, the fading bones hold the width they waited at, over it. */
  const HELD =
    "busy-false:absolute busy-false:top-0 busy-false:left-0 busy-false:w-[var(--sketch-held,100%)]";

  /** A bone's corner: its own radius, or a circle's. */
  const radius = (item: Item): string | undefined => {
    if (item.kind === "mark" || item.kind === "words") {
      return undefined;
    }
    return item.r === "circle" ? "50%" : `${item.r}px`;
  };
  /** Glyphs a little taller than the ink, a step of about one character. */
  const glyph = (item: Item): string | undefined =>
    item.kind === "words" ? `${(item.hpx * 1.3).toFixed(1)}px` : undefined;
  const track = (item: Item): string | undefined =>
    item.kind === "words" ? `${(-0.06 * item.hpx).toFixed(2)}px` : undefined;

  /**
   * Off screen the light goes, so a skeleton nobody sees costs nothing:
   * its box is marked `data-offscreen` while it is out of the window, and
   * the house's rest rule takes its sweep (`loops`) off the animation path
   * (design.css, motion/rest.ts), as every loop out of view.
   */
  function pauseAway(node: HTMLElement) {
    inView = drawnByServer.has(node);
    const seen = new IntersectionObserver(([entry]) => {
      inView = entry?.isIntersecting === true;
      node.toggleAttribute("data-offscreen", !inView);
    });
    seen.observe(node);
    return () => seen.disconnect();
  }

  const onScreen = (r: DOMRect): boolean =>
    r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;

  /**
   * The content has landed: each bone and the pane over its part fade a
   * step apart in reading order (their steps counted from the first on
   * screen), so the content sharpens in the same order.
   */
  function handOver() {
    let live = true;
    const sites: { disconnect: () => void }[] = [];
    const stop = () => {
      live = false;
      for (const site of sites) {
        site.disconnect();
      }
    };
    const box = untrack(() => layersBox);
    if (untrack(() => ended) !== false || !box) {
      // Here from the start: no bones were drawn for it.
      return stop;
    }
    if (!inView || box.closest("[data-offscreen]")) {
      // Nobody saw the bones (out of the window, or in a surface nobody
      // sees: a pane put away or still laid out unseen, motion/rest): they
      // go now, and the content is simply there.
      ended = true;
      return stop;
    }
    // Read in the next frame's delivery, on the layout that frame has done
    // and with its styles resolved: the bones' fades, and the first step on
    // screen. The fades' delays count from that step only where it is not
    // the first (a list scrolled past its top), written the frame after.
    let from = 0;
    let fades: Animation[] = [];
    const fading = frameObserver(
      () => {
        if (!live) {
          return;
        }
        if (from > 0) {
          box.style.setProperty("--sketch-from-at", String(from));
        }
        // Once every bone and its pane have faded, the bones go.
        Promise.allSettled(fades.map((a) => a.finished)).then(() => {
          if (live) {
            ended = true;
          }
        });
      },
      {
        read: () => {
          // The fades alone: a loop that runs on without end (a picture
          // well's breath, `sketch-well`) has a `finished` that never
          // settles, and waited on with them, the bones never went: they
          // stood under the content at no opacity for as long as it did,
          // breathing every frame.
          fades = box
            .getAnimations({ subtree: true })
            .filter((run) =>
              Number.isFinite(Number(run.effect?.getComputedTiming().endTime))
            );
          const steps = [
            ...box.querySelectorAll<HTMLElement>("[data-lines] > *"),
          ]
            .filter((el) => onScreen(el.getBoundingClientRect()))
            .map((el) => Number(el.style.getPropertyValue("--sketch-at")) || 0);
          const first = steps.length ? Math.min(...steps) : 0;
          from = first > 1 ? first - 1 : 0;
        },
      }
    );
    sites.push(fading);
    fading.readNext();
    return stop;
  }
</script>

<!-- A mark is an inline <svg>, never an SVG image (a mask's url): one loaded
     empties WebKit's font cache, and the next listener added restyles the
     whole page (scripts/lint/design/svg-image.mjs). -->
{#snippet lines(items: Item[], from: number)}
  {#each items as item, k (k)}
    <span
      class={LOOK[item.kind]}
      style:--sketch-at={item.at + from}
      style:--sketch-glyph={glyph(item)}
      style:--sketch-h={item.h}
      style:--sketch-r={radius(item)}
      style:--sketch-track={track(item)}
      style:--sketch-w={item.w}
      style:--sketch-x={item.x}
      style:--sketch-y={item.y}
      >{#if item.glyphs}{item.glyphs}{:else if item.icon}<svg
          aria-hidden="true"
          class="block size-full"
          fill="none"
          stroke="currentColor"
          stroke-linecap="round"
          stroke-linejoin="round"
          stroke-width="1.5"
          viewBox="0 0 24 24"><path d={item.icon} /></svg
        >{/if}</span
    >
  {/each}
{/snippet}

<!-- Each layer the piece was captured in, the one that fits its box shown
     (the sheet); `from` counts its steps on after the copies before it. -->
{#snippet layers(from: number)}
  {#each built as layer (keyOf(layer))}
    <div
      class={["relative", fill ? "h-full" : "h-(--sketch-layer)"]}
      data-from={lone ? undefined : layer.from}
      data-set={lone ? undefined : layer.set}
      data-lone={lone ? keyOf(layer) : undefined}
      style:--sketch-extra={fill ? layer.extra : undefined}
      style:--sketch-layer={layer.height}
    >
      <div
        class="sketch-fades absolute inset-0 opacity-60 reduced-transparency:opacity-100"
        data-lines
      >
        {#if drawsPieces}{@render lines(layer.items, from)}{/if}
      </div>
      <!-- As the content lands, a pane over each part blurs what it
           covers and fades with that part's bone: the content sharpens
           in reading order on the compositor. Not over the piece's own
           outline, which holds everything. -->
      {#if !loading}
        <div
          class="absolute inset-0 hidden group-busy-false/sk:block motion-reduce:hidden"
        >
          {#each layer.items.filter((it) => it.kind !== "frame" && it.kind !== "shape") as item, k (k)}
            <span
              class="sketch-pane absolute top-(--sketch-y) left-(--sketch-x) -m-inside h-sketch-pane-h w-sketch-pane-w rounded-(--sketch-r) group-busy-false/sk:animate-sketch-out"
              style:--sketch-at={item.at + from}
              style:--sketch-h={item.h}
              style:--sketch-r={radius(item)}
              style:--sketch-w={item.w}
              style:--sketch-x={item.x}
              style:--sketch-y={item.y}
            ></span>
          {/each}
        </div>
      {/if}
      <div
        class="loops sketch-light absolute inset-y-0 left-0 w-3/10 overflow-hidden fold-flat group-busy-false/sk:hidden motion-reduce:hidden motion-safe:group-busy-true/sk:animate-sketch-sweep"
      >
        <div
          class="loops sketch-lit absolute inset-y-0 left-0 text-accent opacity-80 forced-colors:text-[Highlight] motion-safe:group-busy-true/sk:animate-sketch-sweep-back"
        >
          {#if drawsPieces}{@render lines(
              layer.items.filter((it) => it.kind !== "frame"),
              from
            )}{/if}
        </div>
      </div>
    </div>
  {/each}
{/snippet}

<!-- A grid's copy of its item: its own size container, in its cell. -->
{#snippet cell(from: number)}
  <div class={fill ? "h-full" : undefined}>
    {@render bonesOf(from)}
  </div>
{/snippet}

<!-- The bones' own box, the size container its layers' sheet queries, and
     the row that gives it the piece's natural width (NATURAL). -->
{#snippet bonesOf(from: number)}
  <div
    class={[CONTAINER, fill ? "@container-size h-full" : "@container"]}
    data-bones={drawing.key}
    {@attach fitLayer}
  >
    {@render layers(from)}
  </div>
  <div class={NATURAL}></div>
{/snippet}

<!-- Its wait's state (`data-busy`) is said on the bones' own box, which
     holds bones alone: the bones' looks read it as their group's
     (`group-busy-*/sk`), and a group's variant matches under every such
     ancestor. Said on this root, it reached a skeleton inside the content
     (the room before a transcript's rows, inside the pane's
     TranscriptWaiting): through the hand-over, its bones took the fade and
     stood out of the flow, the room above the rows 1,314px shorter, and a
     pane put away as it handed over clamped its list's scroll by that much
     and built the rows at its top that it could not measure. -->
<div
  class={cn(
    "relative",
    column === "shared" && SHARED,
    column === true && "flex min-h-0 flex-col",
    !column && "flow-root",
    fill && "h-full",
    className
  )}
  data-slot="skeleton-of"
  style:--sketch-least={bonesShown ? `${drawing.least}px` : undefined}
  style:--sketch-natural={bonesShown ? `${drawing.natural}px` : undefined}
>
  <!-- The wait's name, read while it lasts: the status stands from the
       first paint, so a wait that starts later is announced as its words
       arrive, and it empties as the content lands. -->
  <span class="sr-only" role="status">{loading ? label : ""}</span>
  {#if !loading || mounted}
    <!-- The content, in a box laid out as the skeleton's own (`column`,
         `fill`), so its children stand as they would in that. While it
         waits mounted, it stands unseen in the bones' box. -->
    <div
      class={loading
        ? ["invisible absolute top-0 left-0 w-full", fill && "h-full"]
        : [
            column === "shared" && SHARED,
            column === true && "flex min-h-0 flex-auto flex-col",
            fill && "h-full",
          ]}
      aria-hidden={loading ? "true" : undefined}
      data-skeleton-content
      {@attach !loading && handOver}
    >
      {@render children?.()}
    </div>
  {/if}
  {#if bonesShown}
    {#if cells}
      <!-- A grid of the item's copies, laid out by the screen's own grid
           classes. -->
      <div
        class={["group/sk", CONTAINER, grid, HELD]}
        aria-hidden="true"
        data-bones-box
        data-bones-grid
        data-busy={loading}
        style:--sketch-held={held}
        bind:this={layersBox}
        {@attach pauseAway}
        {@attach keepWidth}
      >
        {#if !lone}{@html sheet}{/if}
        {#each cells as k (k)}
          {@render cell(k * cellSteps)}
        {/each}
      </div>
    {:else}
      <!-- The bones' box (with `fill`, standing over the skeleton's whole
           box) holds the bones' own box, sized as the piece sizes itself
           (CONTAINER, NATURAL): a skeleton in a shrink-to-fit parent holds
           the piece's natural width, one in an auto track asks no more room
           than the piece would, and the content beside it never stands
           inside the size container. -->
      <div
        class={cn(
          "group/sk pointer-events-none",
          HELD,
          fill ? "absolute inset-(--sketch-inset)" : "relative"
        )}
        aria-hidden="true"
        data-bones-box
        data-busy={loading}
        style:--sketch-inset={fill ? (inset ?? "0") : undefined}
        style:--sketch-held={held}
        bind:this={layersBox}
        {@attach pauseAway}
        {@attach keepWidth}
      >
        {#if !lone}{@html sheet}{/if}
        {@render bonesOf(0)}
      </div>
    {/if}
  {/if}
</div>
