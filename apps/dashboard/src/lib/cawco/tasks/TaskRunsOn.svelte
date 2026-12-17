<script lang="ts">
  /**
   * The machine a task's sessions run on: any that fits, picked for each
   * session from the project's folders, or the one the person names, which
   * every later session of the task then runs on (its `runs_on`). A machine
   * that holds no folder of the project is not offered; a `runs_on` the file
   * names another way stands as written.
   */
  import { machineLabel } from "@cawco/core/machine-names";
  import { workPlaceWords as words } from "@cawco/core/words/work-place";
  import { sectionHeadVariants } from "#lib/components/ui/section-header/index.js";
  import * as Select from "#lib/components/ui/select/index.js";
  import { failureWords } from "#lib/platform/hub-read.js";
  import RowFault from "../RowFault.svelte";
  import { boardStore } from "../stores/board.svelte";
  import { projectsStore } from "../stores/projects.svelte";

  let {
    projectId,
    runsOn,
    onpick,
  }: {
    projectId: string;
    /** The task's own `runs_on`; null: any that fits. */
    runsOn: string | null;
    /** Names the machine, or any (null); throws the hub's refusal. */
    onpick: (runsOn: string | null) => Promise<void>;
  } = $props();

  const uid = $props.id();
  /** The select's value for any machine, which no hostname is. */
  const ANY = "*";

  const hosts = $derived.by(() => {
    const places =
      projectsStore.projects
        .find((one) => one.id === projectId)
        ?.places.filter((place) => place.kind === "checkout") ?? [];
    const held = new Set(places.map((place) => place.machineId));
    const names = boardStore.machines
      .filter((machine) => held.has(machine.machineId))
      .map((machine) => machine.hostname);
    return runsOn && !names.includes(runsOn) ? [...names, runsOn] : names;
  });

  /** A `runs_on` as the choice reads: a kind of machine in words, else the machine's name. */
  const named = (value: string): string =>
    words.kinds[value] ?? machineLabel(value);

  let problem = $state<string | null>(null);
  async function pick(next: string) {
    problem = null;
    try {
      await onpick(next === ANY ? null : next);
    } catch (error) {
      problem = failureWords(error);
    }
  }
</script>

{#if hosts.length > 0}
  <section class="flex flex-col gap-space-2" data-slot="runs-on">
    <h3 class={sectionHeadVariants({ inset: "flush" })} id="{uid}-head">
      {words.runsOn}
    </h3>
    <Select.Root onValueChange={pick} type="single" value={runsOn ?? ANY}>
      <Select.Trigger aria-labelledby="{uid}-head" class="self-start">
        {runsOn ? named(runsOn) : words.anyMachine}
      </Select.Trigger>
      <Select.Content>
        <Select.Item label={words.anyMachine} value={ANY}
          >{words.anyMachine}</Select.Item
        >
        {#each hosts as host (host)}
          <Select.Item label={named(host)} value={host}
            >{named(host)}</Select.Item
          >
        {/each}
      </Select.Content>
    </Select.Root>
    <RowFault reason={problem} />
  </section>
{/if}
