<script lang="ts" module>
  import type { VariantProps } from "tailwind-variants/lite";
  import { tv } from "#lib/utils.js";

  /**
   * The dialog (DESIGN.md, Dialog, sheet and drawer). Past the phone line,
   * one surface on the ladder (theme.css `surface`, ui/elevated's dialog):
   * its ground, ring, night rim and layered shadow at its level, two steps
   * above what it opens over, at the xl radius with the body's 16px
   * padding, and what stands in it (its buttons, its header's tile) one step
   * above it again; it enters over --duration-slow on ease-out, fading in and
   * rising 8px from its @starting-style, and leaves the same way
   * over --duration-base, as transitions on `data-state`, so a close caught
   * mid-open (or an open mid-close) turns back from where it is; with reduced
   * motion it only fades. Its rise is `transform`, apart from the `translate`
   * that centres it. Under it
   * (Breakpoints: 640px), the drawer's one bottom sheet: the raised surface
   * full-bleed, flush on the screen's foot, 12px top corners, the hairline
   * on its top edge, the grabber, the content 16px in from the sides and
   * 16px plus the safe area above the foot, up to 85dvh. It stands on a
   * keyboard as the drawer does and from the same figure: its box keeps the
   * foot clear (`data-safe-bottom`, `data-keyboard-rides`,
   * platform/keyboard.svelte.ts), so what scrolls in it ends over the keys.
   * It slides its whole
   * height in and out as the kit's sheets do (motion/drag `slides`), fading
   * over --duration-fast with reduced motion, and a finger drags it down to
   * put it away, by its header, or by its body scrolled to its top. At every width what it holds stands clear of the
   * screen's side insets (design.css `safe-sides`): the sheet pads by them,
   * and past the phone line the dialog is never wider than the room between
   * them, so its body has none left to clear. Every kit
   * dialog and alert dialog, with no change at the site.
   */
  export const dialogTrayVariants = tv({
    slots: {
      tray: "safe-sides surface fixed phone:top-1/2 phone:left-1/2 z-(--layer-float) flex phone:max-h-dvh-85 w-full phone:max-w-safe-112 phone:-translate-x-1/2 phone:-translate-y-1/2 flex-col phone:rounded-xl outline-none phone:transition-opacity phone:duration-(--duration-slow) phone:ease-out phone:data-closed:opacity-(--pop-clear) phone:starting:data-open:opacity-(--pop-clear) phone:data-closed:duration-(--duration-base) phone:motion-safe:[transition-property:opacity,transform] phone:motion-safe:data-closed:[transform:translateY(var(--spacing-rise))] phone:motion-safe:starting:data-open:[transform:translateY(var(--spacing-rise))] max-phone:inset-x-0 max-phone:bottom-0 max-phone:max-h-dvh-85 max-phone:w-full max-phone:pb-safe-bottom max-phone:rounded-t-lg max-phone:motion-reduce:data-closed:animate-fade-out max-phone:motion-reduce:data-closed:anim-dur-fast max-phone:motion-reduce:data-open:animate-fade-in max-phone:motion-reduce:data-open:anim-dur-fast max-phone:will-change-transform",
      body: "phone:p-inset max-phone:px-safe-inset max-phone:pb-inset",
      /** The sheet's grabber, the drawer's own (ui/drawer), under the phone line only. */
      grabber: "max-phone:touch-pan-x phone:hidden",
      /** Close (ui/layer-close): the kit's one layer Close, ending the
          title's first line, centred on its capitals (the title is trimmed
          to them); on the sheet, under the grabber. Its box is set in the
          title's type, so the cap its top reads is the title's. */
      close:
        "type-title absolute z-3 end-dialog-close-end top-dialog-close-top max-phone:top-dialog-close-top-phone",
    },
  });

  /** Its callers' widths past the phone, each as they drew it: a form, a
      report (an error's whole text), a document (a diff), Add machine (480px,
      so its steps wrap as its height ladder was measured). Every dialog is as tall as its
      content up to the cap (`c-dialog-max-h`; the sheet's 85dvh under the
      phone line), its body scrolling inside. */
  const dialogContentVariants = tv({
    variants: {
      size: {
        default: "",
        sm: "phone:max-w-safe-80",
      },
      width: {
        form: "phone:max-w-safe-128",
        report: "phone:max-w-safe-168",
        document: "phone:max-w-safe-320",
        connect: "phone:max-w-safe-120",
      },
    },
  });
  /**
   * The raised body: a frame that holds Close where it stands, and the grid
   * of the caller's content that scrolls inside it, its first row (the
   * header) kept clear of Close. The grid carries the body's padding
   * (`tray.body`), so its clip box is the dialog's own inner edge: a lifted
   * control's shadow (its buttons') falls on the padding inside it, and a
   * control's touch area under a finger (`hitbox`, 10.5px past the smallest)
   * stays inside it without scrolling it. With the padding on the frame
   * round it, the scroller's box ended at the footer buttons' bottom edge
   * and cut their shadow (pin 96). `flush`, for what draws its own
   * padding, gaps and clearance (the sheet still keeps the safe area);
   * `document`, for a document (a diff) that lays itself out in a column
   * and scrolls in its own viewer.
   */
  const dialogBodyVariants = tv({
    slots: {
      frame:
        "phone:[--safe-left:0px] phone:[--safe-right:0px] relative flex min-h-0 flex-1 flex-col type-body text-tx",
      /* A header that leads with an icon tile puts every other part of the
         dialog on its title's line (the lead grid's text edge: the lead
         column and its gutter), so all the dialog's words start at one edge
         and the tile stands alone in its column, the owner's pick of
         2026-11-30. The grid asks its own :has() and hands the edge down.
         Its one column is the scroller's width and never its content's
         (`grid-cols-1`: minmax(0, 1fr)), so a part that cannot shrink by the
         edge wraps inside it rather than widening the column past the
         scroller, whose `overflow-y` scrolls the x axis too (pin 1 on the
         edge sheet: a footer's buttons drew a scrollbar under it). What it
         holds stands on a page's inset (`steps-in-page`): a dialog holds a
         page of its own, wherever it opens. */
      grid: "steps-in-page grid min-h-0 flex-1 grid-cols-1 gap-groups overflow-y-auto fold-room-0 has-data-sticky-foot:scroll-pb-sticky-foot-room [&:has(>[data-slot=dialog-header]_[data-slot=icon-tile])]:[--dialog-text-edge:var(--spacing-dialog-text-edge-tile)] [&>:not([data-slot=dialog-header])]:ms-dialog-text-edge",
    },
    variants: {
      bodyPad: {
        flush: {
          grid: "gap-0 p-0 phone:p-0 max-phone:px-safe max-phone:pb-0",
        },
      },
      body: { document: { grid: "flex flex-col overflow-hidden fold-flat" } },
      closed: {
        true: {
          // golar-ignore-next-line house/keyed-position -- a headless dialog's first child is the caller's own content, which no class or attribute names; WebKit's restyle of a sibling's subtree is bounded by a dialog body's size
          grid: "[&>*:first-child]:pe-dialog-close-room",
        },
      },
    },
  });

  type DialogContentLooks = VariantProps<typeof dialogContentVariants> &
    Omit<VariantProps<typeof dialogBodyVariants>, "closed">;
