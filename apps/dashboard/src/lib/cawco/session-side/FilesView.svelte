<script lang="ts">
  /**
   * The pane's Library tab: what the session made and what its
   * conversation carried (FilesHere), its artifacts and its attachments,
   * filling the tab under the card's floating head, its name on the
   * switch's line (the owner's pick, 2026-12-13: "Library", as it holds more
   * than files). It pads no side: the list in it runs to the pane's edges
   * and insets what it holds (FilesList), so no scroll cuts a card's ring.
   * In the phone's sheet it shows one list at a time, under a switch.
   */
  import { sessionSideWords as words } from "@cawco/core/words/session-side";
  import type { Snippet } from "svelte";
  import FilesHere from "../files/FilesHere.svelte";
  import SideSurface from "../side/SideSurface.svelte";

  let {
    instanceId,
    switcher,
    sheet = false,
    onclose,
    onpicked,
    onrefused,
  }: {
    instanceId: string;
    /** The pane's switch's slot, at the head's end. */
    switcher: Snippet;
    sheet?: boolean;
    /** Puts the pane away: the sheet's Close; none beside the page. */
    onclose?: () => void;
    /** An artifact chosen in Files, from the keyboard or not: the pane turns to Preview. */
    onpicked: (id: string, byKeyboard: boolean) => void;
    /** The hub would not show an artifact chosen in Files: the pane comes back to it, where the refusal is said. */
    onrefused: () => void;
  } = $props();
</script>

<SideSurface
  label={words.library}
  of="files"
  {onclose}
  placement={sheet ? "sheet" : "beside"}
  recessed={false}
  {switcher}
  switcherAt="end"
  title={words.library}
>
  <div
    class="flex min-h-0 flex-auto flex-col pt-side-room"
    data-slot="files-view"
  >
    <FilesHere
      close={() => undefined}
      {instanceId}
      picked={onpicked}
      refused={onrefused}
      tabbed={sheet}
    />
  </div>
</SideSurface>
