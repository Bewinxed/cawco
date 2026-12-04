<script lang="ts" module>
  import { chipVariants } from "#lib/components/ui/chip/index.js";

  /**
   * The inline chip (ui/chip `inline`) a reference's face stands on: its
   * start pad is a mark's (the room round the mark, ui/chip `--chip-room`),
   * so a face with no mark takes a word's pad there.
   */
  export const referenceChipClass = (marked: boolean): string =>
    chipVariants({
      variant: "inline",
      class: marked ? undefined : "ps-space-2",
    });
</script>

<script lang="ts">
  /**
   * What every reference chip shows (`[label](cawco:<kind>/<id>)`, core
   * references.ts), inside the chip it stands on ({@link referenceChipClass}):
   * its mark in the chip's mark box, its words, and its state after them.
   * It reads no fleet: the dashboard's chips hand it what they read of the
   * store, and a page of another origin (a decision page's words) what its
   * host said of the reference (core reference-faces.ts), so a reference
   * looks one way wherever it is drawn.
   *
   * The mark is `glyph` tinted by `tone`, or a session's harness's live
   * mark (`agent`, ui/agent-mark, bare: the chip is its tile), or `mark`
   * drawn whole in that box. The box is the chip's mark size (ui/chip
   * `--chip-mark`), with as much room above, below and before it.
   */
  import type { SessionMarkState } from "@cawco/core/reference-faces";
  import type { Component, Snippet } from "svelte";
  import { AgentMark } from "#lib/components/ui/agent-mark/index.js";
  import { cn } from "#lib/utils.js";

  let {
    words,
    state = null,
    stateClass = "text-tx-2",
    glyph: Glyph,
    tone = "text-tx-2",
    agent,
    mark,
  }: {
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

{#if mark || agent || Glyph}
  <span
    data-slot="mark"
    aria-hidden="true"
    class={cn("grid size-(--chip-mark) flex-none place-items-center", tone)}
    data-box
  >
    {#if mark}
      {@render mark()}
    {:else if agent}
      <AgentMark
        agent={agent.agent ?? ""}
        bare
        size="dot"
        state={agent.state}
      />
    {:else if Glyph}
      <Glyph class="block size-full" />
    {/if}
  </span>
{/if}
<span data-slot="label">{words}</span>
{#if state}
  <span data-slot="state" class={cn("flex-none", stateClass)}>{state}</span>
{/if}
