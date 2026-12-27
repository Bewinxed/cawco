/**
 * The overview: a conversation, a project or every project as its work
 * alone. One fold over what the hub already keeps, records in and lines out,
 * so whoever asks (the dashboard, an app, a voice) reads the same lines.
 * Nothing is read off a transcript, and an agent writes nothing for it but a
 * step's outcome.
 *
 * One part carries every level, a line of work ({@link OverviewLine}): a
 * conversation's lines are its plan's steps, a step's the delegates at work
 * on it, a project's its conversations, every project's the projects.
 *
 * | A line's               | From                                                                    |
 * | ---------------------- | ----------------------------------------------------------------------- |
 * | step, and its place    | `PlanStep.id` and `depth` (plan.ts `treeOf`); an attempt's to-dos where its plan has no steps |
 * | step's words and mark  | `content`, once `completed` its `outcome`; plan-standing.ts, with what stands under it |
 * | delegate               | its work item: `title`, once done `firstLines.result`; `state`          |
 * | conversation           | its board row: its title, once its plan is done the last step's `outcome`, else `concluded` |
 * | `doing`                | the tool the session is in, on the step it is at work on; a line over a plan, that step; a delegate that waits, its item's own words for it |
 * | `made`                 | the artifacts that reached the person, by `madeBy` and `step`; what a finished item's report named (linked.ts) |
 * | `asks`                 | what waits on the person (overview-ask.ts), by the session it is from and its `step` |
 * | `progress`             | plan.ts `planProgress`                                                  |
 *
 * Each ask and each thing made stands on one line, the deepest that holds
 * it: its step's, else its session's own. What stands on none of a
 * conversation's lines is answered beside them ({@link OverviewWork.loose}),
 * so nothing that waits on the person is ever left out.
 */
import type { ArtifactKind } from "./artifact-kinds";
import type { LinkedView, MadeView } from "./linked";
import type { OverviewAsk } from "./overview-ask";
import {
  type PlanStep,
  planProgress,
  type SessionPlan,
  stepAt,
  type TaskTodo,
  treeOf,
} from "./plan";
import {
  type SessionStanding,
  type Standing,
  sessionsOn,
  standingOver,
  stepInHand,
  stepStanding,
} from "./plan-standing";
import {
  type ArtifactSummary,
  type InstanceRow,
  startedInOf,
  type WorkItemSummary,
} from "./protocol";
import type { SendRecord } from "./session-messages";
import { personWords } from "./skill-words";
import type { TaskSummary } from "./task-views";
import { resolveSessionTitle } from "./title";

/**
 * How a line of work stands. `resting`: nothing moves it and nothing says it
 * is done: a conversation whose turn ended with its plan unfinished, or with
 * none; a delegate taken back, or stopped at a limit or by its machine's
 * pause.
 */
type OverviewMark = "done" | "failed" | "live" | "needs" | "resting" | "todo";

/**
 * A thing made for the person.
 * @public Ahead of its users: the overview's screens.
 */
export type OverviewThing =
  /** An artifact, opened by its id. */
  | {
      artifact: ArtifactKind;
      /** When it was made, ms epoch. */
      at: number;
      id: string;
      kind: "artifact";
      name: string;
    }
  /** The change a finished item landed, drawn by the item's id (`GET /api/work-items/:id/diff`), under its commit's title. */
  | { id: string; kind: "diff"; name: string }
  /** What it made outside CawCo, with its live state (linked.ts): the landed commit, a pull request, an issue, a message, a release. */
  | { id: string; kind: "link"; link: LinkedView; name: string };

/** A line of work: a step, a delegate, a conversation, a task, a project, or a proposed action whose proposer is gone. */
export interface OverviewLine {
  /** What it asks of the person, the longest wait first. */
  asks?: OverviewAsk[];
  /** What it is on now, in a few words, while it is live; why it stands still, once it failed or while it waits on something other than the person. */
  doing?: string;
  /** Where it opens, for a line that is a place of its own (a delegate, a conversation, a task, a project). */
  href?: string;
  /** The step's, the session's, the task's, the project's or the action's id: unique among the lines beside it. */
  id: string;
  /** The lines under it. */
  lines?: OverviewLine[];
  /** What it made for the person: artifacts the newest first, then what its report named. */
  made?: OverviewThing[];
  mark: OverviewMark;
  /** How far its own plan has got. */
  progress?: { done: number; of: number };
  /** What it is; once done, what came of it. */
  words: string;
}

