<!--
  One decision: a raised card on the page's recessed ground (DESIGN.md, The
  Frame Recesses Rule; --radius-xl, a decision page's panels; the tile
  shadow, no border; 18px in, 14px under a finger). The card carries its id
  twice: `data-cawco-choice`, which the overlay's bridge picks on (a click
  on an option's `data-option` stores it, pick.ts), and `id="decision-<id>"`,
  which a pin's selector holds on to across revisions. Its head is its
  question; right under it its options, then who decided it and its note,
  so every choice and the note stand in the first screen however tall the
  card's media (the owner: "if i have to scroll down to realize something is
  there, it's a design failure"). Then the writer's advice, its why after
  the option it recommends by name ("Recommended: Per machine. A machine
  is…"; the owner: "i don't know what the advisor's opinion are on these
  picks") and its doubt, over them what changed since he left and what
  waits on the pick, and last the media the options share. An option's own media
  stays inside its option.

  A press picks, and the card stays open (the owner: "The done and continue
  are useless buttons that break the flow of how this form should work",
  and, asked whether a picked card folds or stays open, "Stays open"). Its
  options are the kit's option group (ui/option-group: one tab stop, the
  arrows and Home/End move focus and never pick; a click, Space or the
  option's digit picks; Enter never picks). The pick is kept at once (the
  hub's, and artifact_read's); the option takes its chosen look where it
  stands, a press on another moves the pick, a press on the chosen one lets
  it go (pick.ts writes the card with no option; the owner: "i have no way
  to deselect"), and a several-pick card toggles each. A stored pick on an
  option a revision took out is no pick here (core `pickOf`'s rule, as the
  graph and the count read it). Nothing folds: what the person picked
  stands where they picked it, and the page's own Send at its foot sends
  the page.

  "Add a note" folds into the note's field on one clock (open over
  `--duration-slow`, shut over `--duration-base`, The Fast Exit Rule), inside the
  card's height tween; the note is kept as it is typed, and its field stays
  open while it holds words: emptied, it folds back into "Add a note" once
  focus leaves it. Where the page's host has CawCo's composer, the note and
  Other's line are written in it, over the card (CardWords, core
  card-writing.ts). Its words name what the note is for when the program
  says (`note`). A note with no pick is the person talking to the agent
  (the owner: "Infer from the note or lack thereof, address first then
  reprompt"; the decision-page skill, steps 6-7).

  The page's one polite live region hears "Picked <option>" on a pick and
  "Cleared <option>" when the pick is let go. A write the hub or the bounds
  refused (an agent's browser writes no pick) is said instead, in the
  refuser's words, over the card's options, which stand as the hub kept
  them, until the next press on the card. A pick made from the keyboard
  lands in one frame, with no colour fade (L690: "A choice made from the
  keyboard … is instant, as every keyboard action is").
-->
<script lang="ts">
  import { noteText } from "@cawco/core/choices";
  import { DECISION_WELLS } from "@cawco/core/decisions-library";
  import { plainReferences } from "@cawco/core/reference-faces";
  import { pickedFromYourLine } from "@cawco/core/words/decides-lines";
  import { decisionsWords as words } from "@cawco/core/words/decisions";
  import { parkedWords } from "@cawco/core/words/parked";
  import { getContext, setContext, untrack } from "svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import { Fold } from "#lib/components/ui/collapsible/index.js";
  import { elevatedVariants } from "#lib/components/ui/elevated/index.js";
  import { Kbd } from "#lib/components/ui/kbd/index.js";
  import {
    OptionGroup,
    OptionGroupItem,
    pictureShares,
  } from "#lib/components/ui/option-group/index.js";
  import { Textarea } from "#lib/components/ui/textarea/index.js";
  import { softKeysRise } from "#lib/platform/keyboard.svelte.js";
  import { morph } from "#lib/platform/motion/morph.svelte.js";
  import { openField } from "#lib/platform/open-field.js";
  import { cn } from "#lib/utils.js";
  import AnswerField from "../../AnswerField.svelte";
  import RowFault from "../../RowFault.svelte";
  import type { OpenUIRenderProps } from "../../views/openui/OpenUiRenderer.svelte";
  import CardWords from "./CardWords.svelte";
  import { cardReads } from "./card-props";
  import DecidedBy from "./DecidedBy.svelte";
  import { optionLineOf, textOf } from "./option-line";
  import {
    decisionHost,
    hearWidths,
    keeps,
    MEDIA_WIDTHS,
    type MediaWidths,
    PIECE_HOLDER,
    PIECE_NAME,
    type PieceNames,
    pressedIn,
    refusal,
    refusedOn,
  } from "./page.svelte.js";
  import { fromProject } from "./project-code.js";
  import Words from "./Words.svelte";

  /** A node of the program's tree as the card reads it: its name, and what it holds. */
  type Piece =
    | {
        typeName?: unknown;
        props?: object & { children?: Piece | Piece[] };
      }
    | null
    | undefined;
  type OptionNode = {
    props?: {
      id?: unknown;
      label?: unknown;
      next?: unknown;
      cost?: unknown;
      irreversible?: unknown;
      recommended?: unknown;
      media?: Piece[];
    };
  } | null;

  let {
    props,
    renderNode,
  }: OpenUIRenderProps<{
    id: unknown;
    question: unknown;
    options: OptionNode[];
    why?: unknown;
    doubt?: unknown;
    since?: unknown;
    stopped?: unknown;
    goesOn?: unknown;
    media?: Piece[];
    multiple?: unknown;
    note?: unknown;
  }> = $props();

  /** Where its picks are read and written: the page's bridge, or the composer that parks it. */
  const host = decisionHost();
  const bridge = () => host.bridge();
  const picked = $derived(host.picks());

  /** Whether `value` holds an Image, in a Row or Column too. */
  const holdsImage = (node: Piece | Piece[]): boolean => {
    if (Array.isArray(node)) {
      return node.some(holdsImage);
    }
    // A node with no children (a Preview, a Text) or an Option with no media ends here.
    if (!node) {
      return false;
    }
    return node.typeName === "Image" || holdsImage(node.props?.children);
  };

  const id = $derived(String(props.id ?? ""));
  const question = $derived(String(props.question ?? ""));
  const multiple = $derived(props.multiple === true);
  const options = $derived(
    (Array.isArray(props.options) ? props.options : []).map((option) => {
      const held = option?.props;
      const optionId = String(held?.id ?? "");
      return {
        id: optionId,
        label: String(held?.label ?? optionId),
        line: !!optionLineOf(held ?? {}),
        recommended: held?.recommended === true,
        pieces: Array.isArray(held?.media) ? held.media.length : 0,
        picture: holdsImage(held?.media),
      };
    })
  );
  /** What the writer says beside its options (`cardReads`), its advice after the option it recommends by name (the hub takes no card with more than one); in the composer the Recommended mark names it. */
  const reads = $derived(
    cardReads(
      {
        doubt: textOf(props.doubt),
        goesOn: textOf(props.goesOn),
        since: textOf(props.since),
        stopped: textOf(props.stopped),
        why: textOf(props.why),
      },
      host.bare
        ? undefined
        : options.find((option) => option.recommended)?.label
    )
  );
  /** Each option's id in order: an option's keycap is its place. */
  const order = $derived(options.map((option) => option.id));
  setContext("decision-options", () => order);
  /** Its id: each option's parts are named under it, ids that hold across revisions. */
  setContext("decision-id", () => id);
  /** Its media name themselves by its question where nothing nearer names them (page.svelte.ts `pieceName`). */
  setContext<PieceNames>(PIECE_NAME, () => plainReferences(question));
  setContext(PIECE_HOLDER, () => `decision-${id}`);
  /**
   * The rows every option of the card stands on (its name, its line, then
   * one per piece of media): one track each that any option fills, shared
   * across the columns, so every name and line starts on one line, and so
   * does each option's piece at the same
   * place: two designs' Previews of the same states, one piece per state,
   * stand state beside state, each row as tall as its tallest piece (the
   * owner, on two canvases of twelve states stacked whole, one under the
   * other: "why is there 10 thousand copies of the same componetn here? i
   * can't compare").
   */
  const rows = $derived.by(() => {
    let at = 1;
    const next = (any: boolean) => {
      if (!any) {
        return 0;
      }
      at += 1;
      return at;
    };
    const line = next(options.some((option) => option.line));
    const pieces = Math.max(0, ...options.map((option) => option.pieces));
    const media = next(pieces > 0);
    at += Math.max(0, pieces - 1);
    return { line, media, span: at };
  });
  setContext("decision-rows", () => rows);

  /**
   * Its media's real widths, as their wells say them (Well.svelte `picture`:
   * a Preview's design, a drawing's, a picture's or a diagram's own, 1 CSS
   * px per px), each passed on to the page: the card's own media, and its
   * options' (Option.svelte hands its media this ear). The options stand
   * by the widest of theirs, as every pick between drawings does (theme.css
   * `picture-tiles`), each at its real size, never shrunk (`tiles-real`):
   * as many side by side as the card holds, in even rows past that. In the
   * composer the host says the row (`DecisionHost.row`), as wide as the
   * hub knew it before anything was drawn.
   */
  const pageWidths = getContext<MediaWidths | undefined>(MEDIA_WIDTHS);
  const cardMedia = hearWidths(host.shared?.hear ?? pageWidths);
  const optionMedia = hearWidths(pageWidths);
  setContext(MEDIA_WIDTHS, cardMedia.hear);
  setContext("decision-option-widths", optionMedia.hear);
  /** In the composer, the row its options stand in, which the composer grew to hold (page.svelte.ts `DecisionHost.row`); a page has none. */
  const row = $derived(host.row?.() ?? null);
  const storyWidth = $derived(
    host.row ? (row?.widest ?? 0) : optionMedia.widest()
  );
  /**
   * Every option carries pictures and none a piece of a real width: the
   * options stand side by side in one equal column each, their pictures at
   * one scale, one under another under `@phone`.
   */
  const comparing = $derived(
    !host.row &&
      storyWidth === 0 &&
      options.length > 1 &&
      options.every((option) => option.picture)
  );
  /** The card's own media's widest real width: two pictures stand side by side only where both fit at it. */
  const mediaWidth = $derived(host.shared?.widest() ?? cardMedia.widest());
  /** The card's own media's columns: two pictures on their widest's pitch, or, saying no width, two equal columns once the body holds them; else one. */
  const mediaColumns = $derived.by(() => {
    if (!pictures) {
      return "grid-cols-1";
    }
    return mediaWidth > 0
      ? "grid-cols-fit-story max-phone:grid-cols-1"
      : "grid-cols-1 @phone:grid-cols-2";
  });
  /** The options' columns: by their widest piece, one equal column each when comparing pictures, else as many words as fit. */
  const optionColumns = $derived.by(() => {
    if (row) {
      return [
        "picture-tiles tiles-bare grid-cols-(--tiles-cols)",
        row.of === "pictures" && "tiles-pictures",
      ];
    }
    if (storyWidth > 0) {
      return "picture-tiles tiles-real grid-cols-(--tiles-cols) has-data-fills:max-w-none";
    }
    return comparing
      ? "grid-cols-1 @phone:grid-cols-options"
      : "grid-cols-fit-48";
  });
  /** The card's media are two pictures: they may share the body's width. */
  const pictures = $derived(
    Array.isArray(props.media) &&
      props.media.length === 2 &&
      props.media.every((node) =>
        DECISION_WELLS.some((well) => well === node?.typeName)
      )
  );

  /** Other's value in the group: no option's id can be it. */
  const OTHER = "\u0000other";
  /** On a page, his own words as the page keeps them (core `ownWordsEntry`); null while it keeps none. */
  const keptWords = $derived(
    picked[id]?.ownWords ? (picked[id]?.note ?? null) : null
  );
  /** How long typing rests before what was typed is kept, ms. Our call. */
  const TYPING_RESTS_MS = 700;
  /** On a page, Other pressed, and what is written on its line, kept once typing rests, as he leaves it, or on Enter. */
  let pageOtherOpen = $state(false);
  let pageWords = $state<string | null>(null);
  let pageField = $state<HTMLInputElement | null>(null);
  let wordsTimer: ReturnType<typeof setTimeout> | undefined;
  /** His words kept on the page now; a line he emptied is no answer any more. */
  function keepWords(): void {
    clearTimeout(wordsTimer);
    const own = (pageWords ?? "").trim();
    if (pageWords === null || own === (keptWords ?? "")) {
      return;
    }
    pressedIn(id);
    const cawco = bridge();
    keeps(
      id,
      own === "" ? cawco?.note(id, "") : cawco?.words?.(id, own),
      (reason) => {
        // The line goes back to what is kept.
        pageWords = null;
        refusedOn(id, reason);
      }
    );
  }
  /**
   * On a page, his own words in place of a pick, kept on the card's id as its
   * overlay keeps a pick (`cawco.words`), on a line under the options.
   */
  const pageOther = $derived.by(() => {
    if (host.other || !bridge()?.words) {
      return;
    }
    return {
      open: () => pageOtherOpen || writing === "words" || keptWords !== null,
      press: (event: MouseEvent) => {
        event.preventDefault();
        if (writer) {
          writer.ask(id, "words");
          return;
        }
        openField(
          () => {
            pageOtherOpen = true;
          },
          () => pageField
        );
      },
      text: () => pageWords ?? keptWords ?? "",
      write: (text: string) => {
        pageWords = text;
        clearTimeout(wordsTimer);
        wordsTimer = setTimeout(keepWords, TYPING_RESTS_MS);
      },
      keys: (event: KeyboardEvent) => {
        if (event.key === "Escape") {
          event.preventDefault();
          pageOtherOpen = false;
          return;
        }
        if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
          event.preventDefault();
          keepWords();
        }
      },
    };
  });
  /** Other, wherever the card stands: the composer's host keeps his words itself. */
  const other = $derived(host.other ?? pageOther);
  // A pick on the page is the answer: his line goes back to waiting.
  $effect(() => {
    if (chosen.length > 0) {
      untrack(() => {
        clearTimeout(wordsTimer);
        pageOtherOpen = false;
        pageWords = null;
      });
    }
  });
  /** The options picked that the card still offers (core `pickOf`'s rule: one a revision took out is no pick). */
  const chosen = $derived(
    (picked[id]?.options ?? []).filter((one) => order.includes(one))
  );

  /** The page's one polite live region (Decisions.svelte). */
  const page = getContext<{ say: (words: string) => void } | undefined>(
    "decision-page"
  );

  // Only the person's own press speaks: the overlay's other writes to the
  // page's doc (a pin re-anchored) and a pick from elsewhere say nothing.
  // The press is armed before its pick is written (the overlay writes on
  // the click at the window), and the change it makes is heard within
  // PRESS_HEARD_MS of it: the page hears its own write after the click's
  // task in WebKit (decision-unpick, a key's Space), so a press is not let
  // go at its click.
  /** When the person's press began (`performance.now()`); 0 with none under way. */
  let pressed = 0;
  /** How long after a press its pick is still its own, ms: the page's own write lands well inside it. Our call. */
  const PRESS_HEARD_MS = 1500;
  /** What the card held when the press began: a press on it lets it go. */
  let held: string[] = [];
  let seen = "";
  /** The options' labels, by id, joined as the page says them. */
  const labelsOf = (ids: readonly string[]) =>
    ids
      .map((one) => options.find((option) => option.id === one)?.label ?? one)
      .join(", ");
  $effect(() => {
    const now = chosen.join("\n");
    if (
      now !== seen &&
      pressed > 0 &&
      performance.now() - pressed < PRESS_HEARD_MS
    ) {
      pressed = 0;
      page?.say(
        chosen.length > 0
          ? `Picked ${labelsOf(chosen)}`
          : `Cleared ${labelsOf(held)}`
      );
    }
    seen = now;
  });
  /**
   * A press on an option, by a key or a pointer, about to write its pick. A
   * key's pick lands in one frame, its colour and the card's height
   * unfaded (motion/keyed).
   */
  function arm() {
    pressed = performance.now();
    held = [...chosen];
    pressedIn(id);
  }
  /** Why the person's last write on this card was refused, the hub's or the bounds' words; the options stand as the hub kept them. */
  const refusedHere = $derived(refusal.card === id ? refusal.reason : null);
  // The refusal replaces what the live region said of the press ("Picked …"), which the hub did not keep.
  $effect(() => {
    if (refusedHere) {
      untrack(() => page?.say(refusedHere));
    }
  });
  let body = $state<HTMLDivElement>();
  $effect(() => {
    const group = body;
    if (!group) {
      return;
    }
    const pointed = (event: Event) => {
      if (
        !fromProject(event) &&
        event.target instanceof Element &&
        event.target.closest("[data-option]")
      ) {
        arm();
      }
    };
    // Space and an option's digit pick (the group presses the option); armed
    // here, in capture, before the group's own keys run.
    const pressedKey = (event: KeyboardEvent) => {
      if (
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        fromProject(event) ||
        !(
          event.target instanceof Element &&
          event.target.closest("[data-option]")
        )
      ) {
        return;
      }
      if (event.key === " " || (event.key >= "1" && event.key <= "9")) {
        arm();
      }
    };
    group.addEventListener("pointerdown", pointed, true);
    group.addEventListener("keydown", pressedKey, true);
    return () => {
      group.removeEventListener("pointerdown", pointed, true);
      group.removeEventListener("keydown", pressedKey, true);
    };
  });

  /** The card's note; an answer in his own words keeps its words in the same slot (core `ownWordsEntry`), and those are Other's line, never the note. */
  const stored = $derived(picked[id]?.ownWords ? "" : (picked[id]?.note ?? ""));
  /** CawCo's composer writes this card's words, over the place it keeps them; undefined where whoever shows the page has none. */
  const writer = $derived(host.writer?.able() ? host.writer : undefined);
  /** The field of this card it is writing now. */
  const writing = $derived.by(() => {
    const now = writer?.now();
    return now?.choice === id ? now.field : null;
  });
  /** The person's own words an agent recorded this card's pick from (`record_pick`); his own press replaces the pick and drops them. */
  const from = $derived(picked[id]?.from);
  let note = $state("");
  let typing = false;
  /** The field holds other words than the ones kept. The space or line break it ends in is no difference: it is kept without them (core `noteText`), and they stay in the field for the words that come next. */
  const unkept = () => noteText(note) !== noteText(stored);
  $effect(() => {
    const next = stored;
    untrack(() => {
      if (!typing && unkept()) {
        note = next;
      }
    });
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** The note kept as the field holds it; one the page won't keep goes back to the last it kept, and the card says so. */
  function keepNote(): void {
    if (!unkept()) {
      return;
    }
    pressedIn(id);
    keeps(id, bridge()?.note(id, note), (reason) => {
      clearTimeout(timer);
      typing = false;
      note = stored;
      refusedOn(id, reason);
    });
  }
  /** The note as typed, kept once typing pauses: there is nothing to press. */
  function typed() {
    typing = true;
    clearTimeout(timer);
    timer = setTimeout(() => {
      typing = false;
      keepNote();
    }, TYPING_RESTS_MS);
  }

  /** What the note is for, in the program's words, else a note. */
  const noteFor = $derived(props.note ? String(props.note) : words.aNote);
  /** "Add a note" was pressed, and the field has not been left empty since. */
  let noteAsked = $state(false);
  /** The note stands open: asked for, or holding words. */
  const noteOpen = $derived(
    writer
      ? writing === "note" || stored !== ""
      : noteAsked || note !== "" || stored !== ""
  );
  let field = $state<HTMLTextAreaElement | null>(null);
  /** "Add a note" and the field turn at once: a key opened it, or a keyboard rises over it. */
  let noteAtOnce = $state(false);
  // Other's line takes the note's place: its slot comes back folded as it first stood.
  $effect(() => {
    if (other?.open()) {
      untrack(() => {
        noteAsked = false;
      });
    }
  });
  /**
   * "Add a note": its field opens, focus in it. The focus brings it into
   * view, as it does Other's line: a phone's keyboard rises over a page in a
   * frame, which is never told of it, and the browser alone knows what it
   * covers. It reads where the field stands as it takes the focus, so under a
   * finger the field stands whole by then: read in a fold still shut, it was
   * left under the keyboard and its words were typed unseen. A key's press
   * lands at once too (a click's `detail` is 0 for a key).
   */
  function askNote(event: MouseEvent) {
    if (writer) {
      noteAtOnce = event.detail === 0;
      writer.ask(id, "note");
      return;
    }
    openField(
      () => {
        noteAtOnce = event.detail === 0 || softKeysRise.current;
        noteAsked = true;
      },
      () => field
    );
  }
  /** Focus left the field: what was typed is kept now, and an empty field folds back into "Add a note". */
  function leftNote() {
    typing = false;
    clearTimeout(timer);
    keepNote();
    if (noteText(note) === null) {
      note = "";
      noteAsked = false;
    }
  }
</script>

<!-- `data-bare`: it stands in a surface of its own (the composer's), which draws its edge, fill and padding, and writes its picks through its host: it carries no `data-cawco-choice`, so a page's overlay round that surface (the design graph's stage) never stores a press on it as the page's own pick. -->
<article
  class={host.bare
    ? cn(
        "relative",
        "group/card flex min-w-0 scroll-mt-inset flex-col gap-groups"
      )
    : elevatedVariants({
        look: "panel",
        class: "group/card flex min-w-0 scroll-mt-inset flex-col gap-groups",
      })}
  {@attach morph()}
  data-bare={host.bare || undefined}
  data-cawco-choice={host.bare ? undefined : id}
  data-cawco-multiple={multiple && !host.bare ? "" : undefined}
  data-slot="decision"
  id={`decision-${id}`}
>
  <header class="flex min-w-0" data-slot="decision-head">
    <h2
      class="me-auto max-w-measure min-w-0 flex-1 type-title text-balance wrap-anywhere text-tx group-data-bare/card:font-medium group-data-bare/card:type-body"
      dir="auto"
    >
      <Words text={question} />
    </h2>
  </header>
  <div
    bind:this={body}
    class="@container flex min-w-0 flex-col gap-groups"
    data-slot="decision-body"
  >
    <!-- A write of the person's the hub or the bounds refused (an agent's browser writes no pick): its reason first in the card's body, over the options, which stand as the hub kept them; the page's live region says it. -->
    <RowFault data-slot="decision-refused" live={false} reason={refusedHere} />
    <!-- The kit's option tiles (`tiles`), each as tall as it holds (`own`): the group one column holding the options' own grid, which lays them out by their media. -->
    <OptionGroup
      aria-label={plainReferences(question)}
      bind:value={
        () => (other?.open() ? [...chosen, OTHER] : chosen),
        (next) =>
          host.pick?.(
            id,
            next.filter((one) => one !== OTHER)
          )
      }
      class="w-full"
      disabled={!bridge()}
      layout="tiles"
      {multiple}
      rows="own"
      style="--tiles-cols: minmax(0, 1fr); --tiles-cols-phone: minmax(0, 1fr)"
    >
      <!-- Options whose every one carries pictures (Image, which fits its slot) stand in one equal column each where the body holds them (`@phone`), one under another below. Options with a piece of a real width (a Preview's, a drawing's, a diagram's) stand at that width, never shrunk, as many side by side as the card holds and in even rows past that, no option wider than its picture; one wider than the card stands at the card's full width and scrolls sideways in its well (`picture-tiles`, `tiles-real`); in the composer they stand in the row it grew to hold, drawn smaller down to seven tenths where it couldn't (`tiles-bare`, `data-fits`), and under the phone's line a well reaches the screen's edges as far as its picture does (`data-bleeds`, Well.svelte). Options of words stand at least 190px each. An option holding a page-sized Preview that names no width (a whole screen that lays itself out to its frame, `data-fills`) stands its card's options one to a row, so it has the card's whole width. -->
      <div
        class={[
          "grid w-full min-w-0 grid-flow-row-dense gap-items",
          !host.row && "has-data-fills:grid-cols-1",
          optionColumns,
        ]}
        data-bleeds={storyWidth > 0 && !row ? "" : undefined}
        data-fits={host.row ? "" : undefined}
        data-slot="options"
        style:--options={comparing ? options.length : undefined}
        style:--picture-most={storyWidth > 0 ? `${storyWidth}px` : undefined}
        style:--tiles-share={pictureShares(row?.count ?? options.length)}
      >
        {@render renderNode(props.options)}
        {#if other}
          <!-- His own answer: the card's last option, its digit after the
               writer's, opening the line under the options, or growing into
               the composer's own field where it stands. Under options
               with drawings it has a row of its own: beside one, it
               stretched the row their names stand on. -->
          <div
            class={[
              "flex min-w-0 self-start",
              (row || storyWidth > 0 || host.other?.open()) && "col-span-full",
            ]}
            data-slot="option-other"
          >
            {#snippet otherOption()}
              <OptionGroupItem
                digit={options.length < 9 ? options.length + 1 : undefined}
                data-own-option
                head={host.other?.open()}
                onclick={other.press}
                value={OTHER}
              >
                <!-- One line, as every option's keycap and name (Option.svelte): a tile's parts stand in its rows, one under another. -->
                <span class="flex min-w-0 items-center gap-x-items">
                  {#if options.length < 9}<Kbd
                      aria-hidden="true"
                      data-box
                      look="keycap"
                      reach="keyboard">{options.length + 1}</Kbd
                    >{/if}<span class="min-w-0 wrap-anywhere text-pretty"
                    >{parkedWords.other}</span
                  >
                </span>
              </OptionGroupItem>
            {/snippet}
            {#if host.other?.open()}
              {@render host.other.line(otherOption)}
            {:else}
              {@render otherOption()}
            {/if}
          </div>
        {/if}
      </div>
    </OptionGroup>
    {#if writer && other?.open()}
      <CardWords
        field="words"
        kept={keptWords ?? ""}
        onpress={() => writer.ask(id, "words")}
        writing={writing === "words"}
      />
    {:else if pageOther?.open()}
      <AnswerField
        data-other
        oninput={(event) => pageOther.write(event.currentTarget.value)}
        onblur={keepWords}
        onkeydown={pageOther.keys}
        {question}
        value={pageOther.text()}
        bind:ref={pageField}
      />
    {/if}
    {#if picked[id]?.settled}
      <DecidedBy settled={picked[id].settled} />
    {/if}
    {#if from}
      <p
        class="me-auto w-full max-w-measure text-pretty wrap-anywhere text-tx-2 type-meta"
        data-slot="picked-from"
        dir="auto"
      >
        {pickedFromYourLine(from)}
      </p>
    {/if}
    <!-- Other's line is his answer in his own words, kept in the slot a note uses: while it stands, it is the card's one field. -->
    {#if !(host.bare || other?.open())}
      <div data-slot="note">
        <!-- A ghost's ink starts inside its box: it hangs back by its edge and padding so its first letter stands on the card's text edge, as RelayJourney's ghosts do. -->
        <!-- "Add a note" and the field fold as one, the field opening over
             --duration-slow and shutting over --duration-base (The Fast Exit
             Rule), the card's height following them (motion/morph). -->
        <Fold open={!noteOpen} still={noteAtOnce}>
          <Button
            class="mark-hang"
            disabled={!bridge()}
            onclick={askNote}
            size="sm"
            variant="ghost">{words.addNote(noteFor)}</Button
          >
        </Fold>
        <Fold open={noteOpen} still={noteAtOnce}>
          <div class="flex flex-col gap-items">
            <!-- Its field has its id, as every field of a page does, and `data-cawco-unkept`: the overlay keeps a page's named fields as answers of their own (preview overlay/fields.ts `keyOf`), and the note is this card's, written through `cawco.note` alone. Named by this line. -->
            <span class="type-label text-tx-2" id={`decision-${id}-note-label`}
              >{words.noteField}</span
            >
            {#if writer}
              <CardWords
                field="note"
                kept={stored}
                onpress={() => writer.ask(id, "note")}
                writing={writing === "note"}
              />
            {:else}
              <Textarea
                bind:ref={field}
                bind:value={note}
                aria-labelledby={`decision-${id}-note-label`}
                data-cawco-unkept=""
                id={`decision-${id}-note`}
                disabled={!bridge()}
                onblur={leftNote}
                oninput={typed}
                placeholder={props.note
                  ? String(props.note)
                  : words.notePlaceholder}
                rows={1}
              />
            {/if}
          </div>
        </Fold>
      </div>
    {/if}
    {#each reads as said, place (place)}
      <!-- In the composer at a desk's width the parked card reads its
           reason beside a card of words (transcript/ParkedPrompt,
           `ask-columns`). -->
      <p
        class={[
          "me-auto w-full max-w-measure text-pretty wrap-anywhere text-tx-2 type-body",
          host.beside?.() && "@phone/ask:hidden",
        ]}
        data-slot="why"
        dir="auto"
      >
        {#each said as one, at (at)}{#if one.lead}<bdi>{one.lead}</bdi
            >{" "}{/if}{#if one.option}<bdi>{one.option}</bdi>.{" "}{/if}<Words
            text={one.words}
          />{" "}{/each}
      </p>
    {/each}
    {#if Array.isArray(props.media) && props.media.length > 0}
      <!-- Two pictures side by side where the card's body holds both at their real width (each well its pictures' pitch, `grid-cols-fit-story`), or, where neither says its width (a page that takes the room it is given), in equal columns once the body holds two at a readable width; one, three and more, or words (a Row, a Text, a Badge) beside a picture, one under another, where a story's well reaches the screen's edges on a phone (`data-bleeds`, Well.svelte). -->
      <div
        class={[
          "grid min-w-0 gap-items has-data-fills:grid-cols-1",
          mediaColumns,
        ]}
        data-bleeds={pictures || host.row ? undefined : ""}
        data-fits={host.row ? "" : undefined}
        data-slot="decision-media"
        style:--story-w={pictures && mediaWidth > 0
          ? `${mediaWidth}px`
          : undefined}
      >
        {@render renderNode(props.media)}
      </div>
    {/if}
  </div>
</article>
