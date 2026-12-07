<script lang="ts">
  /**
   * What a work item made, drawn under its report's outcome wherever the
   * report reaches the person (a delegate's card in its parent's
   * transcript, an attempt on its task): first what lives in CawCo, in
   * place at the card's full width (its landed commit's change, each
   * artifact it named, live), then one chip for each thing it made
   * elsewhere (core linked.ts): a commit, a pull or merge request, an issue,
   * a sent message, a release, each with its live state, a press that opens
   * it where it lives, and its kind's acts. A chip adds to what is drawn in
   * place and never stands for it: a commit is its change and its chip.
   * Nothing is drawn until the hub has said what it made.
   */
  import { parseReference } from "@cawco/core/references";
  import type { Snippet } from "svelte";
  import LandedDiff from "./LandedDiff.svelte";
  import { madeOf } from "./reference-things.svelte";
  import ThingReference from "./ThingReference.svelte";
  import ArtifactStage from "./tasks/stage/ArtifactStage.svelte";

  let {
    item,
    chips: chipped = true,
    stage,
  }: {
    /** The work item whose made things these are. */
    item: string;
    /** Whether its chips are drawn here: a report whose words name them (its `Made:` list) draws them there. */
    chips?: boolean;
    /** How an artifact is drawn; none: its live stage (ArtifactStage), as the artifact panel draws it. */
    stage?: Snippet<[artifact: string]>;
  } = $props();

  const made = $derived(madeOf(item));
  const chips = $derived(
    (made?.links ?? []).flatMap((view) => {
      const reference = parseReference(view.href);
      return reference
        ? [
            {
              id: reference.id,
              kind: view.kind,
              label: view.title,
              href: view.href,
            },
          ]
        : [];
    })
  );
</script>

{#if made && (made.artifacts.length > 0 || made.diff || (chipped && chips.length > 0))}
  <div class="flex min-w-0 flex-col gap-space-3" data-slot="report-made">
    {#if made.diff}
      <LandedDiff {item} />
    {/if}
    {#each made.artifacts as artifact (artifact)}
      <div class="flex h-100 min-w-0 flex-col" data-slot="made-artifact">
        {#if stage}
          {@render stage(artifact)}
        {:else}
          <ArtifactStage artifactId={artifact} />
        {/if}
      </div>
    {/each}
    {#if chipped && chips.length > 0}
      <p class="m-0 flex flex-wrap gap-x-space-3 gap-y-space-2 type-body">
        {#each chips as chip (chip.href)}
          <ThingReference id={chip.id} kind={chip.kind} label={chip.label} />
        {/each}
      </p>
    {/if}
  </div>
{/if}
