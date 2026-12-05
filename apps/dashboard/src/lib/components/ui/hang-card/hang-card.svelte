<script lang="ts" module>
  import { tv } from "#lib/utils.js";

  /**
   * The hanging card's recipe, over the kit's floating surface
   * (`floatingSurface`, motion `hang`).
   *
   * Its surface is named (`--hang-surface`), its float's own ground at its
   * level (theme.css `surface`), so the cut across its top edge is drawn in
   * it; a card on another surface sets that, not `background` (`surface`).
   * What runs on through the cut (`--hang-neck`) is the card's own surface.
   * Its edge is its float's ring (the edge rule's, outside its box, the row
   * above its top), so its top can be cut across the anchor's span and its
   * flared foot
   * (`--neck-start`, `--neck-end`, `--neck-flare-start`, `--neck-flare-end`,
   * in the card's own coordinates, written from `hang`); on a flush side
   * (`data-flush`) its top corner is square and the cut stops one pixel
   * short, so the anchor's flank runs straight on into the card's side. The
   * cut (`::before`) is the card's top edge drawn again in the neck's
   * surface, two pixels tall from the ring's row: a card hung at a fractional offset (the
   * glass in Caw's settings hero) spreads its 1px edge over two device
   * rows, which a 1px cut only part covered, leaving a hairline across the
   * join. It is clipped from the flare's outer circle (`--neck-cut`, written by
   * hang's `setNeck`), so the anchor's curve runs on into the card's edge as
   * one stroke. A clip, not a mask: a mask drew the whole card's edge
   * through a buffer of its own on every paint. Its overlay shadow is cut at
   * its ring's row above its top (room for the whole shadow past the other
   * three), so none falls on the anchor. A card that `rises` wears all of this on its foot
   * instead: the cut, the square flush corner and the clip of its shadow,
   * and shut it stands down past its own height.
   *
   * `tab`: one silhouette with its folder tab (motion/hang-shape): no edge,
   * cut or shadow of its own (the outline layer, hang-outline, draws them),
   * cut to nothing shut and grown out of the tab's foot, never sliding.
   * Otherwise it is shut up past its own height by the reach of its shadow
   * under it (`--hang-reach`) until `hang` says it is shown, and keeps its
   * own layer while mounted: WebKit gave the card one for its slide alone
   * and repainted it whole in the frame the slide landed in.
   *
   * `glass`: from the top bar's glass. Its shadow is the picture the Shell
   * draws once (motion/hung-shadow) as its border-image, under its own
   * surface (the `hung-surface` element); its box-shadow keeps its ring.
   * A phone is the `shell` container under the desk line (`@max-desk/shell`,
   * as BarGlass reads it), never the window's: the card stands inside the
   * shell it hangs in, so it takes its form from that shell's width in the
   * app, in a canvas frame and in an embed alike.
   *
   * A card rehearsing its next face (GlassCard's `data-rehearsing`) is laid
   * out unseen.
   */
  const hangCardVariants = tv({
    base: "relative border-0 bg-(--hang-surface) [--hang-neck:var(--hang-surface)] [--hang-surface:var(--surface-ground)] before:pointer-events-none before:absolute before:left-(--gap-from) before:z-2 before:h-0.5 before:w-[calc(var(--gap-to)-var(--gap-from))] before:bg-(--hang-neck) before:[--gap-from:calc(var(--neck-start)-var(--neck-flare-start,0px))] before:[--gap-to:calc(var(--neck-end)+var(--neck-flare-end,0px))] before:[clip-path:var(--neck-cut,none)] data-[flush=end]:before:[--gap-to:calc(var(--neck-end)-1px)] data-[flush=start]:before:[--gap-from:1px] data-[rehearsing]:invisible",
    variants: {
      /**
       * Which edge meets the anchor: its top (it hangs) or its foot (it
       * rises), where the cut, the square flush corner and the clip of its
       * shadow stand. Risen, the cut is the top's drawn upside down, so its
       * flares curve down into the anchor's top as they curve up into its
       * foot.
       */
      rises: {
        false:
          "[clip-path:inset(-1px_calc(-1*--spacing(30))_calc(-1*--spacing(30))_round_0_0_var(--radius-lg)_var(--radius-lg))] before:-top-px data-[flush=end]:rounded-se-none data-[flush=start]:rounded-ss-none",
        true: "[clip-path:inset(calc(-1*--spacing(30))_calc(-1*--spacing(30))_-1px_round_var(--radius-lg)_var(--radius-lg)_0_0)] before:-bottom-px before:-scale-y-100 data-[flush=end]:rounded-ee-none data-[flush=start]:rounded-es-none",
      },
      tab: {
        true: "translate-none shadow-none will-change-auto [clip-path:path('M_0_0_Z')] before:hidden",
        false: "motion-safe:will-change-[translate]",
      },
      /* On the glass its ring stays its box-shadow, and its shadow is the
         float's own until the picture of it is drawn, then the picture
         (motion/hung-shadow), which takes its box-shadow down to the ring
         and its reach to the picture's: a card opened before the picture
         stands hangs with its shadow, and shut, stands behind the cut past
         the float's reach (4px down, 8px blur, -1px spread). */
      glass: {
        true: "data-glass-card:[box-shadow:var(--edge),var(--edge-float-drop)] data-glass-card:[--hang-reach:--spacing(3)]",
      },
      /** The tab's menu hangs on the tab's own surface, as the session card's head is. */
      surface: { recess: "[--hang-surface:var(--color-bg-2)]" },
    },
    /** Shut, it stands behind the cut past its own height and its shadow's reach (motion/hang). */
    compoundVariants: [
      {
        tab: false,
        rises: false,
        class:
          "motion-safe:not-data-[shown]:[translate:0_calc(-100%-var(--hang-reach,0px))]",
      },
      {
        tab: false,
        rises: true,
        class:
          "motion-safe:not-data-[shown]:[translate:0_calc(100%+var(--hang-reach,0px))]",
      },
    ],
    defaultVariants: { tab: false, rises: false },
  });
