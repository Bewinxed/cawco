<script lang="ts">
  /**
   * The pane's Files tab: what the session made and what its conversation
   * carried (FilesHere), filling the tab under the card's floating head,
   * its name on the switch's line. The tab holds Files alone (the owner's
   * pins, 2026-12-13: the plan's and the delegates' sections removed; a
   * delegate folds under its session in the sidebar).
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
  }: {
    instanceId: string;
    /** The pane's switch's slot, at the head's end. */
    switcher: Snippet;
    sheet?: boolean;
    /** Puts the pane away: the sheet's Close; none beside the page. */
    onclose?: () => void;
    /** An artifact chosen in Files has been shown: the pane turns to Preview. */
    onpicked: () => void;
  } = $props();
</script>

<SideSurface
  label={words.files}
  of="files"
  {onclose}
  placement={sheet ? "sheet" : "beside"}
  recessed={false}
  {switcher}
  switcherAt="end"
  title={words.files}
>
  <div
    class="flex min-h-0 flex-auto flex-col px-space-3 pt-side-room pb-space-3"
    data-slot="files-view"
  >
    <FilesHere close={() => undefined} {instanceId} picked={onpicked} />
  </div>
</SideSurface>
