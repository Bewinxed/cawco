<script lang="ts" module>
  import type { VariantProps } from "tailwind-variants/lite";
  import { tv } from "#lib/utils.js";

  /** Its callers' looks: a sheet that stands only under the drawer
      line (DESIGN.md, Breakpoints: at 900px "the rail becomes a burger
      sheet"), gone past it however it was left. */
  const sheetContentVariants = tv({
    variants: {
      narrow: { true: "desk:hidden" },
    },
  });

  type SheetContentLooks = VariantProps<typeof sheetContentVariants>;
  type Side = "top" | "right" | "bottom" | "left";
  /** Where a sheet stands while it is away: out past the edge it comes in from. */
  const AWAY: Record<Side, string> = {
    left: "translate3d(-100%, 0, 0)",
    right: "translate3d(100%, 0, 0)",
    top: "translate3d(0, -100%, 0)",
    bottom: "translate3d(0, 100%, 0)",
  };
</script>

<script lang="ts">
  import { Dialog as SheetPrimitive } from "bits-ui";
  import type { Snippet } from "svelte";
  import { sheetHeadVariants } from "#lib/components/ui/drawer/sheet-head.js";
  import { LayerClose } from "#lib/components/ui/layer-close/index.js";
  import MorphText from "#lib/components/ui/morph-text/morph-text.svelte";
  import HeadFade from "#lib/components/ui/scroll-edge/head-fade.svelte";
  import { frameSize } from "#lib/platform/frame-observer.js";
  import { dragToDismiss } from "#lib/platform/motion/drag.svelte.js";
  import { mirror } from "#lib/platform/page-marks.js";
  import { cn, type WithoutChildrenOrChild } from "#lib/utils.js";
  import { presence } from "../root-presence.svelte.js";
  import { closer } from "./sheet.svelte";
  import SheetFrame from "./sheet-frame.svelte";
  import SheetOverlay from "./sheet-overlay.svelte";

  let {
    ref = $bindable(null),
    class: className,
    side = "right",
    /* Off: a drag in a sheet moves the sheet, so there is no selection to
       keep in it, and the lock bits-ui takes for one writes `user-select` on
       <body> at every pointerdown, restyling the whole page in the frame
       the finger lands (17ms in Chromium at 390px). */
    preventOverflowTextSelection = false,
    /* Off: the root never scrolls (the shell's panes do; design.css `html`),
       so there is no page scroll to lock under a sheet, and the scrim
       already takes every press below it. The lock bits-ui takes reads the
       root's and the body's computed style as the sheet mounts (forcing the
       whole page's style mid-mount), sets `overflow` on <body> (the whole
       page laid out again) and `pointer-events: none`, an inherited
       property, so every element on the page restyled as the sheet opened
       and again as it closed. Without it the phone's sidebar, on 29 open
       tabs in WebKit, began to move about 200ms sooner. */
    preventScroll = false,
    keep = false,
    narrow,
    title,
    titleHidden = false,
    children,
    ...restProps
  }: WithoutChildrenOrChild<SheetPrimitive.ContentProps> &
    SheetContentLooks & {
      side?: Side;
      /**
       * The sheet's name. The kit draws the sheets' one header with it
       * (the title in the title role, then Close at the header's trailing
       * end), so no sheet stands without a name or a Close. A
       * name that changes morphs in place (MorphText, DESIGN.md, The Steady
       * Swap Rule).
       */
      title: string;
      /** The name read out but not drawn, on a sheet whose content names
          itself on screen (the rail's brand row): no header row stands, and
          the content draws the kit's Close (`Sheet.Close`) in its own first
          row, beside that row's own controls. A Close the kit laid over the
          row's trailing corner stood on the row's own corner action. */
      titleHidden?: boolean;
      /**
       * Kept between opens: its content is built once and stays in the
       * page while the sheet is closed, styled and laid out but unseen and
       * its loops held (SheetFrame `rest`), so opening it only slides it in.
       * Built at each open, the phone's sidebar (every project, session and
       * tree mark) cost the open its first frames: on 29 open tabs at 4x CPU
       * in Chromium the tap's task fell from 871ms to 208ms kept. It stays
       * in the page and in the top layer too, before every surface opened since, which
       * only a sheet nothing else stands open over may do: the burger's,
       * which opens from under no scrim and closes as anything it opens
       * rises (Shell).
       */
      keep?: boolean;
      children: Snippet;
    } = $props();

  const head = sheetHeadVariants();
  const root = presence();
  /**
   * The header floats over the content (DESIGN.md, The Title Bars Follow
   * Liquid Glass Rule; as the kit Drawer's): the content runs to the
   * sheet's top beneath it, its scroller padding its top and its scroll by
   * the header's height (`--sheet-room`, drawer/sheet-head `sheetScroller`) and
   * being the scroller the header's scroll edge effect follows
   * (HeadFade: the ground whole under the header, the fade below it).
   */
  let room = $state(0);

  /* A sheet goes back out the edge it came in from under the finger, its
     scrim fading with it (motion/drag.svelte.ts). Kept, one drag's hold
     per open, so what a drag left on the sheet is gone as it rests. */
  const close = closer();
  let scrim = $state<HTMLElement | null>(null);
  $effect(() => {
    if (ref && (!keep || root.present)) {
      return dragToDismiss({ edge: side, dismiss: close, fade: () => scrim })(
        ref
      );
    }
  });
  /* A side sheet holds part of each screen edge, the phone's sidebar
     its own ground: said on the root for the edges (ScreenEdges, page-marks)
     until it has gone, its exit played. Said only while it was open, the
     edges' strips faded back in over the sheet as it left, and each frame
     of its slide painted the screen again under them: the first one seen
     stood 216px along of 293, against 48 (Linux WebKit at 390, 2026-12-17). */
  $effect(() => {
    if (ref) {
      return mirror(
        ref,
        "root",
        "data-kit-sheet",
        ["data-side", "data-rest", "data-rail-sheet"],
        (sheet) => {
          const { side: at, rest } = sheet.dataset;
          if (rest !== undefined) {
            return [];
          }
          return [
            ...(at === "left" || at === "right" ? ["side"] : []),
            ...(sheet.hasAttribute("data-rail-sheet") ? ["rail"] : []),
          ];
        }
      );
    }
  });
