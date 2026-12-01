<script lang="ts">
  /**
   * Shape "Scope first": Tune on the Controls face, the reach chosen before
   * the values. A click on the drawing puts the element at the face's head
   * with This line or Every use (TuneScope; a newly clicked element starts
   * on This line), and the stage outlines what that moves at once; every
   * drag then previews exactly that reach. The values stand under it as an
   * inspector (TuneInspector); a value the chosen scope can't write stands
   * sunk with its reason under it. The foot counts every change waiting on
   * any element and keeps them all (TuneFoot).
   */
  import type { Snippet } from "svelte";
  import type { BoxSide } from "./TuneInspector.svelte";
  import TuneInspector from "./TuneInspector.svelte";
  import TuneScope from "./TuneScope.svelte";
  import TuneStop from "./TuneStop.svelte";
  import {
    changedOf,
    isStop,
    type Reach,
    reachOf,
    type Scope,
    type Tuned,
    type TunedElement,
    type TuneValue,
  } from "./tune";

  let {
    element,
    tuned,
    side = $bindable("padX"),
    moves: scope,
    grid = null,
    foot,
    onscope,
    onchange,
    onreset,
    onpreview,
    onask,
  }: {
    element: TunedElement | null;
    tuned: Tuned;
    side?: BoxSide;
    /** What a change moves: this line or every use. */
    moves: Scope;
    grid?: string | null;
    /** The face's foot: the changes waiting on every element, and Keep. */
    foot: Snippet;
    onscope: (next: Scope) => void;
    onchange: (value: TuneValue, to: number) => void;
    onreset: (value: TuneValue) => void;
    onpreview?: (value: TuneValue, step: number | null) => void;
    onask: (value: TuneValue) => void;
  } = $props();

  /** The widest reach at a scope among his changes, else among the element's values. */
  const widest = (at: Scope): Reach | null => {
    if (!element) {
      return null;
    }
    const changed = changedOf(element, tuned);
    const pool = changed.length > 0 ? changed : element.values;
    return (
      pool
        .map((value) => reachOf(value, at))
        .filter((one): one is Reach => !isStop(one))
        .toSorted((a, b) => b.files - a.files)[0] ?? null
    );
  };
  const single = $derived(
    element !== null &&
      changedOf(element, tuned).length > 0 &&
      changedOf(element, tuned).every((value) => value.one === "same")
  );
</script>

<div class="flex min-h-0 min-w-0 flex-col gap-space-4" data-slot="tune-face">
  {#if element}
    <header class="flex min-w-0 flex-col gap-space-3">
      <div class="flex min-w-0 flex-wrap items-baseline gap-x-space-2">
        <h3
          class="m-0 min-w-0 type-label text-ink-strong"
          title={element.stamp}
        >
          {element.name}
        </h3>
      </div>
      <TuneScope
        every={widest("every")}
        line={widest("one")}
        moves={scope}
        {onscope}
        {single}
      />
    </header>
    <div class="min-h-0 overflow-y-auto">
      <TuneInspector
        bind:side
        blocked={(value) => isStop(reachOf(value, scope))}
        {element}
        {grid}
        hasBelow={(value) => isStop(reachOf(value, scope))}
        {onchange}
        {onpreview}
        {onreset}
        {tuned}
      >
        {#snippet below(value)}
          {@const at = reachOf(value, scope)}
          {#if isStop(at)}
            <TuneStop
              onask={() => onask(value)}
              onscope={() => onscope(scope === "one" ? "every" : "one")}
              stop={at}
            />
          {/if}
        {/snippet}
      </TuneInspector>
    </div>
  {:else}
    <p class="m-0 py-space-5 text-center type-body text-ink-muted">
      Click anything on the drawing to tune it.
    </p>
  {/if}
  {@render foot()}
</div>
