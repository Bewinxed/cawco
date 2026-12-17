<script lang="ts" module>
  import type { VariantProps } from "tailwind-variants/lite";
  import { tv } from "#lib/utils.js";

  /** The room under it before the content: the grid's gap, or a report's
      wider one (ErrorDialog, its text set apart from its title). */
  const dialogHeaderVariants = tv({
    base: "max-phone:touch-pan-x absolute inset-x-0 top-0 z-2 flex lead-axis lead-hang gap-items pb-groups px-safe-inset phone:pt-inset max-phone:pt-dialog-head-top-phone",
    variants: {
      foot: { report: "pb-groups" },
      /** Its line ended by the dialog's Close (ui/layer-close): its words
          end clear of it, by its width and the header's gap. */
      closed: {
        true: "pr-safe-dialog-head-end",
      },
    },
  });

  /**
   * Its words' stack. The caller's words carry no class or attribute to
   * name them by; `* + *` cost Chromium 31ms of a page's load, and a flex
   * gap drops `lead-words`' text-box trim (markup, below).
   */
  // golar-ignore-next-line house/keyed-position -- the caller's words carry no class or attribute to name; `* + *` and a flex gap each cost more (see the markup's comment)
  const WORDS = "lead-words min-w-0 flex-1 [&>:not(:first-child)]:mt-items";

  type DialogHeaderLooks = Omit<
    VariantProps<typeof dialogHeaderVariants>,
    "closed"
  >;
</script>

<script lang="ts">
  /**
   * The dialog's header floats over its content (DESIGN.md, The Title Bars
   * Follow Liquid Glass Rule), as every bar does: laid over the raised
   * body's top (`absolute z-2`), Close at its trailing edge, the body's
   * scroller running to that top beneath it. Its height is the body's room
   * (HeadRoom, `--dialog-room`): the scroller's first line clears the
   * header by it at rest, and scrolled it blurs and fades under it
   * (HeadFade). It stands where the body's own padding put it in flow: the
   * body's inset round it, under the grabber on the phone's sheet, Close's
   * room at its end, the grid's gap under it. A glyph for what the dialog
   * is about (`icon`), or its status's (`tone`, as Alert's), stands before
   * the title in an icon tile one step above the dialog, on the lead grid's
   * axis (design.css `lead-grid`), its top on the title's cap top however
   * many lines the title runs to (`lead-hang`), its baseline
   * set in the title's face (`type-title`), the words after it on the text
   * keyline, trimmed to their ink (`lead-words`). On the phone's sheet a
   * finger drags the sheet by it, whatever the body under it has scrolled to
   * (`data-sheet-grip`, motion/drag).
   */
  import type { Component } from "svelte";
  import type { Attachment } from "svelte/attachments";
  import type { HTMLAttributes, SVGAttributes } from "svelte/elements";
  import {
    IconTile,
    type IconTileTone,
    TONE_STATUS,
  } from "#lib/components/ui/icon-tile/index.js";
  import { frameSize } from "#lib/platform/frame-observer.js";
  import { cn, type WithElementRef } from "#lib/utils.js";
  import { headRoom } from "./head-room.svelte.js";

  let {
    ref = $bindable(null),
    class: className,
    foot,
    icon,
    tone = "default",
    children,
    ...restProps
  }: WithElementRef<HTMLAttributes<HTMLDivElement>> &
    DialogHeaderLooks & {
      /** A glyph for what the dialog is about, in its tile. */
      icon?: Component<SVGAttributes<SVGSVGElement>>;
      /** Its status, whose glyph (icon-tile status.ts) its tile draws
          when it is given none. */
      tone?: IconTileTone;
    } = $props();

  const room = headRoom();
  const sized: Attachment<HTMLElement> = (node) => {
    const stop = frameSize(
      (one: HTMLElement) => one.offsetHeight,
      (value) => {
        room.height = value;
      }
    )(node);
    return () => {
      stop?.();
      room.height = null;
    };
  };
</script>

<div
  class={cn(dialogHeaderVariants({ foot, closed: room.closed }), className)}
  data-sheet-grip
  data-slot="dialog-header"
  bind:this={ref}
  {@attach sized}
  {...restProps}
>
  {#if icon || TONE_STATUS[tone]}
    <IconTile class="type-title" {icon} {tone} />
  {/if}
  <!-- Its words a step apart, each after the first (not `* + *`: a rule
       ending in a universal sibling made every element put into or taken
       out of the page restyle its parent's whole subtree, the body's
       included: 31ms of a session page's load at 1x). Nor a flex gap: a
       flex box drops `lead-words`' text-box trim, and the title's box grew
       from 37.2 to 48px at 1440 and from 41.9 to 56px at 390, in WebKit and
       Chromium alike. The words are the caller's, with nothing of their
       own to name them by. -->
  <div class={WORDS} data-slot="dialog-words">
    {@render children?.()}
  </div>
</div>
