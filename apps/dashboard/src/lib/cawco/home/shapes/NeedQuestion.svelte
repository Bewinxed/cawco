<script lang="ts">
  /**
   * A question on Home, its first ask's question the card's headline: each
   * answer with what he needs to pick it (his pin 4 on Home: "what each
   * option that was put there and why it was put there"), in the decision
   * card's option words (OptionWords: its name, the agent's Recommended,
   * why it is on the list, what it costs, what it leads to).
   * - An ask about a look shows each answer as its picture (tsk-676
   *   `shows`; his pin: "this question is purely a visual decision, so why
   *   isn't it presented visually?"), the pictures side by side across the
   *   card, each over its words (OptionShown).
   * - Any other ask lists its answers as the kit's option rows (OptionGroup
   *   `list`), Other the last row, which opens a field for his own words
   *   under them.
   * A question of one answer is answered by its option's press; one of
   * several, by Send once one is chosen, at the acts' end (ui/act-row ActRow).
   */
  import { ActRow } from "#lib/components/ui/act-row/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import * as Dialog from "#lib/components/ui/dialog/index.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import {
    OptionGroup,
    OptionGroupItem,
    OptionShown,
    OptionWords,
    optionDescribedBy,
    tileTracks,
  } from "#lib/components/ui/option-group/index.js";
  import { wellVariants } from "#lib/components/ui/well/index.js";
  import { IconEye, IconSend } from "#lib/icons.js";
  import AskedWords from "../../AskedWords.svelte";
  import type { ShapeNeed, ShapeOption, ShapeVerdict } from "./home-shape";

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

  /** Other's value among the options: his own words. */
  const OTHER = "\u0000other";

  const uid = $props.id();
  /** The options chosen, by ask. */
  let chosen = $state<Record<string, string[]>>({});
  let words = $state("");
  /** The look question whose answers stand opened large, by its question. */
  let opened = $state<string | null>(null);
  const several = $derived(need.asks.some((ask) => ask.multiSelect));
  const other = $derived(
    Object.values(chosen).some((labels) => labels.includes(OTHER))
  );
  const ready = $derived(
    other
      ? words.trim().length > 0
      : Object.values(chosen).some((labels) => labels.length > 0)
  );

  /** An option chosen: one answer settles the question at once, unless it is Other. */
  function choose(question: string, multiSelect: boolean, labels: string[]) {
    chosen = { ...chosen, [question]: labels };
    if (!multiSelect && labels.length > 0 && !labels.includes(OTHER)) {
      onsettled("answer");
    }
  }

  /** Every option of the ask shows its picture. */
  const looks = (options: ShapeOption[]): boolean =>
    options.every((option) => option.shows);
</script>

{#each need.asks as ask, qi (ask.question)}
  {const labelledby = $derived(qi > 0 ? `${uid}-q${qi}` : headline)}
  <div class="flex min-w-0 flex-col gap-items">
    {#if qi > 0}
      <p class="m-0 type-label text-tx text-pretty" id="{uid}-q{qi}">
        <AskedWords text={ask.question} />
      </p>
    {/if}
    {#if looks(ask.options)}
      {@render looksPicker(ask, qi, labelledby, false)}
    {:else}
      <OptionGroup
        aria-labelledby={labelledby}
        layout="list"
        multiple={ask.multiSelect}
        bind:value={
          () => chosen[ask.question] ?? [],
          (labels) => choose(ask.question, ask.multiSelect, labels)
        }
      >
        {#each ask.options as option, oi (option.label)}
          {const id = $derived(`${uid}-${qi}-${oi}`)}
          <OptionGroupItem
            aria-describedby={optionDescribedBy(id, option)}
            aria-labelledby="{id}-label"
            value={option.label}
          >
            <OptionWords
              builds={option.builds}
              cost={option.cost}
              {id}
              label={option.label}
              line={option.line}
              recommended={option.recommended}
            />
          </OptionGroupItem>
        {/each}
        <OptionGroupItem value={OTHER}>
          <span class="type-label">Other</span>
        </OptionGroupItem>
      </OptionGroup>
    {/if}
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
  <ActRow>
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
  </ActRow>
{/if}

<!-- A look question's answers as pictures: in the card, each opening the
     set large (his pin 20 on Home); opened, the same answers at full tiles in
     a dialog whose title is the one question. -->
{#snippet looksPicker(
  ask: (typeof need.asks)[number],
  qi: number,
  labelledby: string,
  large: boolean
)}
  {const tracks = $derived(
    tileTracks(
      ask.options.length,
      large
        ? "var(--spacing-tile-picture)"
        : "var(--spacing-tile-picture-compact)"
    )
  )}
  <OptionGroup
    aria-labelledby={labelledby}
    class="w-full"
    layout="tiles"
    multiple={ask.multiSelect}
    rows="shown"
    style="--tiles-cols: {tracks}; --tiles-cols-phone: {tracks}"
    bind:value={
      () => chosen[ask.question] ?? [],
      (labels) => {
        choose(ask.question, ask.multiSelect, labels);
        if (!ask.multiSelect) {
          opened = null;
        }
      }
    }
  >
    {#each ask.options as option, oi (option.label)}
      {const id = $derived(`${uid}-${large ? "large" : "card"}-${qi}-${oi}`)}
      <OptionShown
        {id}
        open={large
          ? undefined
          : {
              label: `Open all ${ask.options.length} large`,
              open: () => {
                opened = ask.question;
              },
            }}
        value={option.label}
      >
        {#snippet picture()}
          {#if option.shows}
            <img
              alt={option.shows.alt}
              class={wellVariants({
                flush: true,
                class: "aspect-16/9 w-full object-cover",
              })}
              src={option.shows.src}
            />
          {/if}
        {/snippet}
        <OptionWords
          builds={option.builds}
          cost={option.cost}
          {id}
          label={option.label}
          line={option.line}
          recommended={option.recommended}
        />
      </OptionShown>
    {/each}
  </OptionGroup>
{/snippet}

{#each need.asks as ask, qi (ask.question)}
  {#if looks(ask.options)}
    <Dialog.Root
      bind:open={
        () => opened === ask.question,
        (next) => {
          opened = next ? ask.question : null;
        }
      }
    >
      <Dialog.Content width="document">
        <div class="flex min-w-0 flex-col gap-groups">
          <Dialog.Header icon={IconEye}>
            <Dialog.Title><AskedWords text={ask.question} /></Dialog.Title>
          </Dialog.Header>
          {@render looksPicker(ask, qi, `${uid}-large-title-${qi}`, true)}
        </div>
      </Dialog.Content>
    </Dialog.Root>
  {/if}
{/each}
