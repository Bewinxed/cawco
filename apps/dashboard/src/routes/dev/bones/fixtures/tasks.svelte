<script lang="ts">
  /**
   * The task pane's pieces (lib/cawco/tasks): its facts line, its Details,
   * its activity, a linked item's title, and a task output read as text,
   * each drawn with a checkout task's mock data.
   */
  import type { PostFile } from "@cawco/core/deliverables";
  import type {
    StagesView,
    TaskHistoryEvent,
    TaskSummary,
  } from "@cawco/core/task-views";
  import type { TaskView } from "#lib/cawco/project-tasks.js";
  import ActivityStream, {
    type ActivityPiece,
  } from "#lib/cawco/tasks/ActivityStream.svelte";
  import LinkTitle from "#lib/cawco/tasks/LinkTitle.svelte";
  import OutputText from "#lib/cawco/tasks/OutputText.svelte";
  import TaskDetails from "#lib/cawco/tasks/TaskDetails.svelte";
  import TaskFacts from "#lib/cawco/tasks/TaskFacts.svelte";
  import TaskReview from "#lib/cawco/tasks/TaskReview.svelte";
  import Piece from "../Piece.svelte";

  const PROJECT = "pantry-rewrite";
  const TASK = "tsk-41";
  /** Fixed times, so every capture reads the same words. */
  const CREATED = Date.UTC(2026, 9, 12, 9, 30);
  const UPDATED = Date.UTC(2026, 9, 14, 16, 5);

  const stages: StagesView = {
    stages: [
      { name: "Ready", kind: "todo", hooks: {} },
      { name: "Doing", kind: "active", hooks: {} },
      { name: "Review", kind: "you", hooks: {} },
      { name: "Shipped", kind: "done", hooks: {} },
    ],
    moves: [{ from: "*", to: "*", who: ["you"] }],
    views: [],
    suggestions: { from: "setup", items: [] },
    problems: [],
    template: null,
    source: "file",
  };
  const allowed = new Set(["Ready", "Review", "Shipped"]);

  const flags = {
    attempts: [],
    builtOn: [],
    heldBy: null,
    lastAttemptFailed: false,
    lastAttemptStopped: false,
    liveAttempt: false,
    parts: [],
    queuedStart: false,
    ready: false,
    startProblem: null,
    unblocks: [],
    waits: [],
  };
  const life = {
    archivedAt: null,
    closeReason: null,
    completedAt: null,
    droppedAt: null,
    startedAt: CREATED,
  };

  const task: TaskView = {
    ...flags,
    ...life,
    acceptance: "- The address step is one screen at 390 wide.",
    checks: [],
    comments: [],
    createdAt: CREATED,
    createdBy: null,
    description: "Put the postcode lookup first on the address step.",
    duplicateOf: null,
    extra: {},
    foundIn: null,
    foundInNamed: null,
    hash: "9f3c21ab",
    id: TASK,
    kind: "active",
    labels: ["checkout", "mobile"],
    lands: null,
    runsOn: null,
    links: [],
    needsYou: false,
    number: 41,
    outputs: [],
    partOf: null,
    path: `tasks/${TASK}.md`,
    problems: [],
    rank: null,
    result: null,
    sections: [],
    sendBack: null,
    stage: "Doing",
    title:
      "Move the checkout's address step onto one screen, the postcode lookup first",
    todos: [
      ["td-1", "Measure the drop-off per step", true],
      ["td-2", "Draw the step at 390 and 1440", false],
    ].map(([id, text, done], at) => ({
      depth: 0,
      done: done === true,
      id: String(id),
      path: String(at + 1),
      promoted: null,
      proposed: false,
      text: String(text),
    })),
    type: null,
    updatedAt: UPDATED,
    updatedBy: null,
    waitsOn: [],
  };
  const tasks: TaskSummary[] = [];

  /** The same task in Review: its session handed in its words and what to check. */
  const reviewed: TaskView = {
    ...task,
    attempts: [
      {
        by: "attempt",
        endedAt: UPDATED,
        endedHow: null,
        headline: "Moved the postcode lookup first on the address step.",
        instanceId: "a3f9c2e1-5b7d-4e60-9c1a-2d8e4f6b0a17",
        place: null,
        result: {
          artifacts: [],
          at: UPDATED,
          check: [
            "The address step at 390 wide: lookup, house list and Continue on one screen.",
            "Manual entry one tap under the field.",
          ],
          summary:
            "The address step is one screen now: the postcode lookup leads, the house list follows, and Continue stays in view at 390 wide. Manual entry is one tap away under the field, and a signed-in shopper's saved addresses stand above it.\n\nThe lookup answers in under 200 ms for 94% of last week's postcodes; the rest fall through to manual entry.",
        },
        startedAt: CREATED,
        state: "done",
        waitedOn: [],
        workItemId: "wi-7c21",
      },
    ],
    kind: "you",
    needsYou: true,
    sendBack: { by: "attempt", stage: "Doing" },
    stage: "Review",
  };
  /** Its stage band takes the height the pane gives Review. */
  const stretchStage = (node: HTMLElement) => {
    node
      .querySelector(`#stage-${reviewed.id}`)
      ?.setAttribute("data-bones-stretch", "");
  };

  const you = { id: null, mover: null, name: "you" };
  /** Its history: two moves alike, the rows its list's skeleton repeats. */
  const history: TaskHistoryEvent[] = [CREATED, UPDATED].map((at, k) => ({
    actor: you,
    at,
    commit: `c0ffee${k}`,
    kind: "moved",
    path: task.path,
    reason: null,
    stage: { from: "Ready", to: "Doing" },
    what: "stage Ready → Doing",
  }));
  const activity: ActivityPiece[] = history.map((event) => ({
    kind: "one",
    line: {
      kind: "change",
      key: event.commit,
      at: event.at,
      who: "You",
      text: "moved it from Ready to Doing",
    },
  }));

  const MARKDOWN =
    "## Address step: what we found\n\nThe postcode lookup answers in under 200 ms for 94% of the postcodes shoppers typed last week; the rest are new builds the courier's API does not list yet.\n\n- One screen at 390 wide holds the lookup, the house list and Continue.\n- Manual entry stays one tap away, under the field.\n- Saved addresses stand above it for a signed-in shopper.";
  const POST: PostFile = {
    account: "@pantryhq",
    kind: "x-post",
    text: "Checkout just got shorter. Type your postcode first and we fill in the street, the town and the county: you only pick your house number.\n\nLive for every shopper from today.",
  };

  const noop = () => undefined;
  const none = async () => undefined;
