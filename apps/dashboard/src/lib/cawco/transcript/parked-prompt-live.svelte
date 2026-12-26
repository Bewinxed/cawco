<script lang="ts" module>
  import type { PendingPermission } from "../stores/sessions.svelte";

  /** The page's word that the hub's list of asks moved while the run stands: `raise` joins it, `withdraw` leaves it, by request id. */
  export const ASKS_MOVED = "parked-prompt-fixture:asks-moved";
  export interface AsksMoved {
    raise?: PendingPermission;
    withdraw?: string;
  }
</script>

<script lang="ts">
  /**
   * A session's conversation with a pick parked in its composer, as the
   * person meets it (ParkedPrompt.stories.ts): its turns, under them the
   * record of each pick already answered (ParkedRecord, at the call that
   * put it), and the real composer (Composer, the app's fleet) grown into
   * the first ask waiting: the asks that hold a turn, the agent's own and
   * its delegates', ahead of the picks, each walked to in its card's head
   * (ask-run.svelte.ts).
   *
   * A direction's drawing is the well the composer draws it in
   * (DirectionWell); where the product frames the graph's stage page in it,
   * this stands the stage's drawing in: the kit's ghost button under the
   * pointer, a command row highlighted and a field, in the direction's grey
   * at night (`DIRECTION_GREYS`). The mock stands at the queue's data: a pick
   * is written to the artifact's choices here and answers the item, as the
   * pane's queue does (parked-queue.svelte.ts), the composer folding back
   * and the next coming in, its record joining the turns; an answer on its
   * Other line, and Dismiss, settle it the same way. `picked`: the pick made on the
   * graph meanwhile, said in the composer before it folds.
   */
  import type { ChoiceEntry } from "@cawco/core/choices";
  import {
    type ParkedDirection,
    type ParkedItem,
    type ParkedPick,
    parkedId,
  } from "@cawco/core/parked";
  import type { UserQuestion } from "@cawco/core/session-messages";
  import { parkedWords } from "@cawco/core/words/parked";
  import { untrack } from "svelte";
  import { SvelteSet } from "svelte/reactivity";
  import MessageBody from "#lib/cawco/MessageBody.svelte";
  import { minimizedCards } from "#lib/cawco/minimized-cards.svelte.js";
  import Turn from "#lib/cawco/turn/Turn.svelte";
  import Who from "#lib/cawco/turn/Who.svelte";
  import { track } from "#lib/platform/track.js";
  import type { AnswerHeard } from "../decisions/host/page.svelte";
  import type { DirectionDrawing } from "../graph/DirectionWell.svelte";
  import { AskRun } from "./ask-run.svelte";
  import Composer from "./Composer.svelte";
  import { ComposerDraft } from "./composer-draft.svelte";
  import { composerFleet } from "./composer-fleet";
  import DirectionStandIn from "./fixtures/DirectionStandIn.svelte";
  import type { ComposerAsk } from "./grown-ask.svelte";
  import ParkedRecord from "./ParkedRecord.svelte";
  import { createCall } from "./parked-fixtures";

  let {
    items,
    settled = [],
    questions = [],
    gate = null,
    also = [],
    drawing = "drawn",
    picked = null,
    minimized = false,
    height = 820,
    again = 0,
  }: {
    /** The picks waiting, oldest first: the first parks in the composer. */
    items: ParkedItem[];
    /** Picks already answered: each record stands at its call in the turns. */
    settled?: ParkedItem[];
    /** What the agent asks, one ask of one or more questions: it holds its turn, so it comes up ahead of the picks. */
    questions?: UserQuestion[];
    /** A permission the agent waits on in place of a question: it holds its turn as one does. */
    gate?: PendingPermission | null;
    /** The asks waiting after those, each by who asks it (its `presentation.asker`): a delegate's question or permission, handed up here. */
    also?: PendingPermission[];
    /** How the graph's stage draws each direction. */
    drawing?: "drawn" | "loading" | "failed";
    /** A direction picked on the graph while the pick stands here, by its name. */
    picked?: string | null;
    /** The first pick folded to its bar on the tray row. */
    minimized?: boolean;
    /** The frame's height, px. */
    height?: number;
    /** Start again's presses. */
    again?: number;
  } = $props();

  const frame = $props.id();
  const SESSION = `s-parked-${frame}`;
  const AGENT = "Claude Code";

  const draft = new ComposerDraft();
  const nothing = () => undefined;

  /** The picks answered here, as the hub's next list would hold them: each its record. */
  let answered = $state<ParkedItem[]>([]);
  /** The asks answered here or withdrawn, by request id. */
  const asked = new SvelteSet<string>();
  /** Those raised since the story started. */
  let raised = $state.raw<PendingPermission[]>([]);
  /** Each artifact's choices as its doc holds them: what a pick here writes. */
  let choices = $state<Record<string, Record<string, ChoiceEntry>>>({});

  // A story's args are the live instance's inputs; Start again starts the queue afresh.
  $effect.pre(() => {
    track(again);
    track(items);
    track(gate);
    track(also);
    answered = [];
    choices = {};
    raised = [];
    asked.clear();
  });

  $effect(() => {
    const heard = (event: Event) => {
      if (!(event instanceof CustomEvent)) {
        return;
      }
      const { raise, withdraw }: AsksMoved = event.detail;
      if (raise) {
        raised = [...raised, raise];
      }
      if (withdraw) {
        asked.add(`${withdraw}-${frame}`);
      }
    };
    addEventListener(ASKS_MOVED, heard);
    return () => removeEventListener(ASKS_MOVED, heard);
  });

  const entry = (patch: Partial<ChoiceEntry>): ChoiceEntry => ({
    options: [],
    note: null,
    value: null,
    pageHash: "fixture",
    at: "2026-11-24T09:30:00.000Z",
    ...patch,
  });

  /** The picks still waiting. */
  const waiting = $derived(
    items.filter(
      (item) => !answered.some((one) => parkedId(one) === parkedId(item))
    )
  );

  /** What the graph picked meanwhile, for the first pick: its key, and what the composer says. */
  const there = $derived.by(() => {
    const [first] = waiting;
    if (!(picked && first?.kind === "directions")) {
      return null;
    }
    const direction = first.directions.find((one) => one.name === picked);
    return direction
      ? {
          key: direction.key,
          said: parkedWords.pickedThere("graph", direction.name),
        }
      : null;
  });

  /** An item answered or dismissed here: its record carries what was written. */
  function answer(item: ParkedItem) {
    const kept = choices[item.artifact.id] ?? {};
    const put = kept[item.kind === "directions" ? "picked" : item.card.id];
    if (put?.ownWords) {
      answered = [
        ...answered,
        {
          ...item,
          state: "answered",
          words: { at: put.at, words: put.note ?? "" },
        },
      ];
      return;
    }
    if (put?.dismissed) {
      answered = [
        ...answered,
        {
          ...item,
          state: "dismissed",
          dismissed: { at: put.at, note: "" },
        },
      ];
      return;
    }
    if (item.kind === "directions") {
      const value = kept.picked?.value;
      answered = [
        ...answered,
        {
          ...item,
          state: "answered",
          picked: typeof value === "string" ? value : null,
          pickedAt: "2026-11-24T09:30:00.000Z",
        },
      ];
      return;
    }
    const card = kept[item.card.id];
    answered = [
      ...answered,
      {
        ...item,
        state: "answered",
        answer: {
          at: "2026-11-24T09:30:00.000Z",
          options: card?.options ?? [],
          note: card?.note ?? "",
        },
      },
    ];
  }

  /** The asks that hold a turn, in the order they were raised, each drawing's ids its own. */
  const requests = $derived(
    [
      ...(questions.length > 0
        ? [
            {
              heard: 0,
              instanceId: SESSION,
              requestId: "r-question",
              toolName: "AskUserQuestion",
              input: { questions },
              presentation: {
                asker: AGENT,
                changes: [],
                fields: [],
                summary: questions[0].question,
              },
            },
          ]
        : []),
      ...(gate
        ? [{ ...gate, presentation: { ...gate.presentation, asker: AGENT } }]
        : []),
      ...also,
      ...raised,
    ]
      .map((one) => ({ ...one, requestId: `${one.requestId}-${frame}` }))
      .filter((one) => !asked.has(one.requestId))
  );

  /** Pick `item`, as the pane hands it to the composer. */
  const pickAsk = (item: ParkedItem): ComposerAsk => {
    const kept = choices[item.artifact.id] ?? {};
    const here = item === waiting[0] ? there : null;
    return {
      kind: "parked",
      item,
      asker: AGENT,
      from: null,
      run,
      choices: here ? { ...kept, picked: entry({ value: here.key }) } : kept,
      elsewhere: here?.said ?? null,
      drawing: direction,
      piece: cardPiece,
      onpick: (key) => {
        choices[item.artifact.id] = { ...kept, picked: entry({ value: key }) };
        return null;
      },
      onchoose: (card, change) => {
        choices[item.artifact.id] = {
          ...kept,
          [card]: entry({ ...kept[card], ...change }),
        };
        return null;
      },
      onwords: (words) => {
        const key = item.kind === "directions" ? "picked" : item.card.id;
        choices[item.artifact.id] = {
          ...kept,
          [key]: entry({ ownWords: true, note: words }),
        };
        return null;
      },
      onanswered: () => answer(item),
      // The fixture has no panel: an open is answered with nothing.
      onopen: () => Promise.resolve(null),
    };
  };

  /** What waits, walked as the pane walks it. */
  const run: AskRun = new AskRun({
    stands: () => ask !== null,
    waiting: () => [
      ...requests.map((one) => one.requestId),
      ...waiting.map(parkedId),
    ],
  });
  const ask = $derived.by((): ComposerAsk | null => {
    const request = requests.find((one) => one.requestId === run.front);
    if (request) {
      return {
        asker: request.presentation.asker,
        from:
          request.presentation.asker === AGENT
            ? null
            : request.presentation.asker,
        onanswer: () => {
          asked.add(request.requestId);
          return null;
        },
        request,
        run,
      };
    }
    const item = waiting.find((one) => parkedId(one) === run.front);
    return item ? pickAsk(item) : null;
  });

  // Folded to its bar as the story opens, when the story says so.
  $effect.pre(() => {
    const [first] = items;
    const fold = minimized;
    if (first) {
      // Untracked: the store reads its own set as it writes.
      untrack(() => minimizedCards[fold ? "fold" : "raise"](parkedId(first)));
    }
  });

  /** The records in the turns: those the story starts with, then those answered here. */
  const records = $derived([...settled, ...answered]);
  /** How the stage draws direction `one`: a failure is the second's, whose component threw. */
  const wellOf = (one: ParkedDirection): DirectionDrawing =>
    drawing === "failed" && one.name === "Two steps up"
      ? {
          state: "failed",
          why: "This direction couldn't be drawn: HoverTwoSteps.stories.ts threw as it mounted (TypeError: tokens is undefined).",
        }
      : { state: drawing === "failed" ? "drawn" : drawing };
