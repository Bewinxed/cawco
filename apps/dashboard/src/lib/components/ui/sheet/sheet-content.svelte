<script lang="ts" module>
  import type { VariantProps } from "tailwind-variants";
  import { tv } from "#lib/utils.js";

  /** Its callers' looks: a sheet whose content pads itself; a sheet that
      stands only under the drawer line (DESIGN.md, Breakpoints: at 900px
      "the rail becomes a burger sheet"), gone past it however it was left. */
  const sheetContentVariants = tv({
    variants: {
      pad: { none: "p-0" },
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
  import type { ComponentProps, Snippet } from "svelte";
  import { sheetHeadVariants } from "#lib/components/ui/drawer/sheet-head.js";
  import { rise } from "#lib/components/ui/elevated/index.js";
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
  import SheetPortal from "./sheet-portal.svelte";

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
    portalProps,
    pad,
    narrow,
    title,
    titleHidden = false,
    children,
    ...restProps
  }: WithoutChildrenOrChild<SheetPrimitive.ContentProps> &
    SheetContentLooks & {
      portalProps?: WithoutChildrenOrChild<ComponentProps<typeof SheetPortal>>;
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
       * page while the sheet is closed, skipped and held still as a pane
       * put away is (SheetFrame `rest`), so opening it only shows it. Built
       * at each open, the phone's sidebar (every project, session and tree
       * mark) cost the open its first frames: on 29 open tabs at 4x CPU in
       * Chromium the tap's task fell from 871ms to 208ms kept. Its portal
       * stays in the page too, before every surface opened since, which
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
   * the header's height (`--sheet-room`, `scroller` in the kit's index) and
   * naming the scroll timeline the header's scroll edge effect plays on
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
  /* An open side sheet holds part of each screen edge, the phone's sidebar
     its own ground: said on the root for the edges (ScreenEdges, page-marks). */
  $effect(() => {
    if (ref) {
      return mirror(
        ref,
        "root",
        "data-kit-sheet",
        ["data-side", "data-state", "data-rail-sheet"],
        (sheet) => {
          const { side: at, state } = sheet.dataset;
          if (state !== "open") {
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

  /**
   * A kept sheet opens its surface first and its content once that frame
   * has painted: through the frame the tap opens it in, its content stays
   * skipped as at rest (`content-visibility: hidden`, SheetFrame
   * `filling`), so the frame lays out and paints the sheet's own box and it
   * starts to move; the content is styled and laid out in a task after,
   * while it moves. Shown in the tap's frame, the phone's sidebar held that
   * frame back while it was styled whole: 674 elements, 477ms of the tap's
   * 826ms task at 4x CPU in Chromium on the live fleet (2026-12-04).
   */
  let filled = $state(false);
  $effect(() => {
    if (!(keep && root.present)) {
      filled = false;
      return;
    }
    let task: ReturnType<typeof setTimeout> | undefined;
    const frame = requestAnimationFrame(() => {
      task = setTimeout(() => {
        filled = true;
      });
    });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(task);
    };
  });

  /** Its step on the surface ladder (ui/elevated). */
  const surfaceLevel = rise();
</script>

<SheetPortal {...portalProps} {keep}>
  <SheetOverlay bind:ref={scrim} />
  <!-- A touch is the browser's to pan only across the axis a sheet leaves by,
       on every element inside it: the browser reads touch-action from the
       finger's element up to the nearest scroller, so a scrolling list in the
       sheet would otherwise claim a sideways drag (motion/drag.svelte.ts).
       The theme's `sheet-pan` component rule says it, keyed on this
       element's data-slot and data-side. -->
  <SheetPrimitive.Content
    data-level={surfaceLevel}
    class={cn(
      "fixed side-bottom:inset-x-0 side-top:inset-x-0 side-left:inset-y-0 side-right:inset-y-0 side-top:top-0 side-right:right-0 side-bottom:bottom-0 side-left:left-0 z-(--layer-float) flex side-bottom:h-auto side-left:h-full side-right:h-full side-top:h-auto side-left:w-3/4 side-right:w-3/4 side-left:phone:max-w-96 side-right:phone:max-w-96 flex-col surface bg-clip-padding text-tx type-label timeline-scope-transcript-head",
      /* It travels its whole size from the edge it belongs to (`--sheet-away`),
         over --duration-slow on the drawer curve, and leaves the same way over
         --duration-base; the entrance holds no end (no fill), since a drag writes
         the sheet's transform inline once it has landed. Asked for less
         motion, it fades in place. */
      "motion-safe:state-closed:not-data-rest:animate-sheet-out motion-safe:state-open:animate-sheet-in motion-reduce:state-closed:not-data-rest:animate-fade-out motion-reduce:state-closed:not-data-rest:anim-dur-fast motion-reduce:state-open:animate-fade-in motion-reduce:state-open:anim-dur-fast",
      /* Kept and at rest it stands away, its leave not run again, so it is
         never seen leaving at the page's first paint (SheetFrame `rest`). */
      "data-rest:transform-(--sheet-away) data-rest:content-visibility-hidden data-filling:content-visibility-hidden",
      sheetContentVariants({ pad, narrow }),
      className
    )}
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
        filling={keep && root.present && !filled}
        rest={keep && !root.present}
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
            band="calc(var(--sheet-room) + var(--spacing-space-6))"
            solid="var(--sheet-room)"
            tint="bg-(--surface-ground)"
          />
          <div
            class={cn(head.head(), "absolute inset-x-0 top-0 z-2 px-4 pt-4")}
            data-slot="sheet-header"
            {@attach frameSize(
              (node: HTMLElement) => node.offsetHeight,
              (value) => {
                room = value;
              }
            )}
          >
            <SheetPrimitive.Title
              class={cn(head.title(), "me-auto")}
              data-slot="sheet-title"
              ><MorphText text={title} wrap /></SheetPrimitive.Title
            >
            <!-- The kit's one Close, last, at the trailing end. -->
            <div class={head.trail()}>
              <SheetPrimitive.Close>
                {#snippet child({ props })}
                  <LayerClose {props} />
                {/snippet}
              </SheetPrimitive.Close>
            </div>
          </div>
        {/if}
        {@render children?.()}
      </SheetFrame>
    {/snippet}
  </SheetPrimitive.Content>
</SheetPortal>
