<script lang="ts">
  /**
   * A task, a to-do, a plan, a step, a routine, a project or a machine named in written words (`[label](cawco:<kind>/<id>)`,
   * core references.ts), drawn as its chip: the inline chip (ui/chip
   * `inline`) in its kind's look (reference-looks.ts, the one place a kind's
   * look is written), its name as the dashboard reads it now
   * (reference-things.svelte.ts), else the written label, and its state.
   * Its whole name and state are its accessible name.
   *
   * Resting a mouse on it peeks it under it after `--duration-slow`: its name,
   * its state and its facts (the floating tag recipe, as a pin's chip
   * peeks). Pressed in a conversation, a task or a to-do stands beside it
   * (the conversation's side card, or on a phone its sheet), the
   * conversation staying on screen; elsewhere it opens where the thing
   * lives: its page, its project at the task or to-do, the session's plan
   * at the step, the machines (reference-open.svelte.ts `openThing`).
   *
   * What finished work made outside CawCo (a commit, a pull or merge
   * request, an issue, a sent message, a release; core linked.ts) is the
   * same chip, connected to where it lives: its state is the hub's live
   * read, a press opens it there, and a chevron at its end opens its kind's
   * acts (LinkedActs), what became of one said beside it.
   */
  import { Portal } from "bits-ui";
  import { tipBubbleVariants } from "#lib/components/ui/tooltip/index.js";
  import { numberOf } from "#lib/platform/motion/curves.svelte.js";
  import { cn } from "#lib/utils.js";
  import { chipPeek } from "./chip-peek.svelte";
  import LinkedActs from "./LinkedActs.svelte";
  import type { ElementProps } from "./markdown-fleet";
  import ReferenceFace, { referenceChipClass } from "./ReferenceFace.svelte";
  import { markLook, REFERENCE_LOOKS } from "./reference-looks";
  import { openThing } from "./reference-open.svelte";
  import { isThingKind, thingNamed } from "./reference-things.svelte";
  import { besideHere } from "./tasks/beside-here";

  let { id, kind, label = "" }: ElementProps = $props();

  // The registry draws this element for a thing's kind alone (references.ts `thing`).
  const thing = $derived(isThingKind(kind) ? thingNamed(kind, id) : null);
  const look = $derived(isThingKind(kind) ? REFERENCE_LOOKS[kind] : null);
  const mark = $derived(look?.mark ? markLook(look.mark) : null);
  const words = $derived(thing?.label || label);
  const name = $derived(thing?.state ? `${words}, ${thing.state}` : words);

  /** The conversation it stands in, which a task or a to-do stands beside. */
  const beside = besideHere();

  let chip = $state<HTMLButtonElement>();
  /** Its acts' menu stands open: the peek gives way to it. */
  let acting = $state(false);
  /** What became of its last act, said beside it; null: nothing to say. */
  let said = $state<{ words: string; failed: boolean } | null>(null);
  const linked = $derived(thing?.linked);
  // Inside the viewport: a chip near its end side peeks back from it.
  const peek = chipPeek(
    () => chip,
    () => !!thing,
    (r) => {
      const room = 70 * (numberOf("--spacing-space-1") || 4);
      const inset = numberOf("--spacing-space-2") || 8;
      return {
        x: Math.max(inset, Math.min(r.left, innerWidth - room - inset)),
        y: r.bottom,
      };
    }
  );
</script>

{#if look && linked}<span
    class={cn(
      referenceChipClass(true),
      "pe-(--chip-room) can-hover:has-[[data-slot=open]:hover]:bg-ui"
    )}
    data-linked-state={linked.view.state}
    data-reference-chip={kind}
    data-reference-id={id}
    ><button
      aria-label={name}
      class="inline-flex min-w-0 items-center gap-space-1 rounded-inherit [&>[data-slot=label]]:max-w-ch-32 [&>[data-slot=label]]:min-w-0 [&>[data-slot=label]]:overflow-clip [&>[data-slot=label]]:text-ellipsis pressable"
      data-slot="open"
      onblur={peek.leave}
      onclick={() => {
        peek.leave();
        if (thing) {
          openThing(thing, beside?.());
        }
      }}
      onpointerenter={peek.rest}
      onpointerleave={peek.leave}
      type="button"
      bind:this={chip}
    >
      <ReferenceFace
        agent={mark?.agent}
        glyph={mark?.glyph}
        state={thing?.state}
        stateClass={linked.view.state === "failed" ? "text-danger" : look.state}
        tone={mark?.tone}
        {words}
      />
    </button><LinkedActs
      maker={linked.maker}
      onsaid={(next) => {
        said = next;
      }}
      view={linked.view}
      bind:open={acting}
    /></span
  >{#if said}<span
      class={cn(
        "ms-space-1 type-meta",
        said.failed ? "text-danger" : "text-tx-2"
      )}
      data-slot="linked-said"
      role="status">{said.words}</span
    >{/if}{:else if look}<button
    aria-label={name}
    class={referenceChipClass(!!look.mark)}
    data-reference-chip={kind}
    data-reference-id={id}
    onblur={peek.leave}
    onclick={() => {
      peek.leave();
      if (thing) {
        openThing(thing, beside?.());
      }
    }}
    onpointerenter={peek.rest}
    onpointerleave={peek.leave}
    type="button"
    bind:this={chip}
  >
    <ReferenceFace
      agent={mark?.agent}
      glyph={mark?.glyph}
      state={thing?.state}
      stateClass={look.state}
      tone={mark?.tone}
      {words}
    />
  </button>{/if}<Portal>
  {#if peek.at && thing && !acting}
    <!-- The viewport is its room: a transcript's rows clip what stands inside them. -->
    <div
      class="pointer-events-none fixed inset-0 z-(--layer-float)"
      data-slot="reference-peek"
    >
      <div
        aria-hidden="true"
        class={tipBubbleVariants({
          class:
            "absolute start-(--peek-x) top-(--peek-y) flex flex-col gap-space-1 max-w-70 mt-space-1 px-space-2 py-space-1 motion-safe:animate-fade-in motion-safe:anim-dur-fast",
        })}
        style:--peek-x="{peek.at.x}px"
        style:--peek-y="{peek.at.y}px"
      >
        <span class="type-label text-tx text-pretty wrap-anywhere"
          >{thing.label}</span
        >
        {#if thing.state}
          <span class="type-meta text-tx-2">{thing.state}</span>
        {/if}
        {#each thing.peek as line, at (at)}
          <span
            class="type-meta text-tx-2 line-clamp-2 text-pretty wrap-anywhere"
            >{line}</span
          >
        {/each}
      </div>
    </div>
  {/if}
</Portal>
