<script lang="ts">
  /** The box the suggestions stand in: its look and placement are what the items' own styles read (`group-data-[placement=…]/suggestions`). */
  import type { Snippet } from "svelte";
  import type { SuggestionLook, SuggestionPlacement } from "./suggestion.js";

  let {
    look,
    placement,
    children,
  }: {
    look: SuggestionLook;
    placement: SuggestionPlacement;
    children: Snippet;
  } = $props();
</script>

<div
  data-slot="suggestions"
  data-look={look}
  data-placement={placement}
  class="group/suggestions @container w-full min-w-0 data-[placement=panel]:max-w-182"
>
  {@render children()}
</div>