</script>

<Piece name="tasks-pane-facts">
  <TaskFacts
    {allowed}
    live={false}
    moving={false}
    onmove={noop}
    queued={false}
    {stages}
    {task}
  />
</Piece>

<Piece name="tasks-pane-details">
  <div style:--pane-inline="var(--inset)">
    <TaskDetails
      {allowed}
      edgeProblem={null}
      {history}
      historyProblem={null}
      onchanged={noop}
      onlink={none}
      onopen={noop}
      onretrylink={none}
      projectId={PROJECT}
      rereadHistory={noop}
      startProblem={null}
      {stages}
      {task}
      {tasks}
      todo={null}
    />
  </div>
</Piece>

<!-- Review in a pane of a fixed height, as the task pane holds it: its
     stage band takes the room (`data-bones-stretch`, SkeletonOf's `fill`). -->
<Piece name="tasks-pane-review">
  <div
    class="@container/task-frame flex h-120 flex-col"
    style:--pane-inline="var(--inset)"
    {@attach stretchStage}
  >
    <TaskReview
      onchanged={noop}
      onmove={async () => reviewed}
      projectId={PROJECT}
      {stages}
      task={reviewed}
    />
  </div>
</Piece>

<Piece name="tasks-activity">
  <ActivityStream
    empty="Nothing has happened yet."
    pieces={activity}
    projectId={PROJECT}
  />
</Piece>
<Piece name="tasks-activity.empty">
  <ActivityStream
    empty="Nothing has happened yet."
    pieces={[]}
    projectId={PROJECT}
  />
</Piece>

<Piece name="tasks-link-title">
  <span class="block type-title">
    <LinkTitle
      title="Checkout: the address step drops a third of phone shoppers before Continue"
    />
  </span>
</Piece>

<Piece name="tasks-output-markdown">
  <OutputText content={MARKDOWN} post={null} projectId={PROJECT} />
</Piece>
<Piece name="tasks-output-markdown-compact">
  <OutputText compact content={MARKDOWN} post={null} projectId={PROJECT} />
</Piece>
<Piece name="tasks-output-post">
  <OutputText content="" post={POST} projectId={PROJECT} />
</Piece>
<Piece name="tasks-output-post-compact">
  <OutputText compact content="" post={POST} projectId={PROJECT} />
</Piece>
