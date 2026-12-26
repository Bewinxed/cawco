<script lang="ts" module>
  import type { VariantProps } from "tailwind-variants/lite";
  import { tv } from "#lib/utils.js";

  /** Its callers' looks, each as they drew it. */
  const drawerContentVariants = tv({
    variants: {
      /** Its foot: none at all (its grabber keeps the kit's room under the
          surface's edge, `pt-items` in from the box), a bottom sheet's safe-area foot included (its
          content keeps the safe area clear itself), its sides by the safe
          area alone; or its foot by the safe area alone, on a bottom sheet
          only. */
      pad: {
        none: "p-0 pt-items px-safe side-bottom:pb-0",
        "sheet-safe-bottom": "side-bottom:pb-safe-bottom",
      },
      /** A sheet in a column that may shrink below its content; or a bottom
          sheet that stands at its cap from the first frame (its own
          --drawer-max-height, else the recipe's 85vh), whatever it holds, so
          it never grows under what it holds (Caw's sheet, the peek on a
          touch screen); or one capped at
          the window (`100dvh`) less the room under the screen's top
          (`visible`: New Session, Caw's preview). The placed sheet's
          max-height keeps it inside the window (app.css). */
      height: {
        shrink: "min-h-0",
        cap: "side-bottom:h-drawer-max-height [--drawer-max-height:85vh]",
        visible: "side-bottom:h-drawer-max-height drawer-visible-cap",
      },
      /** A side sheet as wide as the room the page gives it (the peek's,
          `peek-sheet-w`, the Shell's trailing pad while it stands open). */
      width: {
        peek: "side-right:w-peek-sheet-w",
      },
      /** A sheet kept mounted while closed (`forceMount`, the preview's
          sheet of a tab off screen): closed, it is never drawn, from the
          moment it closes. */
      closed: {
        unseen: "data-closed:invisible",
      },
      look: {
        /** The new-session card: the dialog's theme, no outline. */
        "new-session": "ns-theme outline-off",
      },
    },
  });

  type DrawerContentLooks = VariantProps<typeof drawerContentVariants>;

  /** The bottom sheet's 100×6 grabber (DESIGN.md, Drawer), above its one
      header; the kit dialog's sheet under the phone line wears it too. It is
      drawn in the faint ink (`tx-3`), as an Apple sheet's grabber is a
      light grey: in the muted ink it read as a dark bar (the owner's pin:
      "this handlebar has no need to be dark"). It
      stands `items` clear above and below, as an Apple sheet's grabber
      sits close to its edge (the owner's pin: "the handlebar for the drawer
      takes too much vertical space"). */
  export const grabberVariants = tv({
    base: "mx-auto my-items h-1.5 w-25 shrink-0 rounded-pill bg-tx-3",
  });
</script>

