<script lang="ts">
  /**
   * The side panel (SideSurface) in a frame of its own (its states file's).
   * Beside: the page's room on the left, the panel in the split's room on
   * the right as Split stands it (`p-space-4`), holding a page, so its
   * corner is read against its head's Close glass and the pane beside it.
   * Sheet: a phone's preview sheet as SideSheet stands it (the sheet's
   * surface at the float's level, `data-preview-sheet`, its grabber over the
   * card), the panel filling it from its top, so the sheet's top corners
   * are read with the card in them.
   */
  import { above, Elevated } from "#lib/components/ui/elevated/index.js";
  import SideSurface from "./SideSurface.svelte";

  let {
    title,
    subtitle,
    place = "beside",
  }: {
    /** What the panel shows, its head's title. */
    title: string;
    /** The line under the title. */
    subtitle?: string;
    /** Beside a conversation on a desk, or a phone's sheet. */
    place?: "beside" | "sheet";
  } = $props();

  /** The sheet's step, as SideSheet takes it. */
  const floatLevel = above("float");
</script>

{#snippet page()}
  <div
    class="flex size-full flex-col gap-space-2 bg-bg p-space-6 pt-(--side-room)"
  >
    <p class="m-0 type-title text-tx">This week</p>
    <p class="m-0 type-body text-tx-2">
      12 merged, 3 waiting on review, no failed checks.
    </p>
  </div>
{/snippet}

{#if place === "sheet"}
  <div class="relative flex h-200 w-full flex-col bg-bg-2 text-tx">
    <p class="m-0 px-space-4 pt-space-6 type-body text-tx">
      It's open in the sheet. Pin anything that reads wrong and I'll fix it
      here.
    </p>
    <div class="absolute inset-x-0 top-1/4 bottom-0 flex flex-col">
      <Elevated
        class="relative flex-1"
        data-level={floatLevel}
        data-preview-sheet
        look="pane-sheet"
      >
        <span
          aria-hidden="true"
          class="absolute inset-x-0 top-space-1 z-3 mx-auto block h-1.5 w-25 rounded-pill bg-ui-2"
        ></span>
        <div class="flex h-full min-h-0 flex-col">
          <SideSurface
            label="Preview"
            of="preview"
            onclose={() => undefined}
            placement="sheet"
            {subtitle}
            {title}
          >
            {@render page()}
          </SideSurface>
        </div>
      </Elevated>
    </div>
  </div>
{:else}
  <div class="flex h-120 w-full bg-bg-2 text-tx">
    <div class="flex min-w-0 flex-1 flex-col gap-space-2 px-space-6 pt-space-6">
      <p class="m-0 type-body text-tx">
        It's open beside the conversation. Pin anything that reads wrong and
        I'll fix it here.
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
        {@render page()}
      </SideSurface>
    </div>
  </div>
{/if}
