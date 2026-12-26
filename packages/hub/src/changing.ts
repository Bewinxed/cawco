/**
 * THE QUESTIONS BEING CHANGED (core changing.ts): each question to the
 * person that is off his list because what he would judge is being changed,
 * from when it leaves until it is back. One record for both kinds (db
 * changing.ts): a session's `ask`, and an artifact's own question (a
 * decision page's card, a design's pick). The owner, 2026-12-26: "the
 * question should be withdrawn while work is pending on it until you need
 * my decision again cause rn i don't know if it's still changing things".
 *
 * - **It leaves** when his comments on the design reach a session (marks.ts
 *   `deliverMarks`, {@link Changing.commented}): the artifact's own
 *   questions they stand on, and each ask about it from that session's line
 *   (asked-about.ts). Or its session withdraws it until something ends
 *   (`question_close`'s `until`, {@link Changing.until}): a target as a plan
 *   step's `waitsOn` takes, or its own work.
 * - **It is back** when its session puts it to him again with what changed
 *   (a new `ask` that replaces it; `since` on `artifact_update` or
 *   `artifact_show`, {@link Changing.again}), or else by itself: what it
 *   waited on ended, and the session at work on it is at rest
 *   ({@link atWork}). Then it says what the hub knows: how that ended, or
 *   whether the design changed. So none is lost by a session that forgets,
 *   ends, or loses its process.
 * - **An answer he gives meanwhile is taken** as any: the ask's row and the
 *   artifact's doc stay open, and only the lists leave it out (pending.ts
 *   `putAway`, artifacts/questions.ts `changing`).
 *
 * Looked at when a turn ends (in that step for the session at work, so what
 * reads its rest after finds the question back), when a task, a page or a
 * work item moves, and every {@link LOOK_MS} while any is off, which also
 * finds a date that passed and a session that went with no word.
 */
import { type AskRecord, askLink } from "@cawco/core/asks";
import {
  artifactQuestion,
  artifactQuestionOf,
  type ChangingQuestion,
} from "@cawco/core/changing";
import type { InstanceRow } from "@cawco/core/protocol";
import { plainReferences } from "@cawco/core/reference-faces";
import { markdownLink } from "@cawco/core/references";
import type { WaitState } from "@cawco/core/task-views";
import { type WaitKind, waitTarget } from "@cawco/core/wait-targets";
import { changingWords } from "@cawco/core/words/changing";
import { changingLines } from "@cawco/core/words/changing-lines";
import { Effect } from "effect";
import { ElysiaStatus } from "elysia";
import type { ArtifactQuestion } from "./artifacts/deps";
import type { Artifacts } from "./artifacts/service";
import { askedAbout } from "./asked-about";
import type { DbShape } from "./db";
import type { ChangingRow } from "./db/changing";
import type { HubLifetimeShape } from "./lifetime";
import { recordsProjectOf } from "./records-project";
import type { AnyProblem } from "./refusal";
import type { Tasks } from "./tasks";

/** How often the questions being changed are looked at with nothing heard of them. Our call. */
const LOOK_MS = 30_000;
/** What somebody is at work on while a question waits on it; a time, an answer of the person's and a merge are waited for alone. */
const WORK: ReadonlySet<WaitKind> = new Set(["run", "session", "task"]);
/** How long after something moved they are looked at: a report that a turn's end sends is on its way by then. Our call. */
const MOVED_MS = 1000;

/** `question_close`'s `until` for the session's own work on what the question asks about. */
export const OWN_WORK = "work";

export interface ChangingDeps {
  readonly artifacts: () => Pick<
    Artifacts,
    | "asksStill"
    | "changedSince"
    | "commentsSince"
    | "questionsBack"
    | "questionWords"
    | "standing"
  >;
  /** Whether a send that opens a turn is on its way to the session (cut-turns.ts). */
  readonly awaitsSend: (instanceId: string) => boolean;
  readonly db: Pick<
    DbShape,
    | "artifacts"
    | "asks"
    | "atomically"
    | "changing"
    | "control"
    | "getInstancesByIds"
    | "liveWorkItemsOf"
    | "planWaitsOpen"
    | "queuedWorkItems"
    | "sentBy"
    | "turnOpen"
    | "workItem"
  >;
  /** Whether the session is over for good: stopped, its workspace archived, stranded, or gone. */
  readonly ended: (instanceId: string) => boolean;
  readonly lifetime: Pick<HubLifetimeShape, "after" | "every" | "fork">;
  /** The session's line, itself included (delegation-tree.ts `lineSessions`). */
  readonly line: (instance: InstanceRow) => ReadonlySet<string>;
  /** Which questions are off the list moved: every screen's list is read again. */
  readonly listMoved: (artifactId: string | null) => void;
  /** The ask is on every screen and push again (asks.ts `parkAgain`). */
  readonly park: (ask: AskRecord) => void;
  /** The ask is off every screen (pending.ts `putAway`), its push taken down. */
  readonly putAway: (askId: string) => void;
  /** Whether the session rests on an answer of anyone's (answer-waits.ts). */
  readonly restsOnAnswer: (instanceId: string) => boolean;
  /** How many of the session's commands still running only serve, as its machine says. */
  readonly serving: (instance: InstanceRow) => Promise<number>;
  /** A session as a list names it. */
  readonly title: (instance: InstanceRow) => string;
  /** THE resolver of waits (tasks.ts `waitStates`). */
  readonly waitStates: Tasks["waitStates"];
  /** What a wait's handle names, in words (plans.ts `waitWords`). */
  readonly waitWords: (handle: string) => string;
}

