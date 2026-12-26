<script lang="ts">
  import { commonWords } from "@cawco/core/words/common";
  /**
   * What SideSurface holds on a desk, as its own page on a phone (The Open
   * Page Rule): a task's (TaskPane), a folder file's (FolderFile). Its head
   * follows DESIGN.md, The Title Bars Follow Liquid Glass Rule as every bar
   * does:
   * - Back is the chevron alone in its glass group, named by where it goes
   *   ("Back and Close are symbols, named by where they go, never the words
   *   Back or Close"), as Shell's crumb on a Configure section;
   * - then the item's name where one helps (`title`), never its id or path
   *   ("A title is the view's own short name, never the app's name, an id,
   *   a path or a breadcrumb"); what it holds says those in its body;
   * - then, at the trailing end, its own controls (`actions`).
   *
   * The head floats over the page (`--side-room`, the top bar's height),
   * the scroll edge effect under it (HeadFade), whole behind a title, whose
   * words stand on no glass of their own, as a sheet's; what it holds runs to its
   * top, its scroller padding its top by the room (`pt-(--side-room)`) and
   * naming the timeline the effect plays on, as in SideSurface.
   */
  import type { Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";
  import { BarGlass, BarItem } from "#lib/components/ui/bar-glass/index.js";
  import HeadFade from "#lib/components/ui/scroll-edge/head-fade.svelte";
  import { IconChevronLeft } from "#lib/icons.js";

  let {
    label,
    backTo,
    onclose,
    title,
    recessed = false,
    actions,
    children,
    ...rest
  }: HTMLAttributes<HTMLElement> & {
    /** What the page is, read out. */
    label: string;
    /** Where Back goes (the view's name): Back's tooltip and accessible name. */
    backTo: string;
    onclose: () => void;
    /** The item's name, where one helps; never an id or a path. */
    title?: string;
    /** What it holds stands a step below its own ground (a file's), which the head's edge effect fades into. */
    recessed?: boolean;
    /** The item's own controls, in a glass group at the head's trailing end. */
    actions?: Snippet;
    children: Snippet;
  } = $props();
</script>

<section
  {...rest}
  aria-label={label}
  class="relative flex min-h-0 flex-1 flex-col head-fade-scope"
  style:--side-room="var(--spacing-bar-band)"
>
  {#if title}
    <HeadFade
      band="calc(var(--side-room) + var(--spacing-fade-run))"
      solid="var(--side-room)"
      tint={recessed ? "ground-below" : "ground-here"}
    />
  {:else}
    <HeadFade band="var(--side-room)" tint="ground-here" />
  {/if}
  <header
    data-slot="page-head"
    class="absolute inset-x-0 top-0 z-2 flex h-bar-band items-center gap-items px-inset"
  >
    <BarGlass form="group">
      <BarItem
        data-slot="back"
        icon={IconChevronLeft}
        label={commonWords.backTo(backTo)}
        onclick={onclose}
      />
    </BarGlass>
    {#if title}
      <span data-slot="title" class="min-w-0 truncate type-label text-tx"
        >{title}</span
      >
    {/if}
    {#if actions}
      <div class="ms-auto flex flex-none items-center">{@render actions()}</div>
    {/if}
  </header>
  {@render children()}
</section>
