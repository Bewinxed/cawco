<script lang="ts">
  /**
   * Floats opened inside a card, in a frame of its own (floats.stories.ts):
   * a card on the page, and the kit's popover, menu or tooltip open from a
   * control in the card, or a dialog opened from it with a menu open in the
   * dialog. Each
   * renders where it opens, in the top layer (ui/top-layer; the dialog's
   * held in its frame), so it stands
   * two steps above the card it opened in, by its recipe alone.
   */
  import { Button } from "#lib/components/ui/button/index.js";
  import * as Dialog from "#lib/components/ui/dialog/index.js";
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.js";
  import * as Popover from "#lib/components/ui/popover/index.js";
  import * as Tooltip from "#lib/components/ui/tooltip/index.js";
  import { Elevated } from "./index.js";

  let {
    float,
  }: {
    /** The float open from the card's control, or a dialog with a menu open in it. */
    float: "popover" | "menu" | "tooltip" | "dialog";
  } = $props();

  /**
   * The tooltip opens once its trigger stands, as a resting pointer opens
   * it (ui/tooltip tooltip-frame does the same): open from the first frame,
   * it was placed before its trigger was there to place it against, and
   * stood at the frame's corner, cut by its top edge. It stays open while
   * the frame does: a close bits-ui asks for is not taken.
   */
  let rested = $state(false);
  $effect(() => {
    const frame = requestAnimationFrame(() => {
      rested = true;
    });
    return () => cancelAnimationFrame(frame);
  });
  const tipOpen = () => rested;
  const kept = () => undefined;
</script>

<!-- A dialog's frame holds it (`data-layer-frame`): a dialog stands at the
     screen's centre, which in a states file's frame is the frame's. -->
<section
  class={[
    "flex w-full flex-col bg-(--ground) p-space-6",
    float === "dialog" ? "relative min-h-120 contain-layout" : "min-h-90",
  ]}
  data-layer-frame={float === "dialog" ? "" : undefined}
>
  <Elevated class="flex max-w-sm flex-col gap-space-3" look="panel">
    <p class="m-0 type-label text-tx">Deploy to build-box</p>
    <p class="m-0 type-body text-tx-2">All 14 checks passed on the last run.</p>
    <div class="flex">
      {#if float === "popover"}
        <Popover.Root open>
          <Popover.Trigger>
            {#snippet child({ props })}
              <Button {...props} label="Details" variant="neutral" />
            {/snippet}
          </Popover.Trigger>
          <Popover.Content
            align="start"
            forceMount
            onOpenAutoFocus={(event) => event.preventDefault()}
            side="bottom"
            trapFocus={false}
          >
            <p class="m-0 type-body text-tx">
              Ran on build-box at 14:02, took 3 minutes.
            </p>
          </Popover.Content>
        </Popover.Root>
      {:else if float === "menu"}
        <DropdownMenu.Root open>
          <DropdownMenu.Trigger variant="neutral">Actions</DropdownMenu.Trigger>
          <DropdownMenu.Content
            forceMount
            onOpenAutoFocus={(event) => event.preventDefault()}
            trapFocus={false}
            width="regular"
          >
            <DropdownMenu.Item>Run again</DropdownMenu.Item>
            <DropdownMenu.Item>Open its log</DropdownMenu.Item>
            <DropdownMenu.Item>Archive</DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Root>
      {:else if float === "dialog"}
        <Button label="Invite" variant="neutral" />
        <Dialog.Root open>
          <Dialog.Content
            escapeKeydownBehavior="ignore"
            interactOutsideBehavior="ignore"
            onOpenAutoFocus={(event) => event.preventDefault()}
            preventScroll={false}
            trapFocus={false}
          >
            <Dialog.Header>
              <Dialog.Title>Invite to the workspace</Dialog.Title>
            </Dialog.Header>
            <div class="flex">
              <DropdownMenu.Root open>
                <DropdownMenu.Trigger variant="neutral"
                  >Member</DropdownMenu.Trigger
                >
                <DropdownMenu.Content
                  forceMount
                  onOpenAutoFocus={(event) => event.preventDefault()}
                  trapFocus={false}
                  width="regular"
                >
                  <DropdownMenu.Item>Workspace owner</DropdownMenu.Item>
                  <DropdownMenu.Item>Member</DropdownMenu.Item>
                  <DropdownMenu.Item>Restricted member</DropdownMenu.Item>
                </DropdownMenu.Content>
              </DropdownMenu.Root>
            </div>
          </Dialog.Content>
        </Dialog.Root>
      {:else}
        <Tooltip.TooltipProvider>
          <Tooltip.Root bind:open={tipOpen, kept}>
            <Tooltip.Trigger>
              {#snippet child({ props })}
                <Button {...props} label="Run again" variant="neutral" />
              {/snippet}
            </Tooltip.Trigger>
            <Tooltip.Content forceMount side="bottom">
              <span>Runs every check again</span>
            </Tooltip.Content>
          </Tooltip.Root>
        </Tooltip.TooltipProvider>
      {/if}
    </div>
  </Elevated>
</section>
