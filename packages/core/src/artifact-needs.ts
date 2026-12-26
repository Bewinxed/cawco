/**
 * Artifacts waiting on the person, as Needs you lists them (Projects spec
 * §5.2). Something reaches the person only when it holds a question for
 * them: an artifact waits on them only while it puts a pick to them (a
 * decision page's cards, a design graph's two or more directions) and a
 * question of it is still open. The hub derives each from the artifact's
 * doc (its `state`, `pins`, `meta.changes`) and the person's own marks there,
 * never from a stored flag (hub artifacts/needs.ts), and serves the lane:
 * `GET /api/artifact-needs`, the `artifact.needs` frame, and `/api/pending`.
 *
 * A question is answered by a pick, his own words, a note, or a pin on it
 * the agent replied to and resolved, Send or no Send: what is written and
 * not sent asks nothing more of the person, unless the hub could get it to
 * no one ({@link ArtifactReason.notSent}). A page that asks no pick (a
 * report, a canvas to look at) never waits on him, opened or not. An agent's
 * reply on a pin that needs his choice is a question of its session (core
 * asks.ts, `comment_reply`'s `question`), never the artifact's. A revision
 * with nothing asked, a resolved pin's closing answer and a session that
 * ended with its ask unanswered are notices, never needs.
 */

import type { ArtifactKind } from "./artifact-kinds";
import type { ChangingQuestion } from "./changing";
import type { HarnessKind } from "./harness/kinds";
import type { HoldCause } from "./held-sends";
import { artifactWords } from "./words/artifacts";
import { decisionsWords } from "./words/decisions";
import { notSent } from "./words/held-sends";

/**
 * Why an artifact is in Needs you: its questions, `answered` of
 * `asked` (those withdrawn are not asked); a design graph's pick between
 * its directions is one question.
 */
export interface ArtifactReason {
  answered: number;
  asked: number;
  kind: "answers";
  /** Every question has his answer and no session has them, with why: they are his to send again, or go by themselves ({@link waits}). Absent while a question is open. */
  notSent?: string;
  /** His Send is in and its project holds it (core held-sends.ts), and why. */
  waits?: HoldCause;
}

/** Where the panel opens an artifact: its first pending stop. */
export type ArtifactStop = { card: string } | { pin: number } | { top: true };

/**
 * Where a press opens an artifact (a chip's place, an address's `?stop=`):
 * a pending stop, or a spot an update changed (its anchor).
 */
export type ArtifactPlace = ArtifactStop | { change: string };

/** One artifact waiting on the person: a Needs-you item. */
export interface ArtifactNeed {
  artifactId: string;
  artifactKind: ArtifactKind;
  /** What the person does there, in their words: the row's title, the push's body. */
  ask: string;
  /** Opens its session with the artifact in its panel at {@link stop}. */
  href: string;
  /** The session whose panel holds it. */
  instanceId: string;
  kind: "artifact";
  /** `[title](cawco:artifact/<id>)`: how a line of words names it. */
  link: string;
  machineId: string;
  /**
   * The notice id its Not now acknowledges (hub notices.ts): the item leaves
   * the lane until it is raised again, a revision or a new answer.
   */
  notNow: string;
  /**
   * A decision page (one that asks choices): it carries its own Send at its
   * foot, so its row stands none (the owner's pick, "Only the page's own
   * Send").
   */
  ownSend: boolean;
  /**
   * Put away with Not now at this raise or a later one: out of Needs you
   * (its count, its rows, the push, the phone's list), still waiting in
   * Files with its dot. Carried so every screen hears it move.
   */
  parked: boolean;
  /** Its reasons, strongest first; never empty. */
  pending: ArtifactReason[];
  /** The project it was made in; null outside one. */
  project: string | null;
  /** When it became pending, ms epoch on the hub's clock: its publish. */
  raisedAt: number;
  stop: ArtifactStop;
  /** What it is named by to the person (its agent's title): a row's name, a push's title. */
  title: string;
  /** What Send sends now; 0 when nothing is written and unsent. */
  unsent: number;
}

/** What one notice of an artifact says, with the notice id its ✕ acknowledges. */
export type ArtifactNeedNoticePart =
  /** A revision with nothing asked: what it changed that the person hasn't looked at. */
  | { count: number; id: string; kind: "changed" }
  /** Resolved pins whose closing answer the person hasn't read; `pin` the first. */
  | { count: number; id: string; kind: "closed"; pin: number }
  /** Its session ended with the ask unanswered: what was never done. */
  | {
      harness: HarnessKind | null;
      id: string;
      kind: "ended";
      reason: ArtifactReason;
    };

/** One artifact's notice in Caw's panel: one row per artifact. */
export interface ArtifactNeedNotice {
  artifactId: string;
  artifactKind: ArtifactKind;
  /** When the newest part happened, ms epoch on the hub's clock. */
  at: number;
  /** Opens it, as a need's does; null when no session holds it. */
  href: string | null;
  instanceId: string | null;
  machineId: string | null;
  parts: ArtifactNeedNoticePart[];
  project: string | null;
  stop: ArtifactStop;
  /** What it is named by to the person (its agent's title). */
  title: string;
}

/** The items Needs you lists: those not put away with Not now. */
export const unparked = (needs: readonly ArtifactNeed[]): ArtifactNeed[] =>
  needs.filter((need) => !need.parked);

