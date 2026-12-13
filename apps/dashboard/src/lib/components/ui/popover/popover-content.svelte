<script lang="ts" module>
  import type { VariantProps } from "tailwind-variants/lite";
  import { tv } from "#lib/utils.js";

  /**
   * The floating surface: a float on the surface ladder (theme.css
   * `surface`, its edge the ring in its shadow), 12px radius, 8px padding;
   * every kit popover, menu, submenu and select wears it, and HangCard's
   * cards.
   *
   * `pop` (DESIGN.md, Navigation, menus and floating surfaces): it opens from its trigger's
   * side (`--kit-rise`, by the `data-side` its layer read once it was
   * placed, anchored.svelte.ts) over --duration-slow on the
   * drawer curve, rising --spacing-space-2 and growing from --pop-scale as it fades
   * in from its @starting-style (which iOS 27.2 Safari applies to a surface
   * just added: probe-kit ios-safari-motion, 2026-10-23), and leaves the
   * same way over --duration-base.
   * Transitions on `data-state`, so a close caught mid-open turns back from
   * where it is; bits-ui holds it mounted until they end (getAnimations()).
   * While its layer is placed (`data-placing`) it stands in its closed look,
   * and opens from there once its side is known. It grows from its trigger
   * (`--kit-origin`, its layer's). With reduced motion only the fade runs.
   *
   * `hang`: a card that hangs from its anchor opens and closes on its own
   * clock (motion/hang, HangCard); with reduced motion the kit's fade runs.
   */
  /**
   * The `pop` motion alone, for a surface that wears its own look but opens
   * as every kit popover does (PinFloat's comment card, from its pill):
   * `data-state="open"` and the side of its anchor it stands on as
   * `data-side` (`top`, `right`, `bottom`, `left`), its origin set at its
   * anchor; it leaves by `popOut` with the same side.
   */
  export const popMotion =
    "transition-opacity duration-(--duration-slow) ease-drawer [--kit-rise:0_calc(-1*var(--spacing-space-2))] side-left:[--kit-rise:var(--spacing-space-2)_0] side-right:[--kit-rise:calc(-1*var(--spacing-space-2))_0] side-top:[--kit-rise:0_var(--spacing-space-2)] data-closed:opacity-0 starting:data-open:opacity-0 data-closed:duration-(--duration-base) motion-safe:data-closed:scale-(--pop-scale) motion-safe:starting:data-open:scale-(--pop-scale) motion-safe:[transition-property:opacity,translate,scale] motion-safe:data-closed:[translate:var(--kit-rise)] motion-safe:starting:data-open:[translate:var(--kit-rise)] in-data-placing:opacity-0 motion-safe:in-data-placing:scale-(--pop-scale) motion-safe:in-data-placing:[translate:var(--kit-rise)]";

  export const floatingSurface = tv({
    base: "rounded-lg p-space-2 text-tx",
    variants: {
      /** Where it stands on the ladder, from where it opens (it renders
          there, ui/top-layer): a float two steps up (theme.css `surface`);
          a step up with a float's edge (`surface-step`: a card that hangs
          from its anchor, the anchor's own fill, HangCard; the side panel
          beside the page, SideSurface); or a hanging card's kit surface,
          which the card draws (`card`). */
      stands: {
        float: "surface",
        step: "surface-step",
        card: "",
        /* A float that points at what it stands on with its arrow
           (ui/layer-arrow): its look drawn so the arrow is one shape with
           it (theme.css `surface-arrowed`). */
        arrowed: "relative surface-arrowed",
      },
      /** A surface of rows (a menu, its submenus, a select): its rows stand
          space-1 in from its edge, their end corners concentric with its
          own (menu-item), the same in a menu and in the submenu it opens. */
      inset: { rows: "p-space-1" },
      motion: {
        pop: popMotion,
        hang: "motion-reduce:transition-opacity motion-reduce:duration-(--duration-slow) motion-reduce:ease-drawer motion-reduce:data-closed:opacity-0 motion-reduce:starting:data-open:opacity-0 motion-reduce:data-closed:duration-(--duration-base)",
      },
    },
    defaultVariants: { motion: "pop", stands: "float" },
  });

  /** Its callers' motion; the inset and where it stands are the kit surface's own. */
  export type FloatingSurfaceLooks = Omit<
    VariantProps<typeof floatingSurface>,
    "inset" | "stands"
  >;

  /** Its callers' looks, each as they drew it: its width (the kit's, or the
      room its site gives, `--pop-w`), a capped height (the kit's, or the
      room its site measures, `--pop-max-h`), what it does with more than it
      holds (scrolls, or clips what scrolls inside it), its padding and the
      gap between what it holds, and the New Session form's
      look: the form's theme, recessed under its raised body as the dialog's
      card is (spawn/NewSessionPopover). */
  const popoverContentVariants = tv({
    variants: {
      width: {
        narrow: "w-64",
        wide: "w-80",
        widest: "w-96",
        panel: "w-95 max-w-layer-room",
        room: "w-pop-w",
      },
      /* `available`: as tall as the room on its side of the trigger,
         scrolling past it (the design graph's lists: a cap of 320px cut
         the chosen curve on a phone): its layer's box caps it there where
         it would run past the viewport (anchored.svelte.ts), with no cap of
         its own. */
      height: {
        capped: "max-h-80",
        room: "max-h-pop-max-h",
        available: "max-h-none",
      },
      overflow: {
        scroll: "overflow-y-auto overscroll-contain",
        clip: "overflow-hidden",
      },
      /* With no pad its rows stand flush with its edge, so it clips them to
         its corners: a row's fill would otherwise cover the ring where the
         corner curves in. */
      pad: { none: "overflow-clip p-0", inset: "p-space-2", form: "p-space-3" },
      gap: {
        none: "gap-0",
        tight: "gap-space-1",
        snug: "gap-space-2",
        form: "gap-space-3",
      },
      look: { "new-session": "ns-theme" },
    },
  });

  type PopoverContentLooks = VariantProps<typeof popoverContentVariants>;
