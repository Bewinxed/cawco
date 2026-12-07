<script lang="ts">
  /**
   * A question on Home, its first ask's question the card's headline: its
   * options as the kit's option
   * chips on equal columns (OptionGroup `grid`), each named by its label, its
   * description its tooltip, and Other the last chip, which opens a field
   * for his own words under them. A question of one answer is answered by
   * its chip's press; one of several, by Send once a chip is chosen, at the
   * acts' end (NeedActs). The chips' columns and the field start on the
   * question's edge.
   */
  import { questionsOf } from "@cawco/core/question";
  import { Button } from "#lib/components/ui/button/index.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import {
    OptionGroup,
    OptionGroupItem,
  } from "#lib/components/ui/option-group/index.js";
  import { IconSend } from "#lib/icons.js";
  import type { ShapeNeed, ShapeVerdict } from "./home-shape";
  import NeedActs from "./NeedActs.svelte";

  let {
    need,
    headline,
    onsettled,
  }: {
    need: Extract<ShapeNeed, { kind: "question" }>;
    /** The card's headline, the first ask's question, naming its options. */
    headline: string;
    onsettled: (verdict: ShapeVerdict) => void;
  } = $props();

  /** Other's value among the chips: his own words. */
  const OTHER = "\u0000other";

  const uid = $props.id();
  /** Its asks, as the composer's card reads them. */
  const asked = $derived(
    questionsOf(need.request.toolName, need.request.input) ?? []
  );
  /** The chips chosen, by ask. */
  let chosen = $state<Record<string, string[]>>({});
  let words = $state("");
  const several = $derived(asked.some((ask) => ask.multiSelect));
  /**
   * The chips' least column: the longest label's words in `ch` (a figure's
   * width, a little over a letter's) and a chip's mark and padding, so no
   * label breaks inside its chip and the columns are as many as hold it.
   */
  const cellOf = (labels: string[]): string =>
    `calc(${Math.max(...labels.map((label) => label.length))}ch + var(--spacing) * 12)`;
  const other = $derived(
    Object.values(chosen).some((labels) => labels.includes(OTHER))
  );
  const ready = $derived(
    other
      ? words.trim().length > 0
      : Object.values(chosen).some((labels) => labels.length > 0)
  );

  /** A chip chosen: one answer settles the question at once, unless it is Other. */
  function choose(question: string, multiSelect: boolean, labels: string[]) {
    chosen = { ...chosen, [question]: labels };
    if (!multiSelect && labels.length > 0 && !labels.includes(OTHER)) {
      onsettled("answer");
    }
  }
</script>

{#each asked as ask, qi (ask.question)}
  <div class="flex min-w-0 flex-col gap-space-2">
    {#if qi > 0}
      <p class="m-0 type-body text-tx text-pretty" id="{uid}-q{qi}">
        {ask.question}
      </p>
    {/if}
    <OptionGroup
      aria-labelledby={qi > 0 ? `${uid}-q${qi}` : headline}
      layout="grid"
      multiple={ask.multiSelect}
      style="--option-cell: {cellOf([
        ...ask.options.map((option) => option.label),
        'Other',
      ])}"
      bind:value={
        () => chosen[ask.question] ?? [],
        (labels) => choose(ask.question, ask.multiSelect, labels)
      }
    >
      {#each ask.options as option (option.label)}
        <OptionGroupItem
          title={option.description || undefined}
          value={option.label}
        >
          <span class="min-w-0 text-pretty wrap-break-word">{option.label}</span
          >
        </OptionGroupItem>
      {/each}
      <OptionGroupItem value={OTHER}>
        <span>Other</span>
      </OptionGroupItem>
    </OptionGroup>
  </div>
{/each}
{#if other}
  <Input
    aria-label="Your own answer"
    bind:value={words}
    onkeydown={(event) => {
      if (event.key === "Enter" && words.trim()) {
        onsettled("answer");
      }
    }}
    placeholder="Your own answer"
  />
{/if}
{#if several || other}
  <NeedActs>
    {#snippet on()}
      <Button
        disabled={!ready}
        icon={IconSend}
        label="Send"
        onclick={() => onsettled("answer")}
        size="sm"
        variant="neutral"
      />
    {/snippet}
  </NeedActs>
{/if}
