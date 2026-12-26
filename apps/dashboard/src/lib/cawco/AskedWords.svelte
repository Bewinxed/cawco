<script lang="ts">
  /**
   * A question's words where they are drawn large enough to press: as its
   * asker wrote them, each `cawco:` reference in them its kind's chip, the
   * one markdown draws (the fleet's `referenceOf`, markdown-fleet.ts), and
   * each link to the web a link (WebLink), so what the question names reads
   * and opens as it does in what is said around it. On one line, or as a name read out, a question is its plain
   * words (core reference-faces.ts `plainReferences`).
   */
  import { referenceRuns } from "@cawco/core/reference-faces";
  import { markdownFleetHere, plainReferenceOf } from "./markdown-fleet";
  import WebLink from "./WebLink.svelte";

  let { text }: { text: string } = $props();

  const fleet = markdownFleetHere();
  const runs = $derived(
    referenceRuns(text).map((run) =>
      "href" in run
        ? {
            ...run,
            drawn: (fleet()?.referenceOf ?? plainReferenceOf)(run.href),
          }
        : run
    )
  );
</script>

{#each runs as run, i (i)}{#if "text" in run}{run.text}{:else if "web" in run}<WebLink
      href={run.web}
      label={run.label}
    />{:else if run.drawn.draw === "element"}<run.drawn.element
      at={run.drawn.at}
      id={run.drawn.id}
      kind={run.drawn.kind}
      label={run.label}
    />{:else}{run.label}{/if}{/each}
