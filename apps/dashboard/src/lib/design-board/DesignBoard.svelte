<script lang="ts">
  /**
   * CawCo's design system board: presents the system's structure rather than a
   * raw variable dump — Layer 1 primitive scales, Layer 2 semantic roles, then
   * the core kit components in their states, each drawn once, in the scheme
   * and at the width the graph's selectors set. Interactive
   * controls also show their first state forced into hover, focus, and pressed
   * via the stage's `cawco-<state>` classes.
   */
  import type { Snippet } from "svelte";
  import conversation from "#lib/cawco/transcript/Conversation.stories.js";
  import ConversationFrame from "#lib/cawco/transcript/conversation-frame.svelte";
  import { Switch } from "#lib/components/ui/switch/index.js";
  import { restOffscreen } from "#lib/platform/motion/rest.js";
  import Foundation from "./Foundation.svelte";
  import {
    type Family,
    type Frame,
    framesOf,
    GROUPS,
    titleOf,
  } from "./families.js";
  import { type Foundation as Group, ROLES, SCALES } from "./foundations.js";
  import "./guides.css";
  import { elevatedVariants } from "#lib/components/ui/elevated/index.js";

  /** The layout guides drawn over the kit's lead-grid pieces (guides.css). */
  let guides = $state(false);

  const FORCED = [
    { state: "hover", label: "hover" },
    { state: "focus-visible", label: "focus" },
    { state: "active", label: "pressed" },
  ] as const;

  /** What a person presses or types in: the element a forced state stands on. */
  const CONTROL =
    'button, a[href], input, textarea, select, [role="switch"], [role="checkbox"], [role="radio"], [tabindex]:not([tabindex="-1"])';

  /** Puts the stage's forced-state class on the frame's first control. */
  const forced = (state: string) => (node: HTMLElement) => {
    const control = node.querySelector(CONTROL);
    const name = `cawco-${state}`;
    control?.classList.add(name);
    return () => control?.classList.remove(name);
  };

  const cardOf = (family: Family) => ({
    family,
    title: titleOf(family),
    frames: framesOf(family),
  });

  /*
   * Every section stays mounted and is laid out at its real size from the
   * first paint, on screen or off (the owner's rule, 2026-11-25: no section's
   * height changes as it comes into view). Nothing is skipped: a section the
   * browser skipped off screen (`content-visibility: auto`) kept the height it
   * was last drawn at while its live content grew (the Transcript's pane,
   * drawn at 1098px and back in view at 1122px), and moved the board under
   * the reader as it came back. Its loops still rest off screen
   * (`restOffscreen`).
   */

  /** A section's anchor, from its title: what the index's links name. */
  const anchorOf = (title: string) =>
    `section-${title.toLowerCase().replaceAll(/[^a-z0-9]+/gu, "-")}`;

  const sections = GROUPS.map((group) => ({
    title: group.title,
    flowing: group.families.filter((one) => !one.wide).map(cardOf),
    wide: group.families.filter((one) => one.wide).map(cardOf),
  }));

  /**
   * A conversation as the transcript draws it: type in use, the reader's
   * run of turns on its surface, and the inline chips in both speakers'
   * words.
   */
  const TRANSCRIPT = "Transcript";

  /**
   * The board's index, in its own order: the foundations, then each group
   * of components, every link an anchor to its section. The board scrolls
   * in its own column beside it, so the index stays in view.
   */
  const INDEX = [
    {
      title: "Foundations",
      links: [TRANSCRIPT, ...[...ROLES, ...SCALES].map((one) => one.title)],
    },
    ...sections.map((section) => ({
      title: section.title,
      links: [...section.flowing, ...section.wide].map((one) => one.title),
    })),
  ];
</script>

