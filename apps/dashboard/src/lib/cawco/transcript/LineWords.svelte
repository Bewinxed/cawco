<script lang="ts">
  /**
   * What an agent wrote, said in one line of a transcript's row: its words
   * bare of markup, and each `cawco:` reference in them as its chip, as the
   * words drawn whole have it (references.ts). The chips stand over a row
   * whose whole line is its disclosure (Peer), so each is pressed for itself.
   */
  import { referenceRuns } from "@cawco/core/reference-faces";
  import NamedThing from "../NamedThing.svelte";
  import { bareWords } from "./present";

  let {
    source,
  }: {
    /** The line, as written. */
    source: string;
  } = $props();
</script>

{#each referenceRuns(source) as run, i (i)}{#if "href" in run}<span
      class="relative z-1"
      ><NamedThing href={run.href} label={run.label} /></span
    >{:else}{bareWords("web" in run ? run.label : run.text)}{/if}{/each}