/** A conversation as its work. */
export interface OverviewWork {
  /** Its plan's steps, in the plan's order. */
  lines: OverviewLine[];
  /** What stands on none of them: asked, made or delegated at no step, or by a session none of its lines is. */
  loose: {
    asks: OverviewAsk[];
    lines: OverviewLine[];
    made: OverviewThing[];
  };
  /** How far its plan has got; absent while it keeps none. */
  progress?: { done: number; of: number };
}

/** A session as the fold reads its board row. */
type OverviewSession = Pick<
  InstanceRow,
  | "concluded"
  | "cwd"
  | "id"
  | "lastError"
  | "projectId"
  | "stalled"
  | "startedIn"
  | "status"
  | "title"
  | "workItemId"
>;

/** What the fold reads, each answered as it stands now by whoever holds it. */
export interface OverviewRecords {
  /** What waits on the person beside any conversation's own asks: each task that waits by itself, and each proposed action. */
  apart: () => readonly OverviewAsk[];
  /** The artifacts of a conversation that reached the person, its delegates' with its own (protocol.ts `ConversationArtifacts.library`). */
  artifacts: (conversation: string) => readonly ArtifactSummary[];
  /** Everything in a conversation that waits on the person, its delegates' with its own. */
  asks: (conversation: string) => readonly OverviewAsk[];
  /** A session's work items: the live ones, and the ended ones its plan still has a step for. */
  delegates: (session: string) => readonly WorkItemSummary[];
  /** What an ended work item made; nothing while it is not known. */
  made: (workItem: string) => MadeView | null | undefined;
  /** What a session is doing: the glance of the tool it is in, whether a turn of its own runs, and whether it is at work (its turn, its delegates' or a wait of its own). */
  now: (session: string) => {
    busy: boolean;
    glance: string | null;
    working: boolean;
  };
  /** A session's plan; nothing for one that keeps none, or that the hub keeps no more. */
  plan: (session: string) => SessionPlan | undefined;
  /** The sessions a session started that run no work item of its. */
  started: (session: string) => readonly OverviewSession[];
}

/** A project, and the conversations and tasks its lines are. */
export interface OverviewProject {
  conversations: readonly OverviewSession[];
  id: string;
  name: string;
  tasks: readonly TaskSummary[];
}

/** What a fold has yet to place: each ask, each wait beside them and each artifact leaves it as a line takes it, so it stands on one. */
interface Unplaced {
  apart: OverviewAsk[];
  artifacts: ArtifactSummary[];
  asks: OverviewAsk[];
  /** The tasks a plan drawn here has a step for, each as {@link taskKey}. */
  readonly named: Set<string>;
  readonly records: OverviewRecords;
  /** The sessions drawn: one that directs a session above it is drawn once. */
  readonly seen: Set<string>;
}

const taskKey = (projectId: string | null | undefined, task: string): string =>
  `${projectId ?? ""}/${task}`;

/**
 * Everything in `lines` that waits on the person, the longest wait first.
 * @public Ahead of its users: a folded line's question, on the overview's screens.
 */
export const asksIn = (lines: readonly OverviewLine[]): OverviewAsk[] =>
  longestFirst(
    lines.flatMap((line) => [...(line.asks ?? []), ...asksIn(line.lines ?? [])])
  );

const longestFirst = (asks: OverviewAsk[]): OverviewAsk[] =>
  asks.toSorted((a, b) => (a.raisedAt ?? 0) - (b.raisedAt ?? 0));

