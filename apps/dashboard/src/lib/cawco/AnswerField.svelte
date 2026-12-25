<script lang="ts">
  import { plainReferences } from "@cawco/core/reference-faces";
  /**
   * The field a question or a pick is answered in, in the person's own
   * words. Its name is a real label and three words: with none, Safari reads
   * the text round a field to tell whose record would fill it (SafariShared
   * formMetadataSource.js `_matchesForElement`: the page is scanned only for a
   * field with no `<label>`), found "names" and "phone" in a question, and
   * offered AutoFill Contact over the keyboard, `autocomplete="off"` or not.
   * The question describes the field, which that reads nothing of. On a
   * page it is the card's own answer, so the overlay keeps none of it
   * (`data-cawco-unkept`, preview overlay/fields.ts).
   */
  import { askWords } from "@cawco/core/words/asks";
  import type { HTMLInputAttributes } from "svelte/elements";
  import { Input } from "#lib/components/ui/input/index.js";

  let {
    hint = askWords.yourAnswer.hint,
    question,
    ref = $bindable(null),
    ...rest
  }: Pick<
    HTMLInputAttributes,
    "class" | "disabled" | "onblur" | "oninput" | "onkeydown" | "value"
  > & {
    "data-open-answer"?: boolean;
    "data-other"?: boolean;
    hint?: string;
    /** What it answers, as asked. */
    question: string;
    ref?: HTMLInputElement | null;
  } = $props();

  const id = $props.id();
</script>

<span id="{id}-asked" hidden>{plainReferences(question)}</span>
<label class="sr-only" for={id}>{askWords.yourAnswer.name}</label>
<Input
  {id}
  data-cawco-unkept=""
  aria-describedby="{id}-asked"
  placeholder={hint}
  bind:ref
  {...rest}
/>
