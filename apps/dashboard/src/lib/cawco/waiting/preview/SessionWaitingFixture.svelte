<script lang="ts">
  /**
   * A session's screen as the person meets it, for the canvas to draw the
   * list of what waits on him in each state: the session's tab and the
   * bar's glass floating over the conversation, its turns as the transcript
   * draws an answer (Turn, Who, MessageBody), and the real composer
   * (Composer) with its tray row, where the list's chip
   * (WaitingChip) stands before the plan's ring, and what each opens (the
   * list, WaitingCard; the plan, PlanPane) grows out of the pill as a card
   * on the composer's stack, the row riding on its top. `caw`: the same conversation as Caw's docked panel
   * on a project's page (CawFloat, ProjectConversation), its own bar
   * floating over its turns.
   *
   * The composer, the chip, the card, the list and the ring are the
   * product's; the composer's fleet is the app's (composer-fleet.ts).
   * `asked`: the agent's question
   * folded to its bar on the tray row (minimized-cards.svelte.ts), the chip
   * beside it.
   *
   * A row's press lands where the pane sends it (session-waiting.svelte.ts
   * `open`): a question's or a permission's row puts the list away and the
   * composer grows into the question, answered there (its row and its bar
   * go); a sign-in's puts the list away (its card is the transcript's); an
   * artifact's row opens its page in the panel beside the conversation (a
   * sheet over it on a phone and in Caw's panel) at its card, the list
   * staying open. `opened`/`landed` draw a press already made: `ask`, the
   * question grown; `card`, the first card's page open in the panel.
   * `planned`: the plan stands open, its steps the side pane's fixture's.
   */
  import { planWords } from "@cawco/core/words/plan";
  import { conversationWords } from "@cawco/core/words/project-conversation";
  import { transcriptWords } from "@cawco/core/words/transcript";
  import { waitingWords } from "@cawco/core/words/waiting";
  import { untrack } from "svelte";
  import { MediaQuery, SvelteSet } from "svelte/reactivity";
  import CawFace from "#lib/cawco/home/CawFace.svelte";
  import MessageBody from "#lib/cawco/MessageBody.svelte";
  import { minimizedCards } from "#lib/cawco/minimized-cards.svelte.js";
  import PlanPane from "#lib/cawco/plan/PlanPane.svelte";
  import PlanRing from "#lib/cawco/plan/PlanRing.svelte";
  import CoverState from "#lib/cawco/preview/CoverState.svelte";
  import pageDesk from "#lib/cawco/preview/fixtures/title-bars-close-desk.webp";
  import pagePhone from "#lib/cawco/preview/fixtures/title-bars-close-phone.webp";
  import SideSurface from "#lib/cawco/side/SideSurface.svelte";
  import { plansState } from "#lib/cawco/stores/plans.svelte.js";
  import { AskRun } from "#lib/cawco/transcript/ask-run.svelte.js";
  import Composer from "#lib/cawco/transcript/Composer.svelte";
  import { ComposerDraft } from "#lib/cawco/transcript/composer-draft.svelte.js";
  import { composerFleet } from "#lib/cawco/transcript/composer-fleet.js";
  import type { StackLayer } from "#lib/cawco/transcript/composer-stack.svelte.js";
  import {
    askIdOf,
    type ComposerAsk,
    type PermissionAsk,
  } from "#lib/cawco/transcript/grown-ask.svelte.js";
  import Turn from "#lib/cawco/turn/Turn.svelte";
  import { setVoice } from "#lib/cawco/turn/voice.js";
  import Who from "#lib/cawco/turn/Who.svelte";
  import {
    BarFloat,
    BarGlass,
    BarItem,
  } from "#lib/components/ui/bar-glass/index.js";
  import { Elevated } from "#lib/components/ui/elevated/index.js";
  import {
    TabItem,
    Tabs,
    TabsList,
  } from "#lib/components/ui/fluid-tabs/index.js";
  import { planOf } from "#lib/design-board/parts/side-pane-shapes/side-fixture.js";
  import { PHONE_QUERY } from "#lib/hooks/is-mobile.svelte.js";
  import {
    IconClose,
    IconFiles,
    IconListRows,
    IconMoveTab,
    IconNeedsYou,
    IconPlus,
    IconSearch,
    IconServer,
  } from "#lib/icons.js";
  import { isAsk, type WaitingRow } from "../rows";
  import WaitingCard from "../WaitingCard.svelte";
  import WaitingChip from "../WaitingChip.svelte";

  let {
    rows,
    opened = false,
    height = 760,
    asked = null,
    caw = false,
    landed = null,
    planned = false,
  }: {
    rows: WaitingRow[];
    /** The list stands open. */
    opened?: boolean;
    /** The frame's height, px. */
    height?: number;
    /** The agent's question, folded to its bar on the tray row. */
    asked?: string | null;
    /** The conversation is Caw's, in his panel on the project's page. */
    caw?: boolean;
    /** A row's press already made: the question grown in the composer, or the first card's page open beside. */
    landed?: "ask" | "card" | null;
    /** The plan stands open. */
    planned?: boolean;
  } = $props();

  /** Each frame's own session, so each frame's composer stack is its own and every frame can stand open at once. */
  const frame = $props.id();
  const SESSION = `s-orchestrator-${frame}`;

  // The session's plan, as the hub's snapshot keeps it.
  plansState.plans[SESSION] = { rev: 1, plan: planOf(false) };
  $effect(() => () => {
    delete plansState.plans[SESSION];
  });

  // A story's args are the live instance's inputs: a press flips its own copy, and a new arg resets it. One stands open at a time.
  let shown = $state(false);
  let planShown = $state(false);
  $effect.pre(() => {
    shown = opened && !planned;
    planShown = planned;
  });

  // A project's conversation: its agent is Caw, his face on its turns, as its pane says (SessionPane).
  setVoice({
    get face() {
      return caw ? face : undefined;
    },
  });

  /** A press the fixture answers with nothing: the composer's send and stop are another screen's. */
  const nothing = () => undefined;
  const draft = new ComposerDraft();
  const phone = new MediaQuery(PHONE_QUERY);

  /** The asks answered here: their rows and the question's bar go, as the hub takes them. */
  const taken = new SvelteSet<string>();
  /** The artifact row whose page stands open in the panel. */
  let paged = $state<WaitingRow | null>(null);
  const live = $derived(
    rows.filter((row) => !(isAsk(row) && taken.has(row.requestId)))
  );

  /** A row pressed: where the pane sends it (session-waiting.svelte.ts `open`). */
  function onopen(row: WaitingRow): void {
    if (isAsk(row)) {
      shown = false;
      if (row.kind !== "connect" && ask) {
        run.bring(askIdOf(ask));
      }
      return;
    }
    paged = row;
  }

  // A press already made, drawn as the story asks.
  $effect.pre(() => {
    if (landed === "card") {
      paged = rows.find((row) => !isAsk(row)) ?? null;
    }
  });

  const run: AskRun = new AskRun({
    stands: () => ask !== null,
    waiting: () => (asked && !taken.has("r-question") ? ["r-question"] : []),
  });
  /** The question folded to its bar, as the hub parks an AskUserQuestion. */
  const ask = $derived.by((): ComposerAsk | null => {
    if (!asked || taken.has("r-question")) {
      return null;
    }
    const request: PermissionAsk["request"] = {
      heard: 0,
      instanceId: SESSION,
      requestId: "r-question",
      toolName: "AskUserQuestion",
      input: {
        questions: [
          {
            question: asked,
            header: "Nightly",
            multiSelect: false,
            options: [
              { label: "Ship it now", description: "" },
              { label: "Wait for the checks", description: "" },
            ],
          },
        ],
      },
      presentation: {
        asker: caw ? "Caw" : "Claude Code",
        changes: [],
        fields: [],
        summary: asked,
      },
    };
    return {
      request,
      asker: request.presentation.asker,
      run,
      onanswer: () => {
        taken.add(request.requestId);
        return null;
      },
    };
  });
  // Folded to its bar as the story opens, unless the story is the press that grew it.
  $effect.pre(() => {
    if (asked) {
      const fold = landed !== "ask";
      // Untracked: the store reads its own set as it writes, and the story's fold would answer every later press.
      untrack(() => minimizedCards[fold ? "fold" : "raise"]("r-question"));
      if (landed === "ask") {
        shown = false;
      }
    }
  });

  /** The list and the plan as their cards on the composer's stack, as the pane hands them (SessionPane `stackLayers`). */
  const closeWaiting = () => {
    shown = false;
  };
  const closePlan = () => {
    planShown = false;
  };
  const waitingLayer = $derived<StackLayer | null>(
    live.length > 0
      ? {
          body: waitingBody,
          chip: "waiting-chip",
          close: closeWaiting,
          kind: "waiting",
          label: waitingWords.title,
          open: shown,
        }
      : null
  );
  const planLayer = $derived<StackLayer>({
    body: planBody,
    chip: "plan-ring",
    close: closePlan,
    kind: "plan",
    label: planWords.plan,
    open: planShown,
  });
  const layers = $derived(
    [waitingLayer, planLayer].filter((layer) => layer !== null)
  );

  const TURNS = $derived(
    caw
      ? [
          "Three tasks moved to review this morning. The title bars are on main, and the Comments rail is waiting on your pick of where a pin's replies open on a phone.",
          "I've started a delegate on the delegate tray at 390. Its preview will come to you to judge once it draws at both widths.",
        ]
      : [
          "The Liquid Glass title bars are on main. They'll reach your machines in the next nightly, which I'm holding until two host checks on other fixes pass.",
          "With the bars landed, I've started the design for seeing a session's pending decisions from its own chat. Its options will come to you on one decision page.",
        ]
  );
