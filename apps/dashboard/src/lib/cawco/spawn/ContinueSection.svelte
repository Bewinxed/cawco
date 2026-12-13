<script lang="ts">
  /**
   * A continuation's own part of the New Session form: what the new session
   * opens on (a summary, or the messages the session was asked alone), sized
   * by the hub, and who writes the summary, beside the model it continues
   * on (`children`). A model that won't fit what it reads, or leave the
   * opening room, is marked on its row. Without a continuation, the model
   * alone.
   */
  import { spawnWords } from "@cawco/core/words/spawn";
  import type { Snippet } from "svelte";
  import { staggered } from "#lib/platform/motion/curves.svelte.js";
  import { unfold } from "#lib/platform/motion/fold.svelte.js";
  import Choice from "../config/Choice.svelte";
  import MachineAway from "../MachineAway.svelte";
  import ModelSection from "./ModelSection.svelte";
  import { getDraft } from "./new-session-draft.svelte";

  let {
    onleave,
    children,
  }: {
    onleave: () => void;
    children: Snippet;
  } = $props();
  const draft = getDraft();
  const tokens = (count: number) =>
    count < 1000 ? String(count) : `${Math.round(count / 1000)}k`;
  /** The line over the pickers: what the continuation carries, sized. */
  const sizing = $derived.by(() => {
    const sized = draft.continueEstimate;
    if (!sized) {
      return spawnWords.form.readingContext;
    }
    const from = `${spawnWords.currentContext} ${tokens(sized.liveContextTokens)} →`;
    return draft.carry === "asks"
      ? `${from} ${spawnWords.form.yourMessages(sized.asks)}, ${tokens(sized.openingTokens)}`
      : `${from} ${tokens(sized.summariseInputTokens)} ${spawnWords.form.toSummarise}`;
  });
  const pair = $derived(draft.carry === "summary");
</script>

{#if draft.continueFrom}
  <div
    class="flex flex-wrap items-center gap-x-space-4 gap-y-space-2"
    in:unfold|global
    out:unfold
  >
    <Choice
      label={spawnWords.form.opensOn}
      onchange={(next) => {
        if (next === "summary" || next === "asks") {
          draft.carry = next;
        }
      }}
      options={[
        { value: "summary", label: spawnWords.form.fromSummary },
        { value: "asks", label: spawnWords.form.fromAsks },
      ]}
      value={draft.carry}
    />
    <p aria-live="polite" class="type-meta m-0 text-tx-2 num">{sizing}</p>
    <MachineAway away={draft.continueAway} />
  </div>
  <div
    class="data-pair:grid data-pair:grid-cols-2 data-pair:gap-space-4 max-phone:data-pair:grid-cols-1"
    data-pair={pair || undefined}
  >
    {#if pair}
      <div
        class="grid gap-space-2 motion-safe:animate-ns-sec"
        style:--delay={staggered(1)}
      >
        <ModelSection
          harness={draft.summarizer.harness}
          installed={draft.installed}
          label={spawnWords.form.summariseWith}
          machineIds={draft.machineIds}
          machineName={draft.machineName}
          model={draft.summarizer.model}
          onharness={(harness) => {
            draft.summarizer = { harness, model: "" };
          }}
          {onleave}
          onmodel={(model) => {
            draft.summarizer = { ...draft.summarizer, model };
          }}
          refusal={draft.harnessRefusal}
          unavailable={draft.summarizerRefusal}
          unsigned={draft.offer.unsigned}
        />
      </div>
    {/if}
    {@render children()}
  </div>
{:else}
  {@render children()}
{/if}
