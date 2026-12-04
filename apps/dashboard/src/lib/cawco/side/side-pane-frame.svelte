<script lang="ts">
  /**
   * The side panel (SideSurface) beside a conversation, in a frame of its
   * own (its states file's): the page's room on the left, the panel in the
   * split's room on the right as Split stands it (`p-space-4`), holding a
   * page, so its corner is read against its head's Close glass and the
   * pane beside it.
   */
  import SideSurface from "./SideSurface.svelte";

  let {
    title,
    subtitle,
  }: {
    /** What the panel shows, its head's title. */
    title: string;
    /** The line under the title. */
    subtitle?: string;
  } = $props();
</script>

<div class="flex h-120 w-full bg-bg-2 text-tx">
  <div class="flex min-w-0 flex-1 flex-col gap-space-2 px-space-6 pt-space-6">
    <p class="m-0 type-body text-tx">
      It's open beside the conversation. Pin anything that reads wrong and I'll
      fix it here.
    </p>
  </div>
  <div class="flex w-120 max-w-1/2 min-w-0 flex-col p-space-4">
    <SideSurface
      label="Preview"
      of="preview"
      onclose={() => undefined}
      placement="beside"
      {subtitle}
      {title}
    >
      <div
        class="flex size-full flex-col gap-space-2 bg-bg p-space-6 pt-(--side-room)"
      >
        <p class="m-0 type-title text-tx">This week</p>
        <p class="m-0 type-body text-tx-2">
          12 merged, 3 waiting on review, no failed checks.
        </p>
      </div>
    </SideSurface>
  </div>
</div>
