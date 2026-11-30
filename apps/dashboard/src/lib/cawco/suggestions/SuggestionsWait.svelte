<script lang="ts">
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";
  import SuggestionsView from "./SuggestionsView.svelte";
  import {
    type Suggestion,
    type SuggestionLook,
    type SuggestionPlacement,
    suggestionPiece,
  } from "./suggestion.js";

  /** The suggestions, or the bones of their look's rows while they are read. */
  let {
    suggestions,
    onpick,
    label,
    look,
    placement,
    loading,
  }: {
    suggestions: readonly Suggestion[];
    onpick: (suggestion: Suggestion) => void;
    label: string;
    look: SuggestionLook;
    placement: SuggestionPlacement;
    loading: boolean;
  } = $props();

  const piece = $derived(suggestionPiece(look, placement));
  const slot = $derived(`find:${piece}`);
</script>

<SkeletonOf
  {loading}
  count={suggestions.length}
  name={piece}
  {slot}
  typical={{ count: 3 }}
>
  <SuggestionsView {label} {look} {onpick} {placement} {suggestions} />
</SkeletonOf>