/** Those of `held` that `wanted` picks, taken out of it. */
const take = <T>(held: T[], wanted: (one: T) => boolean): T[] => {
  const taken = held.filter(wanted);
  if (taken.length > 0) {
    held.splice(0, held.length, ...held.filter((one) => !wanted(one)));
  }
  return taken;
};

/** A line with only the parts it has. */
const lineWith = ({
  asks,
  doing,
  lines,
  made,
  ...line
}: OverviewLine): OverviewLine => ({
  ...line,
  ...(asks?.length ? { asks: longestFirst(asks) } : {}),
  ...(doing ? { doing } : {}),
  ...(lines?.length ? { lines } : {}),
  ...(made?.length ? { made } : {}),
});

const progressOf = (
  plan: SessionPlan | undefined
): Pick<OverviewLine, "progress"> => {
  const { done, total } = plan ? planProgress(plan) : { done: 0, total: 0 };
  return total > 0 ? { progress: { done, of: total } } : {};
};

/** The step a session is at work on. */
const stepNow = (plan: SessionPlan | undefined): PlanStep | undefined => {
  const at = plan && stepAt(plan.steps, {});
  return plan?.steps.find((step) => step.id === at);
};

const artifactThings = (
  artifacts: readonly ArtifactSummary[]
): OverviewThing[] =>
  artifacts
    .map((artifact) => ({
      artifact: artifact.kind,
      at: Date.parse(artifact.createdAt),
      id: artifact.id,
      kind: "artifact" as const,
      name: artifact.title || artifact.name,
    }))
    .toSorted((a, b) => b.at - a.at);

/** What a finished work item's report named: artifacts of the conversation no line has yet, its landed change, and its links. */
const reportedThings = (item: string, unplaced: Unplaced): OverviewThing[] => {
  const made = unplaced.records.made(item);
  if (!made) {
    return [];
  }
  const commit = made.links.find((link) => link.kind === "commit");
  return [
    ...artifactThings(
      take(unplaced.artifacts, (one) => made.artifacts.includes(one.id))
    ),
    ...(made.diff
      ? [{ id: item, kind: "diff" as const, name: commit?.title ?? "" }]
      : []),
    ...made.links.map((link) => ({
      id: link.sha ?? link.url ?? link.title,
      kind: "link" as const,
      link,
      name: link.title,
    })),
  ];
};

/** What an attempt's lines are where its plan has no steps: its task's to-dos. */
const todoLine = ({ children, todo }: TodoNode): OverviewLine =>
  lineWith({
    id: todo.id ?? todo.path,
    lines: children.map(todoLine),
    mark: todo.done ? "done" : "todo",
    words: todo.text,
  });

interface TodoNode {
  children: TodoNode[];
  todo: TaskTodo;
}

interface StepNode {
  children: StepNode[];
  step: PlanStep;
}

/** A step's mark, by how it stands with what is under it. */
const STEP_MARK: Record<Standing, OverviewMark> = {
  ahead: "todo",
  done: "done",
  failed: "failed",
  held: "resting",
  moving: "live",
  needs: "needs",
  still: "resting",
};

/** How a delegate on a step stands, by its line's mark. */
const delegateStanding = (mark: OverviewMark): SessionStanding => {
  if (mark === "live") {
    return "moving";
  }
  return mark === "needs" || mark === "failed" ? mark : "still";
};

