/**
 * The tasks the card's and the ledger's states files draw for their labels:
 * none, one, two that fit a line, two long ones that don't, seven, one of 60
 * characters, and Arabic ones. Shaped as the hub's task list sends them.
 */
import { projectWords } from "@cawco/core/words/project";
import type { TaskSummary } from "../project-tasks";

/** A story's presses, as the stage hands them to its `play`. */
interface Play {
  canvas: {
    getByRole: (role: "button", options: { name: string }) => Element;
  };
  userEvent: { click: (element: Element) => Promise<void> };
}

/** Presses the "+N" of a task with `count` labels. */
export const openLabels =
  (count: number) =>
  async ({ canvas, userEvent }: Play) => {
    await userEvent.click(
      canvas.getByRole("button", { name: projectWords.allLabels(count) })
    );
  };

const DAY = Date.UTC(2026, 11, 24, 9, 30);

const task = (
  number: number,
  title: string,
  labels: string[],
  extra: Partial<TaskSummary> = {}
): TaskSummary => ({
  id: `tsk-${number}`,
  number,
  title,
  labels,
  stage: "ready",
  kind: "todo",
  path: `tasks/tsk-${number}.md`,
  type: null,
  todos: { done: 0, total: 0 },
  links: [],
  fields: {},
  outputs: [],
  waitsOn: [],
  waits: [],
  unblocks: [],
  parts: [],
  partOf: null,
  duplicateOf: null,
  foundIn: null,
  rank: null,
  problem: null,
  startProblem: null,
  needsYou: false,
  ready: true,
  liveAttempt: false,
  attempts: [],
  builtOn: [],
  heldBy: null,
  lastAttemptFailed: false,
  lastAttemptStopped: false,
  queuedStart: false,
  createdAt: DAY,
  createdBy: null,
  updatedAt: DAY + number * 60_000,
  updatedBy: null,
  archivedAt: null,
  closeReason: null,
  completedAt: null,
  droppedAt: null,
  startedAt: null,
  ...extra,
});

export const LABEL_CASES: TaskSummary[] = [
  task(801, "Pair a second phone from the rail", []),
  task(802, "Show the labels hidden on a task's card", ["ui"]),
  task(803, "Keep a draft when the hub restarts", ["ui", "bug"]),
  task(804, "Read the stage map off the binding", [
    "customer-onboarding-service",
    "release-blocker-september",
  ]),
  task(
    805,
    "Replay webhook deliveries after a 502",
    [
      "webhooks",
      "reliability",
      "retry-path",
      "linear-sync",
      "needs-repro",
      "hub",
      "p1",
    ],
    { todos: { done: 2, total: 5 } }
  ),
  task(806, "Say why an install was refused", [
    "installer-refuses-to-roll-back-on-a-read-only-home-directory",
  ]),
  task(807, "Copy the Arabic strings through review", [
    "واجهة المستخدم",
    "يحتاج إلى مراجعة",
    "عاجل",
  ]),
];
