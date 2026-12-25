<script lang="ts">
  /**
   * Every reference chip (`[label](cawco:<kind>/<id>)`, core references.ts)
   * as the kit's chip (ui/chip `Chip`, `inline`): its mark in the lead, its
   * words as the name, how it stands in the trail, on the element its caller
   * asks for (a button, a link, or a span inside a control pressed for
   * itself). It reads no fleet: the dashboard's chips hand it what they read
   * of the store, and a page of another origin (a decision page's words)
   * what its host said of the reference (core reference-faces.ts), so a
   * reference looks one way wherever it is drawn.
   *
   * The mark is `glyph`, or a session's harness's live
   * mark (`agent`, ui/agent-mark, bare: the chip is its tile), or `mark`
   * drawn whole in the lead's box.
   */
  import type {
    ReferenceStanding,
    SessionMarkState,
  } from "@cawco/core/reference-faces";
  import type { Component, Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";
  import { AgentMark } from "#lib/components/ui/agent-mark/index.js";
  import { Chip } from "#lib/components/ui/chip/index.js";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import { Progress } from "#lib/components/ui/progress/index.js";

  import { HOW_INK } from "./reference-looks";

  let {
    ref = $bindable(),
    as = "button",
    words,
    standing = null,
    glyph: Glyph,
    agent,
    mark,
    ...rest
  }: HTMLAttributes<HTMLElement> & {
    ref?: HTMLElement;
    /** The element the chip is. */
    as?: "span" | "a" | "button";
    href?: string;
    type?: "button";
    words: string;
    /** How it stands, in the trail: a status glyph or a progress bar, its words kept for a screen reader, or what an update did to it, in a word; none: no trail. */
    standing?: ReferenceStanding | null;
    glyph?: Component<{ class?: string; "data-lead-glyph"?: boolean }>;
    /** A session's: its harness (null: the neutral mark) and what its mark plays. */
    agent?: { agent: string | null; state: SessionMarkState };
    mark?: Snippet;
  } = $props();
</script>

{#snippet leadMark()}
  {#if mark}
    {@render mark()}
  {:else if agent}
    <AgentMark agent={agent.agent ?? ""} bare size="dot" state={agent.state} />
  {:else if Glyph}
    <Glyph class="block size-full" data-lead-glyph />
  {/if}
{/snippet}

{#snippet standingMark()}
  {#if standing?.as === "glyph"}
    <LiveDot
      aria-hidden="true"
      status={standing.glyph}
      tone={standing.live ? "live" : undefined}
    />
    <span class="sr-only" data-slot="state">{standing.words}</span>
  {:else if standing?.as === "change"}
    <!-- A word: a pen, a plus and a bin there read as nothing (the owner's pin, 2026-12-25). -->
    <span data-slot="word"
      ><span class="type-meta {HOW_INK[standing.how]}" data-slot="state"
        >{standing.words}</span
      ></span
    >
  {:else if standing}
    <Progress
      aria-label={standing.words}
      max={standing.total}
      steps={standing.total}
      value={standing.done}
    />
  {/if}
{/snippet}

<Chip
  {as}
  lead={mark || agent || Glyph ? leadMark : undefined}
  name={words}
  trail={standing ? standingMark : undefined}
  variant="inline"
  bind:ref
  {...rest}
/>
