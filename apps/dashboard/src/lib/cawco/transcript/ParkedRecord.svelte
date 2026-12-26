<script lang="ts">
  /**
   * An `artifact_create` call that put a pick to the person outside itself
   * (core parked.ts), where the agent made it: the call's own tool row, and
   * under it, once he answered, each pick it put to him as it settled, in the
   * anatomy an answered question settles into (QuestionCard: its state's
   * live glyph on the rail, its word to a screen reader, what it asked, what was picked as the kit's
   * option chips, chosen, and his note under them), read-only. One he
   * answered in his own words settles as a question answered so does:
   * "answered", no option chosen, and his words under what it asked. One he
   * dismissed settles as a dismissed question does: the muted cross,
   * "dismissed", no option left. While a pick
   * still waits, the composer holds it (ParkedPrompt) and nothing stands
   * here but the call. The picks are the pane's (parked-queue.svelte.ts), as
   * the hub keeps them, by the artifact the call's answer names.
   */
  import { type ParkedItem, parkedOver } from "@cawco/core/parked";
  import { parkedWords as words } from "@cawco/core/words/parked";
  import {
    chipsVariants,
    chipVariants,
  } from "#lib/components/ui/chip/index.js";
  import { elevatedVariants } from "#lib/components/ui/elevated/index.js";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import { crossIn } from "#lib/platform/arrives.js";
  import AskedWords from "../AskedWords.svelte";
  import { parkedHere } from "../parked/parked-queue.svelte";
  import type { Message } from "../types";
  import SaidWithFiles from "./SaidWithFiles.svelte";
  import ToolGroup from "./ToolGroup.svelte";

  let {
    message,
    asker = "the agent",
    items: given,
  }: {
    message: Message;
    /** Who asked, as the conversation names its agent. */
    asker?: string;
    /** The picks it put, as they stand; the pane's by default. */
    items?: ParkedItem[];
  } = $props();

  /** The artifact the call's answer names (core references.ts `artifactLink`). */
  const ARTIFACT_LINK = /cawco:artifact\/([0-9a-f-]{36})/u;
  const queue = parkedHere();
  const artifactId = $derived.by(() => {
    const result = message.metadata?.toolResult;
    const text =
      typeof result === "string" ? result : JSON.stringify(result ?? "");
    return ARTIFACT_LINK.exec(text)?.[1] ?? null;
  });
  /** Each pick it put that is settled: answered, dismissed, or withdrawn. */
  const settled = $derived(
    (given ?? (artifactId ? (queue?.of(artifactId) ?? []) : [])).filter(
      parkedOver
    )
  );

  /** Put down without a pick, and not taken back: what it settled as. */
  const dismissedOf = (item: ParkedItem): boolean =>
    item.state !== "withdrawn" && item.dismissed !== null;

  /** What was picked, each with its place among the options (its key in the list). */
  const pickedOf = (item: ParkedItem): { at: number; label: string }[] => {
    if (item.state === "withdrawn" || dismissedOf(item)) {
      return [];
    }
    if (item.kind === "directions") {
      const at = item.directions.findIndex((one) => one.key === item.picked);
      return at < 0 ? [] : [{ at, label: item.directions[at]?.name ?? "" }];
    }
    return (item.answer?.options ?? []).flatMap((id) => {
      const at = item.card.options.findIndex((option) => option.id === id);
      return at < 0 ? [] : [{ at, label: item.card.options[at]?.label ?? id }];
    });
  };
  /** Its state as its word says it: a pick picked, a card or his own words answered, either dismissed or withdrawn. */
  const stateWord = (item: ParkedItem): string => {
    if (item.state === "withdrawn") {
      return words.withdrawn;
    }
    if (dismissedOf(item)) {
      return words.dismissed;
    }
    return item.kind === "directions" && !item.words
      ? words.picked
      : words.answered;
  };
  /** What he wrote with it, and how its label names it: his note with a pick, or his own words in place of one. */
  const noteOf = (item: ParkedItem): { label: string; text: string } | null => {
    if (item.state === "withdrawn") {
      return null;
    }
    if (item.words) {
      return { label: words.yourWords, text: item.words.words };
    }
    // A dismissal recorded before answers in his own words existed may hold them.
    if (item.dismissed) {
      return item.dismissed.note
        ? { label: words.yourWords, text: item.dismissed.note }
        : null;
    }
    const text = item.kind === "card" ? (item.answer?.note ?? "") : "";
    return text ? { label: words.yourNote, text } : null;
  };
</script>

<ToolGroup messages={[message]} />
{#each settled as item (`${item.artifact.id}/${item.key}`)}
  {const picked = $derived(pickedOf(item))}
  {const note = $derived(noteOf(item))}
  {const done = $derived(item.state !== "withdrawn" && !dismissedOf(item))}
  {const title = $derived(
    item.kind === "directions"
      ? words.pickFrom(asker)
      : words.decisionFrom(asker)
  )}
  <section
    class={elevatedVariants({
      look: "panel",
      class: "ms-x-rail mt-groups py-items ps-hitl-start pe-inset",
    })}
    aria-label={title}
    data-frame
    data-slot="hitl"
    data-parked-record={item.kind}
  >
    <h2 class="mb-items rail-line type-label text-tx">
      <!-- Its state's live glyph in the glyph cell (a pick set aside, the
           failed cross in the muted ink), its word said to a screen reader. -->
      <span class="rail-cell inline-grid" data-slot="rail-cell">
        <span
          class="col-start-1 row-start-1 grid place-items-center"
          data-slot="mark"
          ><LiveDot
            size="md"
            status={done ? "done" : "failed"}
            tone={done ? undefined : "muted"}
          /></span
        >
      </span>
      <span>{title}</span>
      <span class="sr-only">{stateWord(item)}</span>
    </h2>
    <p class="rail-hang mb-items text-tx type-body" data-slot="lede">
      <!-- The direction stands on a box inside: the paragraph's own hang
           is logical, and would change sides with it. -->
      <span class="me-auto block w-full max-w-measure" dir="auto"
        ><AskedWords
          text={item.kind === "directions" ? item.ask : item.card.question}
        /></span
      >
    </p>
    {#if picked.length > 0}
      <div
        class={chipsVariants({
          class: "rail-hang relative mt-inside mb-items",
        })}
        data-slot="qopts"
      >
        {#each picked as one (one.at)}
          <span class={chipVariants()} data-chosen data-slot="sel">
            <span dir="auto">{one.label}</span>
          </span>
        {/each}
      </div>
    {/if}
    {#if note}
      <div
        class="rail-hang flex max-w-measure items-baseline gap-items text-tx type-body"
        in:crossIn
      >
        <span class="flex-none type-label tracking-caps text-tx-2 uppercase"
          >{note.label}</span
        >
        <div class="min-w-0 flex-auto" data-slot="words">
          <SaidWithFiles entry={note.text} of={title} />
        </div>
      </div>
    {/if}
  </section>
{/each}
