<script lang="ts" module>
  import type { VariantProps } from "tailwind-variants/lite";
  import { tv } from "#lib/utils.js";

  /**
   * The floating surface: a float on the surface ladder (theme.css
   * `surface`, its edge the ring in its shadow), 12px radius, a float's inset round it;
   * every kit popover, menu, submenu and select wears it.
   *
   * `pop` (DESIGN.md, Navigation, menus and floating surfaces): it opens from its trigger's
   * side (`--kit-rise`, by the `data-side` its layer read once it was
   * placed, anchored.svelte.ts) over --duration-base on
   * --ease-out, moving 8px away from its trigger and growing from
   * --pop-scale as it fades in from --pop-clear (never 0, theme.css), and
   * leaves the same way over --duration-fast. Opened by a key it stands at once
   * (`data-keyed`, its layer's: anchored.svelte.ts), in 1ms and not 0, since
   * a transition of no length says no end and `comesIn` waits on it.
   * Transitions on `data-state`, so a close caught mid-open, or an open
   * caught mid-close, turns back from where it is; bits-ui holds it mounted
   * until they end (getAnimations()).
   * While its layer is placed (`data-placing`, on the layer, or on a surface
   * that places itself) it stands in its closed look with no transition
   * running, so the side it is given moves that look at once, and it opens
   * from there. With one running, the open set out from the look it had
   * before its side was known: a surface over its trigger came down onto it.
   * One in no such layer opens from its @starting-style. It grows from its trigger
   * (`--kit-origin`, its layer's). With reduced motion only the fade runs.
   */
  /**
   * The `pop` motion alone, for a surface that wears its own look but opens
   * as every kit popover does (PinFloat's comment card, from its pill):
   * `data-state="open"` and the side of its anchor it stands on as
   * `data-side` (`top`, `right`, `bottom`, `left`), its origin set at its
   * anchor, `data-placing` until that side is known; it leaves by `popOut`
   * with the same side.
   */
  export const popMotion =
    "transition-opacity duration-(--duration-base) ease-out data-open:data-keyed:duration-1 [--kit-rise:0_calc(-1*var(--spacing-rise))] side-left:[--kit-rise:var(--spacing-rise)_0] side-right:[--kit-rise:calc(-1*var(--spacing-rise))_0] side-top:[--kit-rise:0_var(--spacing-rise)] data-closed:opacity-(--pop-clear) starting:data-open:opacity-(--pop-clear) data-closed:duration-(--duration-fast) motion-safe:data-closed:scale-(--pop-scale) motion-safe:starting:data-open:scale-(--pop-scale) motion-safe:[transition-property:opacity,translate,scale] motion-safe:data-closed:[translate:var(--kit-rise)] motion-safe:starting:data-open:[translate:var(--kit-rise)] in-data-placing:opacity-(--pop-clear) motion-safe:in-data-placing:scale-(--pop-scale) motion-safe:in-data-placing:[translate:var(--kit-rise)] in-data-placing:transition-none motion-safe:in-data-placing:transition-none data-placing:transition-none";

  export const floatingSurface = tv({
    base: "rounded-lg p-inset text-tx",
    variants: {
      /** Where it stands on the ladder, from where it opens (it renders
          there, ui/top-layer): a float two steps up (theme.css `surface`);
          a step up with a float's edge (`surface-step`: a card from a bar's
          own item, OpenedCard), its inset a float's; or that step holding a
          page of its own (the side panel beside the page, SideSurface), its
          inset a page's. */
      stands: {
        float: "surface",
        step: "surface-step steps-in-float",
        pane: "surface-step steps-in-page",
        /* A float that points at what it stands on with its arrow
           (ui/layer-arrow): its look drawn so the arrow is one shape with
           it (theme.css `surface-arrowed`). */
        arrowed: "relative surface-arrowed",
      },
      /** A surface of rows (a menu, its submenus, a select): its rows run
          to its edges (`row-inset`), their end corners concentric with its
          own (menu-item), the same in a menu and in the submenu it opens. */
      inset: { rows: "p-rows" },
      motion: {
        pop: popMotion,
        /* It stands or goes at once, with no entrance or exit: a list a
           held finger slides out (the phone tab switcher), drawn under the
           finger in the slide's frame. */
        none: "",
      },
    },
    defaultVariants: { motion: "pop", stands: "float" },
  });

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
        finder: "w-130 max-w-layer-room",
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
      /* With no pad its rows stand flush with its edge, so it clips them to
         its corners: a row's fill would otherwise cover the ring where the
         corner curves in. */
      pad: {
        none: "p-0",
        rows: "overflow-y-auto overflow-x-hidden p-rows fold-flat",
      },
      overflow: {
        scroll: "overflow-y-auto fold-room-0",
        clip: "",
      },
      /* What stands at its foot where it clips (pad `none`, overflow
         `clip`): its own rows, flat (`fold-flat`), or a lifted piece, which
         keeps the fold's room under it (a member's setup, its acts in its
         foot). */
      foot: { flat: "", lifted: "" },
      gap: {
        none: "gap-0",
        inside: "gap-inside",
        items: "gap-items",
      },
      look: { "new-session": "ns-theme" },
    },
    compoundVariants: [
      { pad: "none", foot: "flat", class: "overflow-clip fold-flat" },
      { pad: "none", foot: "lifted", class: "overflow-clip fold-room-0" },
      { overflow: "clip", foot: "flat", class: "overflow-hidden fold-flat" },
      {
        overflow: "clip",
        foot: "lifted",
        class: "overflow-hidden fold-room-0",
      },
    ],
    defaultVariants: { foot: "flat" },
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
  import { type Morph, morph } from "#lib/platform/motion/morph.svelte.js";
  import { cn } from "#lib/utils.js";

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
    stands = "float",
    glides = false,
    ownWidth = false,
    unseen = false,
    motion = "pop",
    width,
    height,
    overflow,
    pad,
    gap,
    look,
    foot,
    forceMount = false,
    trapFocus = false,
    onInteractOutside,
    onCloseAutoFocus,
    children,
    /* Off, as the sheet has it: while this layer is mounted, bits-ui's
       text-selection lock writes `user-select` on <body> at every
       pointerdown inside it and again at pointerup, and each write restyles
       the whole page (3,700 elements, 35-50 ms in Chromium on a session with
       a component canvas open). */
    preventOverflowTextSelection = false,
    ...restProps
  }: Omit<PopoverPrimitive.ContentStaticProps, "child" | keyof LayerPlacement> &
    LayerPlacement &
    PopoverContentLooks & {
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
      /** Where it stands from what it opens in: a float's two steps up, or one (`step`), from a bar whose open item lies on the bar itself (OpenedCard). */
      stands?: "float" | "step";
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
      /**
       * Open and placed, and not yet seen: a float its site opens as the
       * person's act begins and shows as it completes (the phone tab
       * switcher's list, opened as a hold arms and shown at the slide), so
       * the showing mounts, places and lays out nothing. `visibility:
       * hidden`, as the phone's sidebar rests in its closed sheet: no press
       * reaches it, no screen reader reads it, and what it holds counts as
       * not rendered (platform/rendered.ts), so its rows' loops rest.
       * Shown at once, its site's surface comes and goes with no motion
       * (`motion` none). Turned by an attribute of its own: a class turning on it is a change its morph measures the page
       * for. Built ahead of the act, it is kept shut (`forceMount`), at
       * rest out of the top layer (floating-body), never open unseen.
       */
      unseen?: boolean;
      /** How it comes and goes: the kit's `pop`, or at once (`none`). */
      motion?: "pop" | "none";
    } = $props();

  // Under the phone line it spans the room it stands in less its gutter
  // each side (DESIGN.md, Breakpoints: "popovers widen to the viewport less
  // 24px"): the viewport, or the box that holds it drawn in place (a states
  // file's frame). Its gutter, the pages' unless its site says one, and the
  // safe area are the layer's (anchored.svelte.ts `gutterOf`).
  const phone = new MediaQuery(PHONE_QUERY);
  /* A bare one is what it holds, and an `ownWidth` site sizes it to its own
     room. */
  const phoneWide = $derived(!(bare || ownWidth));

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

  /** Its layer's box: on its trigger, or the element its site names (anchored.svelte.ts). */
  const layer = layerProps(() => ({
    side,
    align,
    sideOffset: arrow ? sideOffset + arrowDepth("float") : sideOffset,
    alignOffset,
    collisionPadding,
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
  // tween a frame behind it. How it morphs is set once, by its site.
  const resize = morph(untrack(() => morphs));
  let entered = $state(false);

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
    if (ref && entered) {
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
     above the surface it opens in. -->
<PopoverPrimitive.ContentStatic
  {preventOverflowTextSelection}
  class={cn(
    floatingSurface({ stands: arrow ? "arrowed" : stands, motion }),
    "flex w-72 origin-(--kit-origin) flex-col gap-groups type-label outline-hidden",
    bare && "border-current border-none bg-none bg-transparent p-0 shadow-none",
    popoverContentVariants({
      width,
      height,
      overflow,
      pad,
      gap,
      look,
      foot,
    }),
    /* Under the phone line its layer spans its room (`spans`), and it
         fills its layer, whatever width its site gives. */
    phoneWide && "max-phone:w-full max-phone:max-w-none",
    "data-unseen:invisible",
    className
  )}
  data-slot="popover-content"
  data-unseen={unseen || undefined}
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
      children={arrow ? pointed : children}
      {forceMount}
      {snippet}
      wrapper={glides ? { ...layer, "data-anchor-glide": "" } : layer}
    />
  {/snippet}
</PopoverPrimitive.ContentStatic>