</script>

<!-- A canvas or a preview has no hub to draw it here: its card's pictures and diagrams stand for what options show. -->
{#snippet cardPiece()}{/snippet}

<!-- A direction as the graph's stage draws it, in its grey at night; or the one drawing every direction is an answer of. -->
{#snippet direction(
  pick: ParkedPick,
  one: ParkedDirection,
  onanswer: AnswerHeard | undefined
)}
  <DirectionStandIn
    answers={onanswer ? pick.directions : []}
    direction={one}
    drawing={wellOf(one)}
    {onanswer}
    onretry={nothing}
  />
{/snippet}

<div
  class="relative isolate flex h-(--fixture-h) flex-col overflow-clip fold-flat ground-here text-tx"
  data-slot="parked-fixture"
  style:--fixture-h="{height}px"
>
  <div class="min-h-0 flex-auto overflow-y-auto fold-room-0 px-inset pt-inset">
    <div class="mx-auto max-w-measure tx-columns">
      <Turn>
        <Who name={AGENT} />
        <MessageBody
          source="The night hover grey is the last open piece of the dark pass. I've put both greys on the real controls they reach, so you can see where each one lands."
        />
      </Turn>
      {#each records as record (parkedId(record))}
        <ParkedRecord
          asker={AGENT}
          items={[record]}
          message={createCall(record)}
        />
      {/each}
    </div>
  </div>
  <div class="pointer-events-none absolute inset-0 z-1">
    <Composer
      agentName={AGENT}
      {ask}
      {draft}
      fleet={composerFleet}
      onstop={nothing}
      onsubmit={nothing}
      showing={SESSION}
    />
  </div>
</div>
