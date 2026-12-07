<script lang="ts">
  /**
   * The kit's AskFirst in a frame of its own (its states file's): a
   * dropdown menu open under its trigger, drawn in place (the portal off)
   * in a box with room for it, its rows and a destructive act that asks
   * first; `asking`, that act picked, the menu turned to its question. A
   * press on the act asks, Cancel turns it back, and the confirm runs the
   * stand-in work (it takes a moment, then the menu closes on its own).
   */
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.js";
  import { IconArchive, IconPenLine, IconTrash } from "#lib/icons.js";
  import AskFirst from "./ask-first.svelte";
  import { Asker, type AskFirstRequest } from "./asker.svelte.js";

  let {
    asking,
    height,
  }: {
    /** The act was picked: the menu stands as its question. */
    asking: boolean;
    /** The frame's least height, px: room for the menu and its question. */
    height: number;
  } = $props();

  const asker = new Asker<AskFirstRequest>();
  const QUESTION: AskFirstRequest = {
    title: "Delete this transcript?",
    body: "“Move the sidebar onto the kit's row grid” is removed from /srv/cockpit, for good. Nothing else on the machine is touched.",
    confirmLabel: "Delete transcript",
    destructive: true,
    icon: IconTrash,
    pendingLabel: "Deleting…",
    run: () => new Promise((settle) => setTimeout(settle, 1200)),
  };
  $effect(() => {
    if (asking) {
      asker.ask(QUESTION);
    } else {
      asker.dismiss();
    }
  });
</script>

<div
  class="relative min-h-(--frame-h) w-sm max-w-full p-space-4 contain-layout"
  style:--frame-h={`${height}px`}
>
  <DropdownMenu.Root open>
    <DropdownMenu.Trigger variant="neutral">Open</DropdownMenu.Trigger>
    <DropdownMenu.Content
      forceMount
      onOpenAutoFocus={(event) => event.preventDefault()}
      portalProps={{ disabled: true }}
      class="w-auto"
      min="regular"
      trapFocus={false}
    >
      <AskFirst {asker}>
        <DropdownMenu.Item>
          <IconPenLine />
          <span>Rename</span>
        </DropdownMenu.Item>
        <DropdownMenu.Item>
          <IconArchive />
          <span>Archive</span>
        </DropdownMenu.Item>
        <DropdownMenu.Separator />
        <DropdownMenu.Item
          onSelect={(event) => {
            event.preventDefault();
            asker.ask(QUESTION);
          }}
          variant="destructive"
        >
          <IconTrash />
          <span>Delete transcript</span>
        </DropdownMenu.Item>
      </AskFirst>
    </DropdownMenu.Content>
  </DropdownMenu.Root>
</div>
