<script lang="ts">
  import { waitWords } from "@cawco/core/words/waits";
  import findSuggestionsChipsBones from "#lib/components/ui/skeleton/bones/find-suggestions-chips.bones.json";
  import findSuggestionsListBones from "#lib/components/ui/skeleton/bones/find-suggestions-list.bones.json";
  import findSuggestionsListPanelBones from "#lib/components/ui/skeleton/bones/find-suggestions-list-panel.bones.json";
  import findSuggestionsRowBones from "#lib/components/ui/skeleton/bones/find-suggestions-row.bones.json";
  import findSuggestionsRowsBones from "#lib/components/ui/skeleton/bones/find-suggestions-rows.bones.json";
  import findSuggestionsRowsComposerBones from "#lib/components/ui/skeleton/bones/find-suggestions-rows-composer.bones.json";
  import findSuggestionsRowsPanelBones from "#lib/components/ui/skeleton/bones/find-suggestions-rows-panel.bones.json";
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
  const place = $derived(`find:${piece}`);
  /** Each look's bones, by its piece's name. */
  const BONES = {
    "find-suggestions-list": findSuggestionsListBones,
    "find-suggestions-list-panel": findSuggestionsListPanelBones,
    "find-suggestions-rows": findSuggestionsRowsBones,
    "find-suggestions-rows-panel": findSuggestionsRowsPanelBones,
    "find-suggestions-rows-composer": findSuggestionsRowsComposerBones,
    "find-suggestions-row": findSuggestionsRowBones,
    "find-suggestions-chips": findSuggestionsChipsBones,
  };
</script>

<SkeletonOf
  label={waitWords.suggestions}
  {loading}
  count={suggestions.length}
  bones={BONES[piece]}
  {place}
  typical={{ count: 3 }}
>
  <SuggestionsView {label} {look} {onpick} {placement} {suggestions} />
</SkeletonOf>
