<script lang="ts">
  import type { RecordCard } from "@cawco/core/decisions";
  import { plainReferences } from "@cawco/core/reference-faces";
  import type { StageKind } from "@cawco/core/views";
  /**
   * One card of a decided page, settled: the record is the cards the person
   * picked on, nothing restated in a block of its own (the decided record's
   * design). Top to bottom, each part only when it has something: the
   * mockup's still in the chosen state, the question, the chosen option as
   * the kit's picked chip with its line, or Other's with the words written
   * there (or `Left open`), the dials, the person's note led by their own mark, the tasks it made (each opening its
   * sheet in place), and a fold with the options turned down, the card's why
   * and the writer's Recommended mark. Nothing shows a card, option or page
   * id.
   */
  import { decisionsWords as words } from "@cawco/core/words/decisions";
  import { parkedWords } from "@cawco/core/words/parked";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import { chipVariants } from "#lib/components/ui/chip/index.js";
  import * as Collapsible from "#lib/components/ui/collapsible/index.js";
  import { elevatedVariants } from "#lib/components/ui/elevated/index.js";
  import { Facts } from "#lib/components/ui/facts/index.js";
  import { Kbd } from "#lib/components/ui/kbd/index.js";
  import { wellVariants } from "#lib/components/ui/well/index.js";
  import { IconChevronDown, IconUser } from "#lib/icons.js";
  import { reflow } from "#lib/platform/motion/rows.svelte.js";
  import AskedWords from "../AskedWords.svelte";
  import SaidWithFiles from "../transcript/SaidWithFiles.svelte";

  let {
    card,
    taskOf,
    hrefOf,
    onopentask,
  }: {
    card: RecordCard;
    /** A task the card made, as the board has it; undefined until the list holds it. */
    taskOf: (
      id: string
    ) => { kind: StageKind | null; title: string } | undefined;
    hrefOf: (taskId: string) => string;
    onopentask: (taskId: string) => void;
  } = $props();

  let open = $state(false);

  const chosen = $derived(
    card.chosen.flatMap((id) =>
      card.options.filter((option) => option.id === id)
    )
  );
  const others = $derived(
    card.options.filter((option) => !card.chosen.includes(option.id))
  );
  const foldWords = $derived(
    open ? words.hideOthers : words.others(others.length)
  );
  /** A task's chip wears its state's hue: done or failed; the sheet says the word. */
  const variantOf = (kind: StageKind | null | undefined) => {
    if (kind === "done") {
      return "done" as const;
    }
    return kind === "dropped" ? ("fail" as const) : ("default" as const);
  };
</script>

<article
  class={elevatedVariants({
    look: "panel",
    flush: true,
    class: "flex min-w-0 scroll-mt-inset flex-col",
  })}
  data-slot="record"
  id={card.id}
