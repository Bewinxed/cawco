/**
 * What waits on the person, as the overview (overview.ts) draws it on the
 * line of work it stands on: each record that waits on them read into the
 * one ask card's parts (ask-card.ts), and nothing its record does not hold.
 *
 * | It waits as              | Its record                                       | Read by               |
 * | ------------------------ | ------------------------------------------------ | --------------------- |
 * | a question               | the parked `permission_request`, its card        | {@link askedOf}       |
 * | a permission, an approval | the same frame's presentation and grants        | {@link askedOf}       |
 * | a sign-in, a take-over   | the same frame's connect or browser ask          | {@link askedOf}       |
 * | a pick, a decision card  | the parked item (parked.ts)                      | {@link pickAskedOf}   |
 * | a finished task's review | its Needs you row, and its newest attempt        | {@link taskAskedOf}   |
 * | a proposed action        | the action (actions.ts)                          | {@link actionAskedOf} |
 *
 * The last two wait beside any conversation's composer, which holds neither.
 * Only a question and a pick are an agent's own words, so only they carry a
 * recommendation. A review's question is written by no one: it has none.
 */
import type { ConnectAskFrame } from "./act-asks";
import type { ApprovedActionView } from "./actions";
import type { ArtifactPick } from "./artifact-kinds";
import {
  askCardOf,
  type CardQuestion,
  type CardWaits,
  optionNext,
  recommendedOf,
  type Shown,
} from "./ask-card";
import { ASK_USER_QUESTION } from "./ask-tools";
import { cawcoToolOf } from "./cawco-tools";
import type { PermissionRequestFrame } from "./frames";
import type { NeedsRow, NeedsRowTask } from "./needs-rows";
import type { OptionPiece, SharedPiece } from "./option-pieces";
import {
  type ParkedArtifact,
  type ParkedCard,
  type ParkedDirection,
  type ParkedItem,
  type ParkedPick,
  parkedId,
} from "./parked";
import type { PermissionPresentation } from "./permission-presentation";
import type { TaskSummary } from "./task-views";
import { askWords } from "./words/asks";
import {
  APPROVE,
  approveWord,
  DENY,
  REMOVE,
  standingGrantButton,
  standingGrantLine,
} from "./words/permission-lines";

/** What an option shows of its answer: the thing an asker gave it, what its page draws, or a design's direction with the canvas it is drawn from. */
type OverviewDrawing =
  | { shown: Shown }
  | { pieces: OptionPiece[] }
  | { direction: ParkedDirection; path: string };

/**
 * One answer a wait offers: the act it takes.
 * @public Ahead of its users: the overview's screens.
 */
export interface OverviewOption {
  /** What the answer is given as: an option's label or id, a direction's key, a permission's `allow`, `always` or `deny`, or an action's `approve`, `deny` or `checked`. */
  id: string;
  /** Picking it can't be undone, or reaches beyond the person's machines: it says so. */
  irreversible?: boolean;
  /** The act it takes, in a few words. */
  name: string;
  /** What happens next if it is picked, in one sentence. */
  next?: string;
  /** Its answer drawn, where its asker gave it something to see. */
  shows?: OverviewDrawing;
}

/** What a permission is given for, as its card draws it. */
type PermissionCall = Pick<
  PermissionPresentation,
  | "changes"
  | "command"
  | "destructive"
  | "detail"
  | "fields"
  | "setTables"
  | "subject"
>;

/** What a question's options are judged on, shown once over them: what its asker gave, the pieces a card's options share, the call a permission is for, the exact call an action makes, the site a page is on, or the service signed in to. */
type OverviewShown =
  | Shown
  | { action: ApprovedActionView }
  | { call: PermissionCall }
  | { connect: Omit<ConnectAskFrame, "reason"> }
  | { pieces: SharedPiece[] }
  | { site: string };

/**
 * One thing asked, and its answers.
 * @public Ahead of its users: the overview's screens.
 */
export interface OverviewQuestion {
  /** An option shows its answer: a layout, a picture, a live component. */
  drawn: boolean;
  /** Several options may be picked. */
  multiple?: boolean;
  options: OverviewOption[];
  /** The choice and what raised it, or what is asked for and why, in one sentence. */
  question: string;
  /** The option its asker recommends by id, the one reason, and the doubt that would change it. */
  recommend?: { doubt?: string; option: string; why?: string };
  /** The thing itself, which every option is judged against. */
  shown?: OverviewShown;
}

/**
 * What a wait on the person is. Every kind is the one ask card's parts in
 * the one order (ask-card.ts); `task` is a task that waits on them by
 * itself, its review above all ({@link NeedsRowTask}); `action` is one exact
 * call on a connection, proposed, or failed or of unknown outcome until read.
 */
type OverviewWait =
  | "action"
  | "approval"
  | "permission"
  | "question"
  | "sign-in"
  | "take-over"
  | "task";