<!-- A section's pane is a container only where what it holds asks its
     width (a foundation's views, `@phone:`): a container's subtree is styled
     again at every width it is laid out at, and all 39 sections were
     containers. -->
{#snippet shell(title: string, pane: Snippet, note?: string, major = false)}
  <section
    class={[
      "flex break-inside-avoid flex-col gap-items max-desk:scroll-mt-12",
      major ? "mb-sections" : "mb-groups",
    ]}
    aria-label={title}
    id={anchorOf(title)}
  >
    <header class="flex flex-col gap-inside">
      {#if major}
        <h2 class="type-title">{title}</h2>
      {:else}
        <h3 class="type-label">{title}</h3>
      {/if}
      {#if note}
        <p class="max-w-measure text-tx-2 type-body">{note}</p>
      {/if}
    </header>
    <!-- Out of view, its loops stop (`data-offscreen`, motion/rest.ts): the
         board holds every live state at once, and 228 loops ran in panes
         nobody saw (the owner's pin on the board's cost). A stacking context
         of its own (`isolate`), so a repaint of what moves in one pane (a
         loop in view) leaves every other pane's paint as it was cached: with
         every section laid out, each repaint of the board re-recorded them
         all (2.7 ms a repaint, 85 in a 6 s scroll, where a pane each made it
         0.95). -->
    <div
      data-board-pane
      {@attach restOffscreen}
      class={elevatedVariants({
        look: "panel",
        flush: true,
        class: "isolate",
      })}
    >
      <div
        class={[
          "flex min-w-0 flex-col gap-items p-inset text-tx",
          major && "@container",
        ]}
      >
        {@render pane()}
      </div>
    </div>
  </section>
{/snippet}

<!-- A story inside its decorators, outermost first (a stand-in hub). -->
{#snippet mount(frame: Frame, at = 0)}
  {const decorator = $derived(frame.decorators[at])}
  {#if decorator}
    {const { Component, props } = $derived(decorator())}
    <Component {...props}>{@render mount(frame, at + 1)}</Component>
  {:else}
    <frame.component {...frame.args} />
  {/if}
{/snippet}

{#snippet frames(one: ReturnType<typeof cardOf>)}
  <div class="flex flex-wrap items-start gap-groups">
    {#each one.frames as frame (frame.name)}
      <!-- The caption stands on its frame's start edge: the frame takes its
           content's own width (or the pane's, for a piece that fills it),
           never a wider box its content centres in, so a centred piece
           never leaves its caption standing apart (the owner's pin on the
           empty state: "why is it not aligned to anything?"). -->
      <figure
        class={[
          "flex max-w-full min-w-0 flex-col items-start gap-items",
          one.family.fill && "w-full",
        ]}
      >
        <div class={["max-w-full min-w-0", one.family.fill && "self-stretch"]}>
          {@render mount(frame)}
        </div>
        <figcaption class="text-tx-2 type-meta">
          {frame.label}
        </figcaption>
      </figure>
    {/each}
    {#if one.family.forced && one.frames[0]}
      {const first = $derived(one.frames[0])}
      {#each FORCED as force (force.state)}
        <figure class="flex max-w-full min-w-0 flex-col items-start gap-items">
          <div class="max-w-full min-w-0" {@attach forced(force.state)}>
            {@render mount(first)}
          </div>
          <figcaption class="text-tx-2 type-meta">
            {first.label}, {force.label}
          </figcaption>
        </figure>
      {/each}
    {/if}
  </div>
{/snippet}

{#snippet card(one: ReturnType<typeof cardOf>)}
  {#snippet pane()}
    {@render frames(one)}
  {/snippet}
  {@render shell(one.title, pane)}
{/snippet}

{#snippet foundationCard(one: Group)}
  {#snippet pane()}
    <Foundation foundation={one} />
  {/snippet}
  {@render shell(one.title, pane, one.note, true)}
{/snippet}

{#snippet foundations(groups: Group[])}
  {#each groups as one (one.title)}
    {@render foundationCard(one)}
  {/each}
{/snippet}

{#snippet index()}
  <ul class="flex flex-col gap-groups">
    {#each INDEX as group (group.title)}
      <li class="flex flex-col gap-inside">
        <p class="text-tx-2 type-meta">{group.title}</p>
        <ul class="flex flex-col">
          {#each group.links as title (title)}
            <li>
              <a
                class="block rounded-xs px-items py-inside text-tx-2 type-label hover:bg-ui hover:text-tx"
                href={`#${anchorOf(title)}`}>{title}</a
              >
            </li>
          {/each}
        </ul>
      </li>
    {/each}
  </ul>
{/snippet}

<div
  class="flex h-dvh ground-here text-tx"
  data-board
  data-guides={guides || undefined}
>
  <nav
    aria-label="Sections"
    class="h-dvh w-56 flex-none overflow-y-auto border-e border-ui px-inset fold-room-inset pt-(--stage-room,0px) max-desk:hidden"
  >
    <div class="pt-groups">{@render index()}</div>
  </nav>
  <div
    class="h-dvh min-w-0 flex-1 overflow-y-auto fold-room-0 scroll-pt-(--stage-room,0px) desk:pt-(--stage-room,0px)"
  >
    <div class="flex flex-col gap-sections p-inset">
      <!-- It runs up under the graph's floating head, so nothing scrolled
           shows between the two; a section an anchor names stops clear of
           both (`scroll-mt`, the head's room and this row's). -->
      <details
        class="sticky top-0 z-1 -mx-inset -mt-inset border-b border-ui ground-here px-inset pt-(--stage-room,0px) pb-items desk:hidden"
      >
        <summary class="pt-items type-label">Sections</summary>
        <div class="max-h-96 overflow-y-auto fold-room-0 pt-items">
          {@render index()}
        </div>
      </details>
      <header class="flex flex-wrap items-end justify-between gap-groups">
        <div class="flex flex-col gap-inside">
          <h1 class="type-kpi">CawCo design system</h1>
          <p class="text-tx-2 type-body">
            Semantic roles, shared scales, and core kit components in their
            states.
          </p>
        </div>
        <label class="flex items-center gap-items type-label">
          <Switch bind:checked={guides} />
          Layout guides
        </label>
      </header>

      {#snippet transcript()}
        <ConversationFrame {...conversation.args} />
      {/snippet}
      {@render shell(
        TRANSCRIPT,
        transcript,
        "A conversation as the transcript draws it: your messages on their run, the agent's words, code, a list, a table and the inline chips.",
        true
      )}

      {@render foundations(ROLES)}

      {@render foundations(SCALES)}

      <section class="flex flex-col gap-groups" aria-label="Core components">
        <header class="flex flex-col gap-inside">
          <h2 class="type-title">Core components</h2>
          <p class="text-tx-2 type-meta">
            The canonical UI kit primitives in their states, including subgrid
            Row, row-subgrid OptionTiles, Dialog, Fluid tabs, and Icon toggle.
          </p>
        </header>

        {#each sections as section (section.title)}
          <div class="flex flex-col gap-items">
            <h3 class="text-tx-2 type-label">{section.title}</h3>
            {#if section.flowing.length > 0}
              <div class="-mb-groups columns-phone gap-groups">
                {#each section.flowing as one (one.family.file)}
                  {@render card(one)}
                {/each}
              </div>
            {/if}
            {#each section.wide as one (one.family.file)}
              <div class="-mb-groups">{@render card(one)}</div>
            {/each}
          </div>
        {/each}
      </section>
    </div>
  </div>
</div>
