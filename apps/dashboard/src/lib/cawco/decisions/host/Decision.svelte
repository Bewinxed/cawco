<!--
  One decision: a raised card on the page's recessed ground (DESIGN.md, The
  Frame Recesses Rule; --radius-xl, a decision page's panels; the tile
  shadow, no border; 18px in, 14px under a finger). The card carries its id
  twice: `data-cawco-choice`, which the overlay's bridge picks on (a click
  on an option's `data-option` stores it, pick.ts), and `id="decision-<id>"`,
  which a pin's selector holds on to across revisions. It reads as one ask
  card (core ask-card.ts, tsk-676: "every ask card follows the new order"):
  what waits on the pick and what changed since he left, the writer's own
  sentences; its question as its head; the media every option is judged
  against; the writer's advice, its why after the option it recommends by
  name ("Recommended: Per machine. A machine is…"; the owner: "i don't know
  what the advisor's opinion are on these picks") and what it is unsure
  of; then its options, who decided it and its note. An option's own media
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
  focus leaves it. Its words name what the note is for when the program
  says (`note`). A note with no pick is the person talking to the agent
  (the owner: "Infer from the note or lack thereof, address first then
  reprompt"; the decision-page skill, steps 6-7).

  The page's one polite live region hears "Picked <option>" on a pick and
  "Cleared <option>" when the pick is let go. A pick made from the keyboard
  lands in one frame, with no colour fade (L690: "A choice made from the
  keyboard … is instant, as every keyboard action is").
-->
<script lang="ts">
  import { DECISION_WELLS } from "@cawco/core/decisions-library";
  import { askStanceLine } from "@cawco/core/words/ask-lines";
  import { askWords } from "@cawco/core/words/asks";
  import { pickedFromYourLine } from "@cawco/core/words/decides-lines";
  import { decisionsWords as words } from "@cawco/core/words/decisions";
  import { parkedWords } from "@cawco/core/words/parked";
  import { getContext, setContext, tick, untrack } from "svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import { elevatedVariants, rise } from "#lib/components/ui/elevated/index.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Kbd } from "#lib/components/ui/kbd/index.js";
  import {
    OptionGroup,
    OptionGroupItem,
  } from "#lib/components/ui/option-group/index.js";
  import { Textarea } from "#lib/components/ui/textarea/index.js";
  import { frameObserver } from "#lib/platform/frame-observer.js";
  import { dur, ease } from "#lib/platform/motion/curves.svelte.js";
  import { fold, landFold } from "#lib/platform/motion/fold.svelte.js";
  import { morph } from "#lib/platform/motion/morph.svelte.js";
  import { cn } from "#lib/utils.js";
  import type { OpenUIRenderProps } from "../../views/openui/OpenUiRenderer.svelte";
  import DecidedBy from "./DecidedBy.svelte";
  import {
    type DecisionHost,
    decisionHost,
    hearWidths,
    MEDIA_WIDTHS,
    type MediaWidths,
    PIECE_NAME,
    type PieceNames,
  } from "./page.svelte.js";
  import Words from "./Words.svelte";
  import { plainOf } from "./words";

  /** A node of the program's tree as the card reads it: its name, and what it holds. */
  type Piece =
    | {
        typeName?: unknown;
        props?: { children?: Piece | Piece[] };
      }
    | null
    | undefined;
  type OptionNode = {
    props?: {
      id?: unknown;
      label?: unknown;
      next?: unknown;
      cost?: unknown;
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
    media?: Piece[];
    multiple?: unknown;
    note?: unknown;
    since?: unknown;
    doubt?: unknown;
    stopped?: unknown;
    goesOn?: unknown;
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
        next: !!(held?.next || held?.cost),
        recommended: held?.recommended === true,
        pieces: Array.isArray(held?.media) ? held.media.length : 0,
        picture: holdsImage(held?.media),
      };
    })
  );
  /** The writer's advice: its why, after the option it recommends by name (the hub keeps only cards with exactly one); the why alone where it names none. */
  const advice = $derived.by(() => {
    const why = props.why ? String(props.why) : "";
    const recommended = options.find((option) => option.recommended);
    // In the composer the Recommended mark names the option: the reason stands alone.
    if (host.bare) {
      return why;
    }
    return why && recommended ? words.advice(recommended.label, why) : why;
  });
  /** What the writer is unsure of that would change its advice. */
  const doubt = $derived(props.doubt ? words.doubt(String(props.doubt)) : "");
  /** What waits on the pick (core ask-card.ts `CardWaits`): what is stopped, then what goes on, the writer's own sentences. */
  const waits = $derived(
    askStanceLine({
      ...(typeof props.stopped === "string" ? { stopped: props.stopped } : {}),
      ...(typeof props.goesOn === "string" ? { goesOn: props.goesOn } : {}),
    }) ?? ""
  );
  /** What he asked for and what changed since, the writer's own sentences. */
  const since = $derived(typeof props.since === "string" ? props.since : "");
  /** Each option's id in order: an option's keycap is its place. */
  const order = $derived(options.map((option) => option.id));
  setContext("decision-options", () => order);
  /** Its id: each option's parts are named under it, ids that hold across revisions. */
  setContext("decision-id", () => id);
  /** Its media name themselves by its question where nothing nearer names them (page.svelte.ts `pieceName`). */
  setContext<PieceNames>(PIECE_NAME, () => plainOf(question));
  /**
   * The rows every option of the card stands on (its name, what happens
   * next, then one per piece of media): one track each that any option
   * fills, shared across the columns, so every name and what happens next
   * starts on one line, and so does each option's piece at the same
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
    const said = next(options.some((option) => option.next));
    const pieces = Math.max(0, ...options.map((option) => option.pieces));
    const media = next(pieces > 0);
    at += Math.max(0, pieces - 1);
    return { next: said, media, span: at };
  });
  setContext("decision-rows", () => rows);

  /**
   * Its media's real widths, as their wells say them (Well.svelte `picture`:
   * a Preview's design, a drawing's, a picture's or a diagram's own, 1 CSS
   * px per px), each passed on to the page: the card's own media, and its
   * options' (Option.svelte hands its media this ear). The widest option's
   * sets the options' pitch: as many abreast as the card holds at that
   * width, one under another at the card's full width where one is wider
   * than a column (`grid-cols-fit-story`), each at its real size.
   */
  const pageWidths = getContext<MediaWidths | undefined>(MEDIA_WIDTHS);
  const cardMedia = hearWidths(pageWidths);
  const optionMedia = hearWidths(pageWidths);
  setContext(MEDIA_WIDTHS, cardMedia.hear);
  setContext("decision-option-widths", optionMedia.hear);
  const storyWidth = $derived(optionMedia.widest());
  /**
   * Every option carries pictures and none a piece of a real width: the
   * options stand side by side in one equal column each, their pictures at
   * one scale, one under another under `@phone`.
   */
  const comparing = $derived(
    storyWidth === 0 &&
      options.length > 1 &&
      options.every((option) => option.picture)
  );
  /** The card's own media's widest real width: two pictures stand side by side only where both fit at it. */
  const mediaWidth = $derived(cardMedia.widest());
  /** The card's own media's columns: two pictures on their widest's pitch, or, saying no width, two equal columns once the body holds them; else one. */
  const mediaColumns = $derived.by(() => {
    if (!pictures) {
      return "grid-cols-1";
    }
    return mediaWidth > 0
      ? "grid-cols-fit-story max-phone:grid-cols-1"
      : "grid-cols-1 @phone:grid-cols-2";
  });
  /** The options' columns: on their widest piece's pitch, one equal column each when comparing pictures, else as many words as fit. */
  const optionColumns = $derived.by(() => {
    if (storyWidth > 0) {
      return "grid-cols-fit-story max-phone:grid-cols-1";
    }
    return comparing
      ? "grid-cols-1 @phone:grid-cols-options"
      : "grid-cols-fit-48";
  });
  let optionsGrid = $state<HTMLDivElement>();
  /**
   * Its pictured options leave one alone on their last row: that one spans
   * the row (Option.svelte), so no empty cell stands beside it, its tile,
   * words and picture still on the first column's edge as every row's are
   * (a centred last row would stand them on no column's). Read from the
   * grid's own tracks as it mounts and as it resizes (`grid-cols-fit-story`:
   * every track its stories' pitch, as many as the row holds).
   */
  let lone = $state(false);
  $effect(() => {
    const grid = optionsGrid;
    const count = options.length;
    if (!(grid && storyWidth > 0)) {
      lone = false;
      return;
    }
    const read = () => {
      const columns = getComputedStyle(grid)
        .gridTemplateColumns.split(" ")
        .filter((track) => Number.parseFloat(track) > 0).length;
      lone = columns > 1 && count > columns && count % columns === 1;
    };
    read();
    const sizes = frameObserver(read);
    sizes.observe(grid);
    return () => sizes.disconnect();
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
  /** Wrong direction's value in the group: his own words, saying the whole approach is wrong rather than this card's choice. */
  const DIRECTION = "\u0000direction";
  /** What his words open with when they say the whole direction is wrong (askWords `wrongDirectionAnswer`), as the asker reads them. */
  const DIRECTION_LEAD = askWords.wrongDirectionAnswer("");
  /** On a page, his own words as the page keeps them (core `ownWordsEntry`); null while it keeps none. */
  const keptWords = $derived(
    picked[id]?.ownWords ? (picked[id]?.note ?? null) : null
  );
  /** On a page, Other pressed, and what is written on its line, kept as he leaves it or presses Enter. */
  let pageOtherOpen = $state(false);
  let pageWords = $state<string | null>(null);
  let pageField: HTMLInputElement | null = null;
  /** His words kept on the page now. */
  function keepWords(): void {
    const own = (pageWords ?? "").trim();
    if (own !== "" && own !== keptWords) {
      bridge()
        ?.words?.(id, own)
        .catch(() => undefined);
    }
  }
  /**
   * His own words in place of a pick: the composer's host keeps them itself
   * (`other`); a page keeps them on the card's id, as its overlay keeps a
   * pick (`cawco.words`).
   */
  const other = $derived.by((): DecisionHost["other"] => {
    if (host.other) {
      return host.other;
    }
    if (!bridge()?.words) {
      return undefined;
    }
    return {
      open: () => pageOtherOpen || keptWords !== null,
      press: async (event) => {
        event.preventDefault();
        pageOtherOpen = true;
        await tick();
        pageField?.focus();
      },
      text: () => pageWords ?? keptWords ?? "",
      write: (text) => {
        pageWords = text;
      },
      keys: (event) => {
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
      field: (input) => {
        pageField = input;
      },
    };
  });
  let otherField = $state<HTMLInputElement | null>(null);
  // A pick on the page is the answer: his line goes back to waiting.
  $effect(() => {
    if (chosen.length > 0) {
      untrack(() => {
        pageOtherOpen = false;
        pageWords = null;
      });
    }
  });
  $effect(() => {
    other?.field(otherField);
  });
  /** His words as written, without the lead that says the whole direction is wrong. */
  const bareWords = (said: string): string =>
    said.startsWith(DIRECTION_LEAD) ? said.slice(DIRECTION_LEAD.length) : said;
  /** Wrong direction pressed, or his kept words say so: they go with its lead. */
  let aimed = $state<boolean | null>(null);
  const aim = $derived(
    aimed ?? (other ? other.text().startsWith(DIRECTION_LEAD) : false)
  );
  /** His words, kept with the lead when they say the whole direction is wrong. */
  function writeOwn(said: string): void {
    other?.write(aim && said.trim() ? `${DIRECTION_LEAD}${said}` : said);
  }
  /** Other or Wrong direction: the line opens, its words kept as this step's answer or as the whole direction wrong. */
  function pressOwn(event: MouseEvent, whole: boolean): void {
    const said = bareWords(other?.text() ?? "");
    aimed = whole;
    writeOwn(said);
    other?.press(event);
  }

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
  }
  let body = $state<HTMLDivElement>();
  $effect(() => {
    const group = body;
    if (!group) {
      return;
    }
    const pointed = (event: Event) => {
      if (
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
  /** The person's own words an agent recorded this card's pick from (`record_pick`); his own press replaces the pick and drops them. */
  const from = $derived(picked[id]?.from);
  let note = $state("");
  let typing = false;
  $effect(() => {
    const next = stored;
    if (!typing) {
      note = next;
    }
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** The note as typed, kept once typing pauses: there is nothing to press. */
  function typed() {
    typing = true;
    clearTimeout(timer);
    timer = setTimeout(() => {
      typing = false;
      if (note !== stored) {
        bridge()
          ?.note(id, note)
          .catch(() => undefined);
      }
    }, 700);
  }

  /** What the note is for, in the program's words, else a note. */
  const noteFor = $derived(props.note ? String(props.note) : "a note");
  /** "Add a note" was pressed, and the field has not been left empty since. */
  let noteAsked = $state(false);
  /** The note stands open: asked for, or holding words. */
  const noteOpen = $derived(noteAsked || note !== "" || stored !== "");
  let noteAdd = $state<HTMLDivElement>();
  let noteField = $state<HTMLDivElement>();
  let field = $state<HTMLTextAreaElement | null>(null);
  let noteKey = false;
  let noteFirst = true;
  // "Add a note" and the field fold on one clock, the field opening over
  // --duration-slow and shutting over --duration-base (The Fast Exit Rule), the card's
  // height tween following them (motion/morph); a key's press lands at once.
  $effect(() => {
    const shown = noteOpen;
    const add = noteAdd;
    const fieldBox = noteField;
    if (!(add && fieldBox)) {
      return;
    }
    if (noteFirst || noteKey) {
      noteFirst = false;
      noteKey = false;
      landFold(add, !shown, { fade: true });
      landFold(fieldBox, shown, { fade: true });
      return;
    }
    const clock = {
      ms: dur(shown ? "--duration-slow" : "--duration-base"),
      easing: ease("--ease-out"),
      fade: true,
    };
    fold(add, !shown, clock);
    fold(fieldBox, shown, clock);
  });
  // Other's line takes the note's place: its slot comes back folded as it first stood.
  $effect(() => {
    if (other?.open()) {
      untrack(() => {
        noteFirst = true;
        noteAsked = false;
      });
    }
  });
  /** "Add a note": its field opens, focus in it (a key's press lands at once: a click's `detail` is 0 for a key). */
  async function askNote(event: MouseEvent) {
    noteKey = event.detail === 0;
    noteAsked = true;
    await tick();
    field?.focus({ preventScroll: true });
  }
  /** Focus left the field: what was typed is kept now, and an empty field folds back into "Add a note". */
  function leftNote() {
    typing = false;
    clearTimeout(timer);
    if (note !== stored) {
      bridge()
        ?.note(id, note)
        .catch(() => undefined);
    }
    if (note === "") {
      noteAsked = false;
    }
  }

  /** Its step on the surface ladder (ui/elevated). */
  const ownLevel = rise("panel");
</script>

<!-- `data-bare`: it stands in a surface of its own (the composer's), which draws its edge, fill and padding, and writes its picks through its host: it carries no `data-cawco-choice`, so a page's overlay round that surface (the design graph's stage) never stores a press on it as the page's own pick. -->
<article
  data-level={host.bare ? undefined : ownLevel}
  class={host.bare
    ? cn(
        "relative",
        "group/card flex min-w-0 scroll-mt-space-4 flex-col gap-space-4"
      )
    : elevatedVariants({
        look: "panel",
        class: "group/card flex min-w-0 scroll-mt-space-4 flex-col gap-space-4",
      })}
  {@attach morph()}
  data-bare={host.bare || undefined}
  data-cawco-choice={host.bare ? undefined : id}
  data-cawco-multiple={multiple && !host.bare ? "" : undefined}
  data-slot="decision"
  id={`decision-${id}`}
>
  {#if waits || since}
    <!-- What waits on the pick, then what changed since he left: the writer's own sentences, read before the question (core ask-card.ts's order). -->
    <div class="flex min-w-0 flex-col gap-space-1" data-slot="decision-context">
      {#if waits}
        <p
          class="max-w-measure text-pretty wrap-anywhere text-tx-2 type-body"
          data-slot="waits"
        >
          <Words text={waits} />
        </p>
      {/if}
      {#if since}
        <p
          class="max-w-measure text-pretty wrap-anywhere text-tx type-body"
          data-slot="since"
        >
          <Words text={since} />
        </p>
      {/if}
    </div>
  {/if}
  <header class="flex min-w-0" data-slot="decision-head">
    <h2
      class="max-w-measure min-w-0 flex-1 type-title text-balance wrap-anywhere text-tx group-data-bare/card:font-medium group-data-bare/card:type-body"
    >
      <Words text={question} />
    </h2>
  </header>
  <div
    bind:this={body}
    class="@container flex min-w-0 flex-col gap-space-4"
    data-slot="decision-body"
  >
    {#if Array.isArray(props.media) && props.media.length > 0}
      <!-- What every option is judged against, under the question and before the advice and the options. Two pictures side by side where the card's body holds both at their real width (each well its pictures' pitch, `grid-cols-fit-story`), or, where neither says its width (a page that takes the room it is given), in equal columns once the body holds two at a readable width; one, three and more, or words (a Row, a Text, a Badge) beside a picture, one under another, where a story's well reaches the screen's edges on a phone (`data-bleeds`, Well.svelte). -->
      <div
        class={[
          "grid min-w-0 gap-space-3 has-data-fills:grid-cols-1",
          mediaColumns,
        ]}
        data-bleeds={pictures ? undefined : ""}
        data-slot="decision-media"
        style:--story-w={pictures && mediaWidth > 0
          ? `${mediaWidth}px`
          : undefined}
      >
        {@render renderNode(props.media)}
      </div>
    {/if}
    {#if advice || doubt}
      <!-- The writer's advice, after what the card shows and before the options it picks among: its why after the option it recommends by name, then what it is unsure of that would change it. -->
      <p
        class="max-w-measure text-pretty wrap-anywhere text-tx-2 type-body"
        data-slot="why"
      >
        {#if advice}<Words
            text={advice}
          />{/if}{#if advice && doubt}{" "}{/if}{#if doubt}<span
            data-slot="doubt"><Words text={doubt} /></span
          >{/if}
      </p>
    {/if}
    <!-- The kit's option tiles (`tiles`), each as tall as it holds (`own`): the group one column holding the options' own grid, which lays them out by their media. -->
    <OptionGroup
      aria-label={plainOf(question)}
      bind:value={
        () => (other?.open() ? [...chosen, aim ? DIRECTION : OTHER] : chosen),
        (next) =>
          host.pick?.(
            id,
            next.filter((one) => one !== OTHER && one !== DIRECTION)
          )
      }
      class="w-full"
      disabled={!bridge()}
      layout="tiles"
      {multiple}
      rows="own"
      style="--tiles-cols: minmax(0, 1fr); --tiles-cols-phone: minmax(0, 1fr)"
    >
      <!-- Options whose every one carries pictures (Image, which fits its slot) stand in one equal column each where the body holds them (`@phone`), one under another below. Options with a piece of a real width (a Preview's, a drawing's, a diagram's) stand on their widest picture's pitch, each at its real size in a well that hugs it, as many abreast as the card holds, one under another at the card's full width where one is wider than a column (it scrolls sideways in its well), one left alone on the last row spanning it (`data-lone`); under the phone's line one under another, each well reaching the screen's edges as far as its picture does (`data-bleeds`, Well.svelte). Options of words stand at least 190px each. An option holding a page-sized Preview that names no width (a whole screen that lays itself out to its frame, `data-fills`) stands its card's options one to a row, so it has the card's whole width. -->
      <div
        bind:this={optionsGrid}
        class={[
          "group/options grid w-full min-w-0 grid-flow-row-dense gap-space-3 has-data-fills:grid-cols-1",
          optionColumns,
        ]}
        data-bleeds={storyWidth > 0 ? "" : undefined}
        data-lone={lone ? "" : undefined}
        data-slot="options"
        style:--options={comparing ? options.length : undefined}
        style:--story-w={storyWidth > 0 ? `${storyWidth}px` : undefined}
      >
        {@render renderNode(props.options)}
        {#if other}
          <!-- His own answer: the card's last options, their digits after
               the writer's, each opening the line under the options. Other
               answers this card's choice in his words; Wrong direction says
               the whole approach is wrong (core ask-card.ts's last part). -->
          <div
            class="flex min-w-0 flex-wrap gap-space-3 self-start"
            data-slot="option-other"
          >
            {#each [{ value: OTHER, label: parkedWords.other, whole: false }, { value: DIRECTION, label: askWords.wrongDirection, whole: true }] as own, at (own.value)}
              {@const digit = options.length + at + 1}
              <OptionGroupItem
                digit={digit < 10 ? digit : undefined}
                onclick={(event: MouseEvent) => pressOwn(event, own.whole)}
                value={own.value}
              >
                {#if digit < 10}<Kbd
                    aria-hidden="true"
                    data-box
                    look="keycap"
                    reach="keyboard">{digit}</Kbd
                  >{/if}<span class="min-w-0 wrap-anywhere text-pretty"
                  >{own.label}</span
                >
              </OptionGroupItem>
            {/each}
          </div>
        {/if}
      </div>
    </OptionGroup>
    {#if other?.open()}
      <Input
        aria-label={askWords.yourAnswerTo(plainOf(question))}
        data-other
        oninput={(event) => writeOwn(event.currentTarget.value)}
        onblur={keepWords}
        onkeydown={other.keys}
        placeholder={aim ? askWords.wrongDirection : askWords.yourAnswer}
        value={bareWords(other.text())}
        bind:ref={otherField}
      />
    {/if}
    {#if picked[id]?.settled}
      <DecidedBy settled={picked[id].settled} />
    {/if}
    {#if from}
      <p
        class="max-w-measure text-pretty wrap-anywhere text-tx-2 type-meta"
        data-slot="picked-from"
      >
        {pickedFromYourLine(from)}
      </p>
    {/if}
    <!-- Other's line is his answer in his own words, kept in the slot a note uses: while it stands, it is the card's one field. -->
    {#if !(host.bare || other?.open())}
      <div data-slot="note">
        <!-- A ghost's ink starts inside its box: it hangs back by its padding so its first letter stands on the card's text edge, as RelayJourney's ghosts do. -->
        <div bind:this={noteAdd}>
          <Button
            class="-ms-space-3"
            disabled={!bridge()}
            onclick={askNote}
            size="sm"
            variant="ghost">Add {noteFor}</Button
          >
        </div>
        <div bind:this={noteField}>
          <div class="flex flex-col gap-space-2">
            <!-- Its field has its id, as every field of a page does, and `data-cawco-unkept`: the overlay keeps a page's named fields as answers of their own (preview overlay/fields.ts `keyOf`), and the note is this card's, written through `cawco.note` alone. Named by this line. -->
            <span class="type-label text-tx-2" id={`decision-${id}-note-label`}
              >Note</span
            >
            <Textarea
              bind:ref={field}
              bind:value={note}
              aria-labelledby={`decision-${id}-note-label`}
              data-cawco-unkept=""
              id={`decision-${id}-note`}
              disabled={!bridge()}
              onblur={leftNote}
              oninput={typed}
              placeholder={props.note ? String(props.note) : "Anything to add"}
              rows={1}
            />
          </div>
        </div>
      </div>
    {/if}
  </div>
</article>
