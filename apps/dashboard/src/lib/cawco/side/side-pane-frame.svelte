<script lang="ts">
  /**
   * The side panel (SideSurface) beside a conversation, in a frame of its
   * own (its states file's): the page's room on the left, the panel in the
   * split's room on the right as Split stands it (`p-inset`), holding a
   * page, so its corner is read against its head's Close glass and the
   * pane beside it.
   */
  import SideSurface from "./SideSurface.svelte";

  let {
    title,
    subtitle,
    whitePage = false,
  }: {
    /** What the panel shows, its head's title. */
    title: string;
    /** The line under the title. */
    subtitle?: string;
    /** The page is someone's app that paints itself white in either scheme. */
    whitePage?: boolean;
  } = $props();
</script>

<div class="flex h-120 w-full text-tx">
  <div class="flex min-w-0 flex-1 flex-col gap-items px-inset pt-inset">
    <p class="m-0 type-body text-tx">
      It's open beside the conversation. Pin anything that reads wrong and I'll
      fix it here.
    </p>
  </div>
  <div class="flex w-120 max-w-1/2 min-w-0 flex-col p-inset">
    <SideSurface
      label="Preview"
      of="preview"
      onclose={() => undefined}
      placement="beside"
      {subtitle}
      {title}
    >
      <div
        class="flex size-full flex-col gap-items ground-here p-inset pt-side-room data-white:scheme-light data-white:bg-system-canvas"
        data-white={whitePage || undefined}
      >
        <p class="m-0 type-title text-tx">This week</p>
        <p class="m-0 type-body text-tx-2">
          12 merged, 3 waiting on review, no failed checks.
        </p>
      </div>
    </SideSurface>
  </div>
</div>
