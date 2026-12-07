<script lang="ts">
  /**
   * A linked result's card (core linked.ts): what its chip peeks when a
   * mouse rests on it (ThingReference, chip-peek.svelte.ts), on the kit's
   * floating surface. Its place's mark and its title; its facts (its number
   * or short hash, who made it, when, its state); then what its kind says
   * beyond the chip: a commit's change file by file, a pull request's checks
   * and reviewers; why its state could not be read, when it was not; and its
   * acts, the chip's menu's own (linked-actions.svelte.ts), each a ghost
   * button with its glyph. An act that asks first opens the chip's menu at
   * its question.
   */
  import type { LinkedView } from "@cawco/core/linked";
  import { linkedWords } from "@cawco/core/words/linked";
  import type { Component } from "svelte";
  import ProviderLogo, {
    hasProviderLogo,
  } from "#lib/components/features/ProviderLogo.svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import { Facts } from "#lib/components/ui/facts/index.js";
  import { floatingSurface } from "#lib/components/ui/popover/index.js";
  import { cn } from "#lib/utils.js";
  import { age } from "./find/find-rows";
  import {
    ACT_GLYPHS,
    actLabel,
    type LinkedActions,
  } from "./linked-actions.svelte";
  import { linkedFace } from "./linked-face";
  import { minute } from "./stores/clock.svelte";

  let {
    view,
    actions,
    glyph: Glyph,
    class: className,
  }: {
    view: LinkedView;
    /** Its acts, shared with its chip's menu. */
    actions: LinkedActions;
    /** Its kind's glyph, where its place has no mark. */
    glyph?: Component<{ class?: string }>;
    class?: string;
  } = $props();

  const words = linkedWords.card;
  const face = $derived(linkedFace(view));
  const placed = $derived(
    view.place && hasProviderLogo(view.place) ? view.place : null
  );
  /** How it is named beside its title: its number, else its short hash. */
  const named = $derived(view.ref ?? view.sha?.slice(0, 7) ?? null);
  const when = $derived(
    view.at === null ? null : words.when(age(view.at, minute.now))
  );
  /** The commit's peek line under its facts: what its state means. */
  const meaning = $derived(
    view.kind === "commit" && view.state !== "base"
      ? (face.peek[0] ?? null)
      : null
  );
</script>

<article
  class={cn(
    floatingSurface({
      class: "flex w-80 max-w-full flex-col gap-space-3 p-space-3",
    }),
    className
  )}
  data-side="bottom"
  data-slot="linked-card"
  data-state="open"
>
  <header class="flex min-w-0 items-start gap-space-2">
    <span
      aria-hidden="true"
      class="grid size-icon-md flex-none place-items-center text-tx-2"
    >
      {#if placed}
        <ProviderLogo provider={placed} size="fill" />
      {:else if Glyph}
        <Glyph class="block size-full" />
      {/if}
    </span>
    <h4
      class="m-0 min-w-0 type-label text-tx text-pretty line-clamp-2 wrap-anywhere"
    >
      {view.title}
    </h4>
  </header>
  <Facts
    facts={[
      named,
      view.author ? words.by(view.author) : null,
      when,
      face.state,
    ]}
  />
  {#if meaning}
    <p class="m-0 type-meta text-tx-2">{meaning}</p>
  {/if}
  {#if view.kind === "change-request" && (view.checks || view.reviewers.length > 0 || view.state)}
    <div class="flex flex-col gap-space-1 type-meta text-tx-2">
      {#if view.checks}
        <p
          class={cn(
            "m-0",
            view.checks === "failing" && "text-danger",
            view.checks === "passing" && "text-success"
          )}
        >
          {words.checks[view.checks]}
        </p>
      {/if}
      <p class="m-0">{words.reviewers(view.reviewers)}</p>
    </div>
  {/if}
  {#if view.files.length > 0}
    <section class="flex min-w-0 flex-col gap-space-1">
      <h5 class="m-0 type-meta text-tx-2">{words.files(view.files.length)}</h5>
      <ul class="m-0 flex list-none flex-col p-0">
        {#each view.files as file (file.path)}
          <li
            class="flex min-w-0 items-baseline gap-space-3"
            title={words.lines(file.added, file.removed)}
          >
            <span class="min-w-0 flex-1 truncate type-code text-tx"
              >{file.path}</span
            >
            {#if file.added !== null}
              <span class="flex-none type-code text-success">+{file.added}</span
              >
            {/if}
            {#if file.removed !== null}
              <span class="flex-none type-code text-danger"
                >−{file.removed}</span
              >
            {/if}
          </li>
        {/each}
      </ul>
    </section>
  {/if}
  {#if view.problem}
    <p class="m-0 type-meta text-caution">{linkedWords.unread(view.problem)}</p>
  {/if}
  <footer class="flex flex-wrap gap-space-1" data-slot="linked-card-acts">
    {#each view.acts as act (act)}
      <Button
        icon={act === "open" && placed ? undefined : ACT_GLYPHS[act]}
        label={act === "open" && placed ? undefined : actLabel(view, act)}
        onclick={() => actions.pick(act)}
        size="xs"
        tone="quiet"
        variant="ghost"
      >
        {#if act === "open" && placed}
          <ProviderLogo provider={placed} size="meta" />
          <span>{actLabel(view, act)}</span>
        {/if}
      </Button>
    {/each}
  </footer>
</article>