</script>

<script lang="ts">
  import { Dialog as DialogPrimitive } from "bits-ui";
  import type { Snippet } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import { grabberVariants } from "#lib/components/ui/drawer/drawer-content.svelte";
  import { LayerClose } from "#lib/components/ui/layer-close/index.js";
  import HeadFade from "#lib/components/ui/scroll-edge/head-fade.svelte";
  import { PHONE_QUERY } from "#lib/hooks/is-mobile.svelte.js";
  import { dragToDismiss } from "#lib/platform/motion/drag.svelte.js";
  import { morph } from "#lib/platform/motion/morph.svelte.js";
  import { cn, type WithoutChildrenOrChild } from "#lib/utils.js";
  import DialogBox from "./dialog-box.svelte";
  import DialogOverlay from "./dialog-overlay.svelte";
  import DialogPresence from "./dialog-presence.svelte";
  import { HeadRoom, provideHeadRoom } from "./head-room.svelte.js";

  let {
    ref = $bindable(null),
    class: className,
    children,
    showCloseButton = true,
    size,
    width,
    bodyPad,
    body: bodyLook,
    modal = true,
    role = "dialog",
    /* Off: see popover-content.svelte. */
    preventOverflowTextSelection = false,
    ...restProps
  }: WithoutChildrenOrChild<DialogPrimitive.ContentProps> &
    DialogContentLooks & {
      children: Snippet;
      showCloseButton?: boolean;
      /**
       * Whether it holds the page (DESIGN.md, The Open Page Rule): false for
       * what only shows something (a diff), which stands over a live page
       * with no scrim, no focus trap and no scroll lock, a press on the page
       * landing there while it waits; Close and Esc put it away.
       */
      modal?: boolean;
      /** `"alertdialog"` for confirmations that require an explicit choice (stays open on outside press). */
      role?: "dialog" | "alertdialog";
    } = $props();

  // A dialog whose body changes (a step, an error, a result) tweens to its
  // new height; it is centred, so it grows from the middle.
  const resize = morph();
  const tray = dialogTrayVariants();
  /**
   * The header floats over the body (Dialog.Header, HeadRoom): while one
   * stands, the body's scroller runs to the body's top beneath it, its top
   * padded by the header's height, the grabber stands over it on the
   * phone's sheet, and Close rides in its row, so no first row keeps
   * Close's room.
   */
  const room = provideHeadRoom(new HeadRoom());
  $effect.pre(() => {
    room.closed = showCloseButton;
  });
  const headed = $derived(room.height !== null);
  const body = $derived(
    dialogBodyVariants({
      bodyPad,
      body: bodyLook,
      closed: showCloseButton && bodyPad !== "flush" && !headed,
    })
  );
  $effect(() => {
    if (ref) {
      return resize(ref);
    }
  });

  /* The sheet under the phone line slides, and goes back down under the
     finger, its scrim with it (motion/drag.svelte.ts), through its own
     Close, so the site hears it close as it would from Close itself. A
     dialog with no Close is not put away by hand. */
  const sheet = new MediaQuery(PHONE_QUERY);
  let scrim = $state<HTMLElement | null>(null);
  let close = $state<HTMLElement | null>(null);
  $effect(() => {
    if (ref && sheet.current) {
      return dragToDismiss({
        edge: "bottom",
        dismiss: showCloseButton ? () => close?.click() : undefined,
        fade: () => scrim,
        scrolls: true,
        slides: {},
      })(ref);
    }
  });
