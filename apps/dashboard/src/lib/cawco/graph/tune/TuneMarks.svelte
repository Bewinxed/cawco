<script lang="ts" module>
  /** A box on the drawing, px from the drawing's top left at 1:1. */
  export interface Box {
    h: number;
    w: number;
    x: number;
    y: number;
  }
  /** The clicked element as the marks draw it: its box and its padding's four sides, each on a step or off every one. */
  export interface Marked {
    box: Box;
    /** Its name, as the tag over it says it. */
    name: string;
    pad: { top: number; right: number; bottom: number; left: number };
    /** Each side's step name ("space-3"), or null where it stands off the scale. */
    tokens: { across: string | null; down: string | null };
  }
</script>

<script lang="ts">
  /**
   * What Tune draws on the stage (tsk-618 stories 1, 6 and 10), a light
   * layer over the drawing that takes no press and leaves the element whole
   * to judge (the owner, 2026-12-01: "more subtle, more liquid glass style,
   * and it will not prevent the user from seeing the element"): the element
   * under the pointer edged in a hairline; the chosen one edged in the
   * selection's ink at a hairline, its name and what a change moves in one
   * small capsule of the house's glass over its top edge; its content box
   * traced in a dashed hairline, and only the padding the face is setting
   * washed, faintly; every other element the change moves edged in a dashed
   * hairline. Nothing fills the element.
   */
  let {
    hover = null,
    marked = null,
    reach = [],
    count = null,
    radius = "0px",
    side = null,
  }: {
    /** The element under the pointer, before a click. */
    hover?: Box | null;
    marked?: Marked | null;
    /** The other elements the change moves. */
    reach?: readonly Box[];
    /** What the tag says the change moves ("Moves 4 here"); none while nothing is chosen. */
    count?: string | null;
    /** The chosen element's own corner, as the drawing computes it. */
    radius?: string;
    /** The sides the face's fields set now: only their padding is washed. */
    side?: "margin" | "padX" | "padY" | null;
  } = $props();

  /** A box's place, as the custom properties its classes read. */
  const at = (box: Box) =>
    `--x: ${box.x}px; --y: ${box.y}px; --w: ${box.w}px; --h: ${box.h}px`;
  const BOX = "absolute start-(--x) top-(--y) w-(--w) h-(--h)";
  /** The house's glass, as the bar's capsules draw it (bar-glass), solid where transparency is reduced. */
  const GLASS =
    "border border-border-hairline bg-material-panel shadow-tile glass-backdrop contrast-more:border-border-contrast contrast-more:bg-surface-raised reduced-transparency:border-border-contrast reduced-transparency:bg-surface-raised";
  /** Between the element's top edge and its tag, px (`--spacing-space-1`). */
  const TAG_GAP = 4;
</script>

<div
  aria-hidden="true"
  class="pointer-events-none absolute inset-0 z-1"
  data-slot="tune-marks"
>
  {#if hover}
    <div
      class="{BOX} rounded-(--corner) outline-1 outline-offset-2 outline-border-control outline-dashed"
      style="{at(hover)}; --corner: {radius}"
    ></div>
  {/if}
  {#each reach as one, index (index)}
    <div
      class="{BOX} rounded-(--corner) outline-1 outline-offset-2 outline-selected-ink/50 outline-dashed"
      style="{at(one)}; --corner: {radius}"
    ></div>
  {/each}
  {#if marked}
    {@const { box, pad } = marked}
    <!-- The padding the face sets, faintly washed; the content box traced. -->
    <div
      class="{BOX} overflow-clip rounded-(--corner)"
      style="{at(
        box
      )}; --corner: {radius}; --pt: {pad.top}px; --pb: {pad.bottom}px; --pl: {pad.left}px; --pr: {pad.right}px"
    >
      {#if side === "padY"}
        <div class="absolute inset-x-0 top-0 h-(--pt) bg-selected-bg/40"></div>
        <div
          class="absolute inset-x-0 bottom-0 h-(--pb) bg-selected-bg/40"
        ></div>
      {:else if side === "padX"}
        <div
          class="absolute start-0 inset-y-0 w-(--pl) bg-selected-bg/40"
        ></div>
        <div class="absolute end-0 inset-y-0 w-(--pr) bg-selected-bg/40"></div>
      {/if}
      <div
        class="absolute start-(--pl) end-(--pr) top-(--pt) bottom-(--pb) rounded-xs border border-dashed border-selected-ink/40"
      ></div>
    </div>
    <div
      class="{BOX} rounded-(--corner) outline-1 outline-offset-1 outline-selected-ink/80 outline-solid"
      style="{at(box)}; --corner: {radius}"
    ></div>
    <!-- Its name and what a change moves, one glass capsule over its top edge. -->
    <div
      class={[
        GLASS,
        "absolute start-(--x) top-(--y) flex max-w-80 -translate-y-full items-center gap-space-1 rounded-pill px-space-2 py-space-1 type-meta whitespace-nowrap",
      ]}
      style:--x="{box.x}px"
      style:--y="{box.y - TAG_GAP}px"
    >
      <span class="truncate text-ink-strong">{marked.name}</span>
      {#if count}
        <span class="flex-none text-ink-muted num">· {count}</span>
      {/if}
    </div>
  {/if}
</div>
