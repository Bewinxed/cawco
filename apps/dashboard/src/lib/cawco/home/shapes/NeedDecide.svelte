<script lang="ts">
  /**
   * What decides a thing waiting on you, where it stands on Home (his
   * answer to the pitch, ask_6be83f1f: decide at a glance, without going
   * from session to session), in Home's own cell forms, each the room its
   * decision needs (his bento ask, 2026-12-06: "each result shows in how
   * much space it actually needs"), built from the kit's parts; the
   * composer keeps its full cards:
   * - a permission: what it wants in a line or two, Deny and Allow;
   * - a question: its options as one row of choices, Other folded until
   *   pressed;
   * - a decision page's card: its question, each option's name with its
   *   one-line meaning, picked right there; a card that draws its options
   *   opens them full size in its conversation, never as tiles here;
   * - a task in review: Send back and Approve as peers, under its result
   *   line (the cell's);
   * - work that failed: its reason and Try again.
   */
  import { questionsOf } from "@cawco/core/question";
  import { Button } from "#lib/components/ui/button/index.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import { IconRefresh, IconReset, IconTick } from "#lib/icons.js";
  import type { ShapeNeed, ShapeVerdict } from "./home-shape";

  let {
    need,
    href,
    onsettled,
  }: {
    need: ShapeNeed;
    /** Its conversation, where its whole card stands. */
    href: string;
    /** It was decided here: how. */
    onsettled: (verdict: ShapeVerdict) => void;
  } = $props();

  /** A question's asks, as the composer's card reads them. */
  const asked = $derived(
    need.kind === "question" && need.request
      ? (questionsOf(need.request.toolName, need.request.input) ?? [])
      : []
  );
  /** The options chosen of a question that takes several. */
  let chosen = $state<Set<string>>(new Set());
  const toggle = (label: string): void => {
    const next = new Set(chosen);
    if (next.has(label)) {
      next.delete(label);
    } else {
      next.add(label);
    }
    chosen = next;
  };
  /** Other, unfolded: his own words in a field. */
  let other = $state(false);
  let words = $state("");
</script>

<div class="relative min-w-0" data-slot="decide">
  {#if need.kind === "permission" && need.request}
    <!-- A yes or no stands small, as its decision is. -->
    <div class="flex min-w-0 flex-col gap-space-2">
      <p class="m-0 line-clamp-2 type-body text-tx text-pretty">{need.want}</p>
      <div class="flex items-center justify-end gap-space-2">
        <Button
          aria-label="Deny {need.title}"
          onclick={() => onsettled("deny")}
          size="sm"
          variant="neutral"
        >
          <span>Deny</span>
        </Button>
        <Button
          aria-label="Allow {need.title}"
          onclick={() => onsettled("approve")}
          size="sm"
          variant="neutral"
        >
          <IconTick />
          <span>Allow</span>
        </Button>
      </div>
    </div>
  {:else if asked.length > 0}
    <!-- A question: what it asks, its options as one row of choices, Other
         folded until pressed. Several asks in one stand one under another. -->
    <div class="flex min-w-0 flex-col gap-space-3">
      {#each asked as ask (ask.question)}
        <div class="flex min-w-0 flex-col gap-space-2">
          <p class="m-0 type-body text-tx text-pretty">{ask.question}</p>
          <fieldset
            aria-label={ask.question}
            class="m-0 flex min-w-0 flex-wrap gap-space-2 border-0 p-0"
          >
            {#each ask.options as option (option.label)}
              {#if ask.multiSelect}
                <Button
                  aria-pressed={chosen.has(option.label)}
                  onclick={() => toggle(option.label)}
                  size="sm"
                  title={option.description || undefined}
                  variant="neutral"
                >
                  {#if chosen.has(option.label)}<IconTick />{/if}
                  <span>{option.label}</span>
                </Button>
              {:else}
                <Button
                  onclick={() => onsettled("answer")}
                  size="sm"
                  title={option.description || undefined}
                  variant="neutral"
                >
                  <span>{option.label}</span>
                </Button>
              {/if}
            {/each}
            {#if !other}
              <Button
                onclick={() => {
                  other = true;
                }}
                size="sm"
                variant="ghost"
              >
                <span>Other</span>
              </Button>
            {/if}
          </fieldset>
        </div>
      {/each}
      {#if other}
        <form
          class="flex min-w-0 items-center gap-space-2"
          onsubmit={(event) => {
            event.preventDefault();
            if (words.trim()) {
              onsettled("answer");
            }
          }}
        >
          <Input
            aria-label="Your own answer"
            class="min-w-0 flex-auto"
            placeholder="Your own answer"
            bind:value={words}
          />
          <Button size="sm" type="submit" variant="neutral">
            <span>Send</span>
          </Button>
        </form>
      {:else if asked.some((ask) => ask.multiSelect)}
        <div class="flex justify-end">
          <Button
            disabled={chosen.size === 0}
            onclick={() => onsettled("answer")}
            size="sm"
            variant="neutral"
          >
            <span>Send</span>
          </Button>
        </div>
      {/if}
    </div>
  {:else if need.card}
    <!-- A decision page's card: its question, then each option by its name
         and its one line, picked right there. One that draws its options
         opens them full size in its conversation. -->
    {@const card = need.card.card}
    <div class="flex min-w-0 flex-col gap-space-2">
      <p class="m-0 type-body text-tx text-pretty">{card.question}</p>
      <ul class="m-0 flex min-w-0 list-none flex-col gap-space-1 p-0">
        {#each card.options as option (option.id)}
          <li>
            <button
              class="flex w-full min-w-0 flex-col items-start gap-0 rounded-sm px-space-2 py-space-1 text-start hover:bg-ui focus-inset"
              onclick={() => onsettled("pick")}
              type="button"
            >
              <span class="type-label text-tx">{option.label}</span>
              {#if option.line}
                <span class="w-full truncate type-meta text-tx-2"
                  >{option.line}</span
                >
              {/if}
            </button>
          </li>
        {/each}
      </ul>
      {#if card.mockup}
        <a class="type-meta text-tx-2 underline focus-inset" {href}
          >See them drawn</a
        >
      {/if}
    </div>
  {:else if need.review}
    <!-- A task in review: Send back and Approve as peers,
         each naming the stage it moves the task to. -->
    <div class="flex items-center justify-between gap-space-2">
      <Button
        aria-label="Send {need.title} back to {need.review.backTo}"
        onclick={() => onsettled("send-back")}
        size="sm"
        title="Back to {need.review.backTo}"
        variant="neutral"
      >
        <IconReset />
        <span>Send back</span>
      </Button>
      <Button
        aria-label="Approve {need.title}, to {need.review.approveTo}"
        onclick={() => onsettled("approve")}
        size="sm"
        title="On to {need.review.approveTo}"
        variant="neutral"
      >
        <IconTick />
        <span>Approve</span>
      </Button>
    </div>
  {:else if need.kind === "failed"}
    <!-- Work that failed: its reason, and the one act that settles it. -->
    <p class="m-0 type-body text-tx text-pretty">{need.want}</p>
    <div class="mt-space-3 flex">
      <Button
        aria-label="Try {need.title} again"
        onclick={() => onsettled("retry")}
        size="sm"
        variant="neutral"
      >
        <IconRefresh />
        <span>Try again</span>
      </Button>
    </div>
  {/if}
</div>
