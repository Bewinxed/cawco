<script lang="ts" module>
  import { buttonVariants } from "#lib/components/ui/button/index.js";
  import {
    dressToastButtonsWith,
    leadToastsWith,
  } from "#lib/platform/toasts.js";
  import { cn } from "#lib/utils.js";
  import ToastLead from "./toast-lead.svelte";

  /* A toast given an icon of what it is about leads with this toaster's
     lead holding it (platform/toasts.ts). */
  leadToastsWith(ToastLead);

  /**
   * A toast's action and cancel as the kit Button draws them, in the
   * neutral look at the small size (the owner's pick): the one place their
   * look is said. A toast that gives a button a look of its own (the update
   * toast's primary Update now) has it merged over this one by the kit's
   * `cn`, so it draws exactly as the kit Button of that look does
   * (platform/toasts.ts `dressToastButtonsWith`).
   */
  const TOAST_BUTTON = buttonVariants({ variant: "neutral", size: "sm" });
  dressToastButtonsWith((own) => cn(TOAST_BUTTON, own));
</script>

<script lang="ts">
  import {
    Toaster as Sonner,
    type ToasterProps as SonnerProps,
  } from "svelte-sonner";
  import { Spinner } from "#lib/components/ui/spinner/index.js";
  import { animate } from "#lib/platform/motion/animate.js";
  import { navSheet } from "#lib/platform/motion/clock.svelte.js";
  import { dur, ease, motionOk } from "#lib/platform/motion/curves.svelte.js";
  import { pageDirection } from "#lib/platform/page-direction.js";
  import { theme } from "#lib/theme.svelte.js";
  import { raise, topLayer } from "../top-layer.js";

  let { ...restProps }: SonnerProps = $props();

  let layer = $state<HTMLDivElement>();

  /**
   * A toast arriving is marked `data-entering` for the length of its
   * entrance, so app.css's sonner rules can give the arrival its --duration-slow
   * rise while the toasts already there make room on the shorter stack
   * timing: sonner draws both from the same attribute change. One let go
   * short of leaving is marked `data-returning` the same way, for the
   * --duration-base it takes to come back: at once, where the stack eases in.
   *
   * With reduced motion, sonner's own sheet turns every transition and
   * animation off, so a toast would appear and vanish in one frame. Reduced
   * motion means stillness, not an instant swap (DESIGN.md, Reduced Motion
   * Rule): the toast still fades in over --duration-slow and out over --duration-base,
   * both on --ease-out, through the Web Animations API, which that sheet does
   * not reach. A toast sonner keeps hidden (past the visible count) is left
   * hidden. With motion allowed, the transitions below do all of it.
   */
  $effect(() => {
    if (!layer) {
      return;
    }
    /** Each marked toast's timer to its mark's end. */
    const marked = {
      entering: new Map<HTMLElement, ReturnType<typeof setTimeout>>(),
      returning: new Map<HTMLElement, ReturnType<typeof setTimeout>>(),
    };
    const fades = new WeakMap<HTMLElement, Animation>();
    const fade = (
      toast: HTMLElement,
      from: number | string,
      to: number,
      length: "--duration-slow" | "--duration-base"
    ) => {
      if (motionOk.current || toast.dataset.visible === "false") {
        return;
      }
      fades.get(toast)?.cancel();
      fades.set(
        toast,
        animate(toast, [{ opacity: from }, { opacity: to }], {
          duration: dur(length),
          easing: ease("--ease-out"),
        })
      );
    };
    /** Marks `toast` with `data-<mark>` for `length`, from now even if it is marked already. */
    const markFor = (
      toast: HTMLElement,
      mark: "entering" | "returning",
      length: "--duration-slow" | "--duration-base"
    ) => {
      const timers = marked[mark];
      clearTimeout(timers.get(toast));
      toast.dataset[mark] = "";
      timers.set(
        toast,
        setTimeout(() => {
          timers.delete(toast);
          delete toast.dataset[mark];
        }, dur(length))
      );
    };
    const enter = (toast: HTMLElement) => {
      // Over every float open as it arrives, unless the burger's sheet holds
      // it under its scrim.
      if (layer && !navSheet.open) {
        raise(layer);
      }
      fade(toast, 0, 1, "--duration-slow");
      markFor(toast, "entering", "--duration-slow");
    };
    /** A toast leaving from wherever its entrance had got to. */
    const leave = (toast: HTMLElement) => {
      const entering = fades.get(toast)?.playState === "running";
      fade(
        toast,
        entering ? getComputedStyle(toast).opacity : 1,
        0,
        "--duration-base"
      );
    };
    // The first toast arrives inside the list sonner draws for it, so an
    // added node is searched, not only matched. A toast is marked
    // `data-removed` as it starts to leave, and unmarked if it is kept after
    // all.
    /** A toast's `data-removed` set (it leaves) or cleared (kept after all). */
    const flagged = (toast: HTMLElement, was: string | null) => {
      if (toast.dataset.removed === "true") {
        leave(toast);
      } else if (was === "true") {
        fade(toast, 0, 1, "--duration-slow");
      }
    };
    /** Every toast an added node brings, the node itself included. */
    const arrived = (node: Node) => {
      if (!(node instanceof HTMLElement)) {
        return;
      }
      if (node.dataset.sonnerToast !== undefined) {
        enter(node);
      }
      for (const toast of node.querySelectorAll<HTMLElement>(
        "[data-sonner-toast]"
      )) {
        enter(toast);
      }
    };
    /**
     * The layer stands in the top layer only while a toast is in it, and at
     * rest (`data-offscreen`, ui/top-layer) is back where it renders: an
     * element open in the top layer holds an iPhone Home Screen app's status
     * bar in the scheme it had when the element opened, so a layer shown at
     * mount for the page's life kept the bar light after a switch to dark
     * (Simulator, iOS 27.2: a probe page with one empty `showPopover()`
     * froze its bar the same way, and followed again once it was hidden).
     */
    const rest = () => {
      layer?.toggleAttribute(
        "data-offscreen",
        !layer.querySelector("[data-sonner-toast]")
      );
    };
    const arrivals = new MutationObserver((changes) => {
      for (const change of changes) {
        if (change.type !== "attributes") {
          change.addedNodes.forEach(arrived);
        } else if (change.target instanceof HTMLElement) {
          if (change.attributeName === "data-removed") {
            flagged(change.target, change.oldValue);
          } else if (change.oldValue === "true") {
            // The finger let it go.
            markFor(change.target, "returning", "--duration-base");
          }
        }
      }
      rest();
    });
    arrivals.observe(layer, {
      childList: true,
      subtree: true,
      attributeFilter: ["data-removed", "data-swiping"],
      attributeOldValue: true,
    });
    return () => {
      arrivals.disconnect();
      for (const timers of Object.values(marked)) {
        for (const timer of timers.values()) {
          clearTimeout(timer);
        }
      }
    };
  });
