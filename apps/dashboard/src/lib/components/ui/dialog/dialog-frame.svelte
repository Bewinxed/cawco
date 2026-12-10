<script lang="ts">
  /**
   * The kit's Dialog in a frame of its own (its states file's): open over
   * its scrim, drawn in place, out of the top layer (`data-layer-frame`), in a box that holds it
   * (`contain: layout`, so its fixed tray and scrim stand in the frame) and
   * is as wide as a desk's dialog with room round it, never past the screen, its
   * header, its body and its footer's actions as the error and connect
   * dialogs compose them, its header led by a machine's glyph in its tile.
   * It stays open: a press outside or Esc leaves it.
   */
  import { Button, claimPrimary } from "#lib/components/ui/button/index.js";
  import { IconLaptop } from "#lib/icons.js";
  import * as Dialog from "./index.js";

  const primary = claimPrimary();

  let {
    title,
    name,
    line,
    confirm,
    height,
  }: {
    /** Its title, `{name}` standing where the machine's name goes. */
    title: string;
    /** The machine's name, set whole in the title (a `<bdi>`). */
    name: string;
    /** What it says. */
    line: string;
    /** Its primary action's words. */
    confirm: string;
    /** The frame's least height, px: room for the dialog. */
    height: number;
  } = $props();

  const parts = $derived(title.split("{name}"));
</script>

<div
  data-layer-frame
  class="relative min-h-(--frame-h) w-phone max-w-full contain-layout"
  style:--frame-h={`${height}px`}
>
  <Dialog.Root open>
    <Dialog.Content
      escapeKeydownBehavior="ignore"
      interactOutsideBehavior="ignore"
      onOpenAutoFocus={(event) => event.preventDefault()}
      preventScroll={false}
      trapFocus={false}
    >
      <Dialog.Header icon={IconLaptop}>
        <Dialog.Title>{parts[0]}<bdi>{name}</bdi>{parts[1]}</Dialog.Title>
      </Dialog.Header>
      <p class="text-tx-2 type-body">{line}</p>
      <Dialog.Footer>
        <Button variant="neutral">Not now</Button>
        <Button seat={primary}>{confirm}</Button>
      </Dialog.Footer>
    </Dialog.Content>
  </Dialog.Root>
</div>
