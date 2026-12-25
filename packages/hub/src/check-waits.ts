/**
 * What the check of a session's work waits on (a design check's,
 * design-verify.ts; an acceptance check's, acceptance-check.ts), for those
 * whose work stands still with it: what its reviewer has open
 * (answer-waits.ts), said where the check itself is. The worker reads it as
 * `finish_item`'s answer while the check runs and in `open_items`; its chip
 * and `delegate_list` say it in place of who checks it (work-items.ts
 * `waitOf`). The worker is told nothing by it: an ask goes to the session
 * that answers for the reviewer (answerers.ts).
 */

import type { InstanceRow } from "@cawco/core/protocol";
import { sessionLink } from "@cawco/core/references";
import { delegateWaitWords } from "@cawco/core/words/delegates";
import type { AnswerWait, AskWait } from "./answer-waits";
import { boardTitle } from "./labels";
import type { LandingWait } from "./landing-run";
import { answerWords } from "./presenters/answer-waits";
import { quote } from "./presenters/words";

export interface CheckWaitsDeps {
  readonly answerWait: (instanceId: string) => AnswerWait | undefined;
  readonly instance: (instanceId: string) => InstanceRow | undefined;
  /** The session judging work item `itemId` now; undefined while no check of it runs. */
  readonly reviewerOf: (itemId: string) => string | undefined;
}

export const createCheckWaits = (deps: CheckWaitsDeps) => {
  /** Whom an ask waits on, a session by `named`. */
  const whoBy =
    (named: (row: InstanceRow) => string) =>
    (ask: AskWait): string => {
      const session = ask.on === "controller" && deps.instance(ask.to ?? "");
      if (session) {
        return named(session);
      }
      return ask.on === "machine"
        ? delegateWaitWords.itsMachine
        : delegateWaitWords.thePerson;
    };
  const linked = whoBy((row) => sessionLink(row.id, boardTitle(row)));
  const titled = whoBy(boardTitle);

  /** The reviewer of `itemId`'s work and what it waits on; undefined when none judges it or it waits on nothing. */
  const waiting = (itemId: string) => {
    const reviewer = deps.instance(deps.reviewerOf(itemId) ?? "");
    const wait = reviewer && deps.answerWait(reviewer.id);
    return wait ? { reviewer, wait } : undefined;
  };

  /** What the check of `itemId`'s work waits on, with whom and since when, as its worker reads it; undefined when it waits on nothing. */
  const said = (itemId: string, now = Date.now()): string | undefined => {
    const one = waiting(itemId);
    return (
      one && delegateWaitWords.checkWaits(answerWords(one.wait, now, linked))
    );
  };

  return {
    said,

    /** `held`, what `itemId`'s chip says while a check holds it, with what that check waits on when it does: its oldest ask. */
    chip(itemId: string, held: LandingWait): LandingWait {
      const one = waiting(itemId);
      const [ask] = (one?.wait.asks ?? []).toSorted(
        (a, b) => (a.since ?? 0) - (b.since ?? 0)
      );
      if (!(one && ask)) {
        return held;
      }
      const who = titled(ask);
      return {
        short: delegateWaitWords.waitsLine(boardTitle(one.reviewer), who),
        words: delegateWaitWords.heldWaits(
          held.words,
          delegateWaitWords.listed(who, quote(ask.what))
        ),
        since: ask.since ?? held.since,
      };
    },
  };
};
