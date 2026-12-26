/**
 * How a session settles a question another session put to the person
 * (core asks.ts), the way `record_pick` and `question_close` settle a
 * decision card: his answer counts wherever he gave it, and a question
 * leaves once the work it held has moved on.
 *
 * - **His words elsewhere** (`record_pick` naming the ask): any session of
 *   the asker's project quotes his message; the hub finds that message, as
 *   `record_pick` does for a card (artifacts/cite.ts), and the quote must
 *   stand in it. The question is answered with his words and reaches its
 *   asker as his answer (asks.ts `answerInWords`).
 * - **Withdrawn by its asker** (`question_close`): it takes it back, saying
 *   why (asks.ts `withdrawOwn`), as it does a sign-in or a take-over it
 *   asked for, which no other session closes: only the person's act or their
 *   decline answers one.
 * - **Until something ends** (`question_close`'s `until`): off his list
 *   while what it asks about is changed, and back by itself (changing.ts).
 *   Any session of the project may, as it is lost to nobody.
 * - **Never by the worker a check judges** (answerers.ts): what its
 *   reviewer asked is settled over its head.
 * - **Overtaken** (`question_close` from another session of the project):
 *   with evidence the hub checks: the task it held done or dropped or
 *   gone, a to-do of it ticked or gone, the step it was asked at ticked or
 *   gone from its asker's plan, or a newer open or answered question of the
 *   project on the same thing. Its asker reads why in a quiet note (asks.ts
 *   `overtaken`).
 */

import type { AskRecord } from "@cawco/core/asks";
import type { KeptStep, TaskTodo } from "@cawco/core/plan";
import type { InstanceRow } from "@cawco/core/protocol";
import { referenceIn } from "@cawco/core/references";
import type { StageKind } from "@cawco/core/views";
import { artifactToolWords } from "@cawco/core/words/artifact-tools";
import { askClosedWords } from "@cawco/core/words/ask-lines";
import { workOf } from "./answerers";
import { citedSaid } from "./artifacts/cite";
import type { Asks } from "./asks";
import type { DbShape } from "./db";
import { byId } from "./handles";
import { recordsProjectOf } from "./records-project";
import {
  anotherProjectRefused,
  linkedTodo,
  normaliseTaskRef,
} from "./task-file";

/** An ask's request id, whole or its handle: `ask_` and six or more of its characters. */
const ASK_NAMED = /^ask_[0-9a-f-]{6,36}$/u;

/**
 * Whether `text` names an ask, by its request id (`ask_…`) as open_items
 * lists one, or names a session where an ask is meant: a session asks many,
 * so its link is refused here with the asks it could mean.
 */
export const namesAsk = (text: string): boolean =>
  ASK_NAMED.test(text.trim()) || referenceIn(text)?.kind === "session";

export interface AskClosesDeps {
  readonly asks: Pick<Asks, "answerInWords" | "overtaken" | "withdrawOwn">;
  readonly db: Pick<
    DbShape,
    "asks" | "getInstancesByIds" | "personSaidBy" | "workItem"
  >;
  /** A session as its notes name it. */
  readonly name: (row: InstanceRow) => string;
  /** A session's plan's steps as they stand (plans.ts `steps`). */
  readonly steps: (instanceId: string) => readonly KeptStep[];
  /** Task `id` of project `projectId`: its stage's kind and its to-dos; undefined when it is gone. */
  readonly task: (
    projectId: string,
    id: string
  ) => Promise<{ kind: StageKind | null; todos: TaskTodo[] } | undefined>;
}

/** What `record_pick` takes for a question to the person. */
export interface RecordAsked {
  answers?: Record<string, string>;
  message?: string;
  options?: string[];
  pin?: string;
  quote: string;
}

/** What `question_close` takes for a question to the person. */
export interface CloseAsked {
  as: "taken" | "withdrawn";
  evidence?: string;
  why: string;
}

