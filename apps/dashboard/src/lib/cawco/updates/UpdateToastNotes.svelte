<script lang="ts">
  /**
   * The update toast's release notes: the whole of them, scrolled in the
   * toast past a few lines, so its two acts stay in reach under any release.
   * sonner takes a press on a toast as the start of a swipe that puts it
   * away, so a press on the notes stays theirs, to scroll and to select.
   * A box that scrolls clips, so its sides and its top reach past the words
   * to where the bullets and the section labels' edges stand.
   */
  import ReleaseNotes from "./ReleaseNotes.svelte";

  let { source }: { source: string } = $props();
</script>

<section
  data-slot="update-toast-notes"
  aria-label="Release notes"
  class="-mx-items max-h-56 overflow-y-auto overscroll-contain px-items pt-inside fold-room-0"
  onpointerdown={(event) => event.stopPropagation()}
>
  <ReleaseNotes {source} />
</section>