</script>

<!-- sonner paints its toasts from these three variables. They name the
     floating-surface tokens (the kit's `floatingSurface`): the shadcn
     `--color-popover*` names they used to point at are gone from the token
     set, and an unresolved `var()` left every toast transparent — the page
     under it showed through, and its text and buttons read as painted over
     the toast even though the toast was on top and taking the taps. -->
<!-- The toasts' layer, above the app chrome and every floating surface: in
     the top layer (ui/top-layer) while a toast is in it, shown again over
     every float open as a toast arrives (`raise`), and back on --layer-top
     at rest (`data-offscreen`, set by `rest` above). It is a box of no size
     at the viewport's corner: sonner's list is fixed itself, placed against
     the viewport, so the layer only lifts it. It takes no taps itself; the
     toasts take their own (`pointer-events-auto` through sonner's
     `toastOptions.class`).
     Navigation stays above a toast. While the burger's sheet is open (its
     scrim and panel on --layer-float), the layer goes under the scrim
     (--layer-toast-held): a toast arriving then waits dimmed in the content
     area, and the sheet that covers it on a phone or a narrow tablet is
     never painted over. -->
<div
  class="pointer-events-none fixed top-0 left-0 size-0 z-(--layer-top) data-under-nav:z-(--layer-toast-held)"
  bind:this={layer}
  data-offscreen
  data-slot="toast-layer"
  {@attach topLayer}
  data-under-nav={navSheet.open || undefined}
>
  <!-- Sonner nudges an icon's svg 1px toward the start (its
       `--toast-svg-margin-start`, for its own bare glyphs); a toast's lead
       is the kit's icon tile, which centres its glyph itself, so the nudge
       is set to none or the glyph stands half a pixel off its tile's
       centre (the owner's pin 28, 2026-12-01). -->
  <Sonner
    data-sonner-group
    class="group"
    style="--normal-bg: var(--ground-float); --normal-text: var(--color-tx); --normal-border: var(--color-ui-2); --toast-svg-margin-start: 0px; --toast-svg-margin-end: 0px;"
    theme={theme.current}
    {...restProps}
    dir={restProps.dir && restProps.dir !== "auto"
      ? restProps.dir
      : pageDirection()}
    toastOptions={{
      ...restProps.toastOptions,
      /* A toast floats two steps up the ladder from the page its layer
         stands on, as a float over the page does (app.css draws it as
         `surface`). */
      class: cn("pointer-events-auto", restProps.toastOptions?.class),
      /* A toast's action and cancel are the kit Button (TOAST_BUTTON,
         dressed on each toast as it is made, platform/toasts.ts): its
         sizes, its 44 under a finger, its press, a step above the toast on
         the control surface. Its title and line are the words of a box on
         the lead grid (design.css `lead-words`), so the grid's axis knows
         when they run past one line. */
      classes: {
        ...restProps.toastOptions?.classes,
        content: cn("lead-words", restProps.toastOptions?.classes?.content),
      },
    }}
  >
    <!-- A status's toast given no icon of what it is about: its tile holds
         the status's glyph (toast-lead.svelte). One given an icon leads with
         the same tile holding it (platform/toasts.ts). -->
    {#snippet loadingIcon()}
      <Spinner class="size-icon-16" />
    {/snippet}
    {#snippet successIcon()}
      <ToastLead kind="success" />
    {/snippet}
    {#snippet errorIcon()}
      <ToastLead kind="error" />
    {/snippet}
    {#snippet infoIcon()}
      <ToastLead kind="info" />
    {/snippet}
    {#snippet warningIcon()}
      <ToastLead kind="warning" />
    {/snippet}
  </Sonner>
</div>
