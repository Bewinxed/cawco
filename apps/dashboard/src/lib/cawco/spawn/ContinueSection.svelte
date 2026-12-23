<script lang="ts" module>
  import {
    contextFitRefusal,
    TARGET_HEADROOM_TOKENS as HEADROOM,
    SUMMARISER_OUTPUT_RESERVE_TOKENS as SUMMARY_RESERVE,
  } from "@cawco/core/continuation";
  import type { HarnessKind } from "@cawco/core/harness/kinds";
  import { spawnWords } from "@cawco/core/words/spawn";
  import { hub } from "#lib/platform/hub.js";
  import { awayOf, hubData, hubRefusal } from "#lib/platform/hub-read.js";
  import { harnessBlockOf } from "../harness-block.svelte";
  import { harnessesAt, harnessOff } from "../harness-offer.svelte";
  import { KeyedRead } from "../keyed-read.svelte";
  import { loadModelWindows } from "../models.svelte";
  import { spawnPrefs } from "../spawnPrefs.svelte";
  import { hostOf, machineOf } from "./machine-rows";
  import type { ModelEntry } from "./model-entries";
  import { pickedModel } from "./modelUse.svelte";
  import type { ContinueSource, SessionDraft } from "./ns-types";

  /** A continuation: what the new session opens on, sized by the hub, and who summarises it. */
  export class Continuation {
    /** The model it continues on. */
    readonly #target: () => ModelEntry | undefined;
    carry = $state<"summary" | "asks">("summary");
    summarizer = $state({
      harness: spawnPrefs.harness as HarnessKind,
      model: "",
    });
    readonly #sizing: KeyedRead<{ id: string; asks: boolean }, Sizing>;
    readonly #machineId: string;

    constructor(
      target: () => ModelEntry | undefined,
      source: ContinueSource,
      kept?: SessionDraft
    ) {
      this.#target = target;
      this.#machineId = source.machineId;
      this.carry = kept?.asks ? "asks" : "summary";
      this.summarizer = kept?.summarizer ?? this.summarizer;
      this.#sizing = new KeyedRead(
        () => ({ id: source.instanceId, asks: this.carry === "asks" }),
        async ({ id, asks }) => {
          const [sized] = await Promise.all([
            hubData(
              hub.api
                .instances({ id })
                .continue.get({ query: { asks: asks || undefined } }),
              (no) => awayOf(no) ?? hubRefusal(no)
            ) as Promise<Sizing>,
            loadModelWindows(),
          ]);
          return sized;
        }
      );
    }

    get sized() {
      return this.#sizing.value;
    }
    get away() {
      return this.#sizing.away;
    }
    /** What the summariser's ModelSection says of where it runs: beside the conversation it reads, wherever the new session goes. */
    readonly runsOn = $derived.by(() => {
      const machineId = this.#machineId;
      const machine = machineOf(machineId);
      return {
        ...harnessesAt(machine, hostOf(machineId)),
        machineIds: [machineId],
        refusal: machine && {
          blockOf: (kind: HarnessKind) => harnessBlockOf(machine, kind),
          machineId,
          online: machine.status === "online",
        },
      };
    });
    /** Why a model can't summarise it: it would not fit what it reads. */
    summarizerRefusal = (entry: ModelEntry) =>
      this.sized?.summariseInputTokens
        ? contextFitRefusal(
            entry.contextWindow,
            this.sized.summariseInputTokens + SUMMARY_RESERVE
          )
        : undefined;
    /** Why a model can't continue it: its opening would leave no room. */
    targetRefusal = (entry: ModelEntry) =>
      this.sized &&
      contextFitRefusal(
        entry.contextWindow,
        this.sized.openingTokens + HEADROOM
      );
    /** Why it can't go as picked: unsized, a summariser that can't start, or a model that won't fit. */
    get held(): string {
      const { sized } = this;
      const target = this.#target();
      if (!(sized && target) || this.#sizing.error) {
        return this.#sizing.error ?? spawnWords.form.readingContext;
      }
      const { harness, model } = this.summarizer;
      const summarizer = pickedModel(harness, model);
      return (
        this.targetRefusal(target) ||
        (this.carry === "summary" &&
          (harnessOff(harness, this.runsOn)?.words ||
            (summarizer && this.summarizerRefusal(summarizer)))) ||
        ""
      );
    }
  }

  interface Sizing {
    asks: number;
    liveContextTokens: number;
    openingTokens: number;
    summariseInputTokens: number;
  }
  const tokens = (count: number) =>
    count < 1000 ? String(count) : `${Math.round(count / 1000)}k`;
</script>

<script lang="ts">
  import type { Snippet } from "svelte";
  import { Unfold } from "#lib/components/ui/collapsible/index.js";
  import { staggered } from "#lib/platform/motion/curves.svelte.js";
  import Choice from "../config/Choice.svelte";
  import MachineAway from "../MachineAway.svelte";
  import ModelSection from "./ModelSection.svelte";

  let {
    going,
    onleave,
    children,
  }: {
    going: Continuation | undefined;
    onleave: () => void;
    children: Snippet;
  } = $props();
  /** The line over the pickers: what the continuation carries, sized. */
  const sizing = $derived.by(() => {
    const sized = going?.sized;
    if (!sized) {
      return spawnWords.form.readingContext;
    }
    const from = `${spawnWords.currentContext} ${tokens(sized.liveContextTokens)} →`;
    return going?.carry === "asks"
      ? `${from} ${spawnWords.form.yourMessages(sized.asks)}, ${tokens(sized.openingTokens)}`
      : `${from} ${tokens(sized.summariseInputTokens)} ${spawnWords.form.toSummarise}`;
  });
  const pair = $derived(going?.carry === "summary");
</script>

{#if going}
  <Unfold enters
    ><div class="flex flex-wrap items-center gap-x-groups gap-y-items">
      <Choice
        label={spawnWords.form.opensOn}
        onchange={(next) => {
          going.carry = next === "asks" ? "asks" : "summary";
        }}
        options={[
          { value: "summary", label: spawnWords.form.fromSummary },
          { value: "asks", label: spawnWords.form.fromAsks },
        ]}
        value={going.carry}
      />
      <p aria-live="polite" class="type-meta m-0 text-tx-2 num">{sizing}</p>
      <MachineAway away={going.away} />
    </div></Unfold
  >
{/if}
<div
  class="data-pair:grid data-pair:grid-cols-2 data-pair:gap-groups max-phone:data-pair:grid-cols-1"
  data-pair={pair || undefined}
>
  {#if going && pair}
    <div
      class="grid gap-items motion-safe:animate-ns-sec"
      style:--delay={staggered(1)}
    >
      <ModelSection
        {...going.runsOn}
        harness={going.summarizer.harness}
        label={spawnWords.form.summariseWith}
        model={going.summarizer.model}
        onharness={(harness) => {
          going.summarizer = { harness, model: "" };
        }}
        {onleave}
        onmodel={(model) => {
          going.summarizer.model = model;
        }}
        unavailable={going.summarizerRefusal}
      />
    </div>
  {/if}
  {@render children()}
</div>