/** Something that waits on the person, on the line of the work that waits on it. */
export interface OverviewAsk {
  /** The page or design a pick is made on, and whether it is judged small, in place, or opened at its full size. */
  artifact?: ParkedArtifact & { pick: ArtifactPick };
  /** The session it stands with: the one that asked or proposed it, or a task's newest attempt; null for a task none has worked on. */
  from: string | null;
  /** Its id wherever it is asked: a parked ask's request, a pick's {@link parkedId}. */
  id: string;
  kind: OverviewWait;
  /** What it asks, answered together: one for every kind but a session's own ask, which may hold several, and a task's, which holds none. */
  questions: OverviewQuestion[];
  /** Since when it has waited, ms epoch on the hub's clock; null when the hub did not say. */
  raisedAt: number | null;
  /** What the person asked for and what changed since; for a task, what its newest attempt said it did; for an action that failed, why. */
  since?: string;
  /** The step of {@link from}'s plan it stands on, by id, as the hub stamped it. */
  step?: string;
  /** The task that waits, and why it does; the task an action is for. */
  task?: Pick<NeedsRowTask, "id" | "projectId"> &
    Partial<Pick<NeedsRowTask, "waits">>;
  /** What is stopped until it is answered, and what goes on meanwhile. */
  waits?: CardWaits;
}

/** `waits` where it says something. */
const waitsIn = (waits: CardWaits | undefined): Pick<OverviewAsk, "waits"> =>
  waits?.stopped || waits?.goesOn ? { waits } : {};

/** One of an asker's own questions. */
const questionOf = (question: CardQuestion): OverviewQuestion => {
  const recommend = recommendedOf(question);
  return {
    drawn: question.options.some(
      ({ shows }) => shows !== undefined && !("code" in shows)
    ),
    ...(question.multiSelect ? { multiple: true } : {}),
    options: question.options.map((option) => {
      const next = optionNext(option);
      return {
        id: option.label,
        name: option.label,
        ...(next ? { next } : {}),
        ...(option.irreversible ? { irreversible: true } : {}),
        ...(option.shows ? { shows: { shown: option.shows } } : {}),
      };
    }),
    question: question.question,
    ...(recommend ? { recommend } : {}),
    ...(question.shows ? { shown: question.shows } : {}),
  };
};

/** A wait that is one act of the person's or its refusal: a sign-in, a take-over, a permission. */
const actOf = (
  question: string,
  shown: OverviewShown,
  answers: {
    allow: string;
    always?: { name: string; next: string };
    deny: string;
  }
): OverviewQuestion => ({
  drawn: false,
  options: [
    { id: "allow", name: answers.allow },
    ...(answers.always ? [{ id: "always", ...answers.always }] : []),
    { id: "deny", name: answers.deny },
  ],
  question,
  shown,
});

/** A parked ask as the hub sends it and a page holds it. */
type ParkedRequest = Pick<
  PermissionRequestFrame,
  | "browserAsk"
  | "connectAsk"
  | "grants"
  | "input"
  | "instanceId"
  | "originInstanceId"
  | "presentation"
  | "raisedAt"
  | "requestId"
  | "step"
  | "toolName"
>;

/** What parked ask `request` is, and what it asks. */
const saidIn = (
  request: ParkedRequest
): Pick<OverviewAsk, "kind" | "questions" | "since" | "waits"> => {
  const { browserAsk, connectAsk, grants, presentation } = request;
  if (connectAsk) {
    const { reason, ...connect } = connectAsk;
    const name = connect.again ? askWords.reconnect : askWords.connect;
    return {
      kind: "sign-in",
      questions: [
        actOf(
          reason,
          { connect },
          { allow: name(connect.server), deny: askWords.notNow }
        ),
      ],
    };
  }
  if (browserAsk) {
    return {
      kind: "take-over",
      questions: [
        actOf(
          browserAsk.reason,
          { site: browserAsk.origin },
          { allow: askWords.takeOver, deny: DENY }
        ),
      ],
    };
  }
  const card =
    request.toolName === ASK_USER_QUESTION ? askCardOf(request.input) : null;
  if (card) {
    return {
      kind: "question",
      questions: card.questions.map(questionOf),
      ...(card.since ? { since: card.since } : {}),
      ...waitsIn(card.waits),
    };
  }
  const { changes, command, destructive, detail, fields, setTables, subject } =
    presentation;
  return {
    // CawCo's own call is one the hub runs on yes: a change to the fleet's or a project's setup.
    kind: cawcoToolOf(request.toolName) ? "approval" : "permission",
    questions: [
      actOf(
        presentation.summary,
        {
          call: {
            changes,
            fields,
            ...(command ? { command } : {}),
            ...(destructive ? { destructive } : {}),
            ...(detail ? { detail } : {}),
            ...(setTables ? { setTables } : {}),
            ...(subject ? { subject } : {}),
          },
        },
        {
          allow: approveWord(request.toolName),
          ...(grants?.length
            ? {
                always: {
                  name: standingGrantButton(grants),
                  next: standingGrantLine(grants)
                    .map((piece) => piece.text)
                    .join(""),
                },
              }
            : {}),
          deny: DENY,
        }
      ),
    ],
    ...waitsIn({ stopped: presentation.waits }),
  };
};

