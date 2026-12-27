/**
 * A session on a plan's step as its row reads it: what its mark plays, who
 * it is, and what it does now in one line. One that stopped moving says for
 * how long, one that is held, failed or was stopped says why, one that waits
 * on the person says what it asks, and one whose machine is away names the
 * machine.
 */
import { harnessName, harnessNamed } from "@cawco/core/harness/kinds";
import { MINUTE_MS } from "@cawco/core/time";
import { commonWords } from "@cawco/core/words/common";
import { planWords } from "@cawco/core/words/plan";
import { sessionStatusWords } from "@cawco/core/words/session-status";
import type { AgentMarkState } from "#lib/components/ui/agent-mark/index.js";
import { epochOf } from "../board.svelte";
import { age } from "../find/find-rows";
import { plainMarkdown } from "../plain-markdown";
import { sessionLabel } from "../session-name";
import { sessionHarness } from "../session-names.svelte";
import { sessionAgentMark } from "../session-status";
import { asksStore } from "../stores/asks.svelte";
import { boardStore, type Machine } from "../stores/board.svelte";
import { minute } from "../stores/clock.svelte";
import type { PlanWorker } from "./plan-line";

/** What a session at work is doing: the last line it said in its turn, else the tool it is in. */
function doingOf(id: string): string {
  const said = plainMarkdown(asksStore.saidBy(id) ?? "").trim();
  if (said) {
    return said;
  }
  const tool = asksStore.currentToolOf(id);
  return tool ? `${tool.name} ${tool.glance}`.trim() : "";
}

export class SessionOnTask {
  readonly #held: () => boolean;
  readonly #step: () => string;
  readonly #worker: () => PlanWorker;
  /** What it said last, and the state it said it in: it keeps its words, and so its row's height, while the list holds still in one state. */
  #kept: { state: AgentMarkState; words: string } | null = null;

  constructor(
    worker: () => PlanWorker,
    step: () => string,
    held: () => boolean
  ) {
    this.#held = held;
    this.#step = step;
    this.#worker = worker;
  }

  readonly id = $derived.by(() => this.#worker().id);
  readonly #title = $derived.by(() => {
    const { title } = this.#worker();
    return title !== null && !boardStore.rowOf(this.id)
      ? title
      : sessionLabel(this.id);
  });
  readonly #agent = $derived(sessionAgentMark(this.id));

  /** The agent its mark is of. */
  readonly agent = $derived(this.#agent.agent ?? "");
  /** What its mark plays: how its attempt ended, before what its process does. */
  readonly state = $derived.by((): AgentMarkState => {
    const ended = this.#worker().ended?.how;
    if (ended === "failed") {
      return "failed";
    }
    return ended === "stopped" ? "away" : this.#agent.state;
  });
  /** The agent, by name. */
  readonly #name = $derived.by(() => {
    const harness = harnessNamed(sessionHarness(this.id));
    return harness ? harnessName(harness) : this.#title;
  });
  /** Its title, where it is not its step's own, which an attempt's is. */
  readonly title = $derived.by(() =>
    this.#title === this.#step() ? null : this.#title
  );
  readonly #machine = $derived.by((): Machine | undefined => {
    const on = boardStore.rowOf(this.id)?.machineId;
    return boardStore.machines.find((one) => one.machineId === on);
  });

  readonly #now = $derived.by((): string => {
    const { asked, ended, held } = this.#worker();
    if (ended) {
      return ended.why || planWords.state[ended.how];
    }
    if (held) {
      return held;
    }
    switch (this.state) {
      case "failed":
        return boardStore.rowOf(this.id)?.lastError || sessionStatusWords.fail;
      case "away":
        return this.#machine
          ? planWords.unreachable(this.#machine.hostname)
          : sessionStatusWords.away;
      case "needs":
        return asked ?? commonWords.needsYou;
      case "idle":
      case "done": {
        const row = boardStore.rowOf(this.id);
        const at =
          boardStore.pulseAt(this.id) ??
          (row ? epochOf(row, "turnEndedAt") : 0);
        return !at || minute.now - at < MINUTE_MS
          ? sessionStatusWords.idle
          : planWords.quietFor(age(at, minute.now));
      }
      case "thinking":
      case "working":
        return doingOf(this.id) || sessionStatusWords.live;
      default:
        return this.state satisfies never;
    }
  });
  /** What it does now, or why it does nothing. */
  readonly words = $derived.by((): string => {
    if (!(this.#held() && this.#kept?.state === this.state)) {
      this.#kept = { state: this.state, words: this.#now };
    }
    return this.#kept.words;
  });
  /** It is at work now. */
  readonly works = $derived(
    this.state === "working" || this.state === "thinking"
  );

  /** The way into it, for a screen reader: its machine, where its words don't name it. */
  readonly label = $derived.by(() => {
    const machine = this.#machine?.hostname;
    return planWords.openSession(
      machine && !this.words.includes(machine)
        ? planWords.agentOn(this.#name, machine)
        : this.#name,
      this.#title,
      this.words
    );
  });
}
