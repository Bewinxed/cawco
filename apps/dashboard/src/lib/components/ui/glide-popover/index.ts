import { MediaQuery } from "svelte/reactivity";
import { PHONE_QUERY } from "#lib/hooks/is-mobile.svelte.js";
import { tv } from "#lib/utils.js";
import type { AnchorSpot, Placement } from "../anchored.svelte.js";

const phone = new MediaQuery(PHONE_QUERY);

/**
 * Where a glide surface stands (kit anchored.svelte.ts): under its trigger,
 * or the element its site names, at the end its site asks for. On a phone
 * the surface is the screen's width less its gutters (`w-float-phone-w`
 * below), wider than the room on either side of any trigger, so no end of
 * it lines up with its trigger's: it stands centred on it and kept inside
 * the screen, whole under it, else whole over it, else capped on the side
 * with more room. Lined up at an end, every try overflowed the screen's
 * side, and the first that held it was the trigger's own side, capped: a
 * chip near the screen's foot opened its surface under it, squeezed, with
 * the screen's room above.
 */
export function glidePlacement(at: {
  align: "start" | "end" | "center";
  anchor?: HTMLElement | AnchorSpot | null;
  inset: number;
}): Placement {
  return {
    side: "bottom",
    sideOffset: 6,
    align: phone.current ? "center" : at.align,
    collisionPadding: at.inset,
    customAnchor: at.anchor ?? undefined,
  };
}

/**
 * The new-session form's popover surface, the one NsPopover and
 * NsPopoverGroup draw (DESIGN.md, Navigation, menus and floating surfaces;
 * New-session popover: "Its own popovers hang from it and glide between sibling triggers, morphing
 * width and height over 260ms on the drawer curve"): drawn where it opens in the top layer, origin-aware,
 * interruptible. Small screens get a wider, taller popover, not a takeover:
 * picking a machine or a project is a detail of the form behind it, so it
 * stays anchored to its trigger and only its cap changes (DESIGN.md,
 * Breakpoints: "popovers widen to the viewport less 24px"). Exit is shorter
 * than the entrance, fading and settling back to --pop-scale (bits-ui keeps
 * the content mounted until it ends); the entrance rises out of --pop-scale
 * on the glide's curve, a keyframe so it plays on the first frame the content
 * exists, while gliding between siblings keeps the content open and never
 * replays it; a group's surface tweens its width and height there (motion/
 * morph, NsPopoverGroup). The
 * permission rows never wrap, so their popover takes the rows' width while
 * they are shown (a group's member kept built and unseen is `inert`: held
 * to the rows' width by it, the effort picker opened after the permission
 * picker shrank to its chip's 32px), and Full Send's question under them
 * wraps inside it, never widening it (PermissionSection); a `fit` surface (`data-fit`) takes its content's. Its rows are menu items, 44px
 * tall on touch (The 44 Touch Rule); a kit control (anything the kit draws
 * names its part, `data-slot`: a Button, a crumb, a segment) keeps its drawn
 * size and reaches 44px through its own `hitbox`, so a segment stays in its
 * track and the crumbs keep one height. Content never outgrows the
 * surface: a wide row shrinks. The fit and the permission rows' width hold at
 * every width, a phone's included, so the phone's width stands only where
 * neither does. Its width is the caller's `--ns-pop-width` (a token's length
 * or pixels), its rows' gap `--ns-pop-gap`. Its height is held to the room
 * on its side of its trigger by its layer's box (kit anchored.svelte.ts),
 * which caps it where it would run past the screen. It is a float on the
 * ladder (theme.css `surface`), two steps above what it opens from.
 */
export const glidePopoverVariants = tv({
  base: "relative z-(--layer-float) grid max-h-110 w-glide-w origin-[var(--kit-origin,top_left)] translate-0 scale-100 grid-cols-1 content-start gap-ns-pop-gap overflow-auto rounded-lg surface p-space-2 opacity-100 outline-off transition-[opacity] duration-(--duration-slow) ease-drawer not-data-fit:has-[[data-slot=perms][data-embedded=true]:not([inert]_*)]:w-max not-data-fit:has-[[data-slot=perms][data-embedded=true]:not([inert]_*)]:max-w-float-room-w data-fit:max-h-none data-fit:w-max data-fit:max-w-float-phone-w data-fit:min-w-glide-min-w-fit data-fit:overflow-visible motion-safe:transition-[opacity,scale,translate] motion-safe:data-[state=closed]:animate-ns-pop-out motion-safe:data-[state=open]:animate-ns-pop-in max-phone:not-data-fit:max-h-glide-max-h-phone max-phone:not-data-fit:not-has-[[data-slot=perms][data-embedded=true]:not([inert]_*)]:w-float-phone-w coarse:[:where(&_button:not([data-slot]))]:min-h-row",
  variants: {
    /**
     * Its inset: the sheet's own (`roomy`), or the ladder's 4px round a menu
     * whose rows carry their own (`snug`, the trigger menu).
     */
    pad: { roomy: "", snug: "p-space-1" },
    /**
     * Its height's cap: the form's own (`cap`), or the whole room on its
     * side of its trigger (`room`, its layer's box's cap: kit
     * anchored.svelte.ts), for a surface whose list is its subject and
     * would otherwise scroll inside a scroller (the location's
     * repositories).
     */
    height: {
      cap: "",
      room: "max-h-none max-phone:not-data-fit:max-h-[55dvh]",
    },
  },
  defaultVariants: { pad: "roomy", height: "cap" },
});