</script>

<script lang="ts">
  import { Popover as PopoverPrimitive } from "bits-ui";
  import { untrack } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import {
    type LayerPlacement,
    layerProps,
  } from "#lib/components/ui/anchored.svelte.js";
  import FloatingBody from "#lib/components/ui/floating-body.svelte";
  import { pressedAway } from "#lib/components/ui/floating-presence.js";
  import {
    arrowDepth,
    LayerArrow,
  } from "#lib/components/ui/layer-arrow/index.js";
  import { markMenuEnds } from "#lib/components/ui/menu-item/index.js";
  import { PHONE_QUERY } from "#lib/hooks/is-mobile.svelte.js";
  import { numberOf } from "#lib/platform/motion/curves.svelte.js";
  import { type Morph, morph } from "#lib/platform/motion/morph.svelte.js";
  import { cn } from "#lib/utils.js";
  import { browser } from "$app/env";

  let {
    ref = $bindable(null),
    class: className,
    side = "bottom",
    sideOffset = 4,
    align = "center",
    alignOffset = 0,
    collisionPadding,
    customAnchor,
    fixedSide = false,
    pointsAt,
    beside = false,
    morphs,
    bare = false,
    arrow = false,
    glides = false,
    ownWidth = false,
    width,
    height,
    overflow,
    pad,
    gap,
    look,
    motion,
    forceMount = false,
    trapFocus = false,
    onInteractOutside,
    onCloseAutoFocus,
    child: callerChild,
    children,
    /* Off, as the sheet has it: while this layer is mounted, bits-ui's
       text-selection lock writes `user-select` on <body> at every
       pointerdown inside it and again at pointerup, and each write restyles
       the whole page (3,700 elements, 35-50 ms in Chromium on a session with
       a component canvas open). */
    preventOverflowTextSelection = false,
    ...restProps
  }: Omit<PopoverPrimitive.ContentStaticProps, keyof LayerPlacement> &
    LayerPlacement &
    PopoverContentLooks &
    FloatingSurfaceLooks & {
      /** How it tweens to a new size (motion/morph): across too, or held still. */
      morphs?: Morph;
      /** It draws no surface (padding, edge, fill, shadow): what it holds is the surface. */
      bare?: boolean;
      /**
       * It points at what it stands on with its arrow (ui/layer-arrow), as
       * a tour's step points at the element it is about: the arrow stands
       * out of the side facing its anchor, at the anchor's centre, and the
       * float stands the arrow's depth further off. Its rows never run to
       * its edge (`pad` none would clip the arrow).
       */
      arrow?: boolean;
      /**
       * It glides to a new anchor its site names while it stands open (a
       * question's walk), from where it was drawn, on the compositor
       * (anchored.svelte.ts `data-anchor-glide`), its arrow with it.
       */
      glides?: boolean;
      /**
       * Its site sizes it to a room narrower than the screen, under the
       * phone line too, where the viewport's width would be wrong: the
       * Comments panel (the well less its gutters), the sessions flyover
       * (its anchor row's width). A popover hung from the screen leaves it
       * off (DESIGN.md, Breakpoints: "popovers widen to the viewport less
       * 24px").
       */
      ownWidth?: boolean;
    } = $props();

  // Never flush with the screen's edge: it keeps the pages' gutter from it,
  // pushed back in when its place would run it off. Under the phone line it
  // spans the room it stands in less the screen's margin each side
  // (DESIGN.md, Breakpoints: "popovers widen to the viewport less 24px"):
  // the viewport, or the box that holds it drawn in place (a states
  // file's frame). The tokens are read in the browser, where it opens.
  const phone = new MediaQuery(PHONE_QUERY);
  const inset = $derived(
    collisionPadding ??
      (browser
        ? numberOf(phone.current ? "--spacing-space-3" : "--spacing-space-4")
        : 0)
  );
  /* A hanging card (motion `hang`) frames its own width, a bare one is what
     it holds, and an `ownWidth` site sizes it to its own room. */
  const phoneWide = $derived(motion !== "hang" && !bare && !ownWidth);

  /* A popover is not modal: the page beside it keeps its presses and its
     focus. It traps the focus only where its site asks (`trapFocus`), and a
     press outside closes it, leaving the focus where that press put it
     (floating-presence `pressedAway`). A press on the element it stands on,
     when that is not its trigger (`customAnchor`), keeps it open. */
  const away = pressedAway({
    content: () => ref,
    onInteractOutside: () => (event: PointerEvent) => {
      onInteractOutside?.(event);
      const at =
        typeof customAnchor === "string"
          ? document.querySelector(customAnchor)
          : customAnchor;
      if (
        at instanceof Element &&
        event.target instanceof Node &&
        at.contains(event.target)
      ) {
        event.preventDefault();
      }
    },
    onCloseAutoFocus: () => onCloseAutoFocus,
  });

  /** Where it stands on the ladder: a hanging card's, an arrowed float's, or the kit float's. */
  const stands = $derived.by(() => {
    if (motion === "hang") {
      return "card";
    }
    return arrow ? "arrowed" : "float";
  });

  /** Its layer's box: on its trigger, or the element its site names (anchored.svelte.ts). */
  const layer = layerProps(() => ({
    side,
    align,
    sideOffset: arrow ? sideOffset + arrowDepth("float") : sideOffset,
    alignOffset,
    arrow,
    collisionPadding: inset,
    customAnchor,
    fixedSide,
    pointsAt,
    beside,
    spans: phoneWide && phone.current,
  }));

  // A popover whose content changes (a list arrives, an error appears)
  // tweens to its new height instead of jumping: once it has come in. What
  // settles in it while it comes in (a list read the frame after it opens)
  // is part of that one entrance (its @starting-style fade), never a size
  // tween a frame behind it. A site that draws its own surface (`child`,
  // HangCard) or a card that hangs has no such fade here, and tweens from
  // the first.
  // How it morphs is set once, by its site.
  const resize = morph(untrack(() => morphs));
  let entered = $state(false);
  const tweens = $derived(entered || !!callerChild || motion === "hang");

  /**
   * Each open's surface (FloatingBody carries it while open): it has come
   * in once its own opacity transition ends, and is no longer in as it
   * closes. Still in while it closed, its morph heard the close's own
   * `data-state` and read the leaving surface's size in the press's task,
   * a forced layout for a tween never drawn (PopoverInCard's Details
   * press: 4 forced layouts and a dropped frame at 4x).
   */
  function comesIn(node: HTMLElement) {
    entered = false;
    const done = (event: TransitionEvent) => {
      if (event.target === node && event.propertyName === "opacity") {
        entered = true;
      }
    };
    node.addEventListener("transitionend", done);
    node.addEventListener("transitioncancel", done);
    return () => {
      entered = false;
      node.removeEventListener("transitionend", done);
      node.removeEventListener("transitioncancel", done);
    };
  }
  $effect(() => {
    if (ref && tweens) {
      return resize(ref);
    }
  });

  /* Its end rows follow its curve, the rows between join (menu-item/ends.ts). */
  $effect(() => {
    if (ref) {
      return markMenuEnds(ref);
    }
  });
