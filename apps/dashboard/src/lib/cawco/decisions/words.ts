/**
 * What the Decisions tab says of a page: its progress figure, its notes, its
 * state pill and a decided page's meta line, put together from core's words
 * (`decisionsWords`, which the native app reads as `Words.Decisions`).
 * Nothing here names a card, an option or a page by its id.
 */

import { SETUP_PAGE } from "@cawco/core/artifact-needs";
import type { DecisionPageSummary } from "@cawco/core/decisions";
import { decisionsWords as words } from "@cawco/core/words/decisions";
import { goesOnce, notSent } from "@cawco/core/words/held-sends";
import { formatAgeShort } from "#lib/utils/time.js";

/** Whether a page shows its record: his Send of its picks wrote it. */
export const isDecided = (page: Pick<DecisionPageSummary, "state">): boolean =>
  page.state === "decided" || page.state === "making";

/**
 * The one act a page has at its foot: Make tasks once it is decided, until
 * its tasks are filed, and I'm done picking for a page picked on that asks no
 * choices, so it has no Send of its own (every page that asks choices has
 * one, hub artifacts/service.ts `stampMeta`, a project's setup page among
 * them); else none. A project's setup page never has one: it makes no tasks.
 */
export function pageAct(
  name: string,
  page: Pick<DecisionPageSummary, "cards" | "state" | "tasks"> | undefined
): { act: "send" | "tasks"; label: string; pendingLabel: string } | null {
  if (!page || page.tasks > 0 || name === SETUP_PAGE) {
    return null;
  }
  if (page.state === "picking") {
    return page.cards > 0
      ? null
      : { act: "send", label: words.done, pendingLabel: words.sending };
  }
  return { act: "tasks", label: words.makeTasks, pendingLabel: words.making };
}

/** The page carries its own Send at its foot, beside its own count of picks. */
export const hasOwnSend = (
  name: string,
  page: Pick<DecisionPageSummary, "cards"> | undefined
): boolean => name === SETUP_PAGE || (page !== undefined && page.cards > 0);

/**
 * The figure beside the ring: `12 of 20 picked` while picking; once decided,
 * `12 decided` (or `8 of 12 decided` when some were left open) with its
 * tasks, `· 14 tasks`, when it made any.
 */
export function progressWords(
  page: Pick<
    DecisionPageSummary,
    "cards" | "decided" | "picked" | "state" | "tasks"
  >
): string {
  if (!isDecided(page)) {
    return words.picked(page.picked, page.cards);
  }
  const decided = words.decided(page.decided, page.cards);
  return page.tasks > 0 ? words.decidedTasks(decided, page.tasks) : decided;
}

/** A decided page's head meta: its figure and when it was decided, `12 decided · 14 tasks · 3d ago`. */
export function decidedMeta(
  page: Parameters<typeof progressWords>[0],
  madeAt: string,
  now: number
): string {
  return words.decidedAt(
    progressWords(page),
    formatAgeShort(Date.parse(madeAt), now)
  );
}

/** A page's state pill: none while it is picked on (Idle Has No Fill). */
export interface Pill {
  /** The whole state, for a pointer that rests on it. */
  title: string;
  tone: "attn" | "live" | "done";
  /** Who is on it, after the word. */
  who: string | null;
  word: string;
}

/**
 * Sent, and who has it: its session's name and `working` while it works
 * (the head; a tile, short of room, says `working` alone); once its
 * session takes no input, the session that delegated it, else `Caw`, which
 * took it; Decided once its record stands. Not sent, and what it waits for,
 * while its Send is held on the project (core held-sends.ts).
 */
export function pillOf(
  page: Pick<DecisionPageSummary, "state" | "waits" | "writer">,
  working: boolean,
  short: boolean
): Pill | null {
  if (page.waits) {
    const who = goesOnce(page.waits);
    return {
      tone: "attn",
      word: words.notSent,
      who: short ? null : who,
      title: notSent(who),
    };
  }
  if (page.state === "picking") {
    return null;
  }
  if (page.state === "decided") {
    return {
      tone: "done",
      word: words.decidedPill,
      who: null,
      title: words.decidedPill,
    };
  }
  const { writer } = page;
  if (!writer || writer.ended) {
    // Who took it (hub artifacts/taker.ts, triggers.ts): a session of Caw's.
    const who = words.caw;
    return {
      tone: "live",
      word: words.sent,
      who,
      title: words.pillTitle(words.sent, who),
    };
  }
  const whole = words.workingWhole(writer.title);
  if (!working) {
    return { tone: "live", word: words.sent, who: null, title: words.sent };
  }
  return {
    tone: "live",
    word: words.sent,
    who: short ? words.working : whole,
    title: words.pillTitle(words.sent, whole),
  };
}
