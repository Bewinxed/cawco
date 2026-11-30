<script lang="ts">
  import SuggestionsBox from "./SuggestionsBox.svelte";
  import SuggestionsWait from "./SuggestionsWait.svelte";
  import type {
    Suggestion,
    SuggestionLook,
    SuggestionPlacement,
  } from "./suggestion.js";

  /**
   * Things to say to an agent, as one list of buttons: a press hands its
   * suggestion to `onpick` (the caller puts its words in the field under
   * them, the caret after them; nothing is sent). The look is the only
   * thing a surface picks; the words, their glyphs, their reasons and their
   * order are the caller's (a project's are the hub's, written for it).
   *
   * While the caller is still reading them (`loading`), the bones captured
   * from the look's own rows stand in their place (The Claim Of Nothing
   * Rule; `find-suggestions-*`, one piece per look and per placement that
   * draws it differently), as many rows as the slot last showed. Every item
   * is a button: a finger's 44px area on a coarse pointer, the house ring on
   * keyboard focus, a press that tints a wide item and scales a compact chip
   * (The Press Rule).
   */
  let {
    suggestions,
    onpick,
    label,
    look = "list",
    placement = "conversation",
    loading = false,
  }: {
    suggestions: readonly Suggestion[];
    /** A press: the suggestion pressed. */
    onpick: (suggestion: Suggestion) => void;
    /** The list's accessible name ("Things to ask Caw"). */
    label: string;
    look?: SuggestionLook;
    placement?: SuggestionPlacement;
    /** The caller is still reading the suggestions. */
    loading?: boolean;
  } = $props();
</script>

<SuggestionsBox {look} {placement}>
  <SuggestionsWait
    {label}
    {loading}
    {look}
    {onpick}
    {placement}
    {suggestions}
  />
</SuggestionsBox>