</script>

<!-- In the page only while it is open or closing (root-presence), or always,
     for a sheet kept between opens (`keep`). It renders where it opens, its
     scrim and its sheet in the top layer (ui/top-layer), two steps above
     the surface it opens in (theme.css `surface`). -->
{#if root.present || keep}
  <SheetOverlay bind:ref={scrim} />
  <!-- A touch is the browser's to pan only across the axis a sheet leaves by,
       on every element inside it: the browser reads touch-action from the
       finger's element up to the nearest scroller, so a scrolling list in the
       sheet would otherwise claim a sideways drag (motion/drag.svelte.ts).
       The theme's `sheet-pan` component rule says it, keyed on this
       element's data-slot and data-side.
       What it holds stands clear of the screen's insets on the edges it
       reaches (design.css `safe-sides`, `data-safe-bottom`), its ground
       running under them, and it is that much wider (`box-content`), as the
       wide rail is (Shell `ps-rail-notch`). -->
  <SheetPrimitive.Content
    class={cn(
      "fixed safe-sides side-left:[--safe-right:0px] side-right:[--safe-left:0px] box-content px-safe side-bottom:pb-safe-bottom side-left:pb-safe-bottom side-right:pb-safe-bottom side-bottom:inset-x-0 side-top:inset-x-0 side-left:inset-y-0 side-right:inset-y-0 side-top:top-0 side-right:right-0 side-bottom:bottom-0 side-left:left-0 z-(--layer-float) flex side-bottom:h-auto side-left:h-auto side-right:h-auto side-top:h-auto side-left:w-3/4 side-right:w-3/4 side-left:phone:max-w-96 side-right:phone:max-w-96 flex-col surface steps-in-page bg-clip-padding text-tx type-label head-fade-scope",
      /* It travels its whole size from the edge it belongs to (`--sheet-away`),
         over --duration-slow on the drawer curve, and leaves the same way over
         --duration-base; the entrance holds no end (no fill), since a drag writes
         the sheet's transform inline once it has landed. Asked for less
         motion, it fades in place.
         Once it stands it carries its exit, paused at its start (`data-stood`,
         SheetFrame): closing keeps the same animation by name and lets it
         run. WebKit paints all a sheet holds in the frame its transform
         first animates: started by the close, that frame took 140 to 510ms
         against 17ms carried (the phone's sidebar, Linux WebKit at 390,
         2026-12-17), and the sheet stood still and was gone. A finger's drag
         has the sheet's motion whole (`data-in-hand`, motion/drag). */
      "motion-safe:state-closed:not-data-rest:not-data-in-hand:animate-sheet-out motion-safe:state-open:not-data-stood:not-data-in-hand:animate-sheet-in motion-safe:state-open:data-stood:not-data-in-hand:animate-sheet-out motion-reduce:state-closed:not-data-rest:animate-fade-out motion-reduce:state-closed:not-data-rest:anim-dur-fast motion-reduce:state-open:not-data-stood:not-data-in-hand:animate-fade-in motion-reduce:state-open:not-data-stood:not-data-in-hand:anim-dur-fast",
      /* Its entrance or exit waits until a frame has drawn its start
         (SheetFrame `data-motion-waits`). `!`: the motion's own `animation`
         shorthand, later in the sheet at the same weight, sets the play
         state back to running. */
      "data-motion-waits:[animation-play-state:paused]! motion-safe:data-stood:[animation-play-state:paused]!",
      /* Kept and at rest it stands away and unseen, its leave not run again,
         so it is never seen leaving at the page's first paint (SheetFrame
         `rest`): its own box clear and what it holds skipped, both said on
         the sheet alone. Hidden by `visibility`, which every element in it
         inherits, the phone's sidebar restyled all it holds as it came to
         rest and again as it opened (566 elements, 71ms at 4x CPU in
         Chromium, in New Session's slide as the sidebar left under it). */
      "data-rest:transform-(--sheet-away) data-rest:opacity-0 data-rest:content-visibility-hidden",
      sheetContentVariants({ narrow }),
      className
    )}
    data-safe-bottom
    data-side={side}
    data-slot="sheet-content"
    {preventOverflowTextSelection}
    {preventScroll}
    forceMount={keep}
    bind:ref
    {...restProps}
  >
    {#snippet child({ props, open })}
      <SheetFrame
        away={AWAY[side]}
        {open}
        {props}
        rest={keep && !root.present}
        {scrim}
        room={titleHidden ? undefined : room}
      >
        {#if titleHidden}
          <SheetPrimitive.Title class="sr-only" data-slot="sheet-title"
            >{title}</SheetPrimitive.Title
          >
        {:else}
          <!-- The ground whole under the header and the scroll edge in the
               band below it, as the kit's drawer has them: nothing
               scrolled stands under the title's words. -->
          <HeadFade
            band="calc(var(--sheet-room) + var(--spacing) * 6)"
            solid="var(--sheet-room)"
            tint="ground-here"
          />
          <div
            class={cn(
              head.head(),
              "absolute inset-x-0 top-0 z-2 px-safe-inset pt-inset"
            )}
            data-slot="sheet-header"
            {@attach frameSize(
              (node: HTMLElement) => node.offsetHeight,
              (value) => {
                room = value;
              }
            )}
          >
            <!-- The kit's one Close, first, at the leading edge. -->
            <div class={head.lead()}>
              <SheetPrimitive.Close>
                {#snippet child({ props })}
                  <LayerClose {props} />
                {/snippet}
              </SheetPrimitive.Close>
            </div>
            <SheetPrimitive.Title
              class={cn(head.title(), "me-auto")}
              data-slot="sheet-title"
              ><MorphText text={title} wrap /></SheetPrimitive.Title
            >
          </div>
        {/if}
        {@render children?.()}
      </SheetFrame>
    {/snippet}
  </SheetPrimitive.Content>
{/if}
