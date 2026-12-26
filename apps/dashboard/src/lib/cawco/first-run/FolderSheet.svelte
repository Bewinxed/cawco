<script lang="ts">
  /**
   * Another folder on a phone (other-folder.svelte.ts): New Session's
   * Location in a sheet of its own, its act over the keyboard. It stands
   * outside the page, whose folders give way to a keyboard. Close and a
   * drag put it away with nothing taken.
   */
  import { firstRunWords } from "@cawco/core/words/onboarding";
  import { Drawer, DrawerContent } from "#lib/components/ui/drawer/index.js";
  import { holdSheetFocus } from "#lib/platform/sheet-focus.js";
  import LocationSection from "../spawn/LocationSection.svelte";
  import { CARD } from "./OtherFolder.svelte";
  import type { OtherFolder } from "./other-folder.svelte";

  let { other }: { other: OtherFolder } = $props();
  let sheet = $state<HTMLElement | null>(null);
</script>

<Drawer
  onOpenChange={(open) => {
    if (!open) {
      other.away();
    }
  }}
  open={other.open && other.sheet}
>
  <DrawerContent
    height="visible"
    look="new-session"
    onCloseAutoFocus={(event) => {
      event.preventDefault();
      document.getElementById(CARD)?.focus({ preventScroll: true });
    }}
    onfocusout={holdSheetFocus}
    onOpenAutoFocus={() => {
      // The sheet itself, once it stands (NewSessionDialog): its field would
      // bring the keyboard before anyone asked to type.
      queueMicrotask(() => sheet?.focus({ preventScroll: true }));
    }}
    title={firstRunWords.folders.other}
    bind:ref={sheet}
  >
    <LocationSection
      {...other.location}
      oncommit={() => other.take()}
      sheet
      shown
    />
  </DrawerContent>
</Drawer>
