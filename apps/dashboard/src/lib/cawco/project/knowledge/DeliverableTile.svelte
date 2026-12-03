<script lang="ts">
  /**
   * A file a workstream made, on Home's row (KnowledgeHome), as a preview
   * tile: a miniature of what it is over its kind's glyph and its name, a
   * link to its address on the project page (`?file=`), which opens it
   * beside the page. The miniature is drawn from the file's kind (core
   * file-kinds.ts), the house's roles alone: a workbook's grid, its head row
   * and its figures' column; a deck's slide, its title over an exhibit's
   * bars; a page of lines, a document's with one change struck through; a
   * picture as itself where its bytes are handed (`src`). The name keeps its
   * last characters and extension in view, the rest giving way inside it.
   * The file open beside the page now wears the act's ring; the one a
   * running workstream is writing carries the live dot on the miniature's
   * top trailing corner, said in words to a reader.
   */
  import { fileKind } from "@cawco/core/file-kinds";
  import { knowledgeWorkWords } from "@cawco/core/words/knowledge-work";
  import { edgeVariants } from "#lib/components/ui/elevated/index.js";
  import LiveDot from "#lib/components/ui/live-dot/live-dot.svelte";
  import { glyphOf, nameParts } from "../../transcript/doc-face";
  import type { Deliverable } from "./workstreams";

  let {
    file,
    href,
    src,
    open = false,
    live = false,
    onopen,
  }: {
    file: Deliverable;
    href: string;
    /** A picture's bytes, for its miniature; none, and it stands as its glyph. */
    src?: string;
    /** It stands open beside the page. */
    open?: boolean;
    /** A running workstream is writing it. */
    live?: boolean;
    onopen: (event: MouseEvent) => void;
  } = $props();

  const Glyph = $derived(glyphOf(file.name));
  const kind = $derived(fileKind(file.path));
  const name = $derived(nameParts(file.name));
  /** A Word document's page shows one change struck through. */
  const marked = $derived(kind === "document");

  /** A workbook's figures: each row's widths, as shares of its cell. */
  const SHEET_ROWS = [
    ["w-4/5", "w-3/5", "w-2/3"],
    ["w-3/5", "w-4/5", "w-1/2"],
    ["w-2/3", "w-1/2", "w-4/5"],
    ["w-1/2", "w-2/3", "w-3/5"],
    ["w-4/5", "w-3/5", "w-2/3"],
  ];
  /** A deck's exhibit: its bars' heights. */
  const BARS = ["h-1/3", "h-1/2", "h-2/3", "h-4/5"];
  /** A page's lines: their widths, a paragraph's last line short. */
  const LINES = ["w-full", "w-full", "w-11/12", "w-2/3", "w-full", "w-5/6"];
</script>

<a
  aria-current={open ? "page" : undefined}
  class={edgeVariants({
    rise: "flat",
    class:
      "group/file press-tint flex min-w-0 flex-col overflow-clip rounded-lg text-tx no-underline transition-[background-color] duration-(--duration-fast) ease-out hover:bg-ui focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-accent focus-visible:outline-offset-2 aria-current-page:ring-2 aria-current-page:ring-accent",
  })}
  data-deliverable={file.path}
  data-kind={kind}
  {href}
  onclick={onopen}
  title={file.path}
>
  <!-- The miniature, on the secondary ground under a hairline: drawn from
       the file's kind, never a picture of one. -->
  <span
    aria-hidden="true"
    class="relative flex aspect-16/10 items-center justify-center overflow-clip border-b border-ui bg-bg-2"
    data-slot="thumb"
  >
    {#if src && kind === "image"}
      <img
        alt=""
        class="absolute inset-0 size-full object-cover"
        decoding="async"
        loading="lazy"
        {src}
      />
    {:else if kind === "sheet"}
      <span
        class="grid h-4/5 w-5/6 grid-cols-4 grid-rows-6 overflow-clip rounded-xs bg-bg ring-1 ring-image-edge"
      >
        <span class="col-span-4 bg-ui-2"></span>
        {#each SHEET_ROWS as row, at (at)}
          <span class="flex items-center border-t border-ui px-space-1">
            <span class="h-1 w-2/3 rounded-pill bg-tx-3"></span>
          </span>
          {#each row as width, cell (cell)}
            <span
              class="flex items-center justify-end border-t border-s border-ui px-space-1"
            >
              <span class={["h-1 rounded-pill bg-ui-3", width]}></span>
            </span>
          {/each}
        {/each}
      </span>
    {:else if kind === "deck"}
      <span
        class="flex aspect-16/9 w-4/5 flex-col gap-space-1 rounded-xs bg-bg p-space-2 ring-1 ring-image-edge"
      >
        <span class="h-1.5 w-3/4 rounded-pill bg-tx-3"></span>
        <span class="h-1 w-1/2 rounded-pill bg-ui-3"></span>
        <span
          class="flex min-h-0 flex-1 items-end gap-space-1 border-b border-ui-2"
        >
          {#each BARS as height, at (at)}
            <span class={["flex-1 rounded-t-xs bg-ui-3", height]}></span>
          {/each}
        </span>
        <span class="h-0.5 w-1/3 rounded-pill bg-ui-2"></span>
      </span>
    {:else if kind === "document" || kind === "markdown" || kind === "pdf" || kind === "code"}
      <span
        class="mt-space-3 flex h-full w-1/2 flex-col gap-space-1 self-start rounded-t-xs bg-bg px-space-2 pt-space-2 ring-1 ring-image-edge"
      >
        <span class="mb-space-1 h-1.5 w-2/3 rounded-pill bg-tx-3"></span>
        {#each LINES as width, at (at)}
          {#if marked && at === 3}
            <span class="flex h-1 items-center">
              <span class="h-0.5 w-3/4 bg-danger"></span>
            </span>
          {:else}
            <span class={["h-1 rounded-pill bg-ui-2", width]}></span>
          {/if}
        {/each}
      </span>
    {:else}
      <Glyph class="size-icon-lg text-tx-2" />
    {/if}
    {#if live}
      <LiveDot class="absolute end-space-2 top-space-2" cut size="row" />
    {/if}
  </span>
  <!-- Its kind and its name, the name's tail always in view. -->
  <span class="flex min-w-0 items-center gap-space-2 px-space-2 py-space-2">
    <Glyph
      aria-hidden="true"
      class="size-icon-sm flex-none text-tx-2 group-aria-current-page/file:text-accent"
    />
    <!-- Each part keeps its spaces (`whitespace-pre`): a flex row drops
         one standing at an item's edge. -->
    <bdi class="flex min-w-0 type-label"
      ><span class="min-w-0 overflow-clip text-ellipsis whitespace-pre"
        >{name.head}</span
      ><span class="flex-none whitespace-pre">{name.tail}</span></bdi
    >
    {#if live}
      <span class="sr-only">{knowledgeWorkWords.marks.live}</span>
    {/if}
  </span>
</a>
