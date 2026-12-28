<!--
  A block's Pick in a reply (tsk-599): a question its agent drew where the
  options are, answered by a press on one. The hub asked it as the
  session's own question (hub block-picks.ts), so it is the same ask the
  composer parks and the phone's push carries, answered once wherever it is
  answered first; the block reads it by its name and the Pick's id
  (block-media.ts `picks`).

  - Open: each Option is a tile under what shows it, its digit picking
    it while focus is in the group. One press answers a single pick; a
    several-pick holds its picks until Answer. Its pictures (its options'
    Images and Diagrams) open large as one set from each one's open act
    (`view`), each captioned with its option's name, with Pick this under
    each, which presses its option and closes the viewer. Where its card's
    room holds no two pictures side by side the options stand compact,
    and a Pick of pictures opens that set at its first from Open to decide.
  - Answered: the chosen option is marked, the others stand at rest and
    take no press; a line says where it was answered when that was not a
    page of the dashboard, and what he said when he answered in words of
    his own.
  - Dismissed or withdrawn: the options at rest, a line saying which.
  - In a replaced block, on a kept page, or before the hub has asked it:
    the options at rest with no mark, taking no press.
-->
<script lang="ts">
  import type { AskAnswer } from "@cawco/core/asks";
  import { unhandled } from "@cawco/core/unhandled";
  import { parkedWords } from "@cawco/core/words/parked";
  import { transcriptWords } from "@cawco/core/words/transcript";
  import { entryLine } from "@cawco/core/words-with-files";
  import { setContext } from "svelte";
  import { Button, claimPrimary } from "#lib/components/ui/button/index.js";
  import { Facts } from "#lib/components/ui/facts/index.js";
  import {
    OptionCard,
    OptionGroup,
    tileTracks,
  } from "#lib/components/ui/option-group/index.js";
  import { IconCheck } from "#lib/icons.js";
  import AskedWords from "../../AskedWords.svelte";
  import {
    hearWidths,
    MEDIA_WIDTHS,
  } from "../../decisions/host/page.svelte.js";
  import type { ViewerShot } from "../../lightbox/photoswipe";
  import { blockMediaHere } from "./block-media";
  import { providePick } from "./block-pick";
  import { MEASURE_ROOM } from "./block-size";
  import type { OpenUIRenderProps } from "./OpenUiRenderer.svelte";

  const primary = claimPrimary();

  let {
    props,
    renderNode,
  }: OpenUIRenderProps<{
    id?: unknown;
    question?: unknown;
    options?: unknown;
    multiple?: unknown;
  }> = $props();

  /** An Option element of the program, as the parser hands it. */
  interface OptionNode {
    props: {
      irreversible?: unknown;
      label?: unknown;
      recommended?: unknown;
      shows?: unknown;
    };
    typeName: "Option";
  }
  const isOption = (value: unknown): value is OptionNode =>
    typeof value === "object" &&
    value !== null &&
    "typeName" in value &&
    value.typeName === "Option";

  const uid = $props.id();
  const media = blockMediaHere();
  const id = $derived(String(props.id ?? ""));
  const question = $derived(String(props.question ?? ""));
  const multiple = $derived(props.multiple === true);
  const options = $derived(
    Array.isArray(props.options) ? props.options.filter(isOption) : []
  );
  /** Each option's asked label, as its answer names it. */
  const values = $derived(
    options.map((one) => String(one.props.label ?? "").trim())
  );
  const shows = $derived(
    options.some(
      (one) => one.props.shows !== undefined && one.props.shows !== null
    )
  );

  /** Its question as the session holds it; null where it takes no press. */
  const asked = $derived(
    media.picks && media.block && !media.still
      ? media.picks.of(media.block, id)
      : null
  );
  const record = $derived(asked?.record ?? null);
  const live = $derived(asked?.open === true);
  /** What he answered, each an option's asked label or his own words. */
  const answers = $derived(
    record?.outcome === "answered" ? record.answers : []
  );

  /** The options pressed here, while the answer is on its way or a several-pick waits for Answer. */
  let picking = $state<string[]>([]);
  /** Why the answer pressed here wasn't sent; null while it was. */
  let refused = $state<string | null>(null);

  function send(labels: string[]) {
    if (!(media.picks && media.block)) {
      return;
    }
    refused = media.picks.answer(media.block, id, labels);
  }

  function choose(next: string[]) {
    picking = next;
    if (!multiple && next.length > 0) {
      send(next);
    }
  }

  const chosen = $derived(live ? picking : answers);
  /** Whether the option with this asked label can't be undone once picked. */
  const permanent = (value: string): boolean =>
    options[values.indexOf(value)]?.props.irreversible === true;

  let root = $state<HTMLElement>();

  /** Of `within`, the elements `slot` names that stand in `within` itself, not in a pick drawn inside one of its options. */
  const ownOf = (within: Element, slot: string, holder: string): Element[] =>
    [...within.querySelectorAll(`[data-slot="${slot}"]`)].filter(
      (one) => one.parentElement?.closest(`[data-slot="${holder}"]`) === within
    );

  /** What an option shows, as the viewer shows it: its picture, or its diagram as drawn; null for anything else, or one not drawn yet. */
  function shotOf(
    shown: Element,
    caption: string,
    pick: ViewerShot["pick"]
  ): ViewerShot | null {
    const picture = shown.querySelector<HTMLImageElement>(
      "img[data-option-picture]"
    );
    if (picture && picture.naturalWidth > 0) {
      return {
        src: picture.currentSrc || picture.src,
        alt: picture.alt,
        caption,
        width: picture.naturalWidth,
        height: picture.naturalHeight,
        element: picture,
        pick,
      };
    }
    const drawn = shown.querySelector<SVGSVGElement>(
      '[data-slot="diagram"] > svg'
    );
    if (!drawn) {
      return null;
    }
    // Its own size, as Pele drew it (its viewBox), before a block scaled it to its room.
    const box = drawn.viewBox.baseVal;
    const rect = drawn.getBoundingClientRect();
    const svg = drawn.cloneNode(true);
    if (!(svg instanceof SVGSVGElement)) {
      return null;
    }
    svg.style.removeProperty("inline-size");
    svg.style.removeProperty("block-size");
    return {
      kind: "drawing",
      svg: svg.outerHTML,
      alt: caption,
      caption,
      width: box?.width || rect.width,
      height: box?.height || rect.height,
      pick,
    };
  }

  /** The Pick's pictures opened large at option `value`'s: each captioned with its option's name, each with its option's press while the question waits. */
  function view(value: string) {
    const group = root?.querySelector('[data-slot="option-group"]');
    if (!group) {
      return;
    }
    const shots = ownOf(group, "option-shown", "option-group").flatMap(
      (shown, at) => {
        const of = values[at];
        const option = options[at];
        const [press] = ownOf(shown, "option", "option-shown");
        const shot =
          option &&
          shotOf(
            shown,
            String(option.props.label ?? ""),
            live && press instanceof HTMLElement
              ? {
                  irreversible: permanent(of ?? ""),
                  press: () => press.click(),
                }
              : undefined
          );
        return shot && of !== undefined ? [{ of, shot }] : [];
      }
    );
    const index = shots.findIndex((one) => one.of === value);
    if (index !== -1) {
      media.open(
        shots.map((one) => one.shot),
        index
      );
    }
  }

  providePick({
    view,
    get live() {
      return live;
    },
    get shows() {
      return shows;
    },
    placeOf: (value) => values.indexOf(value),
  });

  /** Where it was answered, when not on a page of the dashboard, whose mark on its option says it all; null there. */
  const answeredWhere = ({ via, name }: AskAnswer): string | null => {
    switch (via) {
      case "app":
        return name
          ? transcriptWords.blockPickAnsweredOn(name)
          : transcriptWords.blockPickAnsweredInApp;
      case "session":
        return name
          ? transcriptWords.blockPickAnsweredBy(name)
          : transcriptWords.blockPickAnsweredBySession;
      case "words":
        return name
          ? transcriptWords.blockPickRecordedBy(name)
          : transcriptWords.blockPickAnsweredInWords;
      case "harness":
        return transcriptWords.blockPickAnsweredInHarness;
      case "page":
      case "fullSend":
        return null;
      default:
        return unhandled("an answer's place", via);
    }
  };

  /** What stands under the options: where it was answered, his own words, or that it closed unanswered. */
  const said = $derived.by((): string[] => {
    if (record?.outcome === "answered") {
      const own = answers.filter((one) => !values.includes(one));
      return [
        ...(record.by ? [answeredWhere(record.by)] : []),
        ...(own.length > 0
          ? [transcriptWords.blockPickOwnWords(own.map(entryLine).join(", "))]
          : []),
      ].filter((line): line is string => line !== null);
    }
    if (record?.outcome === "dismissed") {
      return [transcriptWords.blockPickDismissed];
    }
    return record?.state === "withdrawn"
      ? [transcriptWords.blockPickWithdrawn]
      : [];
  });
  const failed = $derived(refused ?? asked?.refused ?? null);

  /**
   * How many tiles of words stand across: all of up to three, four as two
   * rows of two; each keeps the choice tile's least width (tiles.ts).
   */
  const across = $derived(
    options.length === 4 ? 2 : Math.min(Math.max(options.length, 1), 3)
  );
  const tracks = $derived(tileTracks(across));
  /** What each option shows' own width, as its well says it: how many stand across follows it (OptionCard `widest`). */
  const drawn = hearWidths();
  setContext(MEDIA_WIDTHS, drawn.hear);
  /**
   * Every option shows a picture the viewer holds (an Image or a Diagram):
   * a compact Pick still asked opens them full size from Open to decide.
   * A Pick of Previews has no such place (the panel shows one artifact at
   * a time), so it opens each from its own open act alone.
   */
  const pictured = $derived(
    options.length > 0 &&
      options.every((one) => {
        const shown = one.props.shows;
        return (
          typeof shown === "object" &&
          shown !== null &&
          "typeName" in shown &&
          (shown.typeName === "Image" || shown.typeName === "Diagram")
        );
      })
  );
  const firstValue = $derived(values[0]);
