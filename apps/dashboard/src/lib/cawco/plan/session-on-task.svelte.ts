/**
 * A session on a plan's task as every drawing of it reads it: what its mark
 * plays, who it is, and what it does now in one line. One that stopped
 * moving says for how long, one that failed or was stopped says why, and one
 * whose machine is away names the machine.
 */
import { harnessName, harnessNamed } from "@cawco/core/harness/kinds";
import { commonWords } from "@cawco/core/words/common";
import { planWords } from "@cawco/core/words/plan";
import { sessionStatusWords } from "@cawco/core/words/session-status";
import type { AgentMarkState } from "#lib/components/ui/agent-mark/index.js";
import { age } from "../find/find-rows";
import { sessionLabel } from "../session-name";
import { sessionHarness } from "../session-names.svelte";
import { sessionAgentMark } from "../session-status";
import { boardStore, type Machine } from "../stores/board.svelte";
import { minute } from "../stores/clock.svelte";
import type { PlanWorker } from "./plan-line";
import { doingOf, followDoing } from "./session-doing.svelte";

/** Whether sessions `ids` run on more than one machine: only then does a machine's name tell anything. */
export const onManyMachines = (ids: readonly string[]): boolean =>
  new Set(ids.flatMap((id) => boardStore.rowOf(id)?.machineId ?? [])).size > 1;

export class SessionOnTask {
  readonly #placed: () => boolean;
  readonly #task: () => string;
  readonly #worker: () => PlanWorker;

  /** Made while its component initialises: it follows what the session says for as long as that stands. */
  constructor(
    worker: () => PlanWorker,
    task: () => string,
    /** Its machine is named beside its words, which then leave it out. */
    placed: () => boolean = () => false
  ) {
    this.#placed = placed;
    this.#worker = worker;
    this.#task = task;
    $effect(() => {
      const { ended, id } = worker();
      return ended ? undefined : followDoing(id);
    });
  }

  readonly id = $derived.by(() => this.#worker().id);
  readonly #title = $derived(sessionLabel(this.id));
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
  readonly name = $derived.by(() => {
    const harness = harnessNamed(sessionHarness(this.id));
    return harness ? harnessName(harness) : this.#title;
  });
  /** Its title, where it is not the task's own, which an attempt's is. */
  readonly title = $derived.by(() =>
    this.#title === this.#task() ? null : this.#title
  );
  readonly machine = $derived.by((): Machine | undefined => {
    const on = boardStore.rowOf(this.id)?.machineId;
    return boardStore.machines.find((one) => one.machineId === on);
  });

  /** What it does now, or why it does nothing. */
  readonly words = $derived.by((): string => {
    const { ended, since } = this.#worker();
    if (ended) {
      return ended.why || planWords.state[ended.how];
    }
    switch (this.state) {
      case "failed":
        return sessionStatusWords.fail;
      case "away":
        return this.machine && !this.#placed()
          ? planWords.unreachable(this.machine.hostname)
          : sessionStatusWords.away;
      case "needs":
        return commonWords.needsYou;
      case "idle":
      case "done":
        return planWords.quietFor(
          age(boardStore.pulseAt(this.id) ?? since, minute.now)
        );
      case "thinking":
      case "working":
        return doingOf(this.id) || sessionStatusWords.live;
    }
  });
  /** It is at work now. */
  readonly works = $derived(
    this.state === "working" || this.state === "thinking"
  );

  /** The way into it, for a screen reader. */
  readonly label = $derived.by(() =>
    planWords.openSession(
      this.machine
        ? planWords.agentOn(this.name, this.machine.hostname)
        : this.name,
      this.#title,
      this.words
    )
  );
}
