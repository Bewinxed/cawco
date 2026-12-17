<script lang="ts">
  /**
   * The screen's two edges, in the colour of the page's own top and bottom,
   * so what Safari draws behind the status bar and its toolbar is the
   * page's own edge. "Safari has a surprisingly useful but not widely known
   * behavior: it can extend the background of a fixed element behind its
   * controls", and "needs at least 5px of the strip visible to pick up its
   * color" (joshpuckett.me/seamless-mobile-safari). So each edge is a fixed,
   * full-width strip that presses nothing, outside every transformed box
   * (the root layout draws it straight into the body), 16px tall or the
   * safe area's depth if that is more, and set 8px past the screen's edge
   * so 8px of its box stands on screen (Joe Bell's refinement there; the
   * mask below decides what of it paints). The document's own
   * backgrounds are the same two colours (html the top, body the bottom),
   * and `theme-color` the top, for the browsers that colour a bar from it
   * (Chrome, Safari to iOS 18): one tag per scheme (`media`), each the top
   * edge's colour in that scheme. A scheme the person picked holds whatever
   * the OS says: both tags carry it.
   *
   * Each scheme has its own pair of strips, the other pair not laid out. On
   * iOS 27 the Home Screen app's status bar takes its colour from the strip
   * and from no tag (WebKit bug 325807), and one pair recoloured as the
   * scheme switched left it in the old one until a reload (white over the
   * dark app; Simulator, iOS 27.2). WebKit reads an edge afresh when a fixed
   * box comes or goes (LocalFrameView `addViewportConstrainedObject`), as it
   * does on a load, so a switch changes which box stands there, in the frame
   * it switches, in CSS alone.
   *
   * Joe Bell's other half, a 48px fade from the edge colour to transparent
   * over the strip, is left out: each of the dashboard's edges is a solid
   * surface well over 48px deep (the bar, the tab row, the page's ground, a
   * sheet's surface), so a fade would be drawn over its own colour and show
   * nothing. Where a page scrolls under the screen's foot (a transcript),
   * the fade would also stand over the composer's glass above it.
   *
   * Each strip paints only past the safe area's line, through a mask: the
   * top above it, where the status bar is, and the foot below it, where the
   * home indicator is. At a desk (no inset) that is the part set past the
   * screen's edge, so neither draws over the bar's glass or the band of
   * panes, dividers and sidebar along the window's foot (the owner,
   * 2026-12-13: "even the dividers stop at it"). Each keeps its whole box
   * and its colour, because that is what WebKit reads: "a horizontal
   * candidate must cover at least 90 percent of the viewport width", and the
   * direct read of its computed colour needs both border-box sides over
   * 10px (exsesx.dev/blog/en/safari-26-invisible-tint-sampler). So a
   * narrower strip drops out and the tint breaks. A mask, because WebKit
   * hides it from no one: "`mask-image`, not `visibility`/`opacity`/
   * `display` — the sampler rejects all three of those; it does not look at
   * masks" (github.com/facebook/astryx/pull/5342).
   *
   * Which colour each edge is is decided here and nowhere else, from what
   * stands on it:
   *   - the top is the bar (surface-raised), or the session tabs' shelf
   *     (surface-shelf) where the bar floats over the phone's tab row or
   *     hosts the tabs on a wide screen (Shell `.top.floating`/`.hosting`);
   *   - the bottom is the ground standing on it: a conversation's pane
   *     (the ladder's `level-pane`) where the bar floats over a group's tab
   *     row or hosts its tabs, and the shell's own (surface-raised) on the
   *     board and every other page;
   *   - an open scrim (a dialog's, a sheet's, the lightbox's) lays the
   *     page's background over both at the scrim's own share
   *     (effect.scrim-mix): the colour the scrim makes of that edge;
   *   - a bottom sheet on the screen's foot (the kit's, or a phone's
   *     conversation's own, SideSheet) is the bottom edge itself until it
   *     is gone. Its ground is a step or more up the ladder from where it
   *     opens, so no one colour is every sheet's: the foot's strip is not
   *     drawn over it, and the body takes its ground (screen-edges.ts). In
   *     the page's colour the strip was a dark band under the sheet by
   *     night (34px, iOS 27.2 Simulator, 2026-12-17), its ground and the
   *     page's being the one paper by day;
   *   - a side sheet holds part of each edge's width and the scrim the
   *     rest: two colours on one edge, where one strip would paint one of
   *     them over the other. So while one is open the strips are not drawn,
   *     and the edges are the page's own layers, the sheet and the scrim
   *     beside it; the document and `theme-color` take the sheet's surface
   *     (surface-raised, or the sidebar's ground for the phone's sidebar).
   *     They come back once it has gone.
   * An edge under a scrim follows it in and out on the scrim's own clock.
   */
  import {
    type FrameObserver,
    frameObserver,
  } from "#lib/platform/frame-observer.js";
  import { raisesKeyboard } from "#lib/platform/raises-keyboard.js";
  import { theme } from "#lib/theme.svelte.js";

  /** Each scheme's pair of strips, laid out in that scheme alone. */
  const SCHEMES = [
    { scheme: "light", stands: "dark:hidden" },
    { scheme: "dark", stands: "hidden dark:block" },
  ] as const;

  /**
   * A field that raises a software keyboard has the focus. Under a finger
   * the keyboard then stands on the screen's foot and no home indicator
   * does, and the boxes holding the field stand on the keyboard, inside the
   * safe area (design.css `--safe-bottom`): the foot strip, over every
   * layer, painted the page's ground over the composer's lower 10px, its
   * bottom edge and padding (the owner's iPhone, nightly 9374).
   */
  let typing = $state(false);

  /** The top edge's twin in each scheme, never drawn (`theme-color`). */
  let topLight = $state<HTMLElement | null>(null);
  let topDark = $state<HTMLElement | null>(null);
  /** The top edge's colour in each scheme, for `theme-color`; none until read. */
  let topColour = $state<{ light: string; dark: string } | undefined>(
    undefined
  );
  /**
   * What each scheme's `theme-color` says: its own top edge while the page
   * follows the OS, else the scheme picked, whatever the OS says.
   */
  const barColour = $derived.by(() => {
    if (!topColour) {
      return { light: undefined, dark: undefined };
    }
    if (theme.current === "system") {
      return topColour;
    }
    const picked = topColour[theme.resolved];
    return { light: picked, dark: picked };
  });

  /** The reading site of the edge drawn now: none until it is. */
  let site: FrameObserver | null = null;
  /**
   * The top edge's colour, read in a frame's delivery on the style that
   * frame has resolved (frameObserver `readNext`) and taken in the frame
   * after: first, at each change of the scheme drawn, and at the end of each
   * transition of the strip. Every change of an edge's state runs a
   * transition on it (a scrim's fade, or a step a millisecond long), so its
   * end is where the colour has landed; a theme switch turns every
   * transition off while it flips (app.css `theme-flip`), so the scheme on
   * screen is read too. Read as the effect ran, its computed style resolved
   * the page the hydration was still building; read in the transition's
   * end, it resolved whatever the page had changed since its last frame (New
   * Session's sheet sliding in over its form's first content: 51ms of style
   * and layout at 4x CPU in Chromium).
   */
  $effect(() => {
    // Again whenever the scheme drawn changes: the theme class is set by then.
    if (!(theme.resolved && topLight && topDark)) {
      return;
    }
    const light = topLight;
    const dark = topDark;
    let drawn: { light: string; dark: string } | undefined;
    const reading = frameObserver(
      () => {
        if (drawn !== undefined) {
          topColour = drawn;
        }
      },
      {
        read: () => {
          // Each twin is never drawn, so it runs no transition: its colour
          // is where the strip's lands.
          drawn = {
            light: getComputedStyle(light).backgroundColor,
            dark: getComputedStyle(dark).backgroundColor,
          };
        },
      }
    );
    site = reading;
    reading.readNext();
    return () => {
      site = null;
      reading.disconnect();
    };
  });