export const createAskCloses = (deps: AskClosesDeps) => {
  /** The ask `named` names, by its whole request id, or by its handle among those still open. */
  const askNamed = (named: string): AskRecord | undefined => {
    const id = named.trim();
    const whole = deps.db.asks.get(id);
    if (whole || !ASK_NAMED.test(id)) {
      return whole;
    }
    const begun = deps.db.asks.open().filter((ask) => ask.id.startsWith(id));
    return begun.length === 1 ? begun[0] : undefined;
  };
  /** Why `named` names no question, with the ones it could mean: those its session has open, when it is a session's link; else those open in the project. */
  const unnamed = (named: string, projectId: string): string => {
    const linked = referenceIn(named);
    const open = deps.db.asks.open().filter((ask) => {
      const [asker] = deps.db.getInstancesByIds([ask.instanceId]);
      return (
        ask.asked.kind === "question" &&
        asker !== undefined &&
        recordsProjectOf(deps.db, asker) === projectId &&
        (linked?.kind !== "session" ||
          byId(named, [asker], (one) => one.id).length > 0)
      );
    });
    const said = open.map(
      (ask) =>
        `${ask.id} (“${ask.asked.kind === "question" ? (ask.asked.questions[0]?.question ?? "") : ""}”)`
    );
    return `${named} ${linked?.kind === "session" ? "names the session that asked, not its question" : "is no question to the person"}. Name the question by its request id${said.length > 0 ? `: ${said.join(", ")}` : ", as open_items lists it; none is open there now"}.`;
  };
  /** The question `id` and the session that asked it, in the project `actor`'s records live in; throws in words otherwise. */
  const questionIn = (
    actor: InstanceRow,
    id: string
  ): { ask: AskRecord; asker: InstanceRow; projectId: string } => {
    const ask = askNamed(id);
    const projectId = recordsProjectOf(deps.db, actor);
    if (ask?.asked.kind !== "question") {
      throw new Error(unnamed(id, projectId));
    }
    const [asker] = deps.db.getInstancesByIds([ask.instanceId]);
    if (!asker || recordsProjectOf(deps.db, asker) !== projectId) {
      throw new Error(
        `${id} was asked in another project; a session of that project settles it.`
      );
    }
    if (asker.id !== actor.id && workOf(deps.db, asker).id === actor.id) {
      throw new Error(
        `${id} was asked by the check of your own work, so it isn't yours to settle: the session that directs you answers it, or the person.`
      );
    }
    return { ask, asker, projectId };
  };

  /** A sign-in or take-over withdrawn by the session that asked it; throws in words otherwise. */
  const withdrawAct = (
    actor: InstanceRow,
    id: string,
    closing: CloseAsked
  ): string => {
    if (deps.db.asks.get(id)?.instanceId !== actor.id) {
      throw new Error(
        `${id} is another session's ask for the person to act; only that session withdraws it.`
      );
    }
    if (closing.as === "taken") {
      throw new Error(
        `${id} is answered by what the person does, and its answer arrives as a message. When it no longer applies, close it with question_close { question: "${id}", as: "withdrawn", why }.`
      );
    }
    return deps.asks.withdrawOwn(actor, id, closing.why);
  };

  /** Why the question `said` names is no newer open or answered one of the project's; undefined when it is. */
  const newerRefused = (
    ask: AskRecord,
    projectId: string,
    said: string
  ): string | undefined => {
    const newer = askNamed(said);
    const [by] = newer ? deps.db.getInstancesByIds([newer.instanceId]) : [];
    const fits =
      (newer?.state === "open" || newer?.state === "answered") &&
      newer.raisedAt > ask.raisedAt &&
      by !== undefined &&
      recordsProjectOf(deps.db, by) === projectId;
    return fits
      ? undefined
      : `${said} is no open or answered question of this project asked after it.`;
  };

  /** Why the step `ask` was asked at still stands in its asker's plan; undefined once it was ticked or removed. */
  const stepRefused = (
    ask: AskRecord,
    asker: InstanceRow
  ): string | undefined => {
    const { step } = ask;
    if (step === undefined) {
      return "It was asked at no step of its asker's plan.";
    }
    const steps = deps.steps(asker.id);
    const open = steps.some(
      (one) => one.id === step && one.status !== "completed"
    );
    return open
      ? `The step it was asked at, ${step}, is still open in its asker's plan.`
      : undefined;
  };

  /** The task and to-do `said` names in project `projectId`: a task's id or link, or a to-do's link; none for anything else. */
  const taskNamed = (
    said: string,
    projectId: string
  ): { task?: string; todo?: string } =>
    anotherProjectRefused(projectId, said)
      ? {}
      : { task: normaliseTaskRef(said), todo: linkedTodo(said)?.todo };

  /** Why the task or to-do `said` names still stands open; undefined once it is closed, ticked or gone. */
  const taskRefused = async (
    said: string,
    projectId: string
  ): Promise<string | undefined> => {
    const named = taskNamed(said, projectId);
    if (!named.task) {
      return `${said} names no task, to-do or question of this project.`;
    }
    const task = await deps.task(projectId, named.task);
    if (!task || task.kind === "done" || task.kind === "dropped") {
      return;
    }
    if (named.todo === undefined) {
      return `${named.task} is still open.`;
    }
    const todo = task.todos.find((one) => one.id === named.todo);
    return !todo || todo.done ? undefined : `${named.todo} is still open.`;
  };

  /** Whether `evidence` shows the work `ask` held moved on; the reason in words when it does not. */
  const overtakenBy = async (
    ask: AskRecord,
    asker: InstanceRow,
    projectId: string,
    evidence: string
  ): Promise<string | undefined> => {
    const said = evidence.trim();
    if (ASK_NAMED.test(said)) {
      return newerRefused(ask, projectId, said);
    }
    if (said === "step") {
      return stepRefused(ask, asker);
    }
    return await taskRefused(said, projectId);
  };

  return {
    /** The open question `id` that `actor` may take off the person's list until something ends; throws in words otherwise. */
    openIn(actor: InstanceRow, id: string): AskRecord {
      const { ask } = questionIn(actor, id);
      if (ask.state !== "open") {
        throw new Error(askClosedWords(ask));
      }
      return ask;
    },

    /**
     * `record_pick` naming a question to the person: his words in a message
     * of his, quoted by `actor`, answer it. Answers what the tool says;
     * throws a sentence with a correct call when it can't be recorded.
     */
    record(actor: InstanceRow, id: string, asked: RecordAsked): string {
      const { ask } = questionIn(actor, id);
      if (asked.pin !== undefined || asked.message === undefined) {
        throw new Error(
          `A question to the person takes his words from a message of his: record_pick { card: "${ask.id}", message: "<his message's find ref>", quote: "<his words>", answers: { "<question>": "<his answer>" } }. His reply on a pin it stands on answers it by itself.`
        );
      }
      const said = citedSaid(asked.message, asked.quote, deps.db.personSaidBy);
      if (said === "unsaid") {
        throw new Error(artifactToolWords.citeNoMessage(asked.message));
      }
      if (said === "unquoted") {
        throw new Error(artifactToolWords.citeQuoteMissing("message"));
      }
      const [heard] = deps.db.getInstancesByIds([said.instanceId]);
      if (
        !heard ||
        recordsProjectOf(deps.db, heard) !== recordsProjectOf(deps.db, actor)
      ) {
        throw new Error(
          `${asked.message} was said in another project; quote a message of his in this one.`
        );
      }
      const questions =
        ask.asked.kind === "question" ? ask.asked.questions : [];
      const [only] = questions;
      const answers =
        asked.answers ??
        (only && questions.length === 1 && asked.options
          ? { [only.question]: asked.options.join(", ") }
          : undefined);
      if (!answers) {
        throw new Error(
          `Give his answer to each question, keyed by its exact text: answers: { ${questions.map((one) => `"${one.question}": "<option label or his words>"`).join(", ")} }.`
        );
      }
      return deps.asks.answerInWords(ask.id, answers, {
        name: deps.name(actor),
        quote: asked.quote.trim(),
      });
    },

    /**
     * `question_close` naming a question to the person: withdrawn by its
     * asker, or closed as overtaken by another session of its project with
     * evidence the hub checks. Answers what the tool says; throws a
     * sentence with a correct call when it can't be closed.
     */
    async close(
      actor: InstanceRow,
      id: string,
      closing: CloseAsked
    ): Promise<string> {
      const act = askNamed(id);
      if (act?.asked.kind === "connect" || act?.asked.kind === "browser") {
        return withdrawAct(actor, act.id, closing);
      }
      const { ask, asker, projectId } = questionIn(actor, id);
      if (closing.as === "taken") {
        throw new Error(
          `A question to the person closes as answered by his words: record_pick { card: "${ask.id}", message, quote, answers }. One that no longer applies closes with question_close { question: "${ask.id}", as: "withdrawn", why${ask.instanceId === actor.id ? "" : ", evidence"} }.`
        );
      }
      if (asker.id === actor.id) {
        return deps.asks.withdrawOwn(actor, ask.id, closing.why);
      }
      if (!closing.evidence) {
        throw new Error(
          `Another session's question closes with evidence that its work moved on: question_close { question: "${ask.id}", as: "withdrawn", why, evidence } with evidence "tsk-12" (its task done, dropped or gone), a to-do's link (ticked or gone), "step" (the step it was asked at ticked or gone), or a newer question's ask_… on the same thing.`
        );
      }
      const refused = await overtakenBy(
        ask,
        asker,
        projectId,
        closing.evidence
      );
      if (refused) {
        throw new Error(
          `${refused} It stays open. Evidence is a task done, dropped or gone ("tsk-12"), a to-do ticked or gone (its link), "step", or a newer question (ask_…).`
        );
      }
      return deps.asks.overtaken(
        actor,
        deps.name(actor),
        ask.id,
        `${closing.why} (${closing.evidence.trim()})`
      );
    },
  };
};