</script>

<!-- It renders where it opens, its scrim and its card in the top layer
     (ui/top-layer), two steps above the surface it opens in (its tray's
     `surface`). -->
<DialogPresence>
  {#if modal}
    <DialogOverlay sheet bind:ref={scrim} />
  {/if}
  <!-- It takes no lock on the page (`preventScroll`; sheet-content says why):
       the root never scrolls, and its scrim takes every press below it. The
       lock's `pointer-events: none` on <body> is inherited, so the page
       under it was restyled as each dialog opened and again as it closed
       (30 to 40ms each time in Linux WebKit at 2,359 elements). -->
  <DialogPrimitive.Content
    {preventOverflowTextSelection}
    class={cn(tray.tray(), dialogContentVariants({ size, width }), className)}
    data-keyboard-rides={sheet.current ? "" : undefined}
    data-safe-bottom={sheet.current ? "" : undefined}
    data-slot="dialog-content"
    interactOutsideBehavior={modal && role !== "alertdialog"
      ? "close"
      : "ignore"}
    preventScroll={false}
    trapFocus={modal}
    bind:ref
    {...restProps}
  >
    {#snippet child({ props, open })}
      <DialogBox {modal} {open} {props} {role}>
        <div
          data-headed={headed || undefined}
          data-slot="body"
          class={cn(
            body.frame(),
            headed && "overflow-clip fold-flat head-fade-scope"
          )}
          style:--dialog-room={headed ? `${room.height}px` : undefined}
        >
          <div
            aria-hidden="true"
            class={cn(
              grabberVariants(),
              tray.grabber(),
              headed && "absolute inset-x-0 top-0 z-3"
            )}
            data-sheet-grip
            data-slot="dialog-grabber"
          ></div>
          {#if headed}
            <!-- The header's scroll edge effect (HeadFade): the body's
                 ground stands whole under the header, and what scrolls up
                 to it blurs and fades into that ground in the band below,
                 so nothing scrolled stands under the title's words, as on
                 the kit's drawer. Clear at rest. -->
            <HeadFade
              band="calc(var(--dialog-room) + var(--spacing-fade-run))"
              solid="var(--dialog-room)"
              tint="ground-here"
            />
          {/if}
          <div
            data-slot="grid"
            class={cn(
              tray.body(),
              body.grid(),
              headed &&
                "pt-(--dialog-room) phone:pt-(--dialog-room) scroll-pt-(--dialog-room) head-fade-scroller"
            )}
          >
            {@render children?.()}
          </div>
          {#if showCloseButton}
            <div class={tray.close()} data-slot="dialog-close">
              <DialogPrimitive.Close>
                {#snippet child({ props: closeProps })}
                  <LayerClose props={closeProps} bind:ref={close} />
                {/snippet}
              </DialogPrimitive.Close>
            </div>
          {/if}
        </div>
      </DialogBox>
    {/snippet}
  </DialogPrimitive.Content>
</DialogPresence>
