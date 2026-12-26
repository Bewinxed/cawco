/**
 * The open questions to the person, as a session hears them with each turn
 * (sends.ts `presenced`) and reads them in `open_items` (open-items.ts).
 *
 * - **Its turn** ({@link OpenAsks.block}) lists the open questions it and
 *   the sessions under it (delegation-tree.ts `sessionsUnder`: its
 *   delegates and theirs, an ended one's included) put to him, newest
 *   first, each one line with its link, its request id, what it is about,
 *   whose it is and how long it has waited; the rest of its project's are
 *   one count, pointing at `open_items`. The owner's pick of 2026-12-06
 *   (ask_87676f36, "Only this chat's"): his orchestrator was told every
 *   question of the project and brought him ones from unrelated sessions,
 *   weeks old, with nothing saying where they came from.
 * - **The project's list** ({@link OpenAsks.of}, `open_items`) keeps every
 *   question its project holds open, each naming the session that asked.
 *
 * - **What its work waits on** ({@link OpenAsks.waits}, `open_items`): each
 *   ask no list above has (a harness's prompt, an approval, a sign-in, a
 *   reach ask), of a session under it or of the check of its own work, with
 *   whom it is (answer-waits.ts). A question the check of its own work asked
 *   is here alone: its turn and the project's list leave it out, as the
 *   worker neither answers nor closes it (answerers.ts).
 *
 * A session that hears the person answer one, anywhere, records his words
 * with `record_pick`; one that sees the work a question held move on closes
 * it with `question_close` and the evidence (ask-closes.ts); its own that
 * stopped applying it withdraws.
 *
 * Questions are the project's: its sessions' `ask` questions (pins' among
 * them) and the decision pages and design graphs waiting on him in Needs
 * you (artifacts/needs.ts). An ask is its asker's; a page is the tree's of
 * the session whose panel holds it and of the one that made it there.
 */

import type { ArtifactNeed } from "@cawco/core/artifact-needs";
import { unparked } from "@cawco/core/artifact-needs";
import { type AskRecord, askLink } from "@cawco/core/asks";
import type { InstanceRow } from "@cawco/core/protocol";
import { sessionLink } from "@cawco/core/references";
import { reasonLine } from "@cawco/core/words/artifact-needs";
import { changingLines } from "@cawco/core/words/changing-lines";
import { delegateWaitWords } from "@cawco/core/words/delegates";
import type { AnswerWait, AskWait } from "./answer-waits";
import { workOf } from "./answerers";
import type { Changing } from "./changing";
import type { DbShape } from "./db";
import { sessionsUnder } from "./delegation-tree";
import { boardTitle } from "./labels";
import { answerWords } from "./presenters/answer-waits";
import { ago } from "./presenters/words";
import { recordsProjectOf } from "./records-project";

/**
 * The most questions one turn's block lists, newest first; the rest are
 * counted, and one `open_items` call reads them. The block rides every turn
 * and stays in the conversation after it, so a list with no end would be
 * paid for again on each turn, for as long as its questions stay open.
 */
const LISTED_MAX = 10;

/** One open question to the person, as a session's turn lists it. */
export interface OpenAsk {
  /** When it was asked, ms epoch. */
  at: number;
  /** Its line, without its age. */
  line: string;
  /** The reader or a session under it asked it (delegation-tree.ts `sessionsUnder`). */
  ours: boolean;
}

/** One session's open asks, as a reader whose work waits on them lists them. */
export interface WorkWait {
  /** The session that asked, by its link, and what it waits on, each with whom and since when. */
  line: string;
  /** Asked by the check of the reader's own work: its to know, not to answer. */
  ofCheck: boolean;
}