<script lang="ts">
  import { Dialog as DrawerPrimitive } from "bits-ui";
  import type { Snippet } from "svelte";
  import { LayerClose } from "#lib/components/ui/layer-close/index.js";
  import MorphText from "#lib/components/ui/morph-text/morph-text.svelte";
  import HeadFade from "#lib/components/ui/scroll-edge/head-fade.svelte";
  import { frameSize } from "#lib/platform/frame-observer.js";
  import type { Edge, Stops } from "#lib/platform/motion/drag.svelte.js";
  import { mirror } from "#lib/platform/page-marks.js";
  import type { WithoutChildrenOrChild } from "#lib/utils.js";
  import { cn } from "#lib/utils.js";
  import { presence } from "../root-presence.svelte.js";
  import SheetFrame from "../sheet/sheet-frame.svelte";
  import SheetOverlay from "../sheet/sheet-overlay.svelte";
  import { sheetHeadVariants } from "./sheet-head.js";

  let {
    ref = $bindable(null),
    class: className,
    style,
    side = "bottom",
    container,
    hosted = false,
    contained = false,
    modal = true,
    handle,
    stops,
    stands,
    ondrawn,
    onstood,
    onOpenAutoFocus,
    onInteractOutside,
    onFocusOutside,
    forceMount = false,
    pad,
    height,
    width,
    closed,
    look,
    title,
    titleHidden = false,
    ownHead = false,
    actions,
    restoreScrollDelay = 0,
    grabber,
    fixed = false,
    children,
    /* Off, as the sheet, the dialog and the popover have it (popover-content
       says why): while a drawer is mounted, bits-ui's text-selection lock
       wrote `user-select` on <body> at every pointerdown inside it and again
       at pointerup, each write restyling the whole page. The preview sheet
       is a drawer kept mounted over a phone's conversation: every press in
       it restyled 1,998 elements twice (71-124 ms at 4x CPU). */
    preventOverflowTextSelection = false,
    /* Off, as the sheet has it (sheet-content says why): the root never
       scrolls, so there is no page scroll to lock under a drawer, and its
       scrim takes every press below it. */
    preventScroll = false,
    ...restProps
  }: WithoutChildrenOrChild<DrawerPrimitive.ContentProps> &
    DrawerContentLooks & {
      /**
       * The sheet's name. The kit draws the recipe's one header with it
       * (the grabber, then Close at the leading edge, the title in the
       * title role and its actions), so no sheet
       * stands without a name or a way to put it away. A hosted sheet's
       * host draws its head and its Close; the name is read out only. A
       * name that changes morphs in place (MorphText, DESIGN.md, The Steady
       * Swap Rule).
       */
      title: string;
      /** The name read out but not drawn, on a sheet whose content names
          itself on screen; Close still leads the header. */
      titleHidden?: boolean;
      /** The content draws the sheet's one bar itself, right under the
          grabber, with its Close in it (a BarItem in a glass group of
          its own, as the kit's header draws it): the kit reads the name out
          only. */
      ownHead?: boolean;
      /** The sheet's own controls in its header, at its trailing edge. */
      actions?: Snippet;
      /**
       * The sheet fills a host of its own (the preview standing on the
       * composer): the host places it, and the kit leaves its place alone.
       * It fills the host whole and draws no surface or grabber of its own
       * (the host draws both). A holder that keeps it mounted while closed
       * (`forceMount`) hides it (`closed`).
       */
      hosted?: boolean;
      /**
       * The sheet stands in a surface of its own, drawn in place there,
       * `container` the box it stands in, which it fills. The kit does not
       * place it on the window's foot, and it keeps no safe area
       * clear: the surface's edges are not the screen's.
       */
      contained?: boolean;
      /** The edge it comes in from and leaves by. */
      side?: Edge;
      /** The box it renders in (`hosted`, `contained`); where it opens without one. */
      container?: HTMLElement;
      /** The part a drag starts on, a selector; the whole sheet without one (motion/drag). */
      handle?: string;
      /** The heights it may rest at (motion/drag `Stops`). */
      stops?: Stops;
      /** Whether this opening stands it at its rest at once: something else brings it in. */
      stands?: () => boolean;
      /** Drawn `at` px toward its edge, in every frame it moves. */
      ondrawn?: (at: number) => void;
      /** It stands open: slid in, or let go there by a hand. */
      onstood?: () => void;
      /** False, the page under it stays live, to a screen reader too: no scrim, and a press on the page lands there while the sheet waits. */
      modal?: boolean;
      /**
       * The grabber is a control: a press steps the sheet to its next stop
       * (Apple HIG, Sheets: a tap on the grabber cycles its detents), its
       * area 44px to a finger. Without it the grabber is drawn only, and a
       * drag still moves the sheet.
       */
      grabber?: { label: string; onpress: () => void };
      /** A sheet no hand moves or puts away draws no grabber. */
      fixed?: boolean;
      children?: Snippet;
    } = $props();

  const root = presence();

  /**
   * What the sheet is, said for the page around it (page-marks): a bottom
   * sheet the kit places on the screen's foot is the bottom edge
   * (ScreenEdges).
   */
  $effect(() => {
    const node = ref;
    if (!node) {
      return;
    }
    return mirror(
      node,
      "root",
      "data-kit-sheet",
      ["data-placed", "data-side"],
      (sheet) =>
        sheet.hasAttribute("data-placed") && sheet.dataset.side === "bottom"
          ? ["bottom"]
          : []
    );
  });

  const head = sheetHeadVariants();

  /** Its scrim, drawn under it, as clear as the sheet is off the screen (SheetFrame). */
  let scrim = $state<HTMLElement | null>(null);

  /**
   * The kit's head floats over the content (DESIGN.md, The Title Bars
   * Follow Liquid Glass Rule; SideSurface's head is the pattern): the
   * grabber and the header are one stack laid over the surface's top, and the content runs to that top under it. The
   * stack's height is the sheet's `--sheet-room`, which the content's
   * scroller takes as its top padding (`scroller` in the kit's index), so its first
   * line clears the head at rest, and is the scroller the head's scroll
   * edge effect follows (`head-fade-scroller`,
   * HeadFade under the stack), so scrolled it blurs and fades in the band
   * under the head, the surface whole beneath the head itself (HeadFade
   * `solid`): what scrolls never stands under the title's words. Its scroll
   * padding is the room too, so what is scrolled into view stops clear of
   * the head. Content that keeps a band still over its scroller (a search field, a
   * figure) starts under the room instead (`pt-(--sheet-room)`). A sheet
   * whose host or content draws its head (`hosted`, `ownHead`) draws none
   * of this.
   *
   * The room is the stack's height with its title on one line from the
   * first frame (`--sheet-room-rest`, from the bar's and the grabber's
   * tokens), and the stack's measured height only where that differs (a
   * title that wraps, a grabber that is a control). Written on the sheet
   * after its show, the room restyled all it holds before its first frame:
   * every element inherits it (412 of New Session's, 64ms of its open at 4x
   * CPU in Chromium).
   */
  const floats = $derived(!(hosted || ownHead));
  /** The stack's height where it is not the rest room, px; null where it is. */
  let room = $state<number | null>(null);
  /** The rest room as the sheet resolves it, px: read in a frame's delivery, on the style that frame is drawn with. */
  const restRoom = (): number =>
    ref
      ? Number.parseFloat(
          getComputedStyle(ref).getPropertyValue("--sheet-room-rest")
        ) || 0
      : 0;

  /**
   * It stands on a keyboard by itself (platform/keyboard.svelte.ts, "Safari's
   * pan"): a sheet on the screen's foot, which pads that foot by what the
   * keyboard covers. Not one whose content keeps the foot clear itself
   * (`pad` none).
   */
  const rides = $derived(
    side === "bottom" && pad !== "none" && !(hosted || contained)
  );

  /** A sheet that holds nothing is shut by no press and no focus outside it. */
  const keepOpen = (event: Event) => {
    if (!modal) {
      event.preventDefault();
    }
  };