/** Hub-originated: every artifact need and notice, whole, on each change. */
export interface ArtifactNeedsFrame {
  /** The questions off the person's list while what they ask about is being changed, the first to leave first; absent from a hub before them. */
  changing?: ChangingQuestion[];
  instanceId?: undefined;
  kind: "artifact.needs";
  needs: ArtifactNeed[];
  notices: ArtifactNeedNotice[];
}

/** `GET /api/artifact-needs`: the lane's artifacts as they stand. */
export interface ArtifactNeedsRead {
  /** The questions being changed, as the frame carries them ({@link ArtifactNeedsFrame.changing}). */
  changing?: ChangingQuestion[];
  needs: ArtifactNeed[];
  notices: ArtifactNeedNotice[];
}

/** An artifact's pending state as its own list reads it (Files, the panel's menu). */
export interface ArtifactPending {
  pending: ArtifactReason[];
  raisedAt: number;
}

/** The notice id a Not now on artifact `id` raised at `raisedAt` acknowledges. */
export const notNowId = (id: string, raisedAt: number): string =>
  `artifact-not-now:${id}:${raisedAt}`;

/**
 * The address that opens artifact `id` in its panel at `stop`, in `view`:
 * the session that holds it.
 */
export const artifactStopHref = (
  view: string,
  id: string,
  stop: ArtifactPlace
): string => {
  const base = `/session/${encodeURIComponent(view)}?artifact=${encodeURIComponent(id)}`;
  if ("pin" in stop) {
    return `${base}&stop=pin:${stop.pin}`;
  }
  if ("card" in stop) {
    return `${base}&stop=card:${encodeURIComponent(stop.card)}`;
  }
  if ("change" in stop) {
    return `${base}&stop=change:${encodeURIComponent(stop.change)}`;
  }
  return base;
};

/** A project's setup page's name: its decision page `decisions/setup/` (hub setup.ts `isSetupPage`). */
export const SETUP_PAGE = "setup";

/**
 * Project `projectId`'s page `page` in its Decisions tab, at `card` when one
 * is named (`#<card>`): where a project's page lives, its session or none
 * (the dashboard's ProjectPage reads `view`, `page` and the hash).
 */
export const projectPageAt = (
  projectId: string,
  page: string,
  card: string | null
): string =>
  `/project/${encodeURIComponent(projectId)}?view=decisions&page=${encodeURIComponent(page)}${card ? `#${encodeURIComponent(card)}` : ""}`;

/** Project `projectId`'s setup page in its Decisions tab, at `card` when one is named (`#<card>`). */
export const setupPageAt = (projectId: string, card: string | null): string =>
  projectPageAt(projectId, SETUP_PAGE, card);

/**
 * Where a project's setup page lands, by every route that shows it (Caw's
 * `artifact_create` and `artifact_show`, the person's show: a chip, a card
 * chip, Files, a link; Needs you): its Decisions tab at the page, at
 * `card` when one is named; while the project is not set up and no card is
 * named, its board, which draws the draft. A card stands only on the page,
 * so a card named lands there whether it is set up or not (the dashboard's
 * half: setup-progress.ts `setupLandsOnBoard`). It never opens in a panel.
 */
export const setupLanding = (
  projectId: string,
  setUp: boolean,
  card: string | null
): string =>
  setUp || card
    ? setupPageAt(projectId, card)
    : `/project/${encodeURIComponent(projectId)}`;

/**
 * The address a Needs-you row's or notice's name links to, from its `href`:
 * a session's, without the artifact it opens (the press opens that
 * itself); a setup page's landing (core {@link setupLanding}) whole.
 */
export const needLinkOf = (href: string): string =>
  href.startsWith("/session/") ? (href.split("?")[0] ?? href) : href;

/** A `stop` query value read back; the top when it names none. */
export const artifactStopOf = (value: string | null): ArtifactPlace => {
  if (value?.startsWith("pin:")) {
    const pin = Number(value.slice(4));
    if (Number.isInteger(pin) && pin > 0) {
      return { pin };
    }
  }
  // @limit external: CawCo's own reference form "card:<id>": the prefix is 5 characters, so a longer value holds an id
  if (value?.startsWith("card:") && value.length > 5) {
    return { card: value.slice(5) };
  }
  // @limit external: CawCo's own reference form "change:<id>": the prefix is 7 characters, so a longer value holds an id
  if (value?.startsWith("change:") && value.length > 7) {
    return { change: value.slice(7) };
  }
  return { top: true };
};

/** Why the answers an artifact waits with reached no session ({@link ArtifactReason.notSent}); null when it waits for answers. */
export const notSentOf = (pending: readonly ArtifactReason[]): string | null =>
  pending.find((reason) => reason.notSent !== undefined)?.notSent ?? null;

/** One reason in the row's words ("3 of 9 answered"; "Not sent. It has ended."). */
export const reasonWords = (reason: ArtifactReason): string =>
  reason.notSent === undefined
    ? artifactWords.answered(reason.answered, reason.asked)
    : notSent(reason.notSent);

/** The reason as a Files card's meta line says it ("3 of 9"). */
export const reasonShort = (reason: ArtifactReason): string =>
  reason.notSent === undefined
    ? artifactWords.answeredShort(reason.answered, reason.asked)
    : decisionsWords.notSent;
