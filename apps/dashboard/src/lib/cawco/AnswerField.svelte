<script lang="ts">
  import { plainReferences } from "@cawco/core/reference-faces";
  /**
   * The line a decision page's card is answered on in the person's own
   * words, where no composer of CawCo's stands over the page (the app, a
   * phone's Decisions view); anywhere else the composer is the field
   * (transcript/OwnAnswer, CardWords). Its name is a real label and three words: with none, Safari reads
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
    question,
    ref = $bindable(null),
    ...rest
  }: Pick<HTMLInputAttributes, "onblur" | "oninput" | "onkeydown" | "value"> & {
    "data-other"?: boolean;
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
  placeholder={askWords.yourAnswer.hint}
  bind:ref
  {...rest}
/>
