<script lang="ts">
  import type { Snippet } from "svelte";
  /**
   * A labelled control: the label above, then one line under it that says
   * the hint, a caution, or the problem. The three share that line's box and
   * cross-fade in it over --duration-fast as they take turns, its height
   * following the words; the line folds open and shut when there is
   * something, or nothing, to say.
   */
  import { Unfold } from "#lib/components/ui/collapsible/index.js";
  import { crossIn, crossOut } from "#lib/platform/motion/curves.svelte.js";
  import { morph } from "#lib/platform/motion/morph.svelte.js";

  let {
    id,
    label,
    hint,
    problem,
    warn,
    children,
  }: {
    /** The control's id; the label points at it. */
    id: string;
    label: string;
    hint?: Snippet | string;
    problem?: string;
    /** A caution that is not a refusal. */
    warn?: Snippet;
    children: Snippet;
  } = $props();
</script>

<div data-slot="field-field" class="flex flex-col gap-inside min-w-0">
  <label data-field-label class="type-meta text-tx-2" for={id}>{label}</label>
  {@render children()}
  {#if problem || warn || hint}
    <Unfold
      ><div class="relative flex flex-col" {@attach morph()}>
        {#if problem}
          <span
            data-slot="field-problem"
            class="max-w-measure type-meta text-danger"
            in:crossIn
            out:crossOut>{problem}</span
          >
        {:else if warn}
          <span
            class="max-w-measure type-meta text-caution"
            in:crossIn
            out:crossOut>{@render warn()}</span
          >
        {:else if typeof hint === "string"}
          <span
            data-slot="hint"
            class="max-w-measure type-meta text-pretty text-tx-2"
            in:crossIn
            out:crossOut>{hint}</span
          >
        {:else if hint}
          <span
            data-slot="hint"
            class="max-w-measure type-meta text-pretty text-tx-2"
            in:crossIn
            out:crossOut>{@render hint()}</span
          >
        {/if}
      </div></Unfold
    >
  {/if}
</div>