</script>

<svelte:document
  onfocusin={(event) => {
    typing = event.target instanceof Element && raisesKeyboard(event.target);
  }}
  onfocusout={(event) => {
    typing =
      event.relatedTarget instanceof Element &&
      raisesKeyboard(event.relatedTarget);
  }}
/>

<svelte:head>
  <meta
    content={barColour.light}
    media="(prefers-color-scheme: light)"
    name="theme-color"
  />
  <meta
    content={barColour.dark}
    media="(prefers-color-scheme: dark)"
    name="theme-color"
  />
</svelte:head>

<!-- The strips are fixed elements themselves, not a static element's
     ::after: WebKit finds the colour to extend by hit-testing the middle of
     each edge of the viewport (ignoring pointer-events) and walking up the
     hit element's renderer lineage to the first fixed or sticky box, whose
     own background it takes (LocalFrameView.cpp, fixedContainerEdges:
     `midpointOnSide`, `findFixedContainer`). A pseudo-element hits as its
     host, so a static host led the walk to <body> and <html>, found no fixed
     box, and Safari fell back to the page's background (the body's, the
     bottom edge): the status bar took the page's ground on the home and the
     drawer's surface while it was open. Over every layer, toasts' (sonner,
     --layer-top) included (--layer-screen-edge): the strip is the colour of whatever stands on its edge,
     so it is never seen as itself. Each strip runs two clocks in one
     transition, its colour's and its showing's. `data-screen-edge` is
     where app.css sets the strips' own --edge-* (they inherit from no one,
     so a sheet or scrim opening restyles these boxes, not the document). -->
{#each SCHEMES as { scheme, stands } (scheme)}
  <div
    data-slot="edge-top"
    data-screen-edge
    aria-hidden="true"
    class={[
      "fixed inset-x-0 -top-2 z-(--layer-edge-fade) h-edge-top pointer-events-none edge-mask-top opacity-(--edge-shown) bg-(--edge-top-background) transition-[background-color,opacity] duration-(--edge-top-durs) ease-out",
      stands,
    ]}
    ontransitionend={() => site?.readNext()}
    style:--edge-top-durs="var(--edge-top-fade), var(--edge-show-fade)"
  ></div>
  <div
    data-slot="edge-bottom"
    data-screen-edge
    data-keyboard={typing || undefined}
    aria-hidden="true"
    class={[
      "fixed inset-x-0 -bottom-2 z-(--layer-edge-fade) h-edge-bottom pointer-events-none edge-mask-bottom opacity-(--edge-shown) coarse:data-keyboard:opacity-0 bg-(--edge-bottom-background) transition-[background-color,opacity] duration-(--edge-bottom-durs) ease-out",
      stands,
    ]}
    style:--edge-bottom-durs="var(--edge-bottom-fade), var(--edge-show-fade)"
  ></div>
{/each}
<!-- The top strip's colour in each scheme (`theme-color`): its twins, under
     the same states (`data-screen-edge`), never drawn, each in one scheme. -->
<div
  data-screen-edge
  class="hidden scheme-light bg-(--edge-top-background)"
  bind:this={topLight}
></div>
<div
  data-screen-edge
  class="hidden scheme-dark bg-(--edge-top-background)"
  bind:this={topDark}
></div>
