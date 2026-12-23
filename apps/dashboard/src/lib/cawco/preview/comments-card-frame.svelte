<script lang="ts">
  /**
   * The Comments card (CommentsCard) in a frame of its own
   * (CommentsCard.stories.ts): a side card as SideSurface stands it (a
   * panel one step above the page with a float's edge (`stands: "step"`),
   * its head's glass a
   * `form="group"` BarGlass in its `side-head`), the card open from
   * the glass's Comments item. Its rows and its thread are the product's
   * own (PinRow, PinCard) on stand-in comments, no store read, so what the
   * card does to them (its inset, which box scrolls) is what is drawn.
   */
  import type { Pin } from "@cawco/core/comments/model";
  import { CLAUDE } from "@cawco/core/harness/claude";
  import { named } from "@cawco/core/named";
  import { BarGlass, BarItem } from "#lib/components/ui/bar-glass/index.js";
  import { floatingSurface } from "#lib/components/ui/popover/popover-content.svelte";
  import { wellVariants } from "#lib/components/ui/well/index.js";
  import { IconChat, IconRefresh } from "#lib/icons.js";
  import { ComposerDraft } from "../transcript/composer-draft.svelte";
  import CommentsCard from "./CommentsCard.svelte";
  import PinCard from "./PinCard.svelte";
  import PinRow from "./PinRow.svelte";

  let {
    comments,
    threaded = false,
  }: {
    /** The comments the card lists: what each stands on, and its thread, his words first. */
    comments: readonly { on: string; said: readonly string[] }[];
    /** The first comment's thread stands open beside the list. */
    threaded?: boolean;
  } = $props();

  let open = $state(true);
  const START = Date.parse("2026-11-26T09:00:00.000Z");
  const at = (minutes: number) =>
    new Date(START + minutes * 60_000).toISOString();
  const pins = $derived(
    comments.map(
      (comment, index) =>
        ({
          anchor: { element: `part-${index + 1}` },
          at: at(0),
          by: "person",
          elements: [],
          id: `p-${index + 1}`,
          kind: "comment",
          number: index + 1,
          sentAt: at(0),
          seenAt: "9999",
          thread: comment.said.map((text, turn) => ({
            id: `e-${index + 1}-${turn + 1}`,
            ...(turn % 2 === 0
              ? { by: "person" as const }
              : {
                  by: "agent" as const,
                  from: { id: "s-pricing", name: CLAUDE.words.name },
                }),
            text,
            at: at(turn * 4),
          })),
        }) satisfies Pin
    )
  );
  const draft = new ComposerDraft();
  const unheard = () => undefined;
</script>

{#snippet thread()}
  {const pin = $derived(pins[0])}
  {#if pin}
    <PinCard
      {draft}
      link="/preview/pricing?pin=1"
      name={comments[0]?.on ?? ""}
      onclose={unheard}
      ondelete={() => Promise.resolve()}
      ondeletereply={() => Promise.resolve()}
      onfind={unheard}
      onplace={unheard}
      onreply={unheard}
      onresolve={unheard}
      onretry={unheard}
      parent={null}
      {pin}
      problem={null}
      heardBy={{ id: "s-pricing", name: named(CLAUDE.words.name) }}
    />
  {/if}
{/snippet}

<div class="@container/shell w-full p-inset contain-layout">
  <section
    style:--side-room="var(--spacing-bar-band)"
    aria-label="Preview"
    class={floatingSurface({
      stands: "step",
      class:
        "relative ms-auto flex h-190 max-h-dvh w-full max-w-measure flex-col rounded-pane p-0",
    })}
  >
    <div
      class="flex h-bar-band items-center justify-end gap-inside px-items"
      data-slot="side-head"
    >
      <BarGlass form="group">
        <BarItem icon={IconRefresh} label="Reload" tip={false} />
        <CommentsCard
          label="Comments"
          onOpenChange={(next) => {
            open = next;
          }}
          onescape={() => {
            open = false;
          }}
          {open}
          thread={threaded ? thread : null}
          threadKey="first"
          threadLabel="Comment 1"
        >
          {#snippet trigger(props)}
            <BarItem icon={IconChat} label="Comments" {props} tip={false} />
          {/snippet}
          <ol class="m-0 flex list-none flex-col gap-0 px-0 py-inside">
            {#each pins as pin, index (pin.id)}
              {const last = $derived(pin.thread.at(-1))}
              <PinRow
                back={last?.by === "agent"
                  ? {
                      kind: "said",
                      by: "agent",
                      text: last.text,
                      unread: false,
                    }
                  : null}
                chosen={threaded && index === 0}
                need={index === 0 ? "unread" : null}
                onhover={unheard}
                onopen={unheard}
                onresolve={unheard}
                onretry={unheard}
                {pin}
                title={comments[index]?.on ?? ""}
              />
            {/each}
          </ol>
        </CommentsCard>
      </BarGlass>
    </div>
    <div
      class={wellVariants({
        flush: true,
        class: "min-h-0 flex-1 rounded-b-pane",
      })}
    ></div>
  </section>
</div>
