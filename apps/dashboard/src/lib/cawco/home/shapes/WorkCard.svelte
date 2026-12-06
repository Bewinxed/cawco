<script lang="ts">
  /**
   * One piece of work as a cell of Home's grid (tsk-652): a raised panel
   * (Elevated) whose head is its one mark, what was asked, how long ago,
   * and the small print of where it ran and by whom; under the head, what
   * it holds (`children`): what decides it, or what came of it. It takes
   * the room its content needs (`room`): one cell, or two side by side once
   * the grid holds two (`--container-tiles-pair`); a phone's one column
   * gives every cell the whole width. What was asked opens the work, for
   * context only: nothing is decided by opening it.
   */
  import type { Snippet } from "svelte";
  import { Elevated } from "#lib/components/ui/elevated/index.js";
  import type { GlyphStatus } from "#lib/components/ui/live-dot/glyph.js";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import { frameSize } from "#lib/platform/frame-observer.js";

  let {
    title,
    detail,
    age = "",
    mark,
    word,
    room = 1,
    href,
    held = false,
    children,
  }: {
    /** What was asked. */
    title: string;
    /** The small print: project, machine, harness. */
    detail: string;
    age?: string;
    mark: GlyphStatus;
    /** The mark in words, for a screen reader. */
    word: string;
    room?: 1 | 2;
    /** Where opening it goes: its session, or its task. */
    href: string;
    /** Its machine is away: it stands dimmed. */
    held?: boolean;
    children: Snippet;
  } = $props();

  /**
   * How many of the grid's fine rows the cell's own height takes, so a
   * short cell beside a tall one leaves no hole under it: the grid's rows
   * are one step of the spacing scale with no gap between them, and the
   * cell's foot pad is the room to the next.
   */
  let rows = $state<number | null>(null);
  const rowsOf = (cell: HTMLElement): number | null => {
    const grid = cell.parentElement;
    if (!grid) {
      return null;
    }
    const unit = Number.parseFloat(getComputedStyle(grid).gridAutoRows);
    return unit > 0
      ? Math.ceil(cell.getBoundingClientRect().height / unit)
      : null;
  };
</script>

<!-- The grid places the cell (Home's grid: `auto-rows-(--spacing-space-1)`,
     no row gap); the panel inside it is the kit's. -->
<div
  class={[
    "min-w-0 self-start pb-space-3",
    rows !== null && "row-span-(--rows)",
    room === 2 && "@tiles-pair:col-span-2",
  ]}
  data-held={held || undefined}
  data-room={room}
  style:--rows={rows ?? undefined}
  {@attach frameSize(rowsOf, (next) => {
    rows = next;
  })}
>
  <Elevated aria-label={title} as="article" look="panel">
    <div class="flex min-w-0 flex-col gap-space-3 in-data-held:opacity-55">
      <header class="mark-line flex min-w-0 items-start gap-space-2">
        <!-- The glyph centred on the title's first line, beside it. -->
        <span class="flex h-(--leading-base) flex-none items-center">
          <LiveDot size="md" status={mark} />
          <span class="sr-only">{word}</span>
        </span>
        <div class="flex min-w-0 flex-auto flex-col gap-space-1">
          <a
            class="focus-inset rounded-xs type-label text-tx text-pretty hover:underline max-desk:line-clamp-1"
            {href}>{title}</a
          >
          <span class="type-meta text-tx-2 text-pretty">{detail}</span>
        </div>
        {#if age}
          <span class="flex-none type-meta num text-tx-2">{age}</span>
        {/if}
      </header>
      {@render children()}
    </div>
  </Elevated>
</div>