export interface OpenAsksDeps {
  /** The open questions a session waits on (answer-waits.ts). */
  readonly answerWait: (instanceId: string) => AnswerWait | undefined;
  /** The session's questions off the person's list while what they ask about is changed (changing.ts `ofAsker`). */
  readonly changing: Changing["ofAsker"];
  readonly db: Pick<
    DbShape,
    | "artifacts"
    | "asks"
    | "control"
    | "getInstancesByIds"
    | "itemSessionsOfParents"
    | "liveWorkItems"
    | "sessionsOnWorkOf"
    | "workItem"
  >;
  /** Needs you's artifacts as they stand (artifacts/lane.ts). */
  readonly needs: () => readonly ArtifactNeed[];
  /** The sessions with an ask parked now (pending.ts). */
  readonly parkedOn: () => string[];
}

/** A question's line: its link, request id, what it is about, and whose it is (`whose`). */
const questionLine = (
  ask: AskRecord,
  whose: string,
  off: { until: string | null } | undefined
): string => {
  const { asked } = ask;
  const about =
    asked.kind === "question"
      ? [
          asked.task ? `about ${asked.task}` : "",
          asked.pin ? `on pin ${asked.pin.number}` : "",
          asked.blocks ? "blocks work" : "",
        ].filter(Boolean)
      : [];
  const said = off ? [changingLines.offList(off.until)] : [];
  return `- ${askLink(ask)} (${[ask.id, ...about, ...said, whose].join(", ")})`;
};