/** Parked ask `request` as the line it stands on draws it. */
export const askedOf = (request: ParkedRequest): OverviewAsk => ({
  from: request.originInstanceId ?? request.instanceId,
  id: request.requestId,
  raisedAt: request.raisedAt ?? null,
  ...(request.step ? { step: request.step } : {}),
  ...saidIn(request),
});

/** Whether a page's piece is something to see rather than read. */
const isDrawing = (piece: OptionPiece): boolean => {
  switch (piece.piece) {
    case "Canvas":
    case "Diagram":
    case "Image":
    case "Preview":
      return true;
    case "Badge":
    case "Text":
      return false;
    case "Column":
    case "Row":
      return piece.children.some(isDrawing);
    default:
      return piece satisfies never;
  }
};

/** A decision page's card. */
const cardAsked = ({
  card,
  shared,
  shows,
}: ParkedCard): Pick<OverviewAsk, "questions" | "since" | "waits"> => {
  const recommended = card.options.find((option) => option.recommended);
  return {
    questions: [
      {
        drawn: Object.values(shows).some((pieces) => pieces.some(isDrawing)),
        ...(card.multiple ? { multiple: true } : {}),
        options: card.options.map(({ id, irreversible, label, next }) => {
          const pieces = shows[id];
          return {
            id,
            name: label,
            ...(next ? { next } : {}),
            ...(irreversible ? { irreversible } : {}),
            ...(pieces?.length ? { shows: { pieces } } : {}),
          };
        }),
        question: card.question,
        ...(recommended
          ? {
              recommend: {
                option: recommended.id,
                ...(card.why ? { why: card.why } : {}),
                ...(card.doubt ? { doubt: card.doubt } : {}),
              },
            }
          : {}),
        ...(shared.length > 0 ? { shown: { pieces: shared } } : {}),
      },
    ],
    ...(card.since ? { since: card.since } : {}),
    ...waitsIn(card.waits),
  };
};

/** A design graph's pick between its directions. */
const directionsAsked = ({
  ask,
  directions,
  path,
}: ParkedPick): Pick<OverviewAsk, "questions"> => {
  const recommended = directions.find((one) => one.recommended);
  return {
    questions: [
      {
        drawn: true,
        options: directions.map((direction) => ({
          id: direction.key,
          name: direction.name,
          ...(direction.line ? { next: direction.line } : {}),
          shows: { direction, path },
        })),
        question: ask,
        ...(recommended ? { recommend: { option: recommended.key } } : {}),
      },
    ],
  };
};

/** Parked pick or decision card `item` as the line it stands on draws it. */
export const pickAskedOf = (item: ParkedItem): OverviewAsk => ({
  artifact: { ...item.artifact, pick: item.pick },
  from: item.askedBy,
  id: parkedId(item),
  kind: "question",
  raisedAt: Date.parse(item.askedAt),
  ...(item.step ? { step: item.step } : {}),
  ...(item.kind === "card" ? cardAsked(item) : directionsAsked(item)),
});

/**
 * A task that waits on the person by itself, as Needs you lists it, with
 * what the project's list says of its attempts. It asks no question: its
 * review's headline and its answers are the screen's, and what it stands on
 * is what its newest attempt said it did.
 */
export const taskAskedOf = (
  { at, task }: NeedsRow,
  listed: Pick<TaskSummary, "attempts"> | undefined
): OverviewAsk => {
  const attempt = listed?.attempts.find((one) => one.by === "attempt");
  return {
    from: attempt?.instanceId ?? null,
    id: `task:${task.projectId}:${task.id}`,
    kind: "task",
    questions: [],
    raisedAt: at,
    ...(attempt?.headline ? { since: attempt.headline } : {}),
    task: { id: task.id, projectId: task.projectId, waits: task.waits },
  };
};

/**
 * An approved action that waits on the person: the exact call, to approve or
 * deny, for the reason its proposer gave; or one that failed or may not have
 * run, with why, to put away once read.
 */
export const actionAskedOf = (action: ApprovedActionView): OverviewAsk => {
  const proposed = action.state === "proposed";
  return {
    from: action.proposedBy,
    id: `action:${action.id}`,
    kind: "action",
    questions: [
      {
        drawn: false,
        options: proposed
          ? [
              { id: "approve", name: APPROVE },
              { id: "deny", name: DENY },
            ]
          : [{ id: "checked", name: REMOVE }],
        question: action.reason,
        shown: { action },
      },
    ],
    raisedAt: proposed
      ? action.createdAt
      : (action.endedAt ?? action.createdAt),
    ...(action.error ? { since: action.error } : {}),
    ...(action.taskId
      ? { task: { id: action.taskId, projectId: action.projectId } }
      : {}),
  };
};
