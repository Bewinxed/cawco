<script lang="ts">
  /**
   * The kit's EditTrigger in a frame of its own (its states file's): the
   * words at rest where each look stands in the product, and the Input of
   * the same look it turns into when pressed, so the swap holds the words
   * still. A press opens the field; Enter, Escape or leaving it closes it.
   */
  import { Checkbox } from "#lib/components/ui/checkbox/index.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import EditTrigger from "./edit-trigger.svelte";

  let {
    look = "cell",
  }: {
    /** Where the words stand: a page head's name, a pane's title, a field's value, a to-do. */
    look?: "heading" | "title" | "cell" | "todo";
  } = $props();

  const WORDS = {
    heading: "Deploy pipeline for nimbus-build-02",
    title: "Move the hub's nightly backup to build-box and prove a restore",
    cell: "studio-mac",
    todo: "Check the restore on a copy of last night's database",
  } as const;

  let value = $derived<string>(WORDS[look]);
  /** The Input look each one turns into. */
  const FIELD = {
    heading: "heading",
    cell: "cell",
    title: undefined,
    todo: undefined,
  } as const;
  let editing = $state(false);
  let done = $state(false);
</script>

<div class="flex max-w-measure flex-col gap-space-2 p-space-4">
  {#if editing}
    <Input
      aria-label="Edit"
      look={FIELD[look]}
      onblur={() => {
        editing = false;
      }}
      onkeydown={(event) => {
        if (event.key === "Enter" || event.key === "Escape") {
          editing = false;
        }
      }}
      text={look === "title" ? "title" : undefined}
      bind:value
      {@attach (node) => node.focus()}
    />
  {:else if look === "heading"}
    <h1 class="m-0 type-title text-tx">
      <EditTrigger
        look="heading"
        onclick={() => {
          editing = true;
        }}>{value}</EditTrigger
      >
    </h1>
  {:else if look === "todo"}
    <Checkbox aria-label="Done" bind:checked={done} />
    <EditTrigger
      data-done={done ? "" : undefined}
      look="todo"
      onclick={() => {
        editing = true;
      }}><span>{value}</span></EditTrigger
    >
  {:else}
    <EditTrigger
      {look}
      onclick={() => {
        editing = true;
      }}>{value}</EditTrigger
    >
  {/if}
</div>
