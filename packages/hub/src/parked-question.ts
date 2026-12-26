import {
  type CardQuestion,
  harnessQuestion,
  type Shown,
  sinceOf,
  waitsOf,
} from "@cawco/core/ask-card";
import type { AskedQuestion } from "@cawco/core/asks";
import { artifactLink } from "@cawco/core/references";
import { askWords } from "@cawco/core/words/asks";

/** A run of backticks, which a fence round it outgrows. */
const TICKS = /`+/gu;

/** `code` in a fence of its own, `lang` its language. */
const fenced = (code: string, lang = ""): string => {
  const longest = Math.max(
    2,
    ...[...code.matchAll(TICKS)].map(([run]) => run.length)
  );
  const fence = "`".repeat(longest + 1);
  return `${fence}${lang}\n${code}\n${fence}`;
};

/** Words as a link's or a picture's own, on one line with its brackets kept as characters. */
const linkWords = (words: string): string =>
  words.replace(/\s+/gu, " ").replace(/[[\]\\]/gu, String.raw`\$&`);

/** A thing shown, in markdown: a still from the hub's held copy, a clip as the link the dashboard plays in its place (Markdown.svelte), a design as the link that opens it, a diagram or code in its fence. */
const shownMarkdown = (
  shown: Shown,
  at: { ask: string; option?: number; question: number }
): string => {
  // The held copy's route (routes/pending.ts), on the hub's own origin. The
  // hub's typed client would name it, but it imports the server's type.
  const place = at.option === undefined ? "" : `&o=${at.option}`;
  const path = `/api/asks/${at.ask}/shown?q=${at.question}${place}`;
  if ("image" in shown) {
    return `![${linkWords(shown.alt)}](${path})`;
  }
  if ("video" in shown) {
    // Its own words as the link's title: what the player calls it.
    const name = linkWords(shown.alt.trim() || askWords.shownClip);
    return `[${askWords.openShown(name)}](${path} "${name.replaceAll('"', String.raw`\"`)}")`;
  }
  if ("artifact" in shown) {
    return artifactLink(
      shown.artifact,
      askWords.openShown(shown.frame ?? askWords.shownDesign)
    );
  }
  return "diagram" in shown
    ? fenced(shown.diagram, "mermaid")
    : fenced(shown.code);
};

/**
 * What today's card reads before question `at` of ask `id`, in markdown
 * (`UserQuestion.context`): what changed since the person left, over the
 * first; an older row's own background; the thing itself, then each option
 * that shows one, under its label. The recommendation is the option's mark
 * and its reason the card's, under the options (`recommend`).
 */
const readFirst = (
  id: string,
  asked: AskedQuestion,
  at: number,
  since: string | undefined
): string => {
  const question = asked.questions[at];
  const { context, options, shows } = question;
  return [
    at === 0 ? since : undefined,
    context,
    shows && shownMarkdown(shows, { ask: id, question: at }),
    ...options.map((option, place) =>
      option.shows
        ? `**${linkWords(option.label)}**\n\n${shownMarkdown(option.shows, { ask: id, option: place, question: at })}`
        : undefined
    ),
  ]
    .filter(Boolean)
    .join("\n\n");
};

/** Question `at` as it parks: the card's fields, and beside them what today's cards read of it ({@link harnessQuestion}). */
const parkedAt = (
  id: string,
  asked: AskedQuestion,
  at: number,
  since: string | undefined
) => {
  const { context: _context, ...card }: CardQuestion = asked.questions[at];
  const read = harnessQuestion(
    asked.questions[at],
    readFirst(id, asked, at, since)
  );
  return {
    ...card,
    ...read,
    options: card.options.map((option, place) => ({
      ...option,
      ...read.options[place],
    })),
  };
};

/**
 * Question `asked` of ask `id` as the input every screen, push and parent
 * reads it by (pending.ts `askEnvelope`): the card whole (core ask-card.ts),
 * an older row's waits and background read into `waits` and `since`, and
 * each question as today's composer card reads one too,
 * until the card's own surfaces read the card. One back on the person's
 * list says so first (`back`, core asks.ts `BACK`). A harness's form goes
 * with its questions alone, as its live prompt had.
 */
export const parkedQuestion = (
  id: string,
  asked: AskedQuestion,
  back?: string
) => {
  const saidFirst = (said: string | undefined): string | undefined =>
    [back, said].filter(Boolean).join("\n\n") || undefined;
  const questions = asked.questions.map((_question, at) =>
    parkedAt(id, asked, at, saidFirst(asked.since))
  );
  if (asked.form) {
    return { questions };
  }
  const {
    kind: _kind,
    meanwhile: _meanwhile,
    waiting: _waiting,
    ...rest
  } = asked;
  const since = saidFirst(sinceOf(asked));
  return {
    ...rest,
    questions,
    waits: waitsOf(asked),
    ...(since ? { since } : {}),
  };
};