</script>

<script lang="ts">
  /**
   * A card that hangs from its anchor as one shape with it (DESIGN.md, "A
   * card that hangs from its anchor"): Caw's panel, the machines and the
   * Jump palette from the top bar's glass, the session card and a finger's
   * tab menu from their tab. The iOS app's HangCard draws the same card.
   *
   * It is a kit floating surface (the popover by default, or the context
   * menu's: `as`), so focus, Escape and a press outside are the primitive's.
   * It stands on its anchor's foot (the site gives the primitive side
   * `bottom` at its offset) and wears `hangCardVariants`: its edge drawn
   * inside its box, its top cut across the anchor's span and the anchor's
   * flared foot each side of it (the neck), square on a side it stands flush
   * with. It opens and closes on `hang` (motion/hang): a slide down out of
   * the foot from behind a cut that never moves, translate alone,
   * interruptible, a fade under Reduce Motion.
   *
   * A card that rises (`rises`: a menu from a glass standing at the foot
   * of its surface, BarMenu) is the same card upside down: the site gives
   * the primitive side `top` at offset 0, its foot is cut across the
   * anchor's span and flared top, square on a flush side, and it slides up
   * out of the anchor's top and back down into it.
   *
   * It stands on its anchor by CSS anchor positioning (its layer's box,
   * anchored.svelte.ts): always on the side the site gives, never turned to
   * the other (`fixedSide`), along it where it fits and capped where it runs
   * past the screen's foot. The neck is measured here, from where its layer
   * stands it once placed (the layer's `kit-placed`): the anchor's span in
   * the card's coordinates, and on each side the anchor's `--flare` where
   * the card reaches past the anchor's edge, none where its edge meets the
   * anchor's (flush, within a pixel). The anchor's box is read as it is laid
   * out anew (its size, the window's), never in a placement, where a read
   * made the page lay itself out again then and there.
   *
   * The anchor draws its own foot while the card stands drawn out of it
   * (`joined`): Caw's glass its `.join`, a tab its `.neck`.
   *
   * A card on the bar's glass (`glass`) wears the hung shadow, the picture
   * of `--edge-float-drop` the Shell draws once (motion/hung-shadow), its
   * ring still its own box-shadow,
   * over its own surface (`hung-surface`). It is drawn where it is
   * mounted, never portaled, so it stands in the `shell` container its site
   * gives it (the Shell's layer, a states frame's) and takes its form from
   * that shell's width.
   */
  import {
    type ContextMenu as ContextMenuPrimitive,
    Popover as PopoverPrimitive,
  } from "bits-ui";
  import { type Snippet, untrack } from "svelte";
  import {
    type LayerPlacement,
    layerProps,
  } from "#lib/components/ui/anchored.svelte.js";
  import ContextMenuContent from "#lib/components/ui/context-menu/context-menu-content.svelte";
  import DropdownMenuContent from "#lib/components/ui/dropdown-menu/dropdown-menu-content.svelte";
  import { rise } from "#lib/components/ui/elevated/index.js";
  import {
    drawn,
    own,
    pressable,
  } from "#lib/components/ui/floating-presence.js";
  import PopoverContent, {
    floatingSurface,
  } from "#lib/components/ui/popover/popover-content.svelte";
  import { frameObserver } from "#lib/platform/frame-observer.js";
  import {
    grownOf,
    hang,
    type Neck,
    regrow,
    sameNeck,
    setNeck,
  } from "#lib/platform/motion/hang.js";
  import {
    type HangGeometry,
    hangAt,
    hangClip,
  } from "#lib/platform/motion/hang-shape.js";
  import type { Morph } from "#lib/platform/motion/morph.svelte.js";
  import { cn } from "#lib/utils.js";
  import { outlineLayer } from "./hang-outline.js";

  /** The glass card's faces (GlassCard's `Card`), the session card, and a card of settings rows (the design graph's view). */
  type Frame = "caw" | "machines" | "jump" | "files" | "details" | "settings";
  /**
   * Each face's frame, read off what its custom properties hold (on the card,
   * below): Caw's panel `c-panel-w` wide with its rows `--spacing-space-2` in; the
   * machines `c-machines-w`; Jump `c-find-w` wide and its foot clear of the
   * screen's, a full sheet on a phone; Files as Caw's panel, its rows
   * `--spacing-space-2` in, as tall as what it holds up to his panel's height or the
   * room under the glass; a card of settings as wide as its rows hold,
   * padded by them, never past the screen less its edges. Each stands `c-pop-edge` in from the screen's edge
   * on either side (DESIGN.md, Breakpoints: popovers widen to the viewport
   * less 24px); on a phone each keeps the bar's `c-bar-phone-edge` on
   * either side, its trailing edge under Caw's glass's. The screen
   * is the `shell` container the card stands in (Shell's, or a states
   * frame's): its width `100cqi` and its phone `@max-desk/shell`, so a
   * frame of a phone's width draws the phone's card on a desk's page.
   *
   * The session card (`details`, PaneTabs) holds its own head and body to
   * its edge and scrolls inside them: no padding, its overflow clipped and
   * contained, never taller than its cap or the room bits-ui measures under
   * its tab, and on a phone than the screen under the bar less its margins
   * and the safe area. Its screen is the hang layer it is portaled into
   * (hang-layer): a phone is that `shell` container under the phone line
   * (`@max-phone/shell`), and its height the layer's `--shell-h`.
   */
  const FRAMES: Record<Frame, string> = {
    caw: "w-(--frame-w) @max-desk/shell:w-(--frame-w-narrow) gap-0 p-space-2",
    machines: "w-(--frame-w) gap-0",
    jump: "w-(--frame-w) max-h-(--frame-h) gap-0 p-0 @max-desk/shell:h-(--frame-h) @max-desk/shell:w-(--frame-w-narrow)",
    files: "flex w-(--frame-w) max-h-(--frame-h) flex-col gap-0 p-space-2",
    settings: "w-max max-w-(--frame-w) gap-0 p-0",
    details:
      "flex max-h-[min(calc(var(--spacing)_*_190),85vh)] overflow-hidden overscroll-contain p-0 @max-phone/shell:max-h-[min(calc(var(--shell-h)-var(--spacing-control-lg)-2*var(--spacing-space-3)-var(--safe-bottom)),85vh)]",
  };
  /** The shell less a floating card's edge each side. */
  const ROOM = "calc(100cqi - 2 * var(--spacing-space-3))";
  /** The shell less the phone bar's edge each side and the trailing safe area. */
  const ROOM_NARROW =
    "calc(100cqi - 2 * var(--spacing-space-3) - env(safe-area-inset-right, 0px))";
  /** The numbers each face's frame reads (`--frame-w`, `--frame-w-narrow`, `--frame-h`). */
  const FRAME_SIZES: Record<
    Frame,
    { w?: string; narrow?: string; h?: string }
  > = {
    caw: {
      w: `min(calc(var(--spacing) * 95), ${ROOM})`,
      narrow: `min(calc(var(--spacing) * 95), ${ROOM_NARROW})`,
    },
    machines: { w: `min(var(--container-xs), ${ROOM})` },
    jump: {
      w: `min(calc(var(--spacing) * 130), ${ROOM})`,
      narrow: ROOM_NARROW,
      h: "calc(100dvh - var(--spacing-control-lg) - var(--spacing-space-6))",
    },
    files: {
      w: `min(calc(var(--spacing) * 95), ${ROOM})`,
      h: "min(calc(var(--spacing) * 160), calc(85dvh - 2px))",
    },
    details: {},
    settings: { w: ROOM },
  };

  type Props = Omit<
    PopoverPrimitive.ContentStaticProps &
      ContextMenuPrimitive.ContentStaticProps,
    "child" | "children" | keyof LayerPlacement
  > &
    LayerPlacement & {
      /** What it hangs from. */
      anchor: HTMLElement | null;
      /** The kit surface it is: the popover's (default), bits-ui's own (its static part, no surface of the kit's), the context menu's, or a bar menu's (BarMenu: the dropdown menu's). */
      as?:
        | typeof PopoverContent
        | typeof PopoverPrimitive.ContentStatic
        | typeof ContextMenuContent
        | typeof DropdownMenuContent;
      /** The anchor's foot flares out into the card (a chosen tab's does; another's meets it square). */
      flared?: boolean;
      /** It hangs from the top bar's glass. */
      glass?: boolean;
      /**
       * The face it frames: the glass card's (GlassCard: Caw's panel, the
       * machines, Jump or Files, each its own width, padding and height), or
       * the session card's (`details`).
       */
      frame?: Frame;
      /** The surface it stands on, when not the raised one: the tab's menu, on its tab's. */
      surface?: "recess";
      /**
       * It hangs from a folder tab (the session card, the tab's menu): one
       * silhouette with it, grown out of its foot (motion/hang-shape,
       * hang-outline).
       */
      tab?: boolean;
      /**
       * It stands on its anchor's top and rises out of it (the site places it
       * side `top`): its foot meets the anchor, as a hanging card's top does.
       * Not with `tab` or `glass`, which only hang.
       */
      rises?: boolean;
      /** It stands drawn out of its anchor: the anchor draws its foot. */
      joined?: boolean;
      /** The neck where the card stands, on every placement. */
      onneck?: (neck: Neck) => void;
      /** A finger is drawing it out of its anchor, which is its open: nothing plays. */
      held?: () => boolean;
      /** A finger folded it into its anchor: it is shut, with nothing left to play. */
      folded?: () => boolean;
      /**
       * How the popover's box tweens to a new size (motion/morph): the
       * popover's own `as` only. A card that hangs and keeps its width has
       * its clip draw each change of height (`clip`), its foot's slice drawn
       * under the cut (`hang-foot`); one that tweens its width (GlassCard's
       * faces), a tab's and one that rises tween as a popover does.
       */
      morphs?: Morph;
      /** A bar menu's width (BarMenu): the kit dropdown menu's own `width`. */
      menuWidth?: "compact" | "regular" | "wide" | "tiles" | "titles";
      children: Snippet;
    };

  let {
    anchor,
    as: Content = PopoverContent,
    flared = true,
    glass = false,
    frame,
    surface,
    tab = false,
    rises = false,
    joined = $bindable(false),
    ref = $bindable(null),
    onneck,
    held,
    folded,
    forceMount = false,
    menuWidth,
    morphs,
    side = "bottom",
    align = "start",
    sideOffset = 0,
    alignOffset = 0,
    collisionPadding = 0,
    customAnchor,
    class: className,
    children,
    ...rest
  }: Props = $props();

  /**
   * Where it stands on its anchor: always on the side the site gives (a
   * hanging card turned over its anchor would no longer hang from it).
   */
  const placement = () => ({
    side,
    align,
    sideOffset,
    alignOffset,
    collisionPadding,
    customAnchor: customAnchor ?? anchor,
    fixedSide: true,
  });
  /**
   * What a kit surface takes of where it stands: the element it stands on,
   * a press on which keeps a popover open. The box it stands in is the
   * card's own (`layer`), whatever its surface.
   */
  const placeLook = $derived<Record<string, unknown>>(
    Content === PopoverPrimitive.ContentStatic
      ? {}
      : { customAnchor: customAnchor ?? anchor ?? undefined }
  );
  /** The card's layer's box, built here for every surface it is. */
  const cardLayer = layerProps(placement);

  /** A bar menu's width, as the kit dropdown menu takes it; nothing for any other surface. */
  const menuLook = $derived<Record<string, unknown>>(
    menuWidth ? { width: menuWidth } : {}
  );

  /**
   * The slice of the card's foot drawn under its clip while a change of
   * height runs (motion/edge-cut): its hairline, round corners and shadow,
   * which the cut hides with all else past its edge.
   */
  let foot = $state<HTMLElement | null>(null);
  /** The card's resize, drawn by its clip where it can be (`morphs`). */
  const resizes = $derived<Morph | undefined>(
    Content === PopoverContent && !(tab || rises || morphs?.width)
      ? { ...morphs, clip: { foot: () => foot } }
      : morphs
  );
  const clipped = $derived(resizes?.clip !== undefined);
  /** What only the popover's own surface takes: how it morphs. */
  const morphLook = $derived<Record<string, unknown>>(
    resizes ? { morphs: resizes } : {}
  );

  /** The kit's own surface (the popover's, the context menu's or the dropdown menu's), not bits-ui's bare one. */
  const kitSurface = $derived(
    Content === PopoverContent ||
      Content === ContextMenuContent ||
      Content === DropdownMenuContent
  );

  /** The anchor's span on the screen and its flare; re-read once it may have moved. */
  let span: { left: number; right: number; flare: number } | null = null;
  let moved = true;
  function read(at: HTMLElement) {
    const box = at.getBoundingClientRect();
    span = {
      left: box.left,
      right: box.right,
      flare:
        Number.parseFloat(getComputedStyle(at).getPropertyValue("--flare")) ||
        0,
    };
    moved = false;
  }
  $effect(() => {
    const at = anchor;
    if (!at) {
      span = null;
      return;
    }
    // A new anchor's span is read in its observer's first delivery, or at
    // the card's first placement, whichever comes first: read here, as the
    // effect ran, it laid the page out in the middle of a mount (43ms of a
    // switch to a conversation, at 4x CPU, one read per hang card mounted).
    moved = true;
    // The span is read again in the delivery of the frame the anchor moved
    // in (its size, the window's, a scroll), on the layout that frame has
    // just done, and the neck drawn again from it there: a card that keeps
    // its x while the anchor grows (the glass's trailing card) gets no
    // placement and no resize of its own. Read in the placement that
    // followed a scroll instead, it laid the page out there (a tab switch
    // scrolling the strip). A card not standing out of its anchor (shut, or
    // never placed) reads it at its next placement (`moved`), so a scroll
    // under a shut card reads nothing.
    const anew = frameObserver(null, {
      inside: () => {
        read(at);
        const placed = card;
        if (!placed || placedAt === null) {
          return;
        }
        // It stands on the anchor by CSS: it may have moved with it.
        placedAt = placed.getBoundingClientRect().left;
        const neck = neckAt(placed, placedAt, flared);
        return neck ? () => draw(placed, neck) : undefined;
      },
    });
    anew.observe(at);
    // What starts a change in a tab's strip or on the page's root starts a
    // glided tab's hang following again (`followOn`).
    const changes = new MutationObserver(() => followCard?.());
    if (tab && at.parentElement) {
      changes.observe(at.parentElement, {
        attributes: true,
        characterData: true,
        childList: true,
        subtree: true,
      });
      changes.observe(document.documentElement, { attributes: true });
    }
    const away = () => {
      if (!(joined && card && placedAt !== null && anew.readInFrame())) {
        moved = true;
      }
    };
    const options = { capture: true, passive: true } as const;
    addEventListener("resize", away);
    addEventListener("scroll", away, options);
    return () => {
      anew.disconnect();
      changes.disconnect();
      removeEventListener("resize", away);
      removeEventListener("scroll", away, options);
    };
  });

  /** The card's width, kept by its own observer. */
  let width = 0;
  /** Starts a glided tab's hang following what moves under it again (`hung`'s `followOn`). */
  let followCard: (() => void) | null = null;
  /** Where the card's left edge stood at its last placement. */
  let placedAt: number | null = null;
  /** The neck last written onto the card. */
  let drawnNeck: Neck | null = null;

  function neckAt(
    node: HTMLElement,
    left: number,
    flaring: boolean
  ): Neck | null {
    const at = anchor;
    if (!at) {
      return null;
    }
    if (moved || !span) {
      read(at);
    }
    if (!span) {
      return null;
    }
    const across = width || node.offsetWidth;
    const right = left + across;
    const flare = flaring ? span.flare : 0;
    const flushStart = Math.abs(left - span.left) <= 1;
    const flushEnd = Math.abs(right - span.right) <= 1;
    let flush: Neck["flush"] = null;
    if (flushStart) {
      flush = "start";
    } else if (flushEnd) {
      flush = "end";
    }
    // The cut lies on the card's own top edge: the anchor's span as far as
    // it is over the card, and a flare as far as the card reaches past the
    // anchor's edge. A card standing anywhere but under it (Caw's panel shut
    // at the screen's leading margin, the glass at its trailing edge) had a
    // cut running on past its own side, to the glass and a flare beyond, and
    // the page scrolled sideways by it.
    const start = Math.min(Math.max(span.left - left, 0), across);
    const end = Math.min(Math.max(span.right - left, start), across);
    return {
      start,
      end,
      flareStart: flushStart ? 0 : Math.min(flare, start),
      flareEnd: flushEnd ? 0 : Math.min(flare, across - end),
      flush,
    };
  }

  /**
   * Writes the neck onto the card's own style, which costs a style change
   * and no render of the primitive's props; again whenever the primitive
   * wrote the style attribute over it.
   */
  function draw(node: HTMLElement, neck: Neck) {
    const standing =
      drawnNeck !== null &&
      sameNeck(neck, drawnNeck) &&
      node.style.getPropertyValue("--neck-start") === `${neck.start}px`;
    if (!standing) {
      setNeck(node, neck);
      if (neck.flush) {
        node.dataset.flush = neck.flush;
      } else {
        delete node.dataset.flush;
      }
      drawnNeck = neck;
    }
    onneck?.(neck);
  }

  /**
   * The tab a tab's hang hangs from: its anchor, or the last one it had
   * while it folds back into it (a site lets its anchor go as it closes, the
   * tab's menu does).
   */
  let lastAnchor: HTMLElement | null = null;
  const tabOf = () => {
    if (anchor) {
      lastAnchor = anchor;
    }
    return anchor ?? lastAnchor;
  };

  /**
   * The silhouette a tab's hang (`tab`) is one shape with its tab in, where
   * it stands now, and what its drawing takes with it: the tab's own box and
   * fold measures, the card's box, the sides it stands flush on (within a
   * pixel of the tab's flank), the card's top-left (its surface's clip is
   * drawn in its own box) and the tab's rim. It only reads.
   */
  interface Standing {
    origin: { x: number; y: number };
    rim: string;
    shape: HangGeometry;
  }
  function standingOf(node: HTMLElement): Standing | null {
    const at = tabOf();
    if (!at) {
      return null;
    }
    const ff = at.querySelector<HTMLElement>('[data-slot="ff-tab"]');
    const fold = ff ?? at;
    const t = fold.getBoundingClientRect();
    const style = getComputedStyle(fold);
    const px = (name: string) =>
      Number.parseFloat(style.getPropertyValue(name)) || 0;
    const c = node.getBoundingClientRect();
    return {
      shape: {
        box: {
          width: t.width,
          height: t.height,
          flare: px("--flare"),
          radius: px("--radius"),
          slopeStart: px("--slope-start"),
          slopeEnd: px("--slope-end"),
        },
        corner: Number.parseFloat(
          getComputedStyle(node).borderBottomLeftRadius
        ),
        flush: {
          start: Math.abs(c.left - t.left) <= 1,
          end: Math.abs(c.right - t.right) <= 1,
        },
        hang: { left: c.left, right: c.right, height: c.bottom - t.bottom },
        tab: { left: t.left, right: t.right, top: t.top, bottom: t.bottom },
      },
      origin: { x: c.left, y: c.top },
      rim: ff ? style.getPropertyValue("--hang-rim").trim() : "",
    };
  }

  const hung = (node: HTMLElement) => {
    const layer = tab ? outlineLayer() : null;
    /** What the shape was last drawn from, and the frames in a row drawn from the same since (`follow`). */
    let drawnFrom = "";
    let still = 0;
    /**
     * A tab's hang drawn `p` of the way out where it stands: its surface cut
     * to the silhouette, the outline drawn over both. Drawn from what it was
     * last drawn from, it writes nothing (unless the primitive wrote the
     * card's style over its cut). It only writes.
     */
    const paint = (at: Standing, p: number) => {
      const now = hangAt(at.shape, p);
      const clip = `path("${hangClip(now, at.origin)}")`;
      const from = JSON.stringify([now, at.origin, at.rim]);
      if (from === drawnFrom && node.style.clipPath === clip) {
        still += 1;
        return;
      }
      drawnFrom = from;
      still = 0;
      node.style.clipPath = clip;
      layer?.draw(now, at.rim);
    };
    /** How far out the drawing due in the frame's delivery stands, until that delivery draws it. */
    let due: number | null = null;
    // Every drawing reads where the tab and the card stand in the delivery
    // of the frame it is drawn in, on the layout that frame has just done,
    // and paints in it: each frame of the run's clock and of a glide's
    // follow, a placement, a pull. Read where it was asked, in the frame's
    // callbacks ahead of that layout, every frame of a glide or a growth laid
    // the page out under all else animating with it: ~48 forced passes a tab
    // switch, 60ms at 29 tabs.
    const framer = layer
      ? frameObserver(null, {
          inside: () => {
            if (due === null) {
              return;
            }
            const p = due;
            due = null;
            const at = standingOf(node);
            return at ? () => paint(at, p) : undefined;
          },
        })
      : null;
    /**
     * A tab's hang drawn `p` of the way out (motion/hang `Hang.grow`): in the
     * delivery of the frame about to be drawn; asked once that has passed
     * (from inside it, where the layout is the frame's own, or after it), at
     * once.
     */
    const grow = (p: number) => {
      if (!layer) {
        return;
      }
      if (due !== null || framer?.readInFrame()) {
        due = p;
        return;
      }
      const at = standingOf(node);
      if (at) {
        paint(at, p);
      }
    };
    // A placement can land before this hears the card's new width (a face
    // of another width, a morph): its neck was measured from the old one,
    // so a card standing flush read as not, and its cut ran a flare past
    // its side. Drawn again from where it stands, with the width it has: read
    // with the delivery's reads and drawn with its writes, in the frame it
    // took its width. Drawn in a ResizeObserver of its own, delivered among
    // the page's other observers (`ForeignResizeObserver`), it wrote the cut
    // between their reads, which then read the page laid out anew, a style
    // and a layout pass each (a tab switch's height morph: 11–16 a switch,
    // 4–5ms).
    const sized = frameObserver(null, {
      inside: ([entry]) => {
        const next = entry?.borderBoxSize[0]?.inlineSize ?? node.offsetWidth;
        const resized = next !== width;
        width = next;
        const at = layer ? standingOf(node) : null;
        const p = grownOf(node);
        const neck =
          resized && placedAt !== null ? neckAt(node, placedAt, flared) : null;
        return () => {
          if (at && p !== undefined) {
            paint(at, p);
          }
          if (neck) {
            draw(node, neck);
          }
        };
      },
    });
    sized.observe(node, { box: "border-box" });
    // A card that glides between anchors (`data-morph`, the site's
    // transition of its wrapper's move) follows what moves under it frame by
    // frame, none of which writes a style it hears: the glide, the tab
    // coming forward under it (its box, its rim on the choice's clock), the
    // strip riding to show it. It follows for as long as what it draws
    // from changes, and stops once that has stood for `STILL` frames;
    // whatever starts a change starts it again (`followOn`): the glide, a
    // placement, a change in the anchor's strip or to the page's root (a
    // tab's status or choice, a neighbour come or gone, the theme).
    // Followed on every frame for as long as the card stood glided, it drew
    // a frame on every frame at rest: 60 frame callbacks a second.
    const STILL = 3;
    let following = 0;
    const follow = () => {
      following = 0;
      if (!node.hasAttribute("data-morph") || still > STILL) {
        return;
      }
      regrow(node);
      following = requestAnimationFrame(follow);
    };
    const followOn = () => {
      still = 0;
      if (layer && !following && node.hasAttribute("data-morph")) {
        following = requestAnimationFrame(follow);
      }
    };
    followCard = followOn;
    const glide = new MutationObserver(followOn);
    glide.observe(node, { attributes: true, attributeFilter: ["data-morph"] });
    const motion = hang({
      neckAt: (left) => {
        placedAt = left;
        followOn();
        return neckAt(node, left, flared);
      },
      onneck: (neck) => draw(node, neck),
      onshown: (shown) => {
        joined = shown;
        layer?.show(shown);
      },
      held: () => held?.() ?? false,
      folded: () => folded?.() ?? false,
      grow: layer ? grow : undefined,
      rises,
    })(node);
    return () => {
      sized.disconnect();
      glide.disconnect();
      cancelAnimationFrame(following);
      if (followCard === followOn) {
        followCard = null;
      }
      framer?.disconnect();
      motion?.();
      layer?.remove();
      placedAt = null;
      drawnNeck = null;
    };
  };

  // A tab chosen or let go under its open card: the flares follow at once.
  let card: HTMLElement | null = null;
  $effect(() => {
    const flaring = flared;
    untrack(() => {
      if (card && placedAt !== null) {
        const neck = neckAt(card, placedAt, flaring);
        if (neck) {
          draw(card, neck);
        }
      }
    });
  });
  const kept = (node: HTMLElement) => {
    card = node;
    return () => {
      if (card === node) {
        card = null;
      }
    };
  };

  /**
   * Its step on the surface ladder, taken once as it opens: its anchor's,
   * so a layer that hangs from a bar is the bar's colour.
   *
   * A card hung from a bar's glass (Caw's panel, the machines, Jump, Files,
   * BarCard, BarMenu) stands at the glass's own level, one step above the
   * surface the glass stands on (theme.css `glass-ground`, `--ground-up`):
   * `panel`. It is drawn solid at that level, and while it stands drawn out
   * the glass draws its join solid at the same level (BarGlass `join`,
   * `above("panel")`), so bar and card are one fill in both schemes,
   * whatever stands under them. The glass's see-through ground is its rest
   * alone: a card over a page's rows and a glass over the bar's floor
   * blended different colours through the same 72%.
   *
   * A tab's hang (`tab`) meets its tab on the tab's own sheet (the pane's
   * `bg-2`, tab-strips `--sheet`): the tab's menu is that sheet whole
   * (`surface: recess`), the session card's head is (SessionDetails), and
   * the card under its head floats.
   *
   * Taken here alone: the kit surface it is drawn as stands at this level
   * (kitSurfaceLevel), so what opens inside the card climbs from it.
   */
  const surfaceLevel = rise(untrack(() => tab) ? "float" : "panel");