/** The work of session `id`: its plan's lines with what stands on each, and what of its own stands on none. */
const workOf = (
  id: string,
  projectId: string | null | undefined,
  unplaced: Unplaced
): OverviewWork => {
  const { records, seen } = unplaced;
  seen.add(id);
  const plan = records.plan(id);
  const steps = plan?.steps ?? [];
  const now = stepNow(plan);
  const { busy, glance } = records.now(id);
  const asks = take(unplaced.asks, (one) => one.from === id);
  const artifacts = take(unplaced.artifacts, (one) => one.madeBy === id);
  const delegates = records
    .delegates(id)
    .filter((item) => !seen.has(item.instanceId));

  const givenSteps = new Set(
    delegates.flatMap((item) =>
      item.endedAt === null ? (item.step ?? []) : []
    )
  );
  const inHand = stepInHand(steps, (step) => givenSteps.has(step));

  const lineOfStep = ({
    children,
    step,
  }: StepNode): { line: OverviewLine; standing: Standing } => {
    const asked = [
      ...take(asks, (one) => one.step === step.id),
      // What waits for the task the step is.
      ...(step.todo
        ? []
        : take(
            unplaced.apart,
            ({ task }) => task?.id === step.task && task.projectId === projectId
          )),
    ];
    unplaced.named.add(taskKey(projectId, step.task));
    const under = children.map(lineOfStep);
    const given = take(delegates, (item) => item.step === step.id).map(
      (item) => ({
        endedAt: item.endedAt,
        line: delegateLine(item, projectId, unplaced),
        startedAt: item.createdAt,
        state: item.state,
      })
    );
    const standing = standingOver(
      stepStanding({
        asks: asked.length > 0,
        inHand: busy && step.id === inHand,
        sessions: sessionsOn(given).map((one) =>
          delegateStanding(one.line.mark)
        ),
        status: step.status,
        waits: step.waitsOn !== undefined,
      }),
      under.map((one) => one.standing)
    );
    const line = lineWith({
      asks: asked,
      doing:
        step.id === now?.id && step.status === "in_progress"
          ? (glance ?? undefined)
          : undefined,
      id: step.id,
      lines: [...under, ...given].map((one) => one.line),
      made: artifactThings(take(artifacts, (one) => one.step === step.id)),
      mark: STEP_MARK[standing],
      words:
        step.status === "completed"
          ? (step.outcome ?? step.content)
          : step.content,
    });
    return { line, standing };
  };

  const lines =
    steps.length > 0
      ? treeOf(
          steps.map((step) => ({
            depth: step.depth,
            node: { children: [], step },
          }))
        ).map((node) => lineOfStep(node).line)
      : treeOf(
          (plan?.todos ?? []).map((todo) => ({
            depth: todo.depth,
            node: { children: [], todo },
          }))
        ).map(todoLine);
  return {
    lines,
    loose: {
      asks: [...asks, ...take(unplaced.apart, (one) => one.from === id)],
      lines: [
        ...delegates.map((item) => delegateLine(item, projectId, unplaced)),
        // One at rest says nothing of the work here: it is its own conversation's.
        ...records
          .started(id)
          .filter((row) => !seen.has(row.id))
          .map((row) =>
            sessionLine(row, workOf(row.id, row.projectId, unplaced), unplaced)
          )
          .filter((line) => line.mark !== "resting" && line.mark !== "done"),
      ],
      made: artifactThings(artifacts),
    },
    ...progressOf(plan),
  };
};

const sessionHref = (id: string): string =>
  `/session/${encodeURIComponent(id)}`;

/** Why a live delegate's session runs no turn, in its item's own words. */
const heldWords = (item: WorkItemSummary): string | null =>
  item.machinePaused ?? item.stalled;

const delegateMark = (item: WorkItemSummary, asks: boolean): OverviewMark => {
  if (asks) {
    return "needs";
  }
  switch (item.state) {
    case "starting":
    case "running":
      if (item.queued) {
        return "todo";
      }
      return heldWords(item) ? "resting" : "live";
    case "done":
      return "done";
    case "failed":
      return "failed";
    case "cancelled":
      return "resting";
    default:
      return item.state satisfies never;
  }
};

/** What a delegate is on, or what it waits on, or why it ended with nothing handed back. */
const delegateDoing = (
  item: WorkItemSummary,
  records: OverviewRecords
): string | null | undefined => {
  if (item.state === "done") {
    return;
  }
  if (item.endedAt !== null) {
    return item.firstLines.error;
  }
  return (
    item.queued?.short ??
    heldWords(item) ??
    item.checkQueue?.short ??
    stepNow(records.plan(item.instanceId))?.content ??
    records.now(item.instanceId).glance
  );
};

