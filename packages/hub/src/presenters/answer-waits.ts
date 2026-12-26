/** What a session waits on (answer-waits.ts), in words: by who is to answer, each question with since when. */
import { artifactLink, decisionLink } from "@cawco/core/references";
import { delegateWaitWords } from "@cawco/core/words/delegates";
import type { AnswerWait, AskWait } from "../answer-waits";
import { ago, quote } from "./words";

/** Who an ask waits on, in words. */
const ASKED_OF: Record<AskWait["on"], string> = {
  change: delegateWaitWords.theChange,
  controller: delegateWaitWords.theController,
  machine: delegateWaitWords.itsMachine,
  person: delegateWaitWords.thePerson,
};

/** Who an ask waits on, as the session that is to answer it reads it. */
const askedOf = (ask: AskWait): string => ASKED_OF[ask.on];

/** The open questions a session waits on, by who is to answer each: a card by its link, an ask by what it asks and the request its answer names, each with since when. `who` names whom an ask waits on. */
export const answerWords = (
  wait: AnswerWait,
  now: number,
  who: (ask: AskWait) => string = askedOf
): string[] => {
  const since = (asked: number | null) =>
    asked === null ? null : ago(asked, now);
  const byWho = Map.groupBy(
    [
      ...wait.cards.map((one) => ({
        on: one.member ?? delegateWaitWords.thePerson,
        said: delegateWaitWords.listedCard(
          one.card
            ? decisionLink(one.artifactId, one.card, one.title)
            : artifactLink(one.artifactId, one.title),
          since(one.since)
        ),
      })),
      ...wait.asks.map((one) => ({
        on: who(one),
        said: delegateWaitWords.listedAsk(
          quote(one.what),
          one.requestId,
          since(one.since)
        ),
      })),
    ],
    (one) => one.on
  );
  return [...byWho].map(([on, questions]) =>
    delegateWaitWords.listed(on, questions.map((one) => one.said).join(", "))
  );
};