</script>

<!-- Mounted by bits-ui's forceMount and drawn while its presence says so,
     unless the site keeps it drawn (`forceMount`): the page has its pointer
     back at the dismissal (floating-presence). Its layer's box (the kit
     surface's, or its own for bits-ui's bare static part) is marked a
     hanging card's (`data-hang`, `rises` for one that rises), the cut
     design.css draws on it, at the card's top or its foot. A kit surface
     is told it hangs, so it keeps only the fade of its own motion and
     stands at the card's level without rising again (kitSurfaceLevel). The box
     is fixed on the floating layer itself (DESIGN.md, Stacking), the
     stacking context the card's own z-index is held inside, or the card
     stood under the page's dock. -->
<Content
  data-level={surfaceLevel}
  preventOverflowTextSelection={false}
  data-glass-card={glass || undefined}
  data-safe-bottom
  {...kitSurface ? { motion: "hang" as const } : {}}
  {...glass ? { portalProps: { disabled: true } } : {}}
  {...menuLook}
  {...morphLook}
  {...placeLook}
  {...rest}
  class={cn(
    floatingSurface({ motion: "hang" }),
    hangCardVariants({ tab, rises, glass, surface }),
    frame && FRAMES[frame],
    className
  )}
  forceMount
  bind:ref
>
  {#snippet child({ props, open })}
    {#if forceMount || drawn(props)}
      <!-- Kept by its site and shut, its exit played (bits-ui's presence),
           it is out of view (`data-offscreen`, motion/rest): its loops carry
           no animation. Held still instead (inert), each agent mark in it
           stayed on the compositor as a moving layer whose reach the
           browser cannot tell, and everything drawn after one went on a
           layer of its own: the shut glass card's 20 marks, parked above the
           screen, took the desk to 186 layers. -->
      <!-- Kept and shut (`data-offscreen`), it is not drawn at all: its
           box, clipped to nothing where it parks, was still placed as the
           page loaded, from the screen's corner to the glass it hangs
           from, a layout shift on every load. -->
      <div
        {...cardLayer}
        data-hang={rises ? "rises" : ""}
        data-offscreen={(forceMount && !drawn(props)) || undefined}
        class="data-offscreen:invisible"
        style:pointer-events={pressable(open)}
      >
        {#if clipped}
          <!-- Under the card, so the card paints over all of it but what
               stands past the cut. Placed and dressed by the cut. -->
          <span
            aria-hidden="true"
            bind:this={foot}
            class="pointer-events-none invisible absolute box-border data-cut:visible"
            data-slot="hang-foot"
          ></span>
        {/if}
        <div
          {...own(props)}
          style:--frame-w={frame ? FRAME_SIZES[frame].w : undefined}
          style:--frame-w-narrow={frame ? FRAME_SIZES[frame].narrow : undefined}
          style:--frame-h={frame ? FRAME_SIZES[frame].h : undefined}
          style:pointer-events={pressable(open)}
          {@attach hung}
          {@attach kept}
        >
          {#if glass}
            <!-- Its surface, over the shadow picture it wears as its border-image (motion/hung-shadow). -->
            <span
              aria-hidden="true"
              class="pointer-events-none absolute inset-0 -z-1 rounded-[inherit] bg-(--hang-surface)"
              data-slot="hung-surface"
            ></span>
          {/if}
          {@render children()}
        </div>
      </div>
    {/if}
  {/snippet}
</Content>
