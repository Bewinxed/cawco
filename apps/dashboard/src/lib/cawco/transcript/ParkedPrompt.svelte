<script lang="ts">
  /**
   * A pick a session put to the person outside a tool call, parked in its
   * composer (core parked.ts), held in the composer's grown shape as a
   * question is (Prompt, grown-ask.svelte.ts), and answered here as it is
   * where it lives:
   *
   * - **A design's directions** (its design graph's): the graph's ask, then
   *   each direction side by side, its live drawing over its name and the
   *   agent's line on where in the product its value shows; stacked one
   *   under another where the composer is narrow (graph/DirectionPick,
   *   which a reply's block draws a design's directions with too). The
   *   drawing is drawn from the design's build (`drawing`, DirectionDrawing). Each
   *   name is an option chip with its digit: a press, Space or the digit
   *   picks, writing the graph's `picked` as the graph head's Pick does.
   *   Directions that are answers of one live story stand as that story
   *   alone, and a press on the option in it is the pick.
   * - **A decision card** (its page's): the page's own card (decisions/host
   *   Decision and Option), its question, its options with Recommended,
   *   what each gets and costs and the agent's reason, each option's digit,
   *   and Other as its last option, drawn bare on the composer's surface
   *   (parked/ParkedDecision). What it and its options show is drawn as on the
   *   page, in the row the composer grows to hold, its reason under them. A
   *   press picks; a several-pick card's picks are its draft until Answer
   *   keeps them on its page, since one kept there answers it. An `enlarged`
   *   card's options show more than a composer reads: they stand in words,
   *   and Open to decide opens its page.
   *
   * Only what answering needs stands on it (tsk-521): no Dismiss and no
   * note. Other grows, where it stands, into the composer for an answer in
   * the person's own words (OwnAnswer), which its send or Enter gives, kept
   * on its artifact as his answer with no pick (parked-queue
   * `answerInWords`), with its pictures and files; its session hears it as
   * it hears a pick. A pick made after it opened is the answer, and Other
   * goes back to waiting, its words unsent.
   *
   * Picked where it lives meanwhile, the chosen option is drawn chosen and
   * the line says where, before the composer folds back.
   */
  import type { ChoiceEntry } from "@cawco/core/choices";
  import { parkedId } from "@cawco/core/parked";
  import { plainReferences } from "@cawco/core/reference-faces";
  import { askWords } from "@cawco/core/words/asks";
  import { changingWords } from "@cawco/core/words/changing";
  import { commonWords } from "@cawco/core/words/common";
  import { parkedWords as words } from "@cawco/core/words/parked";
  import { type Snippet, setContext, tick, untrack } from "svelte";
  import { AgentMark } from "#lib/components/ui/agent-mark/index.js";
  import { Button, claimPrimary } from "#lib/components/ui/button/index.js";
  import {
    OptionGroup,
    OptionGroupItem,
  } from "#lib/components/ui/option-group/index.js";
  import { IconCheck } from "#lib/icons.js";
  import { morph } from "#lib/platform/motion/morph.svelte.js";
  import { openField } from "#lib/platform/open-field.js";
  import { track } from "#lib/platform/track.js";
  import AskedWords from "../AskedWords.svelte";
  import { keepAskDraft, pickDrafts } from "../ask-drafts.svelte";
  import { parkedCardReads } from "../decisions/host/card-props";
  import {
    DECISION_HOST,
    type DecisionHost,
    hearWidths,
    MEDIA_WIDTHS,
  } from "../decisions/host/page.svelte";
  import DirectionPick from "../graph/DirectionPick.svelte";
  import { cardRow, sharedRow } from "../parked/card-row";
  import ParkedDecision from "../parked/ParkedDecision.svelte";
  import { OWN_FIELD, OWN_OPTION } from "../question";
  import { sessionAgentMark } from "../session-status";
  import WorkMark from "../waiting/WorkMark.svelte";
  import AskDivider from "./AskDivider.svelte";
  import AskHeadControls from "./AskHeadControls.svelte";
  import type { ParkedPromptProps } from "./ask-cards";
  import { askNeeds } from "./ask-needs.svelte";
  import { askSize as size } from "./ask-size.svelte";
  import { focusIsLoose, stackHold } from "./composer-stack.svelte";
  import { parkedReads, rowDrawnOf } from "./grown-ask.svelte";
  import OwnAnswer from "./OwnAnswer.svelte";
  import { askPartsOf } from "./stack-floors";
  import WorkedOn from "./WorkedOn.svelte";

  const primary = claimPrimary();

  let {
    item,
    asker = "the agent",
    from = null,
    run,
    shown = false,
    choices,
    elsewhere = null,
    drawing: drawingOf,
    piece,
    onpick,
    onchoose,
    onwords,
    onanswered,
    onopen,
    onminimize,
    pane = "",
    workedOn,
  }: ParkedPromptProps = $props();

  let card = $state<HTMLElement>();
  let body = $state<HTMLElement>();
  /** A card's reason, read beside its question and options on a desk (theme.css `ask-columns`). */
  let read = $state<HTMLElement | null>(null);
  /** The question and its options, beside the reason on a desk. */
  let answerPart = $state<HTMLElement | null>(null);
  let foot = $state<HTMLElement | null>(null);
  /** Why the last write wasn't kept; null once one was. */
  let refused = $state<string | null>(null);
  /** What the last write was, for what its refusal says: a pick, his own words, or its dials' values. */
  let writing = $state<keyof typeof NOT_KEPT>("pick");
  /** What a refusal says, by what was written. */
  const NOT_KEPT = {
    pick: words.notKept,
    values: words.valuesNotKept,
    words: words.wordsNotKept,
  };

  /** The pick opened at full size on its graph, at direction `key` (none: as it stands): the card's one open and each option's expand. Why it didn't open stands under the card. */
  async function openOn(key: string | null) {
    const why = await onopen(key);
    if (why) {
      refused = why;
    }
  }

  /** A direction's pick, by its key, as its graph keeps it. */
  const pickedKey = $derived.by(() => {
    if (item.kind !== "directions") {
      return null;
    }
    const kept = choices.picked?.value;
    return typeof kept === "string" &&
      item.directions.some((one) => one.key === kept)
      ? kept
      : item.picked;
  });

  /** What changed, on one that is back after a change: said first. */
  const since = $derived(item.since && plainReferences(item.since));
  const itemId = $derived(parkedId(item));
  const askedBy = $derived(item.askedBy);
  /** What is typed on it and not sent, kept until the pick is over (ask-drafts.svelte.ts). */
  const draft = $derived(pickDrafts.of(itemId, askedBy));
  keepAskDraft(() => draft);

  function pick(key: string) {
    draft.value.otherOpen = false;
    writing = "pick";
    refused = onpick(key);
    if (refused === null) {
      onanswered();
    }
  }

  /* ---- an answer in his own words, or none --------------------------- */

  /** The Other chip's value: no option of the pick's. */
  const OTHER = "\u0000other";
  /** Other has grown into the field for his own words. */
  const otherOpen = $derived(draft.value.otherOpen);
  /** What is written on it, kept while it is closed: opened again, it is there. */
  const own = $derived(draft.value.own);
  /** What the pick asks, as the line's name says it. */
  const asked = $derived(
    plainReferences(item.kind === "directions" ? item.ask : item.card.question)
  );

  /** Other grows into the field for his own words, the keys in it. */
  function openOther(event: MouseEvent) {
    event.preventDefault();
    openField(
      () => {
        draft.value.otherOpen = true;
      },
      () => card?.querySelector<HTMLElement>(OWN_FIELD)
    );
  }

  /** Answered in his own words, the field's: the pick folds away and its session hears it. */
  function answerInWords() {
    writing = "words";
    refused = onwords(own.trim());
    if (refused === null) {
      onanswered();
    }
  }

  /** Esc folds the field back into Other, the keys on it. */
  function shutOther() {
    openField(
      () => {
        draft.value.otherOpen = false;
      },
      () => card?.querySelector<HTMLElement>(OWN_OPTION)
    );
  }

  /* ---- a decision card --------------------------------------------- */

  const cardId = $derived(item.kind === "card" ? item.card.id : "");
  /** The card's entry as its page keeps it, the picks made here and not sent over its own. */
  const cardEntry = $derived.by((): ChoiceEntry | undefined => {
    const kept = choices[cardId];
    const { options } = draft.value;
    return options.length === 0
      ? kept
      : {
          options,
          note: kept?.note ?? null,
          value: null,
          pageHash: kept?.pageHash ?? "",
          at: kept?.at ?? "",
        };
  });
  const chosen = $derived(draft.value.options);

  /** The widths of what a card's options share, as their wells say them. */
  const sharedDrawn = hearWidths();
  /** The card stands on this host: its picks and note are the composer's, written to its page. */
  setContext<DecisionHost>(DECISION_HOST, {
    bare: true,
    beside: () => reads,
    row: () => (item.kind === "card" ? cardRow(item, drawn) : null),
    shared: {
      hear: sharedDrawn.hear,
      widest: () =>
        (item.kind === "card" ? sharedRow(item, sharedDrawn)?.widest : 0) ?? 0,
    },
    // The card draws Other as its last option; the field it grows into and its words stay this card's.
    other: { line: ownField, open: () => otherOpen, press: openOther },
    picks: () => (cardEntry ? { ...choices, [cardId]: cardEntry } : choices),
    bridge: () => ({
      // Drawn bare, the card shows no note (Decision `bare`).
      note: () => Promise.resolve(),
      // Its dials' values, kept on its page as the page keeps them.
      set: (key, value) => {
        writing = "values";
        refused = onchoose(key, { value });
        return Promise.resolve();
      },
    }),
    pick: (choice, options) => {
      // A pick is the answer: the line's words go back to waiting, unsent.
      draft.value.otherOpen = false;
      // One pick answers the card; several wait for Answer.
      if (item.kind === "card" && item.card.multiple) {
        draft.value.options = options;
        return;
      }
      writing = "pick";
      refused = onchoose(choice, { options });
      if (refused === null && options.length > 0) {
        onanswered();
      }
    },
  });

  /** Answer: a several-pick card's picks. His own words go by their field's send. */
  function answer() {
    writing = "pick";
    refused = onchoose(cardId, { options: [...chosen] });
    if (refused === null) {
      onanswered();
    }
  }

  /** Answer stands: a several-pick card's picks are made, and Other, whose field sends its own words, is shut. */
  const answers = $derived(
    !otherOpen &&
      item.kind === "card" &&
      !!item.card.multiple &&
      chosen.length > 0
  );
  /** The card's options show more than a composer reads: its page is where they are judged. */
  const decidesElsewhere = $derived(
    item.kind === "card" && item.pick === "enlarged"
  );
  /** The pick is made inside its one drawing, here: its card opens it at full size, and nothing sends him elsewhere to decide. */
  const decidesInside = $derived(
    item.kind === "directions" &&
      item.pick !== "enlarged" &&
      item.directions[0]?.answer !== undefined
  );
  const hasFoot = $derived(
    decidesElsewhere ||
      item.kind === "directions" ||
      answers ||
      !!elsewhere ||
      refused !== null
  );

  /** The card's options, with what each shows: what its answer needs in view (stack-floors.ts `askPartsOf`, by the card's `data-needs-through`). */
  let through = $state<HTMLElement | null>(null);
  $effect(() => {
    track(item);
    through = card ? (askPartsOf(card)?.through ?? null) : null;
  });
  /** Its card on the composer's stack: the height the person gave it, its least and whether it reads, told back. */
  const hold = stackHold();
  const needs = askNeeds(
    // Its parts by their marks (`data-needs`), as the first paint finds them.
    () => (card && body && through ? askPartsOf(card) : null),
    () => [otherOpen, hasFoot, refused, elsewhere, read, answerPart, foot],
    hold?.first
  );

  /** A card gives its reason to read first: on a desk it stands beside the answer. */
  const reads = $derived(parkedReads(item));
  $effect(() => {
    if (hold) {
      hold.floor = needs.floor;
      hold.reads = reads;
    }
  });
  /** The pick's drawings' widths, as their wells say them (DirectionPick): the composer grows to hold their row. */
  const drawn = hearWidths();
  setContext(MEDIA_WIDTHS, drawn.hear);
  /** The row they stand in, or a card's shared drawings where those are wider. */
  const row = $derived(rowDrawnOf(item, drawn, sharedDrawn));
  $effect(() => {
    if (hold) {
      hold.draws = row;
    }
  });

  // Once it stands, and nothing else holds the keys (the composer's field
  // let them go as it grew), the keys go to its options: a digit picks.
  $effect(() => {
    if (!(shown && (hold?.seen ?? true))) {
      return;
    }
    untrack(async () => {
      if (hold?.walked) {
        return;
      }
      await tick();
      const active = document.activeElement;
      // Under a finger there are no digits to press, and no ring is drawn.
      if (focusIsLoose(active, card) && matchMedia("(pointer: fine)").matches) {
        // A pick made inside its drawing has no option here: the foot's Other is none of its answers.
        card
          ?.querySelector<HTMLElement>(
            '[data-slot="body"] [data-slot="option"][tabindex="0"]'
          )
          ?.focus({ preventScroll: true });
        // What it asks stays in view: the body opens at its top.
        body?.scrollTo({ top: 0 });
      }
    });
  });

  /** What the card is and who asks, as a screen reader names it. */
  const cardLabel = $derived(
    item.kind === "directions"
      ? words.pickFrom(asker)
      : words.decisionFrom(asker)
  );
  /** The asking session's mark (core parked.ts `askedBy`): its agent, playing what it is doing. */
  const askingMark = $derived(sessionAgentMark(item.askedBy));
  const title = $derived.by(() => {
    if (workedOn) {
      return changingWords.title(workedOn);
    }
    if (item.kind === "directions") {
      return from ? words.pickFrom(from) : words.pick;
    }
    return from ? words.decisionFrom(from) : words.decision;
  });
