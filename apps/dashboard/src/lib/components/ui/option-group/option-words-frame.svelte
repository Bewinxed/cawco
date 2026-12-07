<script lang="ts">
  /**
   * The kit's OptionWords in a frame of its own (its states file's): an
   * option's name, the writer's Recommended, why it is on the list, what it
   * costs and what it leads to, in option rows (OptionGroup `list`) at an
   * ask card's width, or under pictures (OptionShown in `tiles`).
   */
  import { wellVariants } from "#lib/components/ui/well/index.js";
  import OptionGroup from "./option-group.svelte";
  import OptionGroupItem from "./option-group-item.svelte";
  import OptionShown from "./option-shown.svelte";
  import OptionWords, { optionDescribedBy } from "./option-words.svelte";
  import { tileTracks } from "./tiles.js";

  let {
    layout = "list",
    multiple = false,
  }: {
    /** Where the words stand: in option rows, or under pictures. */
    layout?: "list" | "tiles";
    /** Several may be picked. */
    multiple?: boolean;
  } = $props();

  const OPTIONS = [
    {
      label: "Install when idle",
      line: "Each machine installs once no session has run on it for ten minutes.",
      cost: "A busy machine can stay a build behind for a day.",
      builds: "Adds an idle check to the updater.",
      recommended: true,
    },
    {
      label: "Ask me first",
      line: "Each new build waits on Home until you approve it.",
      cost: "About two more cards a day in Needs you.",
    },
    {
      label: "Install at once",
      line: "Each machine restarts its daemon the moment a build lands.",
    },
  ];
  const tracks = tileTracks(
    OPTIONS.length,
    "var(--spacing-tile-picture-compact)"
  );
  let value = $state<string[]>([]);
</script>

{#if layout === "list"}
  <div class="w-ask-card max-w-full">
    <OptionGroup
      aria-label="How machines take a new build"
      layout="list"
      {multiple}
      bind:value
    >
      {#each OPTIONS as option, at (option.label)}
        <OptionGroupItem
          aria-describedby={optionDescribedBy(`words-${at}`, option)}
          aria-labelledby="words-{at}-label"
          value={option.label}
        >
          <OptionWords id="words-{at}" {...option} />
        </OptionGroupItem>
      {/each}
    </OptionGroup>
  </div>
{:else}
  <OptionGroup
    aria-label="How machines take a new build"
    class="w-full"
    layout="tiles"
    rows="shown"
    style="--tiles-cols: {tracks}; --tiles-cols-phone: {tracks}"
    bind:value
  >
    {#each OPTIONS as option, at (option.label)}
      <OptionShown id="shown-{at}" value={option.label}>
        {#snippet picture()}
          <div class={wellVariants({ class: "aspect-16/9" })}></div>
        {/snippet}
        <OptionWords id="shown-{at}-words" {...option} />
      </OptionShown>
    {/each}
  </OptionGroup>
{/if}
