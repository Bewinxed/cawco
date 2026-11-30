<!--
  A block's Pick in a reply (tsk-599): a question its agent drew where the
  options are, answered by a press on one. The hub asked it as the
  session's own question (hub block-picks.ts), so it is the same ask the
  composer parks and the phone's push carries, answered once wherever it is
  answered first; the block reads it by its name and the Pick's id
  (block-media.ts `picks`).

  - Open: each Option is an option chip under what shows it, its digit on
    it. One press answers a single pick; a several-pick holds its picks
    until Answer.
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
  import { pickAskLabel } from "@cawco/core/inline-blocks";
  import { unhandled } from "@cawco/core/unhandled";
  import { parkedWords } from "@cawco/core/words/parked";
  import { transcriptWords } from "@cawco/core/words/transcript";
  import { Button } from "#lib/components/ui/button/index.js";
  import { OptionGroup } from "#lib/components/ui/option-group/index.js";
  import { IconCheck } from "#lib/icons.js";
  import { blockMediaHere } from "./block-media";
  import { providePick } from "./block-pick";
  import { MEASURE_ROOM } from "./block-size";
  import type { OpenUIRenderProps } from "./OpenUiRenderer.svelte";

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
    props: { label?: unknown; recommended?: unknown; shows?: unknown };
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
    options.map((one) =>
      pickAskLabel({
        label: String(one.props.label ?? ""),
        recommended: one.props.recommended === true,
      })
    )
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
  providePick({
    get live() {
      return live;
    },
    get shows() {
      return shows;
    },
    chosen: (value) => chosen.includes(value),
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
          ? [transcriptWords.blockPickOwnWords(own.join(", "))]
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
</script>

{#snippet grid()}
  <!-- Each option a column: what shows it on top, so the pictures start on
       one line whatever their words, then its chip, then its line, each on
       the row every column shares (a subgrid). Side by side once each
       column holds a picture worth comparing; one under another below. -->
  <div
    class="grid w-full min-w-0 grid-cols-1 gap-x-space-3 gap-y-space-5 @min-[34rem]/pick:grid-cols-(--options) @min-[34rem]/pick:gap-y-space-2"
    data-slot="pick-options"
    style:--options="repeat({Math.min(Math.max(options.length, 1), 3)},
    minmax(0, 1fr))"
  >
    {@render renderNode(options)}
  </div>
{/snippet}

<div
  class={["@container/pick flex min-w-0 flex-col gap-space-3", MEASURE_ROOM]}
  data-slot="block-pick"
  data-state={record?.outcome ?? record?.state ?? "unasked"}
>
  <p
    class="m-0 max-w-c-measure type-label text-pretty text-ink-strong wrap-anywhere"
    id="{uid}-question"
  >
    {question}
  </p>
  {#if live}
    <OptionGroup
      aria-labelledby="{uid}-question"
      class="w-full"
      {multiple}
      bind:value={() => picking, choose}
    >
      {@render grid()}
    </OptionGroup>
  {:else}
    <fieldset
      aria-labelledby="{uid}-question"
      class="m-0 w-full min-w-0 border-0 p-0"
    >
      {@render grid()}
    </fieldset>
  {/if}
  {#if failed}
    <p class="m-0 type-meta text-status-fail-ink wrap-anywhere" role="alert">
      {failed}
    </p>
  {:else if said.length > 0}
    <p class="m-0 type-meta text-ink-muted wrap-anywhere" role="status">
      {said.join(" · ")}
    </p>
  {/if}
  {#if live && multiple && picking.length > 0}
    <div class="flex">
      <Button
        icon={IconCheck}
        label={parkedWords.answer}
        onclick={() => send(picking)}
        size="sm"
      />
    </div>
  {/if}
</div>