</script>

{#snippet face(live: boolean)}
  <CawFace size={18} status={live ? "working" : "ready"} />
{/snippet}

{#snippet trailing()}
  <WaitingChip
    onopen={() => {
      shown = !shown;
      planShown = false;
    }}
    open={live.length}
    {shown}
  />
  <PlanRing
    done={4}
    onopen={() => {
      planShown = !planShown;
      shown = false;
    }}
    open={planShown}
    total={7}
  />
{/snippet}

{#snippet waitingBody(up: boolean)}
  <WaitingCard
    onclose={() => {
      shown = false;
    }}
    {onopen}
    rows={live}
    shown={up}
  />
{/snippet}

{#snippet planBody(up: boolean)}
  <PlanPane
    instanceId={SESSION}
    onclose={() => {
      planShown = false;
    }}
    shown={up}
  />
{/snippet}

{#snippet conversation()}
  <!-- The pane: its turns under the floating bar, then the composer docked over its foot. -->
  <div
    class="relative flex min-h-0 flex-auto flex-col ground-here"
    data-slot="pane"
  >
    <div
      class={[
        "min-h-0 flex-auto overflow-hidden fold-flat px-inset",
        caw && "pbs-bar-float",
      ]}
    >
      <div class="mx-auto max-w-measure">
        {#each TURNS as turn, n (n)}
          <Turn>
            <Who name={caw ? "Caw" : "Claude Code"} />
            <MessageBody source={turn} />
          </Turn>
        {/each}
      </div>
    </div>
    <div class="pointer-events-none absolute inset-0 z-1">
      <Composer
        agentName={caw ? "Caw" : "Claude Code"}
        {ask}
        {draft}
        fleet={composerFleet}
        onstop={nothing}
        onsubmit={nothing}
        planRing={trailing}
        showing={SESSION}
        stacks={[{ id: SESSION, layers }]}
      />
    </div>
  </div>
{/snippet}

<!-- The page a pressed artifact row opens, in the panel: the decision page
     at its card where the fixture holds its picture, else the panel's own
     cover while the page loads. -->
{#snippet panel(row: WaitingRow, placement: "beside" | "sheet")}
  {#if !isAsk(row)}
    <SideSurface
      label="Preview"
      of="preview"
      onclose={() => {
        paged = null;
      }}
      {placement}
      subtitle={row.words}
      title={row.artifact.title}
    >
      <div
        class="size-full overflow-y-auto fold-room-0 pt-side-room head-fade-scroller no-scrollbar"
      >
        {#if row.artifact.id === "a-bars"}
          <img
            alt={row.artifact.title}
            class="block h-auto max-w-full"
            src={placement === "sheet" ? pagePhone : pageDesk}
          />
        {:else}
          <div class="grid size-full place-items-center px-inset">
            <CoverState waiting={{ line: `Opening ${row.artifact.title}` }} />
          </div>
        {/if}
      </div>
    </SideSurface>
  {/if}
{/snippet}

{#if caw}
  <!-- A project's page with Caw's panel docked beside it, a conversation's width. -->
  <div
    class="flex h-(--fixture-h) overflow-clip fold-flat text-tx"
    data-slot="caw-fixture"
    style:--fixture-h="{height}px"
  >
    <div
      class="flex min-w-0 flex-auto flex-col gap-groups p-inset max-desk:hidden"
    >
      <h1 class="type-title m-0">Cawco-Dev</h1>
      <p class="type-body m-0 text-tx-2">
        31 tasks, 4 in review, 2 sessions working
      </p>
    </div>
    <Elevated
      look="panel"
      flush
      class="relative m-items flex-none max-desk:w-full"
      data-caw-panel
      style="--bar-room: var(--spacing-bar-float)"
    >
      <div class="flex w-95 flex-col max-desk:m-0 max-desk:rounded-none">
        <div class="absolute inset-x-0 top-0 z-2">
          <BarFloat tint="ground-here">
            {#snippet trailing()}
              <BarGlass form="group">
                <BarItem
                  icon={IconListRows}
                  label={transcriptWords.sessionDetails}
                />
                <BarItem
                  icon={IconPlus}
                  label={conversationWords.newConversation}
                />
                <BarItem
                  icon={IconMoveTab}
                  label={conversationWords.openAsTab}
                />
              </BarGlass>
              <BarGlass form="group">
                <BarItem icon={IconClose} label={conversationWords.hidePanel} />
              </BarGlass>
            {/snippet}
          </BarFloat>
        </div>
        {@render conversation()}
        {#if paged}
          <!-- Caw's panel holds one view at a time: the page takes it whole,
             its Close leading back to the conversation. -->
          <div class="absolute inset-0 z-3 flex flex-col">
            {@render panel(paged, "sheet")}
          </div>
        {/if}
      </div>
    </Elevated>
  </div>
{:else}
  <div
    class="relative isolate flex h-(--fixture-h) flex-col overflow-clip fold-flat text-tx"
    data-slot="session-fixture"
    style:--fixture-h="{height}px"
  >
    <!-- The shelf: the session's tab, then the bar's trailing glass, a
         step of room above it for the glass's corner counts. -->
    <div
      class="relative z-2 box-content flex h-control-lg flex-none items-end gap-items pbs-items ps-inset pe-items"
    >
      <div class="relative min-w-0 flex-auto">
        <Tabs value="this" variant="flat">
          <TabsList aria-label="Sessions">
            <TabItem label="Continue CawCo open tasks" value="this">
              {#snippet lead()}
                {#if live.length > 0}
                  <IconNeedsYou
                    aria-hidden="true"
                    class="size-icon-16 text-needs"
                  />
                {/if}
              {/snippet}
            </TabItem>
          </TabsList>
        </Tabs>
      </div>
      <div class="relative flex-none self-center max-desk:hidden">
        <BarGlass form="group">
          <BarItem count={100} icon={IconFiles} label="Files, 100" />
          <BarItem label="Jump to session">
            <IconSearch aria-hidden="true" class="text-tx-2" />
          </BarItem>
          <BarItem count={4} icon={IconServer} label="4 machines" />
        </BarGlass>
      </div>
    </div>
    <!-- The conversation, and beside it on a desk the panel a pressed
         row opened; on a phone the panel is a sheet over it. -->
    <div class="relative flex min-h-0 flex-auto">
      <div class="flex min-w-0 flex-auto flex-col">
        {@render conversation()}
      </div>
      {#if paged && !phone.current}
        <div class="flex w-1/2 flex-none flex-col p-items">
          {@render panel(paged, "beside")}
        </div>
      {:else if paged}
        <div class="absolute inset-x-0 bottom-0 top-6 z-3 flex flex-col">
          {@render panel(paged, "sheet")}
        </div>
      {/if}
    </div>
  </div>
{/if}
