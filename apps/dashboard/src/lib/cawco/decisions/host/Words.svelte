<!--
  A page's words, each `cawco:` reference in them drawn as the dashboard
  draws it (Reference.svelte), each link to the web as a reply draws one
  (WebLink) and every other character as written (words.ts). `still`: in a
  control that is pressed for itself (an option's chip), a reference stands
  as its face alone and a link as its label, the press the control's.
-->
<script lang="ts">
  import WebLink from "../../WebLink.svelte";
  import Reference from "./Reference.svelte";
  import { runsOf } from "./words";

  let { text, still = false }: { text: string; still?: boolean } = $props();

  const runs = $derived(runsOf(text));
</script>

{#each runs as run, at (at)}{#if "href" in run}<Reference
      href={run.href}
      label={run.label}
      {still}
    />{:else if "text" in run}{run.text}{:else if still}{run.label}{:else}<WebLink
      href={run.web}
      label={run.label}
    />{/if}{/each}
