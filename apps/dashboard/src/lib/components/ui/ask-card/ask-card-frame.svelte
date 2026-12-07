<script lang="ts">
  import { ActRow } from "#lib/components/ui/act-row/index.js";
  /**
   * The kit's AskCard in a frame of its own (its states file's), at its
   * least width (`--spacing-ask-card`), holding what the product asks with
   * it: a command to approve in the code well over its acts; a question
   * whose options say why each is there, what it costs and what it leads
   * to (OptionWords); a question about a look, each answer its picture. Its
   * project is the place's chip (ui/chip `inline`).
   */
  import { Button } from "#lib/components/ui/button/index.js";
  import { Chip } from "#lib/components/ui/chip/index.js";
  import {
    OptionGroup,
    OptionGroupItem,
    OptionShown,
    OptionWords,
    optionDescribedBy,
    tileTracks,
  } from "#lib/components/ui/option-group/index.js";
  import { wellVariants } from "#lib/components/ui/well/index.js";
  import { IconClose, IconTick } from "#lib/icons.js";
  import AskCard from "./ask-card.svelte";

  let {
    asks = "command",
    held = false,
  }: {
    /** What it asks: a command to approve, a question in words, or a question about a look. */
    asks?: "command" | "words" | "look";
    /** Its machine is away. */
    held?: boolean;
  } = $props();

  const OPTIONS = [
    {
      label: "Card",
      line: "Stripe's card checkout, the path that returned the 404.",
      cost: "Adds about 40 seconds to every CI run.",
      builds: "One end-to-end test against Stripe's test mode.",
      recommended: true,
    },
    {
      label: "Invoice",
      line: "Business accounts that pay by invoice never leave for a payment page.",
      builds: "A test that the invoice page still loads after checkout.",
    },
  ];
  const ENDINGS = [
    {
      label: "On the logo",
      line: "Ends at 6.0s as the logo settles.",
      recommended: true,
      frame: "6.0s",
    },
    {
      label: "Before the logo",
      line: "Ends at 5.6s on the board.",
      frame: "5.6s",
    },
  ];
</script>

{#snippet place()}
  <Chip as="a" href="#ask-card" name="Northwind billing" variant="inline" />
{/snippet}

<div class={asks === "look" ? "w-full" : "w-ask-card max-w-full"}>
  {#if asks === "command"}
    <AskCard
      age="2m"
      context="The migration check refuses nightly, which carries a migration main lacks. A run on a copy shows which one is wrong."
      headline="Run the migration check against a copy of the hub's database"
      {held}
      href="#ask-card"
      {place}
    >
      {#snippet children()}
        <pre
          class={wellVariants({
            look: "code",
            class: "whitespace-pre-wrap wrap-anywhere",
          })}><code
            >cp ~/.cawco/hub.db /tmp/hub-copy.db && bun run check:migrations --db /tmp/hub-copy.db</code
          ></pre>
        <ActRow>
          {#snippet back()}
            <Button icon={IconClose} label="Deny" size="sm" variant="neutral" />
          {/snippet}
          {#snippet on()}
            <Button
              icon={IconTick}
              label="Approve"
              size="sm"
              variant="neutral"
            />
          {/snippet}
        </ActRow>
      {/snippet}
    </AskCard>
  {:else if asks === "words"}
    <AskCard
      age="12m"
      context="The fix for the 404 after payment is in. Each path you pick gets a test that would have caught it."
      headline="Which payment paths should the regression tests cover?"
      {held}
      href="#ask-card"
      {place}
    >
      {#snippet children(headline)}
        <OptionGroup aria-labelledby={headline} layout="list" multiple>
          {#each OPTIONS as option, at (option.label)}
            <OptionGroupItem
              aria-describedby={optionDescribedBy(`frame-${at}`, option)}
              aria-labelledby="frame-{at}-label"
              value={option.label}
            >
              <OptionWords id="frame-{at}" {...option} />
            </OptionGroupItem>
          {/each}
        </OptionGroup>
      {/snippet}
    </AskCard>
  {:else}
    <AskCard
      age="6m"
      context="The hero video runs 6.4 seconds. The captions are timed to its last frame, so they wait on this cut."
      headline="Where should the six-second cut end?"
      {held}
      href="#ask-card"
      {place}
    >
      {#snippet children(headline)}
        {@const tracks = tileTracks(
          ENDINGS.length,
          "var(--spacing-tile-picture-compact)"
        )}
        <OptionGroup
          aria-labelledby={headline}
          class="w-full"
          layout="tiles"
          rows="shown"
          style="--tiles-cols: {tracks}; --tiles-cols-phone: {tracks}"
        >
          {#each ENDINGS as ending, at (ending.label)}
            <OptionShown id="frame-look-{at}" value={ending.label}>
              {#snippet picture()}
                <div
                  class={wellVariants({
                    class:
                      "grid aspect-16/9 place-items-end type-code text-tx-2",
                  })}
                >
                  {ending.frame}
                </div>
              {/snippet}
              <OptionWords
                id="frame-look-{at}-words"
                label={ending.label}
                line={ending.line}
                recommended={ending.recommended}
              />
            </OptionShown>
          {/each}
        </OptionGroup>
      {/snippet}
    </AskCard>
  {/if}
</div>
