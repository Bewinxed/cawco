/**
 * What the one live story of a design picked by using it is handed as its
 * `answer` arg (core stage.ts `answersOf`), on every page that draws it: the
 * component calls `answer("compact")` as the person presses that option.
 *
 * - A value the design's directions don't name is refused, and its agent
 *   hears why as it hears any error its story throws (`reportError`: the
 *   stage's report, a built page's fault); the person's drawing stands.
 * - One they name is told the page holding this one ({@link STORY_ANSWER})
 *   while the person's press in this page still counts (HTML's transient
 *   activation, which a script's own events never give). So a story that
 *   answers as it mounts, one an agent reads or measures, and a move's play
 *   answer nothing.
 *
 * The check here keeps a story honest. The dashboard asks its own browser
 * again before it takes the answer, since this page's code is the agent's
 * (dashboard platform/frame-press.ts).
 */
import type { PageSays } from "@cawco/core/page-wire";
import { STORY_ANSWER } from "@cawco/core/stage";
import { graphWords } from "@cawco/core/words/graph";

/** A story's play runs now: its presses are the agent's. */
let playing = false;

/** `run`, a story's play, with no answer of it told. */
export async function rehearsed<T>(run: () => Promise<T>): Promise<T> {
  playing = true;
  try {
    return await run();
  } finally {
    playing = false;
  }
}

/** The `answer` arg of a story whose design is picked by one of `answers`; no arg where it names none. */
export const answerArg = (
  answers: readonly string[]
): { answer?: (value: unknown) => void } =>
  answers.length === 0
    ? {}
    : {
        answer: (value) => {
          const named = answers.find((one) => one === value);
          if (named === undefined) {
            reportError(new Error(graphWords.answerUnnamed(value, answers)));
            return;
          }
          if (
            playing ||
            window.parent === window ||
            !navigator.userActivation?.isActive
          ) {
            return;
          }
          const said: PageSays = { type: STORY_ANSWER, value: named };
          // Chromium says beside it whether the person pressed in this window (`MessageEvent.userActivation`), which only the browser can write.
          const how: WindowPostMessageOptions & {
            includeUserActivation: boolean;
          } = { includeUserActivation: true, targetOrigin: "*" };
          window.parent.postMessage(said, how);
        },
      };
