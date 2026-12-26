<script lang="ts">
  /**
   * An agent on a step of a plan, as the way into its session: headed by who
   * it is, as a conversation heads its speaker (the agent's mark and name),
   * and what it is doing now, whole. With no words of its own it says how it
   * stands: quiet and for how long, its machine not answering, failed. Where
   * its row is wide, its words stand on its name's line while nothing else
   * is named there. Its mark moves only while it waits on the person: the
   * line it stands under shows the work moving.
   *
   * A question it waits with is said in the place of what it is doing, in
   * the ink the question's own row has (PlanAsk).
   *
   * `compact`, for a list where each row is a conversation: its mark and what
   * it is on, on one line, and under it only what needs the person or went
   * wrong, whole. Nothing over it shows the work, so its mark plays it: at
   * work, quiet, stopped. A screen reader hears the same in either form: the
   * agent, how it stands, and what it is doing.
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
    compact = false,
    doing,
    href,
    machine,
    movedAt,
    name,
    question,
    state,
  }: {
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
    /** What it waits on the person to answer, as asked. */
    question?: string;
    /** What its mark plays. */
    state: AgentMarkState;
  } & (
    | {
        /** What it is on, where that is not said by what it stands under: its own title, or its step's name. */
        about?: string;
        compact?: false;
      }
    | {
        /** What it is on, which heads a compact row. */
        about: string;
        /** One line, and under it only what needs the person or went wrong. */
        compact: boolean;
      }
  ) = $props();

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
  const words = $derived(question || doing || stands);
  /** Its machine does not answer, which its words then name it for; one that was stopped is away too, and says why. */
  const unreachable = $derived(state === "away" && !doing);
  /** How it stands, for a screen reader, where its words don't say it: its mark does on screen. */
  const unsaid = $derived(
    words === stands || (state === "away" && !unreachable) ? null : stands
  );
  /** What a compact row still says on screen. */
  const calls = $derived(
    !!question || state === "needs" || state === "failed" || unreachable
  );
  const ink = $derived.by((): string => {
    if (question) {
      return "text-needs";
    }
    switch (state) {
      case "failed":
        return "text-danger";
      case "thinking":
      case "working":
        return "text-tx";
      case "away":
      case "done":
      case "idle":
      case "needs":
        return "text-tx-2";
    }
  });
</script>

{#snippet standing()}
  {#if unsaid}
    <span class="sr-only">{unsaid}</span>
  {/if}
{/snippet}

<RaisedRow data-slot="plan-agent" data-state={state} to={href}>
  <span class="grid h-lh w-icon-16 flex-none place-items-center">
    <AgentMark
      {agent}
      bare
      size="dot"
      {state}
      still={!compact && state !== "needs"}
    />
  </span>
  {#if compact}
    <span class="flex min-w-0 flex-auto flex-col">
      <span class="sr-only">{name}</span>
      <span class="truncate type-label">{about}</span>
      {@render standing()}
      <span class={calls ? ["wrap-anywhere", ink] : "sr-only"}>{words}</span>
    </span>
  {:else}
    <span class="flex min-w-0 flex-auto flex-wrap items-baseline gap-x-items">
      <span class="flex-none type-label">{name}</span>
      {#if machine && place && !unreachable}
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
      {@render standing()}
      <span
        class={[
          "min-w-0 flex-auto basis-full wrap-anywhere",
          !about && "@sm/raised-row:basis-0",
          ink,
        ]}
      >
        <MorphText text={words} wrap />
      </span>
    </span>
  {/if}
</RaisedRow>