</script>

<!-- It renders where it opens, its scrim and its sheet in the top layer
     (ui/top-layer), unless a frame holds it; a hosted sheet renders in its
     host (`container`), which stands where it opens. -->
{#if root.present || forceMount}
  <DrawerPrimitive.Portal disabled={!hosted} to={container}>
    {#if modal}
      <SheetOverlay bind:ref={scrim} />
    {/if}
    <!-- The surface is drawn on ::before, inset from the sheet's box: a float
       on the ladder (theme.css `surface`) at its level's ground, ringed and
       shadowed as a float (pin 114: on the page's own ground it read as no
       layer at all), two steps above the surface it opens in, and what
       stands in it climbs from there (`steps-float`). A bottom sheet's is full-bleed: edge to edge and flush
       on the screen's foot, its top corners rounded, its ring past the
       screen's edges but along its top.
       Its foot and the sides it reaches keep the safe area clear, the same
       for every sheet (`pb-safe-*`, `safe-sides`), its head by the same
       insets; the surface under them runs to the screen's edge. It slides
       as the kit's sheet does (SheetFrame); under reduced motion it fades in
       and out over --duration-fast instead (DESIGN.md, Sheet: "with reduced
       motion it fades over 120ms"). -->
    <DrawerPrimitive.Content
      class={cn(
        "safe-sides side-left:[--safe-right:0px] side-right:[--safe-left:0px] steps-float steps-in-page will-change-transform motion-reduce:state-closed:animate-fade-out motion-reduce:state-closed:anim-dur-fast motion-reduce:state-open:not-data-stood:not-data-in-hand:animate-fade-in motion-reduce:state-open:not-data-stood:not-data-in-hand:anim-dur-fast group/drawer-content fixed z-(--layer-float) flex flex-col bg-transparent p-inset px-safe-inset text-tx type-label before:absolute before:inset-2 before:-z-1 before:rounded-lg before:surface side-bottom:inset-x-0 side-top:inset-x-0 side-left:inset-y-0 side-right:inset-y-0 side-top:top-0 side-right:right-0 side-left:left-0 side-top:mb-drawer-top-room side-top:max-h-[80vh] side-left:w-3/4 side-right:w-3/4 side-left:phone:max-w-96 side-right:phone:max-w-96 side-bottom:pb-safe-inset side-left:pb-safe-inset side-right:pb-safe-inset side-bottom:before:inset-x-0 side-bottom:before:bottom-0 side-bottom:before:rounded-b-none",
        drawerContentVariants({ pad, height, width, closed, look }),
        /* Its edges are its host's, not the screen's. */
        (hosted || contained) && "[--safe-left:0px] [--safe-right:0px]",
        hosted &&
          "absolute inset-0 z-1 m-0 h-full max-h-none w-full p-0 outline-off before:hidden side-bottom:pb-0",
        contained &&
          "absolute inset-x-0 top-0 h-full max-h-none side-bottom:pb-0",
        /* Floating its head, the content starts at the surface's top inset so
         what scrolls runs beneath the head on the 4px grid. */
        floats &&
          "head-fade-scope pt-items [--sheet-room:var(--sheet-room-rest)]",
        floats &&
          !grabber &&
          "[--sheet-room-rest:var(--spacing-sheet-head-room-side)] side-bottom:[--sheet-room-rest:var(--spacing-sheet-head-room)]",
        className
      )}
      data-keyboard-rides={rides ? "" : undefined}
      data-placed={hosted || contained ? undefined : ""}
      data-safe-bottom
      data-slot="drawer-content"
      {forceMount}
      interactOutsideBehavior={modal ? "close" : "ignore"}
      onFocusOutside={(event) => {
        onFocusOutside?.(event);
        keepOpen(event);
      }}
      onInteractOutside={(event) => {
        onInteractOutside?.(event);
        keepOpen(event);
      }}
      onOpenAutoFocus={(event) => {
        // The sheet takes no focus of its own: its first control's ring, or a
        // field's keyboard, is its caller's to ask for.
        onOpenAutoFocus?.(event);
        event.preventDefault();
      }}
      {preventOverflowTextSelection}
      {preventScroll}
      {restoreScrollDelay}
      {style}
      bind:ref
      {...restProps}
    >
      {#snippet child({ props, open })}
        <SheetFrame
          {handle}
          {hosted}
          {ondrawn}
          {onstood}
          {open}
          props={{ ...props, "aria-modal": modal ? "true" : "false" }}
          room={room ?? undefined}
          {scrim}
          {side}
          {stands}
          {stops}
        >
          {@render body()}
        </SheetFrame>
      {/snippet}
    </DrawerPrimitive.Content>
  </DrawerPrimitive.Portal>
{/if}

{#snippet grabbed()}
  {#if grabber}
    <!-- The grabber's own box is the press: its pill drawn inside it, the
         area round it the touch rule's; a drag from it ends in no press
         (motion/drag). Under a finger it stands `groups` clear of
         the head row under it, so that row's 28px controls (the design
         graph's faces) reach their 44px at the midpoint between them: a
         `inside` there stopped them at 39.5px (graph-stage r524). -->
    <button
      type="button"
      aria-label={grabber.label}
      data-sheet-grip
      data-slot="drawer-grabber"
      class="touch-none hitbox pointer-coarse:hitbox:touch-area mx-auto mt-items mb-inside coarse:mb-groups hidden h-4 w-25 shrink-0 place-items-center rounded-pill group-data-[side=bottom]/drawer-content:grid"
      onclick={grabber.onpress}
    >
      <span aria-hidden="true" class={cn(grabberVariants(), "my-0")}></span>
    </button>
  {:else}
    <div
      data-slot="drawer-grabber"
      class={cn(
        grabberVariants(),
        "hidden group-data-[side=bottom]/drawer-content:block"
      )}
    ></div>
  {/if}
{/snippet}

{#snippet body()}
  {#if floats}
    <!-- The scroll edge effect under the head (HeadFade, as SideSurface
         draws it): what scrolls beneath the stack blurs and fades into the
         surface in the band under the head, and the surface stands whole
         under the head itself, so nothing scrolled runs under the title's
         words (the owner's phone: the prompt's placeholder drawn across
         "New session"). Its ground is the sheet's own, its level's
         (`--ground`, which the surface under it is drawn in). From the
         first scroll, clear at rest. Held inside
         the surface's edge and corners, which the box around it
         overhangs. -->
    <div
      aria-hidden="true"
      class="pointer-events-none absolute inset-x-2 top-2 z-1 h-drawer-fade-band overflow-clip fold-flat rounded-t-lg group-data-[side=bottom]/drawer-content:inset-x-0"
      data-slot="drawer-head-fade"
    >
      <HeadFade band="100%" solid="var(--sheet-room)" tint="ground-here" />
    </div>
    <!-- The grabber and the header, one stack over
         the content (`absolute z-2`), its height the sheet's room. It
         stands on the surface's top edge (`top-2`, the surface's
         inset); a side sheet's header row stands `items` under it, and a
         bottom sheet's grabber keeps that `items` above itself as its own
         margin (grabberVariants), as the dialog's sheet's grabber does. -->
    <div
      class="touch-pan-x absolute inset-x-0 top-2 z-2 flex flex-col px-safe-inset pt-items group-data-[side=bottom]/drawer-content:pt-0"
      data-sheet-grip
      data-slot="drawer-head"
      {@attach frameSize(
        (node: HTMLElement) => ({
          height: node.offsetHeight,
          rest: restRoom(),
        }),
        ({ height, rest }) => {
          room = height === rest ? null : height;
        }
      )}
    >
      {@render grabbed()}
      <div class={head.head()} data-slot="drawer-header">
        <!-- The kit's one Close, first, at the leading edge. -->
        <div class={head.lead()}>
          <DrawerPrimitive.Close>
            {#snippet child({ props })}
              <LayerClose {props} />
            {/snippet}
          </DrawerPrimitive.Close>
        </div>
        <DrawerPrimitive.Title
          class={cn(head.title(), "me-auto", titleHidden && "sr-only")}
          data-slot="drawer-title"
          ><MorphText text={title} wrap /></DrawerPrimitive.Title
        >
        {#if actions}
          <div class={head.trail()}>
            {@render actions()}
          </div>
        {/if}
      </div>
    </div>
  {:else}
    {#if !(hosted || fixed)}
      {@render grabbed()}
    {/if}
    <DrawerPrimitive.Title class="sr-only" data-slot="drawer-title"
      ><MorphText text={title} wrap /></DrawerPrimitive.Title
    >
  {/if}
  {@render children?.()}
{/snippet}