/** An artifact's own question's row, read back into its artifact and key; null for an ask's. */
const ownOf = ({ question }: Pick<ChangingRow, "question">) =>
  artifactQuestionOf(question);

/** Whether what a question waited on ended, settled or gone wrong; one that did not read goes on. */
const waitOver = (state: WaitState | undefined): boolean =>
  !!state && (state.settled || state.flag !== null);

/** How what a question waited on ended, in the words it comes back with; undefined for a time, which says nothing of it. */
const endedWords = (state: WaitState | undefined): string | undefined => {
  if (!state || state.kind === "time") {
    return;
  }
  return state.flag === null
    ? changingWords.ended(state.label, state.state)
    : changingWords.wentWrong(state.label, state.flag);
};

export const createChanging = (deps: ChangingDeps) => {
  const { db } = deps;
  /** The keys of each artifact's own questions off the list: what its facts read, once per read of any of them. */
  let keys = new Map<string, Set<string>>();
  const none: ReadonlySet<string> = new Set();
  const keysRead = (): void => {
    keys = new Map();
    for (const row of db.changing.all()) {
      const own = ownOf(row);
      if (own) {
        keys.set(own.id, (keys.get(own.id) ?? new Set()).add(own.key));
      }
    }
  };
  keysRead();

  /** How much background work each session's last turn left, of those at work on a question now. */
  const left = new Map<string, number>();

  const sessionOf = (id: string): InstanceRow | undefined =>
    db.getInstancesByIds([id])[0];

  /**
   * Whether others work for session `id` since `since`: a delegate it
   * started, queued or wrote to since then, whose item goes on and rests on
   * no answer, or a session it directs in a turn. One at other work since
   * before holds no question.
   */
  const othersAtWork = (id: string, since: number): boolean => {
    const told = (to: string): boolean =>
      db.sentBy(to, id).some((sent) => sent.acceptedAt.getTime() >= since);
    return (
      db
        .queuedWorkItems()
        .some(
          (one) =>
            one.parentInstanceId === id &&
            one.requestUnread === null &&
            one.queuedAt.getTime() >= since
        ) ||
      db
        .liveWorkItemsOf(id)
        .some(
          (item) =>
            (item.createdAt.getTime() >= since || told(item.instanceId)) &&
            !deps.restsOnAnswer(item.instanceId)
        ) ||
      db.control
        .directedBy([id])
        .some((one) => told(one) && (db.turnOpen(one) || deps.awaitsSend(one)))
    );
  };

  /** Whether session `id`, not over for good, is at work, or will be with nothing asked of it: a turn, a send on its way, or others' work whose end is its next turn. */
  const atWork = (id: string, since: number): boolean =>
    !deps.ended(id) &&
    (db.turnOpen(id) || deps.awaitsSend(id) || othersAtWork(id, since));

  /** How many background tasks session `id` was left with, servers among them: its last turn's word, else what its row kept of one before this hub. */
  const leftWith = (row: InstanceRow): number =>
    left.get(row.id) ??
    (row.wakesItself && db.planWaitsOpen(row.id) === 0 ? 1 : 0);

  /** Whether background work of its own will wake session `id`: a command that only serves never does, and one whose process went is gone with it. */
  const wakesItself = async (id: string): Promise<boolean> => {
    const row = sessionOf(id);
    if (row?.status !== "running") {
      return false;
    }
    const tasks = leftWith(row);
    return tasks > 0 && tasks > (await deps.serving(row));
  };

  /** Whether the question is over: answered, closed, or gone with what asked it. */
  const over = (row: Pick<ChangingRow, "question">): boolean => {
    const own = ownOf(row);
    return own
      ? !deps.artifacts().asksStill(own.id, own.key)
      : db.asks.get(row.question)?.state !== "open";
  };

  /** What a question that comes back by itself says first: that what it asks about changed; undefined where the hub knows of no change. */
  const saidOf = (row: ChangingRow): string | undefined => {
    if (row.artifactId === null || row.stood === null) {
      return;
    }
    return deps.artifacts().changedSince(row.artifactId, row.stood)
      ? changingWords.back
      : undefined;
  };

  /** `rows` are on the list again: put there by their session with what changed (`since`), or by themselves, each saying first how what it waited on ended (`said`), else what the hub knows of the change. */
  const back = (
    rows: readonly ChangingRow[],
    by: { since: string } | { said?: string } = {}
  ): void => {
    const saidFirst = (row: ChangingRow): string | undefined =>
      "since" in by ? by.since : (by.said ?? saidOf(row));
    for (const row of rows) {
      db.changing.drop(row.question);
    }
    keysRead();
    for (const row of rows.filter((one) => !ownOf(one))) {
      const ask = db.asks.back(row.question, {
        at: Date.now(),
        said: saidFirst(row) ?? "",
      });
      if (ask) {
        deps.park(ask);
      }
    }
    // One artifact's questions come back as one.
    for (const own of Map.groupBy(
      rows.filter((one) => ownOf(one)),
      (one) => ownOf(one)?.id ?? ""
    ).values()) {
      deps.artifacts().questionsBack(
        ownOf(own[0])?.id ?? "",
        own.map((one) => ownOf(one)?.key ?? ""),
        "since" in by ? by : { said: saidFirst(own[0]) }
      );
    }
    for (const row of rows) {
      console.log(`[changing] ${row.question} is on the person's list again`);
      deps.listMoved(row.artifactId);
    }
  };

  /** Drops the rows of questions that are over, and answers the rest. */
  const standing = (): ChangingRow[] => {
    const rows = db.changing.all();
    const ended = rows.filter(over);
    for (const row of ended) {
      db.changing.drop(row.question);
      deps.listMoved(row.artifactId);
    }
    if (ended.length > 0) {
      keysRead();
    }
    return rows.filter((row) => !ended.includes(row));
  };

  /** How each of `rows` that waits on something stands, in their order; undefined for one that did not read. */
  const waitsRead = async (
    rows: readonly ChangingRow[]
  ): Promise<(WaitState | undefined)[]> =>
    await Promise.all(
      rows.map(async ({ askedBy, until }) => {
        const asker = sessionOf(askedBy);
        const states = await deps.waitStates(
          asker ? recordsProjectOf(db, asker) : null,
          until === null ? [] : [until]
        );
        return states instanceof ElysiaStatus ? undefined : states[0];
      })
    );

  /** What each wait is called now, by its handle, each a link to it: a task by its title. */
  const names = new Map<string, string>();
  /** Keeps what the waits of `rows` are called; whether any reads otherwise now. */
  const namesKept = (
    rows: readonly Pick<ChangingRow, "until">[],
    states: readonly (WaitState | undefined)[]
  ): boolean => {
    let moved = false;
    for (const [at, { until }] of rows.entries()) {
      const state = states[at];
      const link = state && markdownLink(state.label, state.href);
      if (until !== null && link && names.get(until) !== link) {
        names.set(until, link);
        moved = true;
      }
    }
    return moved;
  };

  /** Reads every question off the list, and puts back each whose change ended. */
  const lookNow = async (): Promise<void> => {
    const rows = standing();
    const states = await waitsRead(rows);
    const awake = await Promise.all(
      rows.map((row) => wakesItself(row.workedBy))
    );
    for (const [at, row] of rows.entries()) {
      const state = states[at];
      if (
        (row.until !== null && !waitOver(state)) ||
        awake[at] ||
        atWork(row.workedBy, row.at) ||
        // Moved meanwhile: put back, answered, or off anew.
        !Bun.deepEquals(db.changing.get(row.question), row)
      ) {
        continue;
      }
      back([row], { said: endedWords(state) });
    }
    if (namesKept(rows, states)) {
      deps.listMoved(null);
    }
  };

  let looking = false;
  let owed = false;
  const look = (): void => {
    if (looking) {
      owed = true;
      return;
    }
    if (db.changing.all().length === 0) {
      left.clear();
      return;
    }
    looking = true;
    deps.lifetime.fork(
      "questions being changed read",
      Effect.promise(lookNow).pipe(
        Effect.ensuring(
          Effect.sync(() => {
            looking = false;
            if (owed) {
              owed = false;
              look();
            }
          })
        )
      )
    );
  };

  /** A look after the last move is on its way. */
  let due = false;
  const moved = (): void => {
    if (due) {
      return;
    }
    due = true;
    deps.lifetime.after("questions being changed", MOVED_MS, () => {
      due = false;
      look();
    });
  };

  /** `question` leaves the list, `by` at work on it, until `until` ends (undefined: what it waited on already, if anything); one off it already goes on so, as it stood when he last had it. */
  const leave = (
    question: string,
    artifactId: string | null,
    askedBy: string,
    by: string,
    until: string | null | undefined,
    at = Date.now()
  ): void => {
    const was = db.changing.get(question);
    db.changing.put({
      question,
      artifactId,
      askedBy,
      workedBy: by,
      until: until === undefined ? (was?.until ?? null) : until,
      stood:
        was?.stood ??
        (artifactId ? deps.artifacts().standing(artifactId) : null),
      at: was?.at ?? at,
    });
    keysRead();
    if (!(was || ownOf({ question }))) {
      deps.putAway(question);
    }
    if (!was) {
      console.log(
        `[changing] ${question} is off the person's list while ${by} works${until ? ` (until ${until})` : ""}`
      );
    }
    deps.listMoved(artifactId);
  };

  /** The open asks about artifact `id` that `by`'s line put to the person: another session's stay, as that session hears nothing of the work. */
  const asksAbout = (id: string, by: string): AskRecord[] => {
    const session = sessionOf(by);
    if (!session) {
      return [];
    }
    const line = deps.line(session);
    return db.asks
      .open()
      .filter(
        ({ asked, instanceId, routedTo }) =>
          asked.kind === "question" &&
          !routedTo &&
          line.has(instanceId) &&
          askedAbout(asked).has(id)
      );
  };

  /** The question `row` is of, as asked; undefined for one that is over. */
  const wordsOf = (row: Pick<ChangingRow, "question">): string | undefined => {
    if (over(row)) {
      return;
    }
    const own = ownOf(row);
    if (own) {
      return deps.artifacts().questionWords(own.id, own.key);
    }
    const asked = db.asks.get(row.question)?.asked;
    return asked?.kind === "question"
      ? asked.questions[0]?.question
      : undefined;
  };

  /** An artifact as a screen names it; null for none, or one that is gone. */
  const named = (id: string | null): ChangingQuestion["artifact"] => {
    const row = id === null ? undefined : db.artifacts.get(id);
    return row ? { id: row.id, kind: row.kind, title: row.title } : null;
  };
  const titled = (id: string): { id: string; title: string } => {
    const session = sessionOf(id);
    return { id, title: session ? deps.title(session) : "" };
  };

  /** A question off the list, as every screen reads it; undefined for one that is over. */
  const shown = (row: ChangingRow): ChangingQuestion | undefined => {
    const words = wordsOf(row);
    if (words === undefined) {
      return;
    }
    const target = row.until === null ? undefined : waitTarget(row.until);
    return {
      artifact: named(row.artifactId),
      askedBy: titled(row.askedBy),
      at: row.at,
      by: titled(row.workedBy),
      comments: row.artifactId
        ? deps.artifacts().commentsSince(row.artifactId, row.at)
        : [],
      of: named(ownOf(row)?.id ?? null),
      question: row.question,
      state: target && !WORK.has(target.kind) ? "waiting" : "working",
      until:
        target?.kind === "time"
          ? target.at
          : row.until && (names.get(row.until) ?? deps.waitWords(row.until)),
      words: plainReferences(words),
    };
  };

  return {
    keysOn: (id: string): ReadonlySet<string> => keys.get(id) ?? none,
    moved,

    /** Every question off the list, the first to leave first. */
    list: (): ChangingQuestion[] =>
      db.changing.all().flatMap((row) => shown(row) ?? []),

    /** What of `instanceId`'s questions are off the list, each with what brings it back in words; null: the work on it. */
    ofAsker: (
      instanceId: string
    ): {
      at: number;
      question: string;
      until: string | null;
      words: string;
    }[] =>
      db.changing
        .all()
        .filter((row) => row.askedBy === instanceId)
        .flatMap(({ until, ...row }) => {
          const words = wordsOf(row);
          return words === undefined
            ? []
            : [
                {
                  at: row.at,
                  question: row.question,
                  until: until === null ? null : deps.waitWords(until),
                  words,
                },
              ];
        }),

    told(
      id: string,
      to: string,
      own: readonly ArtifactQuestion[]
    ): string | undefined {
      const leaving = [
        ...own.map(({ link }) => ({ link })),
        ...asksAbout(id, to).map((ask) => ({
          ...(ask.instanceId === to ? { ask: ask.id } : {}),
          link: askLink(ask),
        })),
      ];
      return leaving.length > 0 ? changingLines.leaves(leaving) : undefined;
    },

    commented(
      id: string,
      by: string,
      own: readonly ArtifactQuestion[],
      at: number
    ): void {
      db.atomically(() => {
        for (const { artifactId, key } of own) {
          const row = db.artifacts.get(artifactId);
          leave(
            artifactQuestion(artifactId, key),
            id,
            row?.madeBy ?? row?.instanceId ?? by,
            by,
            undefined,
            at
          );
        }
        for (const ask of asksAbout(id, by)) {
          leave(ask.id, id, ask.instanceId, by, undefined, at);
        }
      });
    },

    /**
     * `question_close`'s `until`: `actor` withdraws an open question until
     * wait `handle` ends, or its own work does (null). `asked` is the ask,
     * or an artifact's own question. Refused, in words, when that has ended.
     */
    async until(
      actor: InstanceRow,
      asked: AskRecord | ArtifactQuestion,
      handle: string | null
    ): Promise<string | AnyProblem> {
      if (handle !== null) {
        const states = await deps.waitStates(recordsProjectOf(db, actor), [
          handle,
        ]);
        if (states instanceof ElysiaStatus) {
          return states;
        }
        const [state] = states;
        namesKept([{ until: handle }], states);
        if (waitOver(state)) {
          throw new Error(
            changingLines.untilEnded(state.label, state.flag ?? state.state)
          );
        }
      }
      const until = handle === null ? null : deps.waitWords(handle);
      if ("artifactId" in asked) {
        const { artifactId, key, link } = asked;
        const row = db.artifacts.get(artifactId);
        leave(
          artifactQuestion(artifactId, key),
          artifactId,
          row?.madeBy ?? row?.instanceId ?? actor.id,
          actor.id,
          handle
        );
        return changingLines.withdrawnUntil(link, until);
      }
      const about =
        asked.asked.kind === "question" ? [...askedAbout(asked.asked)] : [];
      leave(asked.id, about[0] ?? null, asked.instanceId, actor.id, handle);
      return changingLines.withdrawnUntil(askLink(asked), until);
    },

    again(id: string, since: string): boolean {
      const rows = standing().filter((row) => ownOf(row)?.id === id);
      if (rows.length > 0) {
        back(rows, { since });
      }
      return rows.length > 0;
    },

    /** The other questions of `asker` off the list that ask about something `asked` does: what it is told as it asks. */
    alsoOff(asker: string, ask: AskRecord): AskRecord[] {
      if (ask.asked.kind !== "question") {
        return [];
      }
      const about = askedAbout(ask.asked);
      return db.changing.all().flatMap((row) => {
        const other = ownOf(row) ? undefined : db.asks.get(row.question);
        return other?.state === "open" &&
          other.id !== ask.id &&
          other.instanceId === asker &&
          row.artifactId !== null &&
          about.has(row.artifactId)
          ? [other]
          : [];
      });
    },

    /** Ask `id` was answered or withdrawn: nothing of it comes back. */
    ended(id: string): void {
      const row = db.changing.get(id);
      if (row) {
        db.changing.drop(id);
        deps.listMoved(row.artifactId);
      }
    },

    /**
     * A turn of `instanceId` ended, `background` tasks of its own still
     * running: each question its own work kept off the list is back in this
     * step, unless a task may wake it, which its machine says
     * ({@link wakesItself}). The rest are looked at once what this end sends
     * is on its way.
     */
    turnEnded(instanceId: string, background: number): void {
      const mine = standing().filter((row) => row.workedBy === instanceId);
      if (mine.length > 0) {
        left.set(instanceId, background);
      }
      const rested = mine.filter(
        (row) =>
          row.until === null &&
          background === 0 &&
          !(deps.awaitsSend(instanceId) || othersAtWork(instanceId, row.at))
      );
      if (rested.length > 0) {
        back(rested);
      }
      moved();
    },

    /** The hub started: each is looked at, and again every {@link LOOK_MS}. */
    start(): void {
      deps.lifetime.every("questions being changed", LOOK_MS, look);
      moved();
    },
  };
};

export type Changing = ReturnType<typeof createChanging>;
