<script lang="ts">
  /**
   * The foot of the New Session form, on each of its steps: its act at the
   * row's end, and at the row's start what the act waits on or goes by, so
   * the act stands in one place whichever step is up. Its foot is its
   * surface's own inset, never one of its own beside it.
   */
  import type { Snippet } from "svelte";
  import MorphText from "#lib/components/ui/morph-text/morph-text.svelte";

  let {
    says,
    saysId,
    path = false,
    settings,
    children,
  }: {
    /** The row's words before the act; "" for none. */
    says: string;
    /** Their id, for the act to be described by. */
    saysId?: string;
    /** They are a path. */
    path?: boolean;
    /** The step's own settings, on the act's line at its start. */
    settings?: Snippet;
    /** The act, and what stops it while it runs. */
    children: Snippet;
  } = $props();
</script>

<!-- One row on a desk: the settings, then the words, then the act, all on the
     act's midline. Under a phone's width the settings keep the first line and
     the words with the act take the next. -->
<div
  class="flex flex-none flex-wrap items-center gap-items pt-items desk:pt-inside hit-gap-x-items coarse:gap-y-groups"
  data-ns-footer
  data-own-drag
>
  {#if settings}
    <!-- In a box of their own: the form round this row draws none (it hides
         whole while a place is chosen), and Safari 26 drops a switch's
         ground where the row's parent has no box
         (scripts/lint/design/glass-in-box.mjs). -->
    <div class="flex flex-wrap items-center gap-items coarse:gap-y-groups">
      {@render settings()}
    </div>
  {/if}
  <div
    data-slot="start-line"
    class="flex min-w-0 flex-1 items-center justify-end gap-items max-phone:basis-full"
  >
    <!-- Stands whether or not it says anything, so the row never shifts as
         the words come and go; they change through MorphText (The Steady
         Swap Rule). Two lines of them take no more height than the act, so
         it stands still as they come. -->
    <p
      id={saysId}
      data-slot="start-held"
      aria-live="polite"
      class={[
        "mx-0 -my-inside min-w-0 flex-1 text-tx-2",
        path ? "truncate type-code" : "text-pretty wrap-anywhere type-meta",
      ]}
      title={path ? says : undefined}
    >
      <MorphText text={says} wrap={!path} />
    </p>
    {@render children()}
  </div>
</div>
