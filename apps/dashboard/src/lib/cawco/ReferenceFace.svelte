<script lang="ts">
  /**
   * Every reference chip (`[label](cawco:<kind>/<id>)`, core references.ts)
   * as the kit's chip (ui/chip `Chip`, `inline`): its mark in the lead, its
   * words as the name, its state in the trail, on the element its caller
   * asks for (a button, a link, or a span inside a control pressed for
   * itself). It reads no fleet: the dashboard's chips hand it what they read
   * of the store, and a page of another origin (a decision page's words)
   * what its host said of the reference (core reference-faces.ts), so a
   * reference looks one way wherever it is drawn.
   *
   * The mark is `glyph` tinted by `tone`, or a session's harness's live
   * mark (`agent`, ui/agent-mark, bare: the chip is its tile), or `mark`
   * drawn whole in the lead's box.
   */
  import type { SessionMarkState } from "@cawco/core/reference-faces";
  import type { Component, Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";
  import { AgentMark } from "#lib/components/ui/agent-mark/index.js";
  import { Chip } from "#lib/components/ui/chip/index.js";
  import { cn } from "#lib/utils.js";

  let {
    ref = $bindable(),
    as = "button",
    words,
    state = null,
    stateClass = "text-tx-2",
    glyph: Glyph,
    tone = "text-tx-2",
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
    /** Its state after its words (a task's stage); none: nothing. */
    state?: string | null;
    /** The classes its state takes. */
    stateClass?: string;
    glyph?: Component<{ class?: string }>;
    /** The glyph's colour, a text utility. */
    tone?: string;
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
    <Glyph class={cn("block size-full", tone)} />
  {/if}
{/snippet}

{#snippet stateWords()}
  <span data-slot="state" class={stateClass}>{state}</span>
{/snippet}

<Chip
  {as}
  lead={mark || agent || Glyph ? leadMark : undefined}
  name={words}
  trail={state ? stateWords : undefined}
  variant="inline"
  bind:ref
  {...rest}
/>
