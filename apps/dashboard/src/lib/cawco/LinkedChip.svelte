<script lang="ts">
  /**
   * What finished work made outside CawCo, drawn as its reference's chip
   * (ThingReference; core linked.ts): the inline chip led by the mark of the
   * place it lives (GitHub's, GitLab's, X's: ProviderLogo), else its kind's
   * glyph, then its title and its live state. A press opens it where it
   * lives; the chevron at its end opens its menu (LinkedActs); resting a
   * mouse on it peeks its card (LinkedCard) after `--duration-slow`
   * (chip-peek.svelte.ts), which stays while the pointer goes over to it and
   * takes the card's own presses. What became of an act is said beside it.
   */
  import type { LinkedView } from "@cawco/core/linked";
  import { Portal } from "bits-ui";
  import ProviderLogo, {
    hasProviderLogo,
  } from "#lib/components/features/ProviderLogo.svelte";
  import { dur, numberOf } from "#lib/platform/motion/curves.svelte.js";
  import { cn } from "#lib/utils.js";
  import { chipPeek } from "./chip-peek.svelte";
  import LinkedActs from "./LinkedActs.svelte";
  import LinkedCard from "./LinkedCard.svelte";
  import { LinkedActions } from "./linked-actions.svelte";
  import ReferenceFace, { referenceChipClass } from "./ReferenceFace.svelte";
  import type { GlyphLook } from "./reference-looks";

  let {
    view,
    maker,
    words,
    name,
    stateWords,
    glyph,
    stateClass,
    onopen,
    kind,
    id,
  }: {
    view: LinkedView;
    /** The session that made it. */
    maker: string;
    words: string;
    /** Its whole name and state, its accessible name. */
    name: string;
    stateWords: string | null;
    /** Its kind's glyph, where its place has no mark. */
    glyph: GlyphLook | null;
    stateClass: string;
    /** A press on it: it opens where it lives. */
    onopen: () => void;
    kind: string;
    id: string;
  } = $props();

  const actions = new LinkedActions(
    () => view,
    () => maker
  );
  const placed = $derived(
    view.place && hasProviderLogo(view.place) ? view.place : null
  );

  let chip = $state<HTMLButtonElement>();
  /** The card's room across: where a chip near the viewport's end peeks back from. */
  const peek = chipPeek(
    () => chip,
    () => true,
    (r) => {
      const room = 80 * (numberOf("--spacing-space-1") || 4);
      const inset = numberOf("--spacing-space-2") || 8;
      return {
        x: Math.max(inset, Math.min(r.left, innerWidth - room - inset)),
        y: r.bottom,
      };
    }
  );

  /** The pointer is over the card: it stays. */
  let onCard = false;
  let leaving: ReturnType<typeof setTimeout> | undefined;
  $effect(() => () => clearTimeout(leaving));
  /** The pointer left the chip or the card: the card goes, unless it went over to the other first. */
  function leaveSoon(): void {
    clearTimeout(leaving);
    leaving = setTimeout(() => {
      if (!onCard) {
        peek.leave();
      }
    }, dur("--duration-fast"));
  }
</script>

{#snippet placeMark()}
  {#if placed}
    <ProviderLogo provider={placed} size="fill" />
  {/if}
{/snippet}

<span
  class={cn(
    referenceChipClass(true),
    "pe-(--chip-room) can-hover:has-[[data-slot=open]:hover]:bg-ui"
  )}
  data-linked-place={view.place}
  data-linked-state={view.state}
  data-reference-chip={kind}
  data-reference-id={id}
  ><button
    aria-label={name}
    class="inline-flex min-w-0 items-center gap-space-1 rounded-inherit [&>[data-slot=label]]:max-w-ch-32 [&>[data-slot=label]]:min-w-0 [&>[data-slot=label]]:overflow-clip [&>[data-slot=label]]:text-ellipsis pressable"
    data-slot="open"
    onblur={leaveSoon}
    onclick={() => {
      peek.leave();
      onopen();
    }}
    onpointerenter={() => {
      clearTimeout(leaving);
      peek.rest();
    }}
    onpointerleave={leaveSoon}
    type="button"
    bind:this={chip}
  >
    <ReferenceFace
      glyph={placed ? undefined : glyph?.glyph}
      mark={placed ? placeMark : undefined}
      state={stateWords}
      {stateClass}
      tone={glyph?.tone}
      {words}
    />
  </button><LinkedActs {actions} {view} /></span
>{#if actions.said}<span
    class={cn(
      "ms-space-1 type-meta",
      actions.said.failed ? "text-danger" : "text-tx-2"
    )}
    data-slot="linked-said"
    role="status">{actions.said.words}</span
  >{/if}<Portal>
  {#if peek.at && !actions.open}
    <!-- The viewport is its room: a transcript's rows clip what stands inside them. -->
    <div
      class="fixed start-(--peek-x) top-(--peek-y) z-(--layer-float) pt-space-1"
      data-slot="reference-peek"
      onpointerenter={() => {
        onCard = true;
        clearTimeout(leaving);
      }}
      onpointerleave={() => {
        onCard = false;
        leaveSoon();
      }}
      role="presentation"
      style:--peek-x="{peek.at.x}px"
      style:--peek-y="{peek.at.y}px"
    >
      <LinkedCard {actions} glyph={glyph?.glyph} {view} />
    </div>
  {/if}
</Portal>
