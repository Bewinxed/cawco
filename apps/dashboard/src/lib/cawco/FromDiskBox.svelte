<script lang="ts">
  import { projectEndWords } from "@cawco/core/words/project-ends";
  import { Checkbox } from "#lib/components/ui/checkbox/index.js";
  /**
   * A delete's one choice, said the same wherever a project is deleted (its
   * tray under the head or its row in the rail, a row of Forgotten
   * projects): "Also delete its files on disk" (or, with no checkout CawCo
   * made on any machine, "Also delete its sessions' transcripts"), and under
   * it what that box decides. Checked: each checkout CawCo made, which goes,
   * its machine over its path (read from the path's end, as Project details
   * lists places) and, where a live project's wider folder holds it, that
   * project named as losing those files too (core place-nesting.ts); then
   * each checkout the person named, under "Stays on disk"; then that its
   * sessions' transcripts go too. Unchecked: that the transcripts stay,
   * where a machine may list them again as sessions with no project.
   */
  import { Unfold } from "#lib/components/ui/collapsible/index.js";

  interface Place {
    machine: string;
    /** CawCo made its folder: the box removes it. Else it stays on disk. */
    made: boolean;
    path: string;
    within: readonly string[];
  }

  let {
    checked,
    disabled = false,
    places,
    onchange,
  }: {
    checked: boolean;
    /** The delete was pressed: the box holds what was chosen. */
    disabled?: boolean;
    /** Each checkout, by its machine's name, with the names of the live projects whose folder holds it. */
    places: Place[];
    onchange: (on: boolean) => void;
  } = $props();

  const removed = $derived(places.filter((place) => place.made));
  const kept = $derived(places.filter((place) => !place.made));
</script>

{#snippet listed(each: Place[])}
  <ul
    class="kit-edge-fade-block fade-len-row fold-flat m-0 flex max-h-dvh-16 min-w-0 list-none flex-col gap-items overflow-y-auto p-0"
  >
    {#each each as place (`${place.machine}\0${place.path}`)}
      <li class="flex min-w-0 flex-col gap-inside">
        <span class="type-label text-tx">{place.machine}</span>
        <!-- The path reads from its end: the folder's tail stays when
             it is cut, and one that fits starts under its machine's
             name (the end of a right-to-left line). -->
        <span
          class="dir-rtl type-meta truncate text-end text-tx-2"
          title={place.path}><bdi>{place.path}</bdi></span
        >
        {#if place.made && place.within.length > 0}
          <span class="type-meta text-pretty text-tx-2"
            >{projectEndWords.within(place.within)}</span
          >
        {/if}
      </li>
    {/each}
  </ul>
{/snippet}

<!-- What the box decides stands under its words, from where they start
     (`--box-indent`: the box and its gap). -->
<div data-from-disk class="grid min-w-0 grid-cols-1 gap-items">
  <label
    class="mark-line flex min-w-0 items-center gap-items type-label text-tx data-disabled:text-tx-2"
    data-disabled={disabled || undefined}
  >
    <Checkbox
      data-box
      {checked}
      {disabled}
      onCheckedChange={(on) => onchange(on === true)}
    />
    <!-- What the box removes, named from what the project holds: its files
         where CawCo made a checkout of it, else only its sessions'
         transcripts. -->
    <span class="min-w-0"
      >{removed.length > 0
        ? projectEndWords.fromDisk
        : projectEndWords.transcriptsOnly}</span
    >
  </label>
  {#key checked}
    <Unfold goesOut={false}
      ><div class="grid min-w-0 grid-cols-1 gap-items ps-icon-text">
        {#if checked && removed.length > 0}
          {@render listed(removed)}
        {/if}
        {#if checked && kept.length > 0}
          <div class="grid min-w-0 grid-cols-1 gap-items" data-stays>
            <span class="type-label text-tx">{projectEndWords.staysOnDisk}</span
            >
            {@render listed(kept)}
          </div>
        {/if}
        {#if !checked}
          <p class="m-0 min-w-0 type-meta text-pretty text-tx-2">
            {projectEndWords.transcriptsStay}
          </p>
        {:else if removed.length > 0}
          <p class="m-0 min-w-0 type-meta text-pretty text-tx-2">
            {projectEndWords.transcriptsGo}
          </p>
        {/if}
      </div></Unfold
    >
  {/key}
</div>
