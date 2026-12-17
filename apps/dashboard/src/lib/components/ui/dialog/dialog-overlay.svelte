<script lang="ts" module>
  import { tv } from "#lib/utils.js";

  /**
   * The scrim (DESIGN.md, Materials: "the page's own background at its
   * share, behind dialogs and sheets", no blur), every kit dialog's, alert
   * dialog's, sheet's and drawer's. Behind a dialog it fades in over
   * --duration-slow and out over --duration-base with its surface. Behind a
   * sheet (`with-sheet`; a dialog's under the phone line) it is as clear as
   * the sheet is off the screen, in every frame (motion/drag `fade`), and
   * fades by itself only where less motion is asked for. One that leaves
   * before its dialog
   * says it is closed (the lightbox flying its picture home, `leaving`)
   * fades out then. One opened over another open scrim draws nothing of
   * its own (`data-stacked`, scrim-stack.ts): there is one scrim.
   * specificity-trap: `leaving` fades out over `data-open` on purpose, the
   * scrim leaving while its dialog still says it is open.
   */
  export const scrimVariants = tv({
    base: "bg-veil data-[stacked]:bg-transparent",
    variants: {
      goes: {
        alone:
          "data-[leaving]:animate-fade-out data-closed:animate-fade-out data-open:animate-fade-in data-open:anim-dur-slow",
        "with-sheet":
          "motion-reduce:data-closed:animate-fade-out motion-reduce:data-closed:anim-dur-fast motion-reduce:data-open:animate-fade-in motion-reduce:data-open:anim-dur-fast",
        "with-phone-sheet":
          "phone:data-closed:animate-fade-out phone:data-open:animate-fade-in phone:data-open:anim-dur-slow motion-reduce:data-closed:animate-fade-out motion-reduce:data-open:animate-fade-in max-phone:motion-reduce:data-closed:anim-dur-fast max-phone:motion-reduce:data-open:anim-dur-fast",
      },
    },
    defaultVariants: { goes: "alone" },
  });
</script>

<script lang="ts">
  import { Dialog as DialogPrimitive } from "bits-ui";
  import { cn, type WithoutChildrenOrChild } from "#lib/utils.js";
  import Scrim from "./scrim.svelte";

  let {
    ref = $bindable(null),
    class: className,
    leaving = false,
    sheet = false,
    ...restProps
  }: WithoutChildrenOrChild<DialogPrimitive.OverlayProps> & {
    /** It leaves ahead of its dialog's close (the lightbox's flight home). */
    leaving?: boolean;
    /** Its dialog is a sheet under the phone line. */
    sheet?: boolean;
  } = $props();
</script>

<!-- A scrim fading out lets presses through to the page (floating-presence);
     open or closing, it is said on the root for the screen's edges (page-marks). -->
<DialogPrimitive.Overlay
  class={cn(
    scrimVariants({ goes: sheet ? "with-phone-sheet" : "alone" }),
    "fixed inset-0 isolate z-(--layer-float)",
    className
  )}
  data-leaving={leaving || undefined}
  data-slot="dialog-overlay"
  bind:ref
  {...restProps}
>
  {#snippet child({ props, open })}
    <Scrim {open} {props} />
  {/snippet}
</DialogPrimitive.Overlay>