export const createOpenAsks = (deps: OpenAsksDeps) => {
  /**
   * Every question the project `reader`'s records live in holds open, and
   * every one `reader` or a session under it asked wherever it was asked
   * (`ours`), newest first, each saying whose it is: `yours`, else the
   * session that asked by its name.
   */
  const of = (reader: InstanceRow): OpenAsk[] => {
    const projectId = recordsProjectOf(deps.db, reader);
    const tree = sessionsUnder(deps.db, reader.id);
    const checks = new Set(deps.db.sessionsOnWorkOf([reader.id]));
    const open = deps.db.asks
      .open()
      .filter(
        (ask) => ask.asked.kind === "question" && !checks.has(ask.instanceId)
      );
    const needs = unparked(deps.needs()).map((need) => ({
      need,
      maker: deps.db.artifacts.get(need.artifactId)?.madeBy ?? null,
    }));
    const askers = new Map(
      deps.db
        .getInstancesByIds([
          ...new Set([
            ...open.map((ask) => ask.instanceId),
            ...needs.flatMap(({ need, maker }) =>
              maker ? [need.instanceId, maker] : [need.instanceId]
            ),
          ]),
        ])
        .map((row) => [row.id, row] as const)
    );
    const inProject = (instanceId: string, project?: string | null) => {
      if (project) {
        return project === projectId;
      }
      const row = askers.get(instanceId);
      return !!row && recordsProjectOf(deps.db, row) === projectId;
    };
    /** Whose a question is, said: the reader's own, else its asker's name. */
    const whose = (instanceId: string): string => {
      if (instanceId === reader.id) {
        return "yours";
      }
      const row = askers.get(instanceId);
      return `asked by ${row ? boardTitle(row) : "a session since removed"}`;
    };
    // Its tree's are its own wherever they were asked, a removed
    // session's included; the rest are its project's.
    const questions = open
      .filter((ask) => tree.has(ask.instanceId) || inProject(ask.instanceId))
      .map((ask): OpenAsk => ({
        at: ask.raisedAt,
        line: questionLine(
          ask,
          whose(ask.instanceId),
          deps.changing(ask.instanceId).find((one) => one.question === ask.id)
        ),
        ours: tree.has(ask.instanceId),
      }));
    const pages = needs.flatMap(({ need, maker }): OpenAsk[] => {
      const asker = maker ?? need.instanceId;
      const ours = tree.has(need.instanceId) || tree.has(asker);
      return ours || inProject(need.instanceId, need.project)
        ? [
            {
              at: need.raisedAt,
              line: `- ${need.link}: ${reasonLine(need.pending)} (${whose(asker)})`,
              ours,
            },
          ]
        : [];
    });
    return [...questions, ...pages].sort((a, b) => b.at - a.at);
  };

  /**
   * What `reader`'s work waits on that {@link of} leaves out: the asks of
   * the sessions under it and of the checks of its own work, a line for each
   * session, its own work's checks first.
   */
  const waits = (reader: InstanceRow, now = Date.now()): WorkWait[] => {
    const checks = new Set(deps.db.sessionsOnWorkOf([reader.id]));
    const tree = sessionsUnder(deps.db, reader.id);
    const live = [
      ...deps.db.liveWorkItems().map((item) => item.instanceId),
      ...deps.parkedOn(),
    ];
    const waiting = [
      ...new Set([
        ...checks,
        ...live.filter((id) => id !== reader.id && tree.has(id)),
      ]),
    ].flatMap((id) => {
      const asks = (deps.answerWait(id)?.asks ?? []).filter(
        (ask) =>
          checks.has(id) ||
          deps.db.asks.get(ask.requestId)?.asked.kind !== "question"
      );
      return asks.length > 0 ? [{ asks, id }] : [];
    });
    const rowsById = new Map(
      deps.db
        .getInstancesByIds([
          ...new Set(
            waiting.flatMap(({ asks, id }) => [
              id,
              ...asks.flatMap((ask) => ask.to ?? []),
            ])
          ),
        ])
        .map((row) => [row.id, row] as const)
    );
    const who = (ask: AskWait): string => {
      if (ask.on === "machine") {
        return delegateWaitWords.itsMachine;
      }
      if (ask.on === "change") {
        return delegateWaitWords.theChange;
      }
      if (ask.on === "person") {
        return delegateWaitWords.thePerson;
      }
      const to = rowsById.get(ask.to ?? "");
      if (to?.id === reader.id) {
        return delegateWaitWords.theReader;
      }
      return to
        ? sessionLink(to.id, boardTitle(to))
        : delegateWaitWords.theController;
    };
    return waiting.flatMap(({ asks, id }) => {
      const row = rowsById.get(id);
      if (!row) {
        return [];
      }
      const work = workOf(deps.db, row);
      const link = sessionLink(id, boardTitle(row));
      const named =
        work.id === id
          ? link
          : delegateWaitWords.onWorkOf(
              link,
              sessionLink(work.id, boardTitle(work))
            );
      return [
        {
          ofCheck: checks.has(id),
          line: `- ${named} ${answerWords({ asks, cards: [] }, now, who).join("; ")}`,
        },
      ];
    });
  };

  return {
    of,
    waits,
    /**
     * The block a turn of `reader` carries: the open questions to the
     * person it and the sessions under it asked, newest first, and what to
     * do with one; the rest of its project's counted, read in `open_items`;
     * undefined when its project holds none open.
     */
    block(reader: InstanceRow, now = Date.now()): string | undefined {
      const asks = of(reader);
      if (asks.length === 0) {
        return;
      }
      const ours = asks.filter((one) => one.ours);
      const listed = ours.slice(0, LISTED_MAX);
      const more = ours.length - listed.length;
      const others = asks.length - ours.length;
      return [
        ...(listed.length > 0
          ? [
              "Open questions to the person from you and your delegates, newest first. When his words anywhere answer one, record them with record_pick; when the work one held has moved on, close it with question_close and the evidence; withdraw your own that stopped applying.",
              ...listed.map((one) => `${one.line} · ${ago(one.at, now)}`),
              ...(more > 0 ? [`${more} more of yours in open_items.`] : []),
            ]
          : []),
        ...(others > 0
          ? [
              `${others} more open in this project, asked by other sessions: open_items lists every one with the session that asked it.`,
            ]
          : []),
      ].join("\n");
    },
  };
};

export type OpenAsks = ReturnType<typeof createOpenAsks>;
