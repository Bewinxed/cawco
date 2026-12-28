<script lang="ts">
  /**
   * A permission's summary, as every place it is approved from draws it, in
   * the type it stands in. Over a command it is a sentence, with the code it
   * names in backticks (a hook's name), set as code; any other quotes the
   * call's input (a search's pattern), whose backticks are its own.
   */
  import type { PermissionPresentation } from "@cawco/core/permission-presentation";
  import Coded from "./Coded.svelte";

  let {
    presentation,
  }: { presentation: Pick<PermissionPresentation, "command" | "summary"> } =
    $props();
</script>

{#if presentation.command}<Coded
    text={presentation.summary}
  />{:else}{presentation.summary}{/if}
