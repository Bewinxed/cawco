<script lang="ts">
  /**
   * The chip every reference to a place in an artifact is drawn as (an
   * artifact's, a spot an update changed, a decision card's, a pin's): the
   * inline chip (ui/chip `inline`) with its mark and its words, which opens
   * `artifact` at `at` when pressed (reference-open.svelte.ts), and the
   * press the hub refused said beside it, kept through a reload under
   * `refKey`, with Try again.
   *
   * Its mark is `glyph` in the row mark's box, or `mark`
   * drawn whole.
   */
  import type { ReferenceStanding } from "@cawco/core/reference-faces";
  import type { Component, Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";
  import type { OpenAt } from "./artifact-names.svelte";
  import ReferenceFace from "./ReferenceFace.svelte";
  import RowFault from "./RowFault.svelte";
  import { openReference } from "./reference-open.svelte";
  import { refusals } from "./refusals.svelte";
  import { sessionHere } from "./session-here";

  let {
    artifact,
    at,
    refKey,
    words,
    glyph: Glyph,
    mark,
    onpress,
    href,
    ref = $bindable(),
    ...rest
  }: Omit<HTMLAttributes<HTMLElement>, "onclick"> & {
    /**
     * Where it goes, where the surface it stands on has its own way to the
     * place (a task's sheet: the card in Decisions, sheet-cards.ts): a link,
     * on the first press, with nothing to refuse.
     */
    href?: string;
    /** The artifact it opens; nothing happens on a press while it is unknown. */
    artifact: string | undefined;
    at: OpenAt;
    /** Where its refusal is kept (refusals.svelte.ts). */
    refKey: string;
    words: string;
    glyph?: Component;
    mark?: Snippet;
    /** How what it names stands, in the chip's status slot. */
    standing?: ReferenceStanding | null;
    /** Runs as it is pressed, before the artifact opens. */
    onpress?: () => void;
    ref?: HTMLElement;
  } = $props();
  const here = sessionHere();

  async function press(): Promise<void> {
    if (!artifact) {
      return;
    }
    const key = refKey;
    const refused = await openReference(artifact, at, here?.());
    if (refused) {
      refusals.set(key, { reason: refused });
    } else {
      refusals.delete(key);
    }
  }
</script>

{#if href}
  <ReferenceFace
    {...rest}
    as="a"
    glyph={Glyph}
    {href}
    {mark}
    onclick={() => onpress?.()}
    {words}
  />
{:else}
  <ReferenceFace
    data-opens-artifact={artifact}
    glyph={Glyph}
    {mark}
    onclick={() => {
      onpress?.();
      return press();
    }}
    type="button"
    {words}
    {...rest}
    bind:ref
  />
  <!-- A press the hub refused, said beside the chip in the sentence it
       stands in, with Try again. -->
  <RowFault
    again={press}
    inline
    class="max-w-full"
    data-reference-refused
    reason={refusals.reason(refKey)}
  />
{/if}
