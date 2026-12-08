<script lang="ts" module>
  import type { VariantProps } from "tailwind-variants/lite";
  import { tv } from "#lib/utils.js";

  /** The room under it before the content: the grid's gap, or a report's
      wider one (ErrorDialog, its text set apart from its title). */
  const dialogHeaderVariants = tv({
    base: "absolute inset-x-0 top-0 z-2 flex lead-axis lead-hang gap-space-3 pb-6 phone:px-space-4 phone:pt-space-4 max-phone:px-4 max-phone:pt-[calc(var(--spacing-space-2)*2+--spacing(1.5))]",
    variants: {
      foot: { report: "pb-space-6" },
      /** Its line ended by the dialog's Close (ui/layer-close): its words
          end clear of it, by its width and the header's gap. */
      closed: {
        true: "phone:pe-[calc(var(--spacing-space-4)+var(--spacing-control-md)+var(--spacing-space-3))] max-phone:pe-[calc(--spacing(4)+var(--spacing-control-md)+var(--spacing-space-3))]",
      },
    },
  });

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
   * keyline, trimmed to their ink (`lead-words`).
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
       included: 31ms of a session page's load at 1x). -->
  <div
    class="lead-words min-w-0 flex-1 [&>:not(:first-child)]:mt-2"
    data-slot="dialog-words"
  >
    {@render children?.()}
  </div>
</div>
