<script lang="ts">
  /**
   * One of the shell's cards (ShellCards), standing on the control it was
   * opened from, or in the screen's middle where none opened it: the kit's
   * popover, anchored to that control, under it and ending on its edge, or
   * over the composer it was called from; else the kit's dialog, a phone's
   * bottom sheet. Either is the kit's surface as the kit draws it, its focus,
   * Escape, a press outside and its place the kit's own.
   */
  import type { ComponentProps, Snippet } from "svelte";
  import * as Dialog from "#lib/components/ui/dialog/index.js";
  import * as Popover from "#lib/components/ui/popover/index.js";
  import { barGlass, type ShellCard } from "./bar-glass.svelte";
  import { lightbox } from "./lightbox/lightbox-state.svelte";

  type PopoverLooks = Pick<
    ComponentProps<typeof Popover.Content>,
    "gap" | "height" | "pad" | "width"
  >;
  type DialogLooks = Pick<
    ComponentProps<typeof Dialog.Content>,
    "body" | "bodyPad" | "width"
  >;

  let {
    card,
    label,
    titled = true,
    popover,
    dialog = {},
    children,
  }: {
    card: ShellCard;
    /** Its name: read out, and the dialog's title. */
    label: string;
    /** In the screen's middle it leads with its name and Close; off for one that leads with its own field. */
    titled?: boolean;
    /** Its size and insets as a popover. */
    popover: PopoverLooks;
    /** Its size and insets as a dialog. */
    dialog?: DialogLooks;
    children: Snippet;
  } = $props();

  const open = $derived(barGlass.open === card);
  const opener = $derived(barGlass.openerOf(card));
  /** Over a composer, from its leading edge; under any other control, to its trailing one. */
  const place = $derived(
    opener?.matches('[data-slot="composer"]')
      ? ({ align: "start", side: "top" } as const)
      : ({ align: "end", side: "bottom" } as const)
  );

  const onOpenChange = (next: boolean) => {
    if (!next && open) {
      barGlass.shut();
    }
  };
  /** The picture it opened (PhotoSwipe, no layer of bits-ui's) takes its own Escape. */
  const escapeKeydownBehavior = $derived(
    lightbox.current ? ("ignore" as const) : ("close" as const)
  );
  /**
   * What stands over it and is not the kit's float: a picture's viewer, and
   * Add machine's window and output, whose rows arrive in the machines. The
   * card stays under them.
   */
  const onInteractOutside = (event: PointerEvent) => {
    if (
      event.target instanceof Element &&
      event.target.closest(
        ".cawco-pswp, [data-connect-window], [data-connect-output]"
      )
    ) {
      event.preventDefault();
    }
  };
  /** The focus back to what invoked an opener that has gone (bar-glass `invoker`). */
  const onCloseAutoFocus = (event: Event) => {
    const { invoker } = barGlass;
    barGlass.invoker = null;
    if (invoker?.isConnected) {
      event.preventDefault();
      invoker.focus({ preventScroll: true });
    }
  };
</script>

{#if opener}
  <Popover.Root {onOpenChange} {open}>
    <Popover.Content
      {...popover}
      {...place}
      aria-label={label}
      customAnchor={opener}
      data-shell-card={card}
      {escapeKeydownBehavior}
      {onCloseAutoFocus}
      {onInteractOutside}
    >
      {@render children()}
    </Popover.Content>
  </Popover.Root>
{:else}
  <Dialog.Root {onOpenChange} {open}>
    <Dialog.Content
      {...dialog}
      aria-label={titled ? undefined : label}
      data-shell-card={card}
      {escapeKeydownBehavior}
      {onCloseAutoFocus}
      {onInteractOutside}
      showCloseButton={titled}
    >
      {#if titled}
        <Dialog.Header>
          <Dialog.Title>{label}</Dialog.Title>
        </Dialog.Header>
      {/if}
      {@render children()}
    </Dialog.Content>
  </Dialog.Root>
{/if}
