<script lang="ts">
  /**
   * An agent on a step of a plan, as the way into its session: headed by who
   * it is, as a conversation heads its speaker (the agent's mark and name),
   * and what it is doing now, whole. With no words of its own it says how it
   * stands: quiet and for how long, its machine not answering, failed. Where
   * its row is wide, its words stand on its name's line while nothing else
   * is named there. Its mark moves only while it waits on the person: the
   * line it stands under shows the work moving.
   */
  import { commonWords } from "@cawco/core/words/common";
  import { planWords } from "@cawco/core/words/plan";
  import { sessionStatusWords } from "@cawco/core/words/session-status";
  import {
    AgentMark,
    type AgentMarkState,
  } from "#lib/components/ui/agent-mark/index.js";
  import MorphText from "#lib/components/ui/morph-text/morph-text.svelte";
  import { RaisedRow } from "#lib/components/ui/raised-row/index.js";
  import { formatAgeShort } from "#lib/utils/time.js";
  import { machineMark, placesHere } from "../../find/place-marks";
  import { minute } from "../../stores/clock.svelte";

  let {
    about,
    agent,
    doing,
    href,
    machine,
    movedAt,
    name,
    state,
  }: {
    /** What it is on, where that is not said by what it stands under: its own title, or its step's name. */
    about?: string;
    /** The agent its mark is of (`claude`). */
    agent: string;
    /** What it is doing in its own words, or why it failed, stopped or waits. */
    doing?: string;
    /** Its session's address. */
    href: string;
    /** Its machine, given where it tells this one from another, or does not answer. */
    machine?: { id: string; name: string };
    /** When it last moved, ms since the epoch: what it has been quiet since. */
    movedAt?: number;
    /** The agent, as the person calls it. */
    name: string;
    /** What its mark plays. */
    state: AgentMarkState;
  } = $props();

  const places = placesHere();
  const place = $derived(machine ? machineMark(places, machine.id) : null);

  const quiet = $derived.by((): string => {
    const { now } = minute;
    // Under a minute no unit has gone by to say.
    return movedAt === undefined || now - movedAt < 60_000
      ? planWords.stands.quiet
      : planWords.quietFor(formatAgeShort(movedAt, now));
  });
  const stands = $derived.by((): string => {
    switch (state) {
      case "failed":
        return sessionStatusWords.fail;
      case "away":
        return machine
          ? planWords.unreachable(machine.name)
          : sessionStatusWords.away;
      case "needs":
        return commonWords.needsYou;
      case "idle":
      case "done":
        return quiet;
      case "thinking":
      case "working":
        return sessionStatusWords.live;
    }
  });
  const words = $derived(doing || stands);
  /** Its words name its machine already. */
  const placed = $derived(state === "away" && !doing);
</script>

<RaisedRow data-slot="plan-agent" data-state={state} to={href}>
  <span class="grid h-lh w-icon-16 flex-none place-items-center">
    <AgentMark {agent} bare size="dot" {state} still={state !== "needs"} />
  </span>
  <span class="flex min-w-0 flex-auto flex-wrap items-baseline gap-x-items">
    <span class="flex-none type-label">{name}</span>
    {#if machine && place && !placed}
      {const Place = $derived(place.icon)}
      <span
        class="flex flex-none items-baseline gap-inside type-meta text-tx-2"
      >
        <Place
          aria-hidden="true"
          class="size-icon-16 self-center text-(--place-ink)"
          style="--place-ink: {place.hue}"
        />
        {machine.name}
      </span>
    {/if}
    {#if about}
      <span class="min-w-0 text-tx-2">{about}</span>
    {/if}
    <span
      class={[
        "min-w-0 flex-auto basis-full wrap-anywhere",
        !about && "@sm/raised-row:basis-0",
        state === "failed" && "text-danger",
        !["failed", "thinking", "working"].includes(state) && "text-tx-2",
      ]}
    >
      <MorphText text={words} wrap />
    </span>
  </span>
</RaisedRow>
