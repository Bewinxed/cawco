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
   *   press picks; a several-pick card picks until Answer. An `enlarged`
   *   card's options show more than a composer reads: they stand in words,
   *   and Open to decide opens its page.
   *
   * Only what answering needs stands on it (tsk-521): no Dismiss and no
   * note. Other opens a line for an answer in the person's own
   * words, which Answer or Enter sends, kept on its artifact as his answer
   * with no pick (parked-queue `answerInWords`); its session hears it as it
   * hears a pick. A pick made after the line opened is the answer, and the
   * line goes back to waiting, its words unsent.
   *
   * Picked where it lives meanwhile, the chosen option is drawn chosen and
   * the line says where, before the composer folds back. Its title, body and
   * foot come up with the shape one after another and sink back as it folds,
   * as the question's do (Prompt).
   */
  import type { ChoiceEntry } from "@cawco/core/choices";
  import type { CanvasPiece, PreviewPiece } from "@cawco/core/option-pieces";
  import {
    type ParkedCard,
    type ParkedDirection,
    type ParkedItem,
    type ParkedPick,
    parkedId,
  } from "@cawco/core/parked";
  import { plainReferences } from "@cawco/core/reference-faces";
  import { askWords } from "@cawco/core/words/asks";
  import { commonWords } from "@cawco/core/words/common";
  import { parkedWords as words } from "@cawco/core/words/parked";
  import { type Snippet, setContext, tick, untrack } from "svelte";
  import { AgentMark } from "#lib/components/ui/agent-mark/index.js";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import { Button, claimPrimary } from "#lib/components/ui/button/index.js";
  import {
    OptionGroup,
    OptionGroupItem,
  } from "#lib/components/ui/option-group/index.js";
  import { IconCheck, IconChevronDown } from "#lib/icons.js";
  import { staggered } from "#lib/platform/motion/curves.svelte.js";
  import { openField } from "#lib/platform/open-field.js";
  import { track } from "#lib/platform/track.js";
  import AnswerField from "../AnswerField.svelte";
  import { keepAskDraft, pickDrafts } from "../ask-drafts.svelte";
  import { parkedCardReads } from "../decisions/host/card-props";
  import {
    type AnswerHeard,
    DECISION_HOST,
    type DecisionHost,
    hearWidths,
    MEDIA_WIDTHS,
  } from "../decisions/host/page.svelte";
  import DirectionPick from "../graph/DirectionPick.svelte";
  import { cardRow, sharedRow } from "../parked/card-row";
  import ParkedDecision from "../parked/ParkedDecision.svelte";
  import { sessionAgentMark } from "../session-status";
  import AskDivider from "./AskDivider.svelte";
  import { askNeeds } from "./ask-needs.svelte";
  import { askSize as size } from "./ask-size.svelte";
  import { focusIsLoose, stackHold } from "./composer-stack.svelte";
  import { parkedReads, rowDrawnOf } from "./grown-ask.svelte";
  import { askPartsOf } from "./stack-floors";

  const primary = claimPrimary();

  let {
    item,
    asker = "the agent",
    place = null,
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
  }: {
    /** The item, as the hub listed it. */
    item: ParkedItem;
    asker?: string;
    /** Where it stands among the asks waiting ("2 of 3"); none when it is alone. */
    place?: { at: number; of: number } | null;
    /** Whether what stands in the shape is up. */
    shown?: boolean | "desk";
    /** Its artifact's choices as its doc holds them now: a pick or note made where it lives shows here at once. */
    choices: Record<string, ChoiceEntry>;
    /** It was answered where it lives while it stood here: what was picked there, said before the composer folds. */
    elsewhere?: string | null;
    /** A direction of the pick, drawn from its design's build (DirectionDrawing), and what hears it answer where it is the one story that does. */
    drawing: Snippet<[ParkedPick, ParkedDirection, AnswerHeard | undefined]>;
    /** A canvas or a live preview an option of a card shows (parked/CardPiece). */
    piece: Snippet<[ParkedCard, CanvasPiece | PreviewPiece]>;
    /** A direction picked, by its key: the graph's `picked`; a sentence when it was not kept. */
    onpick: (key: string) => string | null;
    /** A card's options picked, its note, or its dials' values under their own key: kept on its page; a sentence when it was not. */
    onchoose: (
      card: string,
      change: { options: string[] } | { note: string } | { value: unknown }
    ) => string | null;
    /** Answered here in the person's own words, with no pick: kept on its artifact; a sentence when it was not. */
    onwords: (words: string) => string | null;
    /** Answered here: the composer folds back and the next comes in. */
    onanswered: () => void;
    /** Its design opened at full size on its graph, at a direction or as it stands, on the panel of the conversation on screen; a sentence when it was not. */
    onopen: (key: string | null) => Promise<string | null>;
    /** Folds it down to its bar over the composer, answering nothing. */
    onminimize?: () => void;
  } = $props();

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
  /** The line for his own words stands open (Other pressed). */
  const otherOpen = $derived(draft.value.otherOpen);
  /** What is written on it, kept while it is closed: opened again, it is there. */
  const own = $derived(draft.value.own);
  let otherField = $state<HTMLInputElement | null>(null);
  /** What the pick asks, as the line's name says it. */
  const asked = $derived(
    plainReferences(item.kind === "directions" ? item.ask : item.card.question)
  );
  /** His own words are the answer: the line is open and holds some. */
  const ownAnswer = $derived(otherOpen && own.trim() !== "");

  /** Other: the line opens for his own words, the keys on it. */
  function openOther(event: MouseEvent) {
    event.preventDefault();
    openField(
      () => {
        draft.value.otherOpen = true;
      },
      () => otherField
    );
  }

  /** Answered in his own words, the line's: the pick folds away and its session hears it. */
  function answerInWords() {
    writing = "words";
    refused = onwords(own.trim());
    if (refused === null) {
      onanswered();
    }
  }

  /** Enter sends the line's words; Esc puts the line down, the keys back on Other. */
  function otherKey(event: KeyboardEvent) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      draft.value.otherOpen = false;
      card
        ?.querySelector<HTMLElement>('[data-slot="other"] [data-slot="option"]')
        ?.focus();
      return;
    }
    if (event.key !== "Enter" || event.shiftKey || event.isComposing) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (ownAnswer) {
      answerInWords();
    }
  }

  /* ---- a decision card --------------------------------------------- */

  /** The note typed here, kept with the pick; the page's own until then. Never sent alone: words without a pick are the Other line's. */
  let note = $state("");
  const cardId = $derived(item.kind === "card" ? item.card.id : "");
  /** The card's entry as its page keeps it, the note typed here over its own. */
  const cardEntry = $derived.by((): ChoiceEntry | undefined => {
    const kept = choices[cardId];
    return note === ""
      ? kept
      : {
          options: kept?.options ?? [],
          note,
          value: null,
          pageHash: kept?.pageHash ?? "",
          at: kept?.at ?? "",
        };
  });
  const chosen = $derived(cardEntry?.options ?? []);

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
    // The card draws Other as its last option; the line and its words stay this card's.
    other: {
      open: () => otherOpen,
      press: openOther,
      text: () => own,
      write: (text) => {
        draft.value.own = text;
      },
      keys: otherKey,
      field: (field) => {
        otherField = field;
      },
    },
    picks: () => (cardEntry ? { ...choices, [cardId]: cardEntry } : choices),
    bridge: () => ({
      note: (_choice, text) => {
        note = text;
        return Promise.resolve();
      },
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
      writing = "pick";
      refused = onchoose(choice, { options });
      if (refused !== null) {
        return;
      }
      if (note.trim() !== "") {
        refused = onchoose(choice, { note });
      }
      // One pick answers the card; several wait for Answer.
      if (
        refused === null &&
        item.kind === "card" &&
        !item.card.multiple &&
        options.length > 0
      ) {
        onanswered();
      }
    },
  });

  /** Answer: his own words when the line holds them; else a several-pick card's picks, its note with them. */
  function answer() {
    if (ownAnswer) {
      answerInWords();
      return;
    }
    writing = "pick";
    if (note.trim() !== "") {
      refused = onchoose(cardId, { note });
    }
    if (refused === null) {
      onanswered();
    }
  }

  /** Answer stands: his own words written, or a several-pick card's picks made. */
  const answers = $derived(
    ownAnswer ||
      (item.kind === "card" && !!item.card.multiple && chosen.length > 0)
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

  /** The asking session's mark (core parked.ts `askedBy`): its agent, playing what it is doing. */
  const askingMark = $derived(sessionAgentMark(item.askedBy));
  const title = $derived(
    item.kind === "directions"
      ? words.pickFrom(asker)
      : words.decisionFrom(asker)
  );
  /** The part classes every part of the card comes up with (Prompt's). */
  const PART =
    "opacity-0 transition-fade-slide motion-safe:translate-y-2 prompt-shown:opacity-100 prompt-shown:translate-none prompt-shown:delay-(--part-delay)";
</script>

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
  aria-label={title}
  class="group/hitl @container/parked ask-columns relative flex stack-held-ask-room flex-col"
  data-prompt-shown={shown === "desk" ? "desk" : shown || undefined}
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
      PART,
    ]}
    style:--part-delay={staggered(0)}
  >
    <!-- The asking session's own mark, as every ask is headed (Prompt):
         the title's words say what kind of pick it is. -->
    <AgentMark
      agent={askingMark.agent ?? ""}
      class="flex-none"
      data-slot="glyph"
      size="dot"
      state={askingMark.state}
    />
    <span
      class="min-w-0 shrink-100 overflow-clip text-ellipsis whitespace-nowrap"
      data-slot="title">{title}</span
    >
    {#if place && place.of > 1}
      <Badge class="ms-auto flex-none" data-box data-num figures="tabular"
        >{place.at} of {place.of}</Badge
      >
    {/if}
    {#if onminimize}
      <Button
        aria-label="Minimize"
        class={[
          "hitbox pointer-coarse:hitbox:touch-area -my-inside flex-none",
          !(place && place.of > 1) && "ms-auto",
        ]}
        data-box
        margin="beside-num"
        onclick={onminimize}
        size="icon-xs"
        title="Minimize"
        tone="muted"
        variant="ghost"
      >
        <IconChevronDown />
      </Button>
    {/if}
  </h2>

  <div
    class={[
      "kit-edge-fade-block relative min-h-0 min-w-0 flex-auto overflow-y-auto px-inset pt-groups fold-room-groups",
      PART,
    ]}
    data-ask-body
    data-slot="body"
    bind:this={body}
    data-needs="body"
    style:--part-delay={staggered(1)}
  >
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
       none), giving way to Other's line, Other with the line it opens, and
       Answer. -->
  {#if hasFoot}
    <div
      bind:this={foot}
      data-needs="foot"
      class={["flex-none px-inset pb-groups", PART]}
      data-ask-foot
      data-slot="foot"
      style:--part-delay={staggered(2)}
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
          <!-- His own words in place of a pick: the question card's Other,
               its chip and its line in one row. -->
          <div
            class="flex min-h-control-md min-w-0 flex-auto items-center gap-items"
            data-slot="other"
          >
            <OptionGroup
              aria-label={askWords.yourAnswerTo(asked)}
              class="flex-none"
              value={otherOpen ? [OTHER] : []}
            >
              <OptionGroupItem onclick={openOther} value={OTHER}>
                <span
                  class="min-w-0 text-pretty wrap-anywhere"
                  data-slot="opt-label">{words.other}</span
                >
              </OptionGroupItem>
            </OptionGroup>
            {#if otherOpen}
              <AnswerField
                class="flex-1"
                data-other
                oninput={(event) => {
                  draft.value.own = event.currentTarget.value;
                }}
                onkeydown={otherKey}
                question={asked}
                value={own}
                bind:ref={otherField}
              />
            {/if}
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
