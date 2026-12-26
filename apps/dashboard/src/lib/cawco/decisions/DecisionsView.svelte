<script lang="ts">
  import type { ProjectSuggestion } from "@cawco/core/project-suggestions";
  import type { StageKind } from "@cawco/core/views";
  /**
   * The project page's Decisions tab: its decision pages as one list
   * (DecisionsList, the owner's pick of 10-24), each row opening its page. On
   * a desk it opens in this same pane (DecisionPage), its back symbol
   * returning to the list; on a phone it opens in the sheet a reply opens
   * (DecisionSheet), over the list, which stays as it was. Empty, its figure with Caw beside it, the title, the why and the
   * project's suggestions of choices to lay out, placed as the kit places
   * every panel's empty (ui/empty), a press asking him for a page through
   * Ask Caw (Empty Starts Work); while the list is first
   * read, its frame's skeleton stands (The Claim Of Nothing Rule). The page
   * and the card live in the URL.
   */
  import { decisionsWords as words } from "@cawco/core/words/decisions";
  import { untrack } from "svelte";
  import type { TransitionConfig } from "svelte/transition";
  import CawSeat from "#lib/cawco/project/CawSeat.svelte";
  import type {
    CawLead,
    SeatedLead,
  } from "#lib/cawco/project/caw-lead.svelte.js";
  import SuggestionCards from "#lib/cawco/project/SuggestionCards.svelte";
  import { newSession } from "#lib/cawco/spawn/new-session.svelte.js";
  import { Alert, AlertDescription } from "#lib/components/ui/alert/index.js";
  import { EmptyState } from "#lib/components/ui/empty/index.js";
  import { ListSwap } from "#lib/platform/motion/list-swap.svelte.js";
  import DecisionPage from "./DecisionPage.svelte";
  import DecisionSheet from "./DecisionSheet.svelte";
  import DecisionsList from "./DecisionsList.svelte";
  import type { ProjectDecisions } from "./decisions.svelte";

  let {
    projectId,
    projectName,
    decisions,
    page,
    card,
    canTalk,
    sheet,
    lead,
    now,
    hrefOf,
    taskOf,
    taskHref,
    onopentask,
    sitDown,
    suggestions,
    go,
  }: {
    projectId: string;
    projectName: string;
    decisions: Pick<ProjectDecisions, "list" | "problem" | "read">;
    /** The page open in the pane; null: the list. */
    page: string | null;
    /** The card the open page is scrolled to. */
    card: string | null;
    /** A phone: a page opens in a sheet over the list. Null until the page knows. */
    sheet: boolean | null;
    /** Caw can start: the empty tab offers him the ask. */
    canTalk: boolean;
    lead: SeatedLead & Pick<CawLead, "askCaw">;
    now: number;
    /** This tab's address for a page and card. */
    hrefOf: (to: { card?: string | null; page?: string | null }) => string;
    taskOf: (
      id: string
    ) => { kind: StageKind | null; title: string } | undefined;
    taskHref: (id: string) => string;
    onopentask: (id: string) => void;
    /** Caw standing here departs into the head's seat as he leaves. */
    sitDown: (node: HTMLElement) => TransitionConfig;
    /**
     * What the empty tab offers to ask him: choices a session review found
     * to lay out as a decision page (core project-suggestions.ts), in order.
     */
    suggestions: ProjectSuggestion[];
    /** Where the pane goes: a page (at a card) or the list, kept in the URL. */
    go: (to: { card?: string | null; page?: string | null }) => void;
  } = $props();

  const list = $derived(decisions.list);
  const pages = $derived(list?.pages ?? []);
  /** The page open in the pane itself; a phone's stands in its sheet. */
  const inPane = $derived(sheet ? null : page);
  const shown = $derived(inPane ? `page:${inPane}` : "list");
  const empty = $derived(list !== null && pages.length === 0);

  // --- the swap ------------------------------------------------------------------------

  /** The list and a page swap as the project's views do (motion/list-swap). */
  const swap = new ListSwap<never>();
  let was = untrack(() => shown);
  $effect.pre(() => {
    const next = shown;
    if (next !== was) {
      untrack(() => swap.swap([], next.startsWith("page:") ? 1 : -1));
      was = next;
    }
  });
</script>

<div
  data-slot="decisions"
  class="group/decisions @container/decisions relative flex min-h-0 flex-auto flex-col"
  data-mode={inPane ? "page" : "list"}
>
  <div
    data-slot="dswap"
    class="relative flex min-h-0 min-w-0 flex-col group-mode-page/decisions:flex-auto"
  >
    <!-- The pages whose files don't read, each by its folder and why: the
         others stand under it. -->
    {#if !inPane && list && list.problems.length > 0}
      <Alert class="mt-px mb-items" data-decisions-unread variant="warning">
        <AlertDescription>{list.problems.join(" ")}</AlertDescription>
      </Alert>
    {/if}
    {#key shown}
      <div
        data-slot="dview"
        class={[
          "flex min-h-0 flex-col gap-items group-mode-page/decisions:flex-auto",
          // The server drew the desk's page: a phone shows none of it
          // before its own list and sheet.
          sheet === null && page && "max-phone:invisible",
        ]}
        transition:swap.view
      >
        {#if inPane}
          <DecisionPage
            {card}
            hrefOf={taskHref}
            name={inPane}
            {now}
            onback={() => go({ page: null, card: null })}
            onopenpage={(name) => go({ page: name, card: null })}
            {onopentask}
            pageHref={(name) => hrefOf({ page: name, card: null })}
            {projectId}
            summary={pages.find((each) => each.name === inPane)}
            {taskOf}
          />
        {:else if decisions.problem && !list}
          <div data-slot="state">
            <EmptyState
              kind="offline"
              line={words.unavailableLine(projectName, decisions.problem)}
              retry={() => decisions.read()}
              scene="decisions-unread"
              title={words.unavailable}
            />
          </div>
        {:else if empty && canTalk}
          <EmptyState
            actionWidth="fill"
            line={words.emptyCaw}
            scene="decisions"
            title={words.empty}
          >
            {#snippet caw()}
              <div
                data-slot="caw-80"
                data-share="caw:{projectId}"
                out:sitDown|global
              >
                <CawSeat {lead} {projectId} {projectName} size={80} />
              </div>
            {/snippet}
            {#snippet more()}
              <!-- A suggestion opens his panel through Ask Caw, its words in
                   his composer, nothing sent. -->
              {#if suggestions.length > 0}
                <SuggestionCards
                  onpick={(text) => lead.askCaw({ text, place: "decisions" })}
                  {suggestions}
                />
              {/if}
            {/snippet}
          </EmptyState>
        {:else if empty}
          <div data-slot="state">
            <EmptyState
              line={words.emptySession}
              scene="decisions"
              primary={{
                label: words.newSession,
                onclick: () => newSession({ projectId }),
              }}
              title={words.empty}
            />
          </div>
        {:else}
          <DecisionsList
            hrefOf={(name) => hrefOf({ page: name, card: null })}
            {now}
            onopen={(name) => go({ page: name, card: null })}
            pages={list?.pages ?? null}
            {projectId}
          />
        {/if}
      </div>
    {/key}
  </div>
  {#if sheet}
    <DecisionSheet
      {card}
      onclose={() => go({ page: null, card: null })}
      onopenpage={(name) => go({ page: name, card: null })}
      {page}
      pages={list?.pages ?? null}
      {projectId}
    />
  {/if}
</div>