</script>

<!-- Other grown where it stands: the option its first row, the composer under it. -->
{#snippet ownField(option: Snippet)}
  <div class="w-full min-w-0">
    <OwnAnswer
      action={words.answer}
      head={option}
      onescape={shutOther}
      onsubmit={answerInWords}
      onwrite={(entry) => {
        draft.value.own = entry;
      }}
      own={draft.own()}
      to={{ session: askedBy }}
      value={own}
    />
  </div>
{/snippet}

<!-- The grown shape is the surface (Composer draws it): the card is what
     stands in it, its title on top, its foot on the pill's top edge, and
     what it asks scrolls between the two, as tall as the room over the pill
     allows, and at most 40% of the composer's column or what its options
     need, up to 60%, or as tall as the person sized it by its handle
     (`stack-held-ask-room`, StackCard). The card's inset is on each part
     rather than on the card, and the body pads its own four sides, so the
     body clips at the card's edge and its chips' rings and the directions'
     cards draw whole inside that padding. -->
<section
  aria-label={workedOn ? plainReferences(title) : cardLabel}
  class="group/hitl @container/parked ask-columns relative flex stack-held-ask-room flex-col"
  data-reads={reads || undefined}
  data-slot="hitl"
  data-parked={item.kind}
  data-state={shown ? "open" : "closed"}
  style:--ask-answer={needs.answer}
  style:--ask-read={needs.read}
  style:--stack-floor={needs.floor > 0 ? `${needs.floor}px` : undefined}
  style:--stack-h={hold?.height}
  style:--ask-read-share={size.read ?? undefined}
  data-floor-of="ask"
  data-keeps-draft
  data-needs-through
  bind:this={card}
>
  <h2
    data-ask-title
    class={[
      "flex items-center gap-inside px-inset pt-inset mark-line type-label text-tx [&>[data-slot=glyph]]:mark-room",
    ]}
  >
    <!-- The asking session's own mark, as every ask is headed (Prompt):
         the title's words say what kind of pick it is. -->
    {#if workedOn}
      <WorkMark state={workedOn.state} />
    {:else}
      <AgentMark
        agent={askingMark.agent ?? ""}
        aria-label={asker}
        class="flex-none"
        title={asker}
        data-slot="glyph"
        size="dot"
        state={askingMark.state}
      />
    {/if}
    <span
      class="min-w-0 shrink-100 overflow-clip text-ellipsis whitespace-nowrap"
      data-slot="title"><AskedWords text={title} /></span
    >
    <AskHeadControls id={itemId} {onminimize} {run} />
  </h2>
  {#if workedOn}
    <WorkedOn class="px-inset" here={pane} of={workedOn} />
  {/if}

  <div
    class={[
      "kit-edge-fade-block relative min-h-0 min-w-0 flex-auto overflow-y-auto px-inset pt-groups fold-room-groups",
    ]}
    data-ask-body
    data-slot="body"
    bind:this={body}
    data-needs="body"
  >
    {#if since}
      <p
        class="mb-items max-w-measure text-pretty wrap-anywhere type-body text-tx"
        data-slot="since"
        dir="auto"
      >
        {since}
      </p>
    {/if}
    {#if item.kind === "directions"}
      <!-- The kit's option card: its ask heading it, each direction side by
           side with the graph's own pick (DirectionPick). -->
      <DirectionPick
        acts={false}
        artifact={item.artifact}
        directions={item.directions}
        enlarged={item.pick === "enlarged"}
        ondecide={() => openOn(null)}
        onopen={(direction) => openOn(direction.key)}
        onpick={pick}
        onunpicked={(why) => {
          writing = "pick";
          refused = why;
        }}
        picked={pickedKey}
        question={item.ask}
      >
        {#snippet drawing(direction, onanswer)}
          {@render drawingOf(item, direction, onanswer)}
        {/snippet}
      </DirectionPick>
    {:else}
      {#if reads}
        <!-- A card of words' reason, read beside its question and options where
             the composer is a desk's width (`ask-columns`); narrower, the
             card says it under its options, as a page's card does. -->
        <div
          bind:this={read}
          data-needs="read"
          class="hidden @phone/ask:flex flex-col gap-items text-pretty wrap-anywhere text-tx-2 type-body"
          data-ask-read
          data-slot="why"
        >
          {#each parkedCardReads(item.card) as said, place (place)}
            <p dir="auto">
              {#each said as one, at (at)}{#if one.lead}<bdi>{one.lead}</bdi
                  >{" "}{/if}{one.words}{" "}{/each}
            </p>
          {/each}
        </div>
      {/if}
      <div
        bind:this={answerPart}
        data-needs="answer"
        class="min-w-0"
        data-ask-answer
      >
        <ParkedDecision {item} {piece} />
      </div>
    {/if}
  </div>

  <!-- What answers the pick, in view whatever scrolls over it: Open to
       decide where its pictures are drawn small or not at all (the option
       card's own rule, DirectionPick; a pick made inside its one drawing has
       none), giving way to Other's field, Other with the field it grows
       into, and Answer. -->
  {#if hasFoot}
    <div
      bind:this={foot}
      data-needs="foot"
      class="flex-none px-inset pb-groups"
      data-ask-foot
      data-slot="foot"
    >
      {#if elsewhere}
        <p
          class="mb-items text-tx-2 type-meta"
          data-slot="elsewhere"
          role="status"
        >
          {elsewhere}
        </p>
      {:else if refused}
        <p class="mb-items text-danger type-meta" role="alert">
          {NOT_KEPT[writing](refused)}
        </p>
      {/if}
      <div class="flex min-w-0 flex-wrap items-center gap-items">
        {#if (item.kind === "directions" || decidesElsewhere) && !(otherOpen || decidesInside)}
          <div
            class={[
              "flex-none",
              item.pick !== "enlarged" && "hidden @max-tiles-pair/parked:flex",
            ]}
            data-slot="decide"
          >
            <Button
              label={commonWords.openToDecide}
              onclick={() => openOn(null)}
              size="sm"
              primary={answers ? undefined : primary}
            />
          </div>
        {/if}
        {#if item.kind === "directions"}
          {#snippet otherOption()}
            <OptionGroupItem
              data-own-option
              head={otherOpen}
              onclick={openOther}
              value={OTHER}
            >
              <span
                class="min-w-0 text-pretty wrap-anywhere"
                data-slot="opt-label">{words.other}</span
              >
            </OptionGroupItem>
          {/snippet}
          <!-- His own words in place of a pick: the question card's Other,
               its chip growing into its field. -->
          <div
            class="flex min-h-control-md min-w-0 flex-auto items-center"
            data-slot="other"
          >
            <OptionGroup
              aria-label={askWords.yourAnswerTo(asked)}
              class={otherOpen ? "w-full" : "flex-none"}
              {@attach morph()}
              value={otherOpen ? [OTHER] : []}
            >
              {#if otherOpen}
                {@render ownField(otherOption)}
              {:else}
                {@render otherOption()}
              {/if}
            </OptionGroup>
          </div>
        {/if}
        {#if answers}
          <Button
            {primary}
            fit="prompt"
            icon={IconCheck}
            label={words.answer}
            onclick={answer}
            size="sm"
          />
        {/if}
      </div>
    </div>
  {/if}
  {#if reads}
    <AskDivider card={card ?? null} {read} />
  {/if}
</section>
