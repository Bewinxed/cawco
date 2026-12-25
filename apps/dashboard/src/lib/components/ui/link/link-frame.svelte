<script lang="ts">
  /**
   * The kit's Link in a frame of its own (its states file's): words that
   * open a place and read as what they say, in a card's headline or in a
   * line of body text.
   */
  import Link from "./link.svelte";

  let {
    role = "headline",
  }: {
    /** The words it stands in: a card's headline, a line of body text, or a question that links a site. */
    role?: "headline" | "body" | "question";
  } = $props();
</script>

<div class="w-ask-card max-w-full">
  {#if role === "headline"}
    <h3 class="m-0 type-label text-tx text-pretty">
      <Link href="#link"
        >Run the migration check against a copy of the hub's database</Link
      >
    </h3>
  {:else if role === "question"}
    <p class="m-0 type-body text-tx text-pretty">
      Do the badges follow <Link href="#link" look="written"
        >the badge guide</Link
      >?
    </p>
  {:else}
    <p class="m-0 type-body text-tx-2 text-pretty">
      The check now runs on a copy. <Link href="#link">Open the change</Link> to read
      it whole.
    </p>
  {/if}
</div>
