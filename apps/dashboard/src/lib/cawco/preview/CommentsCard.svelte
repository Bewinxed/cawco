<script lang="ts">
  /**
   * The Comments card on a desk: the kit's popover from the head's Comments
   * button, and the open thread a second one beside it (the owner's pick on
   * pin 51: selecting a comment shows its thread as a second card). Both stay
   * while he works on the page: a press outside and a focus move leave them
   * be, and Comments or Escape shuts them. Escape is the pane's to answer
   * (`onescape`), which puts away the innermost of what stands open: a
   * comment being written, then the thread, then the card.
   *
   * `trigger` draws the button with the popover's trigger props; `children`
   * is the list (CommentRail `layout="beside"`); `thread`, while one is
   * open, its card's contents, keyed by `threadKey`.
   */
  import type { Snippet } from "svelte";
  import * as Popover from "#lib/components/ui/popover/index.js";
  import { appear } from "#lib/platform/arrives.js";

  let {
    open,
    onOpenChange,
    onescape,
    label,
    trigger,
    thread = null,
    threadKey,
    threadLabel,
    children,
  }: {
    /** The card stands open. */
    open: boolean;
    /** The trigger pressed: the card asked open or shut. */
    onOpenChange: (open: boolean) => void;
    /** Escape, with either card open: the innermost open thing goes. */
    onescape: () => void;
    /** The list, read out. */
    label: string;
    /** The Comments button, handed the trigger's props. */
    trigger: Snippet<[Record<string, unknown>]>;
    /** The open thread's card contents; none while no thread is open. */
    thread?: Snippet | null;
    /** What the thread is: a new one draws its card afresh. */
    threadKey?: string;
    /** The thread's card, read out. */
    threadLabel?: string;
    /** The list. */
    children: Snippet;
  } = $props();

  /** The list's card, which the thread stands beside. */
  let list = $state<HTMLElement | null>(null);

  /** The key going round was answered already, nearer the focus: a menu in the conversation, a field's own Escape. */
  let answered = false;
  /** Escape shut the card from inside it: the focus it held goes to Comments. */
  let fromInside = false;

  /**
   * Neither card takes the focus as it opens, nor gives it back unless
   * Escape shut it round the focus. bits-ui's layer claims every Escape
   * while a card stands, `ignore` too: it prevents the key and does nothing,
   * so the pane never heard it. It is answered here instead.
   */
  const stays = {
    interactOutsideBehavior: "ignore",
    onCloseAutoFocus: (event: Event) => {
      if (!fromInside) {
        event.preventDefault();
      }
      fromInside = false;
    },
    onEscapeKeydown: (event: KeyboardEvent) => {
      event.preventDefault();
      if (!answered) {
        fromInside = !!list?.contains(document.activeElement);
        onescape();
        fromInside &&= !open;
      }
    },
    onOpenAutoFocus: (event: Event) => event.preventDefault(),
  } as const;
</script>

<!-- Heard before the cards' own layers, which listen here from their opening on. -->
<svelte:document
  onkeydown={(event) => {
    answered = event.defaultPrevented;
  }}
/>

<Popover.Root {onOpenChange} {open}>
  <Popover.Trigger>
    {#snippet child({ props })}
      {@render trigger(props)}
    {/snippet}
  </Popover.Trigger>
  <Popover.Content
    {...stays}
    align="end"
    aria-label={label}
    height="available"
    morphs={{ keeps: true }}
    pad="none"
    width="wide"
    bind:ref={list}
  >
    <div class="flex max-h-160 min-h-0 flex-col" data-slot="rail-card">
      {@render children()}
    </div>
  </Popover.Content>
</Popover.Root>

<Popover.Root open={open && thread !== null && list !== null}>
  <Popover.Content
    {...stays}
    align="start"
    aria-label={threadLabel}
    customAnchor={list}
    height="available"
    pad="none"
    side="left"
    width="wide"
  >
    <!-- Its words stay in it while it closes (`appear`, at the card's own
         pace). A thread pads its own sides (PinCard). -->
    {#if thread}
      <div
        class="flex min-h-0 min-w-0 flex-col"
        data-slot="thread-card"
        out:appear
      >
        {#key threadKey}
          <!-- The box round PinCard's parts, capped by the card, so its
               thread is what scrolls and its title and reply stay put; it
               scrolls itself only when those two alone outgrow it (PinCard
               `squeezed`), as PinFloat's body does. -->
          <div
            class="kit-edge-fade-block flex min-h-0 min-w-0 flex-col gap-items overflow-x-hidden overflow-y-auto pt-items fold-room-items"
          >
            {@render thread()}
          </div>
        {/key}
      </div>
    {/if}
  </Popover.Content>
</Popover.Root>
