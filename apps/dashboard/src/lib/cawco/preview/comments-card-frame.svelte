<script lang="ts">
  /**
   * The person's comments in a frame of their own (CommentsCard.stories.ts):
   * a side card as SideSurface stands it (a panel one step above the page
   * with a float's edge (`stands: "step"`), its head's glass a
   * `form="group"` BarGlass in its `side-head`), and the comments where
   * PreviewPane stands them. On a desk the Comments card (CommentsCard),
   * open from the glass's Comments item and so inside that glass in the
   * markup, its thread a second card beside it; on a phone the well's foot
   * sheet (ThreadSheet), a thread opened in it over the list, Back leading.
   * The list with its bar and the thread are the product's own
   * (CommentRail, PinCard) on stand-in comments, no store read, and they
   * answer: a row opens its thread, Resolve moves it to the other list.
   */
  import { type Pin, pinHeld, type Said } from "@cawco/core/comments/model";
  import { CLAUDE } from "@cawco/core/harness/claude";
  import { named } from "@cawco/core/named";
  import { pinName } from "@cawco/core/pin-name";
  import { commentWords } from "@cawco/core/words/comments";
  import { untrack } from "svelte";
  import { MediaQuery, SvelteMap } from "svelte/reactivity";
  import { BarGlass, BarItem } from "#lib/components/ui/bar-glass/index.js";
  import { floatingSurface } from "#lib/components/ui/popover/popover-content.svelte";
  import { wellVariants } from "#lib/components/ui/well/index.js";
  import { PHONE_QUERY } from "#lib/hooks/is-mobile.svelte.js";
  import { IconRefresh } from "#lib/icons.js";
  import { ComposerDraft } from "../transcript/composer-draft.svelte";
  import CommentComposer from "./CommentComposer.svelte";
  import CommentRail from "./CommentRail.svelte";
  import CommentsButton from "./CommentsButton.svelte";
  import CommentsCard from "./CommentsCard.svelte";
  import PinCard from "./PinCard.svelte";
  import ThreadSheet from "./ThreadSheet.svelte";

  let {
    comments,
    threaded = false,
    searching = false,
    refused = null,
  }: {
    /** The comments listed: what each stands on, its thread, his words first, and whether it is resolved. */
    comments: readonly {
      on: string;
      said: readonly string[];
      resolved?: boolean;
      /** His first words wait for Send, with the others he holds. */
      held?: boolean;
    }[];
    /** The first comment's thread stands open. */
    threaded?: boolean;
    /** The bar stands as its search field. */
    searching?: boolean;
    /** Send all's note stands open: what it said, and why the hub wouldn't keep it. */
    refused?: { note: Said; why: string } | null;
  } = $props();

  /** Where the pane hangs the comments from: its card, or on a phone its sheet (PaneLayout `railSheet`). */
  const phone = new MediaQuery(PHONE_QUERY);
  let open = $state(true);
  let rail = $state<ReturnType<typeof CommentRail>>();
  const START = Date.parse("2026-11-26T09:00:00.000Z");
  const at = (minutes: number) =>
    new Date(START + minutes * 60_000).toISOString();
  /** What was resolved or reopened here, by comment. */
  const settled = new SvelteMap<string, boolean>();
  /** Send all was pressed: nothing is held any more. */
  let sent = $state(false);
  const pins = $derived(
    comments.map((comment, index): Pin => {
      const id = `p-${index + 1}`;
      return {
        anchor: { element: `part-${index + 1}` },
        at: at(0),
        by: "person",
        elements: [],
        id,
        kind: "comment",
        number: index + 1,
        ...((settled.get(id) ?? comment.resolved) && {
          resolvedAt: at(60),
          resolvedBy: "person" as const,
        }),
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
          ...(turn === 0 && comment.held && !sent
            ? { held: true as const }
            : {}),
        })),
        title: comment.on,
      };
    })
  );
  // The story's open thread, until a press opens another (it follows the
  // story's args while mounted).
  let current = $derived<string | null>(threaded ? "p-1" : null);
  const reading = $derived(pins.find((pin) => pin.id === current));
  const draft = new ComposerDraft();
  /** The whole-page comment's composer stands under the card's bar, from its +. */
  let paging = $state(false);
  const pageDraft = new ComposerDraft();
  const noteDraft = new ComposerDraft({ byReference: true });
  const unheard = () => undefined;
  const unread = new Set(["p-1"]);
  const live = new Set<string>();
  const resolve = (id: string, resolved: boolean) => {
    settled.set(id, resolved);
  };
  const shut = () => {
    open = false;
  };
  const back = () => {
    current = null;
  };

  // The story's search opens once, as the list it stands in is first drawn.
  let asked = false;
  $effect(() => {
    if (searching && rail && !asked) {
      asked = true;
      untrack(() => rail?.focusSearch());
    }
  });
