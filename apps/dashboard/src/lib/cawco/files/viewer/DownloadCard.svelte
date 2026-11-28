<script lang="ts">
  /**
   * A file the view does not draw, or one its reader refused: what it is,
   * its name and size, why it stands here, and its download, the card's one
   * act. The card is the spot a pin on the file as a whole stands on (core
   * file-spot.ts `#cawco-file`).
   */
  import { humanSize } from "@cawco/core/attachments";
  import { SPOT_ATTR } from "@cawco/core/file-spot-marks";
  import { fileViewerWords as words } from "@cawco/core/words/file-viewer";
  import { Button } from "#lib/components/ui/button/index.js";
  import { IconDocument, IconDownload } from "#lib/icons.js";

  let {
    name,
    href,
    kind,
    size,
    why,
  }: {
    name: string;
    href: string;
    /** Its kind in a word (core file-kinds.ts `fileKindWord`). */
    kind: string;
    size: number | null;
    /** Why it stands here, in a sentence. */
    why: string;
  } = $props();
</script>

<div class="grid min-h-full place-items-center p-space-5">
  <section
    id="cawco-file"
    class="flex w-full max-w-c-measure-short flex-col items-start gap-space-3 rounded-lg border border-border-control bg-surface-raised p-space-5 shadow-raised"
    data-file-card
    {...{ [SPOT_ATTR]: "file" }}
  >
    <IconDocument aria-hidden="true" class="size-icon-lg text-ink-muted" />
    <div class="flex min-w-0 flex-col gap-space-1">
      <h2 class="m-0 type-title wrap-anywhere text-ink-strong">{name}</h2>
      <p class="m-0 type-meta text-ink-muted tabular-nums">
        {size === null ? kind : `${kind}, ${humanSize(size)}`}
      </p>
    </div>
    <p class="m-0 type-body text-pretty text-ink-muted">{why}</p>
    <Button download={name} {href} size="sm">
      <IconDownload data-icon="inline-start" />
      {words.download}
    </Button>
  </section>
</div>