</script>

{#snippet asking()}
  <AskedWords text={question} />
{/snippet}

<!-- The question over its options, one unit on the reply's text edge:
     the options are the kit's equal tiles (OptionGroup `tiles`), each its
     name, Recommended trailing it, over its line; what an option shows
     stands in its own well over its bare name, the question and its
     options one card (OptionCard); every column's rows shared (a subgrid), so the
     pictures, the names and the lines each start on one line. As many
     across as hold their least width, else one a row (tiles.ts). Answered,
     dismissed, withdrawn or replaced, the same tiles are a record: read as
     they stand, the chosen one marked, taking no press. -->
<div
  bind:this={root}
  class={["flex min-w-0 flex-col gap-items", MEASURE_ROOM]}
  data-slot="block-pick"
  data-state={record?.outcome ?? record?.state ?? "unasked"}
>
  {#if shows}
    <!-- Options that show their answer: the kit's option card, its question
         heading it, as a design's directions stand (DirectionPick). -->
    <OptionCard
      compact
      count={options.length}
      {multiple}
      ondecide={live && pictured && firstValue !== undefined
        ? () => view(firstValue)
        : undefined}
      question={question ? asking : undefined}
      readonly={!live}
      widest={drawn.widest()}
      bind:value={() => chosen, choose}
    >
      {@render renderNode(options)}
    </OptionCard>
  {:else}
    <p
      class="m-0 max-w-measure type-label text-balance text-tx wrap-anywhere"
      id="{uid}-question"
    >
      <AskedWords text={question} />
    </p>
    <OptionGroup
      aria-labelledby="{uid}-question"
      class="w-full"
      rows="own"
      layout="tiles"
      {multiple}
      readonly={!live}
      style="--tiles-cols: {tracks}; --tiles-cols-phone: {tracks}"
      bind:value={() => chosen, choose}
    >
      {@render renderNode(options)}
    </OptionGroup>
  {/if}
  {#if failed}
    <p class="m-0 type-meta text-danger wrap-anywhere" role="alert">
      {failed}
    </p>
  {:else if said.length > 0}
    <p
      class="m-0 max-w-measure type-meta text-pretty text-tx-2 wrap-anywhere"
      role="status"
    >
      <Facts tone="inherit" facts={said} />
    </p>
  {/if}
  {#if live && multiple}
    <!-- Answer stands from the start, taking no press until a pick is made;
         its check arrives with the first pick on the glyph swap, the
         button's width held (`holdsIcon`), so nothing pops in or moves. A
         pick that can't be undone is never sent by a prominent button (HIG,
         Buttons: Role). -->
    <div class="flex">
      <Button
        primary={picking.some(permanent) ? undefined : primary}
        disabled={picking.length === 0}
        holdsIcon
        icon={picking.length > 0 ? IconCheck : undefined}
        label={parkedWords.answer}
        onclick={() => send(picking)}
        size="sm"
      />
    </div>
  {/if}
</div>
