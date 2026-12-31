<script lang="ts">
  /**
   * A value typed by hand, at the head of a picker: its field, a colour well
   * before it where it is a colour, and Set. A value the property takes is
   * drawn as it is typed; one it doesn't is named once he goes to set it or
   * leaves the field, and nothing is set.
   */
  import {
    isColorProperty,
    manualStep,
    type TuneProperty,
    validManualValue,
  } from "@cawco/core/stage-tune";
  import { tuneWords } from "@cawco/core/words/tune";
  import { Button } from "#lib/components/ui/button/index.js";
  import { Unfold } from "#lib/components/ui/collapsible/index.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import Coded from "../../Coded.svelte";

  let {
    property,
    name,
    placeholder,
    word,
    parted = true,
    nudged,
    onpoint,
    onset,
    draft = $bindable(""),
  }: {
    draft?: string;
    /** What the field is, for a screen reader (`border colour`). */
    name: string;
    /** The draft an arrow key moves to, for a value that is a length. */
    nudged?: (draft: string, by: 1 | -1, coarse: boolean) => string;
    onpoint: (token: string) => void;
    onset: (token: string) => void;
    /** Whether the picker's steps stand under it, a line between them. */
    parted?: boolean;
    placeholder: string;
    property: TuneProperty;
    /** What the field is, said before it where another stands beside it. */
    word?: string;
  } = $props();

  const HEX6 = /^#[0-9a-f]{6}$/iu;
  /** The well's colour where the draft is none it can show. */
  const WELL_INK = "#2b2926";

  const valid = $derived(validManualValue(property, draft));
  const refused = $derived(draft.trim() !== "" && valid === null);
  /** The draft he went to set, or left the field with. */
  let left = $state<string | null>(null);
  const said = $derived(
    refused && left === draft
      ? tuneWords.notAValue(draft.trim(), property)
      : null
  );

  const point = () => {
    if (valid !== null) {
      onpoint(manualStep(valid));
    }
  };

  const set = (event: SubmitEvent) => {
    event.preventDefault();
    left = draft;
    if (valid !== null) {
      onset(manualStep(valid));
    }
  };

  const keyed = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      return;
    }
    event.stopPropagation();
    if (nudged && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
      event.preventDefault();
      draft = nudged(draft, event.key === "ArrowUp" ? 1 : -1, event.shiftKey);
      point();
    }
  };
</script>

<form
  class={[
    "flex flex-col gap-inside",
    parted && "mb-inside border-b border-ui pb-items",
  ]}
  onsubmit={set}
>
  <!-- The word, the value and Set on one baseline; the well, which has none, in the row's middle. -->
  <div class="flex items-baseline gap-inside">
    {#if word}
      <span class="flex-none type-meta text-tx-2">{word}</span>
    {/if}
    {#if isColorProperty(property)}
      <input
        aria-label="Pick {name}"
        class="h-control-xs w-control-xs flex-none cursor-pointer self-center rounded-sm border border-ui-2 bg-transparent p-0"
        oninput={(event) => {
          draft = event.currentTarget.value;
          point();
        }}
        type="color"
        value={valid && HEX6.test(valid) ? valid : WELL_INK}
      />
    {/if}
    <Input
      aria-invalid={refused || undefined}
      aria-label="Manual {name}"
      area={false}
      autocomplete="off"
      bind:value={draft}
      class="min-w-0 flex-1"
      face="mono"
      inputmode={nudged ? "decimal" : undefined}
      look="cell"
      onchange={() => {
        left = draft;
      }}
      oninput={point}
      onkeydown={keyed}
      {placeholder}
      spellcheck="false"
      text="meta"
    />
    <Button disabled={draft.trim() === ""} size="xs" type="submit">Set</Button>
  </div>
  {#if said}
    <Unfold
      ><p class="m-0 type-meta text-danger" role="alert">
        <Coded text={said} />
      </p></Unfold
    >
  {/if}
</form>
