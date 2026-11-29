<script lang="ts">
  /**
   * A file a workstream made, on Home's row (KnowledgeHome): its kind's
   * glyph and its name, a link to its address on the project page
   * (`?file=`), which opens it beside the page. The file open there now
   * reads current (the selected fill); the one a running workstream is on
   * carries the live dot.
   */
  import { knowledgeWorkWords } from "@cawco/core/words/knowledge-work";
  import LiveDot from "#lib/components/ui/live-dot/live-dot.svelte";
  import { glyphOf } from "../../transcript/doc-face";
  import type { Deliverable } from "./workstreams";

  let {
    file,
    href,
    open = false,
    live = false,
    onopen,
  }: {
    file: Deliverable;
    href: string;
    /** It stands open beside the page. */
    open?: boolean;
    /** A running workstream is writing it. */
    live?: boolean;
    onopen: (event: MouseEvent) => void;
  } = $props();

  const Glyph = $derived(glyphOf(file.name));
</script>

<a
  aria-current={open ? "page" : undefined}
  class="group/file mark-line press-tint type-label inline-flex min-h-c-btn-h-sm max-w-full items-center gap-space-2 rounded-sm border border-border-control bg-surface-raised px-space-3 py-space-1 text-ink-strong no-underline transition-[background-color] duration-(--duration-control) ease-out hover:bg-surface-hover focus-visible:outline-(length:--focus-ring-width) focus-visible:outline-solid focus-visible:outline-focus-ring focus-visible:outline-offset-(--focus-ring-offset) aria-current-page:bg-selected-bg aria-current-page:text-selected-ink"
  data-deliverable={file.path}
  {href}
  onclick={onopen}
  title={file.path}
>
  <Glyph
    aria-hidden="true"
    class="size-icon-md flex-none text-ink-muted group-aria-current-page/file:text-selected-icon"
  />
  <bdi class="min-w-0 overflow-x-clip text-ellipsis whitespace-nowrap"
    >{file.name}</bdi
  >
  {#if live}
    <LiveDot size="row" />
    <span class="sr-only">{knowledgeWorkWords.marks.live}</span>
  {/if}
</a>