>
  {#if card.still}
    <img
      alt={chosen[0]?.label ?? ""}
      class={wellVariants({
        flush: true,
        class: "block aspect-16/10 w-full object-cover",
      })}
      src={card.still}
    />
  {/if}
  <!-- A task filed onto the card arrives as rows do (motion/rows): its row
       is uncovered, each chip pops in, as the hub files it. -->
  <div
    data-slot="body"
    class="flex min-w-0 flex-col items-start gap-items p-inset"
    {...reflow()}
  >
    <h3
      data-slot="question"
      class="type-label w-full text-pretty text-tx"
      dir="auto"
    >
      <AskedWords text={card.question} />
    </h3>
    {#if chosen.length > 0}
      {#each chosen as option (option.id)}
        <p
          data-slot="chosen"
          class="flex w-full min-w-0 flex-wrap items-center gap-x-items gap-y-inside"
          dir="auto"
        >
          <span data-slot="sel" class={chipVariants()} data-chosen>
            <Kbd data-box look="keycap">{option.keycap}</Kbd><span
              data-slot="record-card-label">{option.label}</span
            >
          </span>
          {#if option.next}
            <span class="type-meta min-w-0 text-tx-2">{option.next}</span>
          {/if}
        </p>
      {/each}
    {:else if card.ownWords}
      <!-- As the page drew it: Other, the card's last option, and what was
           written on its line. -->
      <div
        data-slot="chosen"
        class="flex max-w-full min-w-0 flex-wrap items-center gap-x-items gap-y-inside"
      >
        <span data-slot="sel" class={chipVariants()} data-chosen>
          {#if card.options.length < 9}<Kbd data-box look="keycap"
              >{card.options.length + 1}</Kbd
            >{/if}<span data-slot="record-card-label">{parkedWords.other}</span>
        </span>
        <div data-slot="own-words" class="min-w-0">
          <SaidWithFiles
            entry={card.note}
            of={plainReferences(card.question)}
          />
        </div>
      </div>
    {:else}
      <p data-slot="open-card" class="type-label max-w-full text-tx-2">
        {words.leftOpen}
      </p>
    {/if}
    {#if card.dials.length > 0}
      <Facts as="p" class="max-w-full">
        {#each card.dials as [name, value] (name)}
          <span>{name} <span class="num text-tx">{value}</span></span>
        {/each}
      </Facts>
    {/if}
    {#if card.note && !card.ownWords}
      <div
        data-slot="note"
        class="mark-line type-body flex w-full items-start gap-items text-tx"
      >
        <span aria-hidden="true" class="mark-cell"
          ><span
            data-slot="mark"
            class="flex size-icon-20 flex-none items-center justify-center rounded-xs bg-accent-surface leading-0 text-on-accent"
            data-box><IconUser class="size-icon-16" /></span
          ></span
        >
        <div data-slot="words" class="min-w-0 flex-auto">
          <SaidWithFiles
            entry={card.note}
            of={plainReferences(card.question)}
          />
        </div>
      </div>
    {/if}
    {#if card.tasks.length > 0}
      <p
        data-slot="tasks"
        class="flex max-w-full min-w-0 flex-wrap gap-items"
        data-flip
      >
        {#each card.tasks as id (id)}
          {const task = $derived(taskOf(id))}
          <Badge
            class="max-w-full"
            data-flip="pop"
            href={hrefOf(id)}
            onclick={(event: MouseEvent) => {
              if (event.metaKey || event.ctrlKey || event.shiftKey) {
                return;
              }
              event.preventDefault();
              onopentask(id);
            }}
            variant={variantOf(task?.kind)}
          >
            <span data-slot="id" class="num type-code text-tx-2">{id}</span>
            {#if task}
              <span
                data-slot="title"
                class="min-w-0 overflow-clip text-ellipsis">{task.title}</span
              >
            {/if}
          </Badge>
        {/each}
      </p>
    {/if}
    {#if others.length > 0 && card.options.length > 1}
      <!-- The toggle and its fold stand as one item of the body, so a shut
           fold (a track of nothing) takes no gap of the body's: it opens
           into the body's own air, its content's padding. -->
      <Collapsible.Root class="max-w-full" bind:open>
        <div class="flex flex-col">
          <!-- The toggle hangs into the card's leading inset: its words line up
             with the card's text. -->
          <div data-slot="fold-row" class="-ms-items -my-inside max-w-full">
            <Collapsible.Trigger>
              {#snippet child({ props })}
                <Button
                  {...props}
                  expanded="unfilled"
                  size="xs"
                  variant="ghost"
                >
                  <span>{foldWords}</span>
                  <IconChevronDown
                    data-chev
                    aria-hidden="true"
                    class="transition-[rotate] duration-(--duration-slow) ease-out group-aria-expanded/button:rotate-180 motion-reduce:transition-off"
                    data-icon="inline-end"
                  />
                </Button>
              {/snippet}
            </Collapsible.Trigger>
          </div>
          <Collapsible.Content>
            <div class="flex flex-col gap-items pt-items">
              {#if card.why}
                <p data-slot="why" class="type-meta text-tx-2" dir="auto">
                  {card.why}
                </p>
              {/if}
              {#each others as option (option.id)}
                <p
                  data-slot="other"
                  class="flex min-w-0 flex-wrap items-center gap-x-items gap-y-inside"
                  dir="auto"
                >
                  <span class={chipVariants({ class: "opacity-50" })}>
                    <Kbd data-box look="keycap">{option.keycap}</Kbd><span
                      data-slot="record-card-label">{option.label}</span
                    >
                  </span>
                  {#if option.recommended}
                    <Badge variant="brand"
                      ><span>{words.recommended}</span></Badge
                    >
                  {/if}
                  {#if option.next}
                    <span class="type-meta min-w-0 text-tx-2"
                      >{option.next}</span
                    >
                  {/if}
                </p>
              {/each}
            </div></Collapsible.Content
          >
        </div></Collapsible.Root
      >
    {/if}
  </div>
</article>