/** A delegate, over its own plan. */
const delegateLine = (
  item: WorkItemSummary,
  projectId: string | null | undefined,
  unplaced: Unplaced
): OverviewLine => {
  const work = workOf(item.instanceId, projectId, unplaced);
  const lines = [...work.lines, ...work.loose.lines];
  return lineWith({
    asks: work.loose.asks,
    doing: delegateDoing(item, unplaced.records) ?? undefined,
    href: sessionHref(item.instanceId),
    id: item.instanceId,
    lines,
    made: [
      ...work.loose.made,
      ...(item.endedAt === null ? [] : reportedThings(item.id, unplaced)),
    ],
    mark: delegateMark(
      item,
      work.loose.asks.length > 0 || asksIn(lines).length > 0
    ),
    progress: work.progress,
    words: (item.state === "done" && item.firstLines.result) || item.title,
  });
};

/** A session as one line, over its work. */
const sessionLine = (
  row: OverviewSession,
  { lines, loose, progress }: OverviewWork,
  unplaced: Unplaced
): OverviewLine => {
  const { records } = unplaced;
  const { glance, working } = records.now(row.id);
  const under = [...lines, ...loose.lines];
  const plan = records.plan(row.id);
  const over =
    row.concluded !== undefined ||
    (progress !== undefined && progress.done === progress.of);
  const markOf = (): OverviewMark => {
    if (loose.asks.length > 0 || asksIn(under).length > 0) {
      return "needs";
    }
    if (row.status === "error") {
      return "failed";
    }
    if (row.stalled) {
      return "resting";
    }
    if (working) {
      return "live";
    }
    return over ? "done" : "resting";
  };
  const mark = markOf();
  const doingOf = (): string | null | undefined => {
    if (row.status === "error") {
      return row.lastError;
    }
    if (row.stalled) {
      return row.stalled.words;
    }
    return working ? (stepNow(plan)?.content ?? glance) : undefined;
  };
  return lineWith({
    asks: loose.asks,
    doing: doingOf() ?? undefined,
    href: sessionHref(row.id),
    id: row.id,
    lines: under,
    made: [
      ...loose.made,
      ...(row.workItemId && over
        ? reportedThings(row.workItemId, unplaced)
        : []),
    ],
    mark,
    progress,
    words:
      (mark === "done" && (plan?.steps.at(-1)?.outcome ?? row.concluded)) ||
      resolveSessionTitle({
        cwd: startedInOf(row),
        id: row.id,
        title: row.title,
      }),
  });
};

/** Conversation `row`'s work, `unplaced.apart` and `named` shared with the others drawn beside it. */
const conversationIn = (
  row: OverviewSession,
  shared: Pick<Unplaced, "apart" | "named" | "records">
): { unplaced: Unplaced; work: OverviewWork } => {
  const asks = [...shared.records.asks(row.id)];
  // A page or a design stands as its question while it asks one, and as a thing made once it is answered.
  const asked = new Set(asks.map((one) => one.artifact?.id));
  const unplaced: Unplaced = {
    ...shared,
    artifacts: shared.records
      .artifacts(row.id)
      .filter((one) => !asked.has(one.id)),
    asks,
    seen: new Set(),
  };
  const work = workOf(row.id, row.projectId, unplaced);
  const { loose } = work;
  return {
    unplaced,
    work: {
      ...work,
      // From a session no line here is.
      loose: {
        asks: longestFirst([...loose.asks, ...unplaced.asks]),
        lines: loose.lines,
        made: [...loose.made, ...artifactThings(unplaced.artifacts)],
      },
    },
  };
};

const sharedOf = (
  records: OverviewRecords
): Pick<Unplaced, "apart" | "named" | "records"> => ({
  named: new Set(),
  records,
  apart: [...records.apart()],
});

/** A conversation as its work. */
export const conversationWork = (
  conversation: OverviewSession,
  records: OverviewRecords
): OverviewWork => conversationIn(conversation, sharedOf(records)).work;

/**
 * What the person said last to a conversation, while its turn has not ended
 * on it: their newest message, waiting to be read or read in the turn that
 * still runs (`turnEndedAt`, ms epoch: when its latest turn ended). Null once
 * that turn ends, and for an answer, which stands where it was asked.
 */
