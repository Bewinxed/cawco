/**
 * The words of a session's waits on the steps of its plan (hub
 * step-waits.ts): the one way a session wakes itself later, on every
 * harness. What it reads when a wait ends, what a write that drops one
 * answers, and what a harness's own schedule tool is refused with.
 */

/** How a step's wait ended, as its wake says it. */
export type StepWaitEnd =
  /** What it waited on settled (a task done, a card picked, a run green, a date passed). */
  | { kind: "settled"; label: string; state: string }
  /** What it waited on went wrong and will not settle (a run red, a PR closed, a session failed). */
  | { kind: "flagged"; label: string; flag: string }
  /** Its deadline passed first; `state` is where what it waited on stands. */
  | { kind: "deadline"; at: string; label: string; state: string };

/** A wait's deadline as a wake says it: `2026-12-10 14:05 UTC`. */
const clock = (iso: string): string =>
  `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;

export const stepWaitWords = {
  /**
   * What a harness's own schedule tool (Claude Code's CronCreate,
   * ScheduleWakeup and RemoteTrigger, agy's `schedule`) is refused with,
   * and what every tool description points at instead.
   */
  instead:
    "Wake yourself later with a wait on a step of your plan: todo_write with a step whose waitsOn names what you wait on and whose within bounds it (like 45m), or within alone for a time (like 10m). Its end wakes you, in this conversation. Work that must run after you end is a task with on or waits_on (task_create).",
  /** A harness's own schedule tool, refused in every CawCo session. */
  scheduleRefused: (tool: string) =>
    `${tool} is off in CawCo sessions. ${stepWaitWords.instead}`,
  /** A wake's first line: the session's plan had waits that ended. */
  wakeHead: (count: number) =>
    count === 1
      ? "A wait on your plan ended."
      : `${count} waits on your plan ended.`,
  /** One ended wait, by the step it was on (`step`: its words) and its target. */
  ended: (step: string, target: string, end: StepWaitEnd): string => {
    const on = `- ${step}, waiting on ${target}:`;
    switch (end.kind) {
      case "settled":
        return `${on} ${end.label} is ${end.state}.`;
      case "flagged":
        return `${on} ${end.label} ${end.flag}.`;
      case "deadline":
        return `${on} its deadline, ${clock(end.at)}, came first; ${end.label} is ${end.state}.`;
    }
  },
  /** A wake's last line. */
  wakeTail:
    "The wait is off the step. Read what it waited on as it stands now, then carry on; write a new wait to wait again.",
  /** A plan write's answer, naming each wait it took off a step. */
  dropped: (waits: readonly string[]) =>
    `This write took ${waits.length === 1 ? "a wait" : `${waits.length} waits`} off your plan: ${waits.join("; ")}. Nothing wakes you for ${waits.length === 1 ? "it" : "them"} now.`,
  /** One dropped or ended wait as a list names it: its step and its target. */
  named: (step: string, target: string) => `${step} (on ${target})`,
  /** finish_item's answer and the report: the waits that ended with the item, never sent. */
  endedWithItem: (waits: readonly string[]) =>
    `Your plan's waits ended with it, unwoken: ${waits.join("; ")}.`,
  /**
   * The still-open word to a work item whose turn ended while a step of its
   * plan waits: once a stretch, since a turn of it ended waiting counts for
   * nothing.
   */
  itemWaiting: (count: number) =>
    `Your work item is still open, waiting on ${count === 1 ? "a step of your plan" : `${count} steps of your plan`}. End your turn: its end wakes you. If you no longer wait, take the wait off the step or finish the item.`,
  /** A `within` that is no duration. */
  withinUnread: (written: string) =>
    `“${written}” is not a duration the hub reads: write a number and a unit, like 90s, 10m, 2h, 1d or 1h30m.`,
  /** A step with `add` and `todo` both. */
  addAndTodo: (index: number) =>
    `Step ${index + 1} gives both add and todo: add files a new to-do and names it, todo names one that is there. Give one.`,
  /** A pull request or run a project cannot wait on, and what it can do instead. */
  noForge: (refused: string) =>
    `${refused} Meanwhile wait on a time: a step with within (like 15m) whose words say what to check.`,
} as const;
