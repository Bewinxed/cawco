<script lang="ts">
  /**
   * One section of the project's settings: its heading on the page's
   * ground, then its settings on one card (ui/elevated's `panel`).
   * The heading is the first step of the view's four-step type scale (the
   * row size at 600, in strong ink), with no number and no rule. A section
   * that is offline or needs fixing leads its heading with the status
   * glyph in its status ink, the words in the heading's accessible name; a
   * running one with the live dot. What acts on the whole section
   * (`actions`) stands at the heading's end; a fact the heading carries
   * (`fact`, words, not a control) stands there too, on the title's line.
   */
  import type { Snippet } from "svelte";
  import { elevatedVariants, rise } from "#lib/components/ui/elevated/index.js";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import { IconError, IconWarningTriangle } from "#lib/icons.js";
  import type { SectionId, StageState } from "./changes";

  let {
    id,
    title,
    state,
    stateWords,
    announcement = "",
    actions,
    fact,
    children,
  }: {
    id: SectionId;
    title: string;
    state: StageState;
    /** Spoken in the heading's accessible name when state is not settled. */
    stateWords?: string;
    /** Polite live-region text announcing what the section starts or stops. */
    announcement?: string;
    /** What acts on the whole section, at the heading's end. */
    actions?: Snippet;
    /** Words the heading carries at its end (the snippet places itself, ms-auto), set on the title's line rather than centred as a control. */
    fact?: Snippet;
    children: Snippet;
  } = $props();

  const headingId = $derived(`work-path-section-${id}`);

  /** Its step on the surface ladder (ui/elevated). */
  const ownLevel = rise("panel");
</script>

<section
  data-level={ownLevel}
  class={elevatedVariants({
    look: "panel",
    class: "@container flex min-w-0 flex-col gap-space-4",
  })}
  aria-labelledby={headingId}
  data-section={id}
  data-slot="settings-section"
  data-state={state}
>
  <header class="flex min-h-space-6 min-w-0 items-center gap-space-2 mark-line">
    {#if state !== "settled"}
      <span
        aria-hidden="true"
        class="grid size-icon-md flex-none place-items-center mark-line"
        data-box
      >
        {#if state === "busy"}
          <LiveDot />
        {:else if state === "away"}
          <IconWarningTriangle class="size-icon-md text-orange" />
        {:else}
          <IconError class="size-icon-md text-red" />
        {/if}
      </span>
    {/if}
    <h2 class="m-0 min-w-0 type-title text-tx" id={headingId}>
      {title}{#if stateWords}<span class="sr-only">, {stateWords}</span>{/if}
    </h2>
    {#if fact}
      {@render fact()}
    {/if}
    {#if actions}
      <span class="ms-auto flex flex-none items-center gap-space-1" data-box>
        {@render actions()}
      </span>
    {/if}
  </header>

  {@render children()}
  <span aria-live="polite" class="sr-only" role="status">{announcement}</span>
</section>
