<script lang="ts" module>
  import type { ComponentProps } from "svelte";
  import PlanAgent from "./PlanAgent.svelte";
  import PlanMark, { type PlanStands } from "./PlanMark.svelte";

  /** One line of a plan and what stands under it, in the parts' own props. */
  export interface PlanPartsLine {
    agents?: ComponentProps<typeof PlanAgent>[];
    ask?: { about?: string; question: string };
    canStart?: boolean;
    done?: number;
    name: string;
    stands: PlanStands;
    step: string;
    still?: boolean;
    total?: number;
    /** What it waits on, by name. */
    waits?: string[];
  }
</script>

<script lang="ts">
  /**
   * The plan's shared parts for PlanParts.stories.ts, each line set as a
   * screen sets one: its mark, its name, its facts and what it waits on,
   * then the question and the agents under it. The rows, their spacing and
   * where the facts stand are the screen's own (the plan's card, the
   * overview), so they are this frame's here.
   */
  import { Elevated } from "#lib/components/ui/elevated/index.js";
  import { providePlaces } from "../../find/place-marks";
  import PlanAsk from "./PlanAsk.svelte";
  import PlanFacts from "./PlanFacts.svelte";
  import PlanWaits from "./PlanWaits.svelte";

  let {
    conversations,
    factsUnder = false,
    finished,
    lines = [],
  }: {
    /** Agents' rows on the list's own edge, between two lines of text, as a list of conversations has them. */
    conversations?: ComponentProps<typeof PlanAgent>[];
    /** The facts stand under the name, as in a narrow list. */
    factsUnder?: boolean;
    /** The step that is finished in front of the person. */
    finished?: string;
    lines?: PlanPartsLine[];
  } = $props();

  providePlaces({
    folderOf: () => null,
    machines: () => [
      {
        machineId: "m-build-box",
        hostname: "build-box",
        online: true,
        os: "linux",
      },
      {
        machineId: "m-studio-mac",
        hostname: "studio-mac",
        online: true,
        os: "darwin",
      },
      {
        machineId: "m-nimbus",
        hostname: "nimbus-build-02",
        online: false,
        os: "linux",
      },
    ],
  });
</script>

<Elevated look="panel">
  {#if conversations}
    <div class="flex flex-col gap-inside type-body text-tx">
      <p class="m-0 px-items">Moving every account's sign-in off the disk.</p>
      {#each conversations as one (one.href)}
        <PlanAgent {...one} />
      {/each}
      <PlanAsk onopen={() => undefined} question="Which machine goes first?" />
      <p class="m-0 px-items">The old screen goes once these are done.</p>
    </div>
  {/if}
  <ul class="flex flex-col gap-items">
    {#each lines as line (line.step)}
      {const stands = $derived(line.step === finished ? "done" : line.stands)}
      <li class="flex flex-col gap-inside">
        <span class="flex items-start gap-items py-inside type-label text-tx">
          <PlanMark
            done={line.done}
            {stands}
            step={line.step}
            still={line.still}
            total={line.total}
          />
          <span class="flex min-w-0 flex-wrap items-baseline gap-x-items">
            <span
              class={[
                "min-w-0 wrap-anywhere",
                (stands === "held" || stands === "done") &&
                  "type-body text-tx-2",
              ]}>{line.name}</span
            >
            <PlanFacts
              canStart={line.canStart}
              class={factsUnder ? "basis-full" : undefined}
              done={line.done}
              total={line.total}
            />
            <PlanWaits class="basis-full" names={line.waits ?? []} />
          </span>
        </span>
        {#if line.ask || line.agents}
          <div class="flex gap-items">
            <span class="w-icon-16 flex-none"></span>
            <div class="flex min-w-0 flex-auto flex-col gap-inside">
              {#if line.ask}
                <PlanAsk {...line.ask} onopen={() => undefined} />
              {/if}
              {#each line.agents ?? [] as agent (agent.href)}
                <PlanAgent {...agent} />
              {/each}
            </div>
          </div>
        {/if}
      </li>
    {/each}
  </ul>
</Elevated>