</script>

{#snippet composer()}
  <CommentComposer
    action="Comment"
    draft={pageDraft}
    focus
    onsubmit={() => {
      paging = false;
    }}
    placeholder={commentWords.composeHint}
    to={{ session: "s-pricing" }}
  />
{/snippet}

{#snippet list()}
  <CommentRail
    bind:this={rail}
    down={null}
    focused={null}
    held={pins.filter(pinHeld).length}
    hold="ready"
    layout={phone.current ? "sheet" : "beside"}
    {live}
    note={noteDraft}
    noteTo={{ session: "s-pricing" }}
    onclose={shut}
    onhover={unheard}
    onopen={(id) => {
      current = id;
    }}
    onpage={() => {
      paging = true;
    }}
    onpageclose={() => {
      paging = false;
    }}
    onresolve={resolve}
    onretry={unheard}
    onretrypin={unheard}
    onsendheld={() => {
      sent = true;
      return null;
    }}
    open={current}
    pageComposer={composer}
    pageOpen={paging}
    {pins}
    sendRefused={refused}
    {unread}
  />
{/snippet}

{#snippet thread()}
  {#if reading}
    <PinCard
      back={phone.current
        ? { to: commentWords.comments, onback: back }
        : undefined}
      {draft}
      heardBy={{ id: "s-pricing", name: named(CLAUDE.words.name) }}
      link="/preview/pricing?pin=1"
      name={pinName(reading)}
      onclose={phone.current ? shut : back}
      ondelete={() => Promise.resolve()}
      ondeletereply={() => Promise.resolve()}
      onfind={unheard}
      onplace={unheard}
      onreply={unheard}
      onresolve={(resolved) => resolve(reading.id, resolved)}
      onretry={unheard}
      parent={null}
      pin={reading}
      problem={null}
      to={{ session: "s-pricing" }}
      sheet={phone.current}
    />
  {/if}
{/snippet}

{#snippet button(props: Record<string, unknown>)}
  <CommentsButton
    answers={unread.size}
    count={pins.filter((pin) => !pin.resolvedAt).length}
    label={commentWords.comments}
    onclick={phone.current
      ? () => {
          open = !open;
        }
      : undefined}
    {open}
    {props}
  />
{/snippet}

<div class="@container/shell w-full contain-layout phone:p-inset">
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
        {#if phone.current}
          {@render button({})}
        {:else}
          <CommentsCard
            children={list}
            label={commentWords.comments}
            onOpenChange={(next) => {
              open = next;
            }}
            onescape={() => (current ? back() : shut())}
            {open}
            thread={reading ? thread : null}
            threadKey={current ?? undefined}
            threadLabel={reading
              ? commentWords.numbered(reading.number)
              : undefined}
            trigger={button}
          />
        {/if}
      </BarGlass>
    </div>
    <div
      class={wellVariants({
        flush: true,
        class: "relative min-h-0 flex-1 rounded-b-pane",
      })}
    >
      {#if phone.current}
        <ThreadSheet
          flush
          label={reading
            ? commentWords.numbered(reading.number)
            : commentWords.comments}
          onclose={shut}
          onescape={() => (current ? back() : shut())}
          {open}
          >{#if reading}{@render thread()}{:else}{@render list()}{/if}</ThreadSheet
        >
      {/if}
    </div>
  </section>
</div>