</script>

{#snippet pointed()}
  {@render children?.()}
  <LayerArrow size="float" slot="popover-arrow" />
{/snippet}

<!-- Mounted by bits-ui's forceMount and drawn while its presence says so:
     the page has its pointer back at the dismissal (floating-presence). It
     renders where it opens, in the top layer (its layer's box), two steps
     above the surface it opens in, or, hanging (`hang`), as the card that
     hangs it draws it (HangCard). -->
<PopoverPrimitive.ContentStatic
  {preventOverflowTextSelection}
  class={cn(
    floatingSurface({
      motion,
      stands,
    }),
    "flex w-72 origin-(--kit-origin) flex-col gap-space-4 type-label outline-hidden",
    bare && "border-current border-none bg-none bg-transparent p-0 shadow-none",
    popoverContentVariants({
      width,
      height,
      overflow,
      pad,
      gap,
      look,
    }),
    /* Under the phone line its layer spans its room (`spans`), and it
         fills its layer, whatever width its site gives. */
    phoneWide && "max-phone:w-full max-phone:max-w-none",
    className
  )}
  data-slot="popover-content"
  forceMount
  onCloseAutoFocus={away.onCloseAutoFocus}
  onInteractOutside={away.onInteractOutside}
  {trapFocus}
  bind:ref
  {...restProps}
>
  {#snippet child(snippet)}
    <FloatingBody
      attach={comesIn}
      {callerChild}
      children={arrow ? pointed : children}
      {forceMount}
      {snippet}
      wrapper={glides ? { ...layer, "data-anchor-glide": "" } : layer}
    />
  {/snippet}
</PopoverPrimitive.ContentStatic>