export const saidLast = (
  sends: readonly SendRecord[],
  turnEndedAt: number | null
): string | null => {
  const [last] = sends
    .filter(
      ({ body, readAt, state }) =>
        body.origin?.kind === "human" &&
        (state === "pending" ||
          (state === "read" && Date.parse(readAt ?? "") > (turnEndedAt ?? 0)))
    )
    .toSorted((a, b) => Date.parse(b.acceptedAt) - Date.parse(a.acceptedAt));
  return (last && personWords(last.body).join("\n\n")) || null;
};

/** A task no conversation drawn here is on: one that waits on the person, or one not started. */
const taskLine = (
  task: { id: string; projectId: string; title: string },
  asks: OverviewAsk[]
): OverviewLine =>
  lineWith({
    asks,
    href: `/project/${encodeURIComponent(task.projectId)}?task=${encodeURIComponent(task.id)}`,
    id: task.id,
    mark: asks.length > 0 ? "needs" : "todo",
    words: task.title,
  });

/** The approved action `ask` is; none for any other. */
const actionIn = ({ questions: [asked] }: OverviewAsk) =>
  asked?.shown && "action" in asked.shown ? asked.shown.action : undefined;

/** An action that waits and whose proposer no line here is: what it calls, under its proposer's name where the hub still knows it. */
const actionLine = (ask: OverviewAsk): OverviewLine[] => {
  const action = actionIn(ask);
  return action
    ? [
        lineWith({
          asks: [ask],
          id: ask.id,
          mark: "needs",
          words:
            action.proposerTitle ?? `${action.tool} on ${action.connection}`,
        }),
      ]
    : [];
};

const linesOfProject = (
  { conversations, id, tasks }: OverviewProject,
  shared: Pick<Unplaced, "apart" | "named" | "records">
): OverviewLine[] => {
  const lines = conversations.map((row) => {
    const { unplaced, work } = conversationIn(row, shared);
    return sessionLine(row, work, unplaced);
  });
  const waiting = take(
    shared.apart,
    (one) => (one.task ?? actionIn(one))?.projectId === id
  );
  return [
    ...lines,
    ...tasks.flatMap((task) => {
      const asks = take(waiting, (one) => one.task?.id === task.id);
      const unstarted =
        task.kind === "todo" &&
        !(task.liveAttempt || shared.named.has(taskKey(id, task.id)));
      return asks.length > 0 || unstarted
        ? [taskLine({ id: task.id, projectId: id, title: task.title }, asks)]
        : [];
    }),
    ...waiting.flatMap(actionLine),
  ];
};

/** A project as its lines: its conversations, then the tasks and the proposed actions none of them holds. */
export const projectLines = (
  project: OverviewProject,
  records: OverviewRecords
): OverviewLine[] => linesOfProject(project, sharedOf(records));

/** How the lines of a project stand together. */
const markOver = (lines: readonly OverviewLine[]): OverviewMark => {
  const marks = new Set(lines.map((line) => line.mark));
  const [only] = marks;
  return (
    (["needs", "live", "failed"] as const).find((mark) => marks.has(mark)) ??
    (marks.size === 1 && only ? only : "resting")
  );
};

/** Every project as a line over its own, then the conversations in no project. */
export const everyProjectLines = (
  {
    alone,
    projects,
  }: {
    alone: readonly OverviewSession[];
    projects: readonly OverviewProject[];
  },
  records: OverviewRecords
): OverviewLine[] => {
  const shared = sharedOf(records);
  return [
    ...projects.map((project) => {
      const lines = linesOfProject(project, shared);
      return lineWith({
        href: `/project/${encodeURIComponent(project.id)}`,
        id: project.id,
        lines,
        mark: markOver(lines),
        words: project.name,
      });
    }),
    ...alone.map((row) => {
      const { unplaced, work } = conversationIn(row, shared);
      return sessionLine(row, work, unplaced);
    }),
  ];
};
