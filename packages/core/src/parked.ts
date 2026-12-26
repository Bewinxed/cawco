/**
 * What a session put to the person outside a tool call and waits on (hub
 * artifacts/service.ts `parkedOf`): each design graph it opened with
 * directions, and each card of its decision pages that Decision rules give the
 * person, of those its agent judged quick (core `ARTIFACT_PICKS`); an
 * enlarged pick is made in the panel alone. The dashboard parks each still open in the session's composer,
 * queued after the asks that hold its turn, oldest first, and answered there
 * as it is where it lives (`picked` on the graph, the card's pick and note on
 * its page), answered there in his own words (core choices.ts
 * `ownWordsEntry`, on the same key); once
 * answered or dismissed, the
 * transcript keeps it at the call that opened it. `GET /api/instances/:id/parked` answers it; the dashboard reads it again
 * on each `artifact.needs` frame, as it does the session's questions.
 */

import type { ArtifactPick } from "./artifact-kinds";
import type { AskState } from "./asks";
import type { DecisionCard } from "./decisions";
import type { OptionPiece, SharedPiece } from "./option-pieces";
import type { EmbedShape } from "./stage";

/** The artifact an item stands on. */
export interface ParkedArtifact {
  id: string;
  /** The name its tools take. */
  name: string;
  title: string;
}

/** One direction of a design graph, as its graph's head lists it (core stage.ts `CanvasDirection`). */
export interface ParkedDirection {
  /** The value the design's one live story answers with to pick it (core stage.ts `CanvasDirection`): such a pick draws that story once, for all of them. */
  answer?: string;
  /** The args it sets over every story of its states file, where the design's directions are arg values (core stage.ts `CanvasDirection`). */
  args?: Record<string, unknown>;
  /** Its states file (or a design folder's page), as the canvas names it. */
  file: string;
  /** What tells it apart from the design's other directions (core stage.ts `directionKey`): the pick names it. */
  key: string;
  /** The agent's line on it: where in the product its value shows. */
  line: string;
  name: string;
  /** The agent recommends it (core stage.ts `CanvasDirection`). */
  recommended?: boolean;
  /** The size its drawing stands at, as the hub knows it when it lists the pick (reserved-shape.ts `reservedShape`, what the drawing itself reserves): its card opens as wide as they need. None where nothing has drawn it. */
  size?: EmbedShape;
  /** Its live story, the first the agent named of its file; null where it named none (the file's first). */
  story: string | null;
}

/**
 * How an item stands with the agent: `open` while it waits on the person;
 * `answered` once he did, by a pick or in his own words; `dismissed` once
 * he put it down without a pick or a word
 * (a pick of his after it answers it again); `taken` once the agent acted
 * on his answer or his words elsewhere; `withdrawn` when the agent took it
 * back unanswered; `changing` while it is off his list and what it asks
 * about is being changed (core changing.ts), to be back as `open`.
 */
export type ParkedState = AskState | "changing" | "dismissed" | "taken";

interface ParkedBase {
  artifact: ParkedArtifact;
  /** When it was put to the person, ISO: the queue's order. */
  askedAt: string;
  /**
   * The session that put it to the person, by its id: its artifact's maker,
   * or the session whose panel holds it where the artifact was made before
   * its maker was kept. Its composer head draws that session's mark.
   */
  askedBy: string;
  /** Put down without a pick (its Dismiss): when, and the words a dismissal recorded before answers in his own words existed holds, empty for none; null while it is not. */
  dismissed: { at: string; note: string } | null;
  /** Its key on its artifact, as `question_close` names it: `judge`, `card:<id>`. */
  key: string;
  /** What changed since he last looked, on one back on his list (core doc-meta.ts `ArtifactAsked.since`): the card says it first. */
  since?: string;
  state: ParkedState;
  /** The step of {@link askedBy}'s plan it was asked at, by id (core plan.ts `stepAt`); absent when it stands on none. */
  step?: string;
  /** Answered in his own words with no pick (its Other line): when, and those words; null while it is not. */
  words: { at: string; words: string } | null;
}

/** A pick between a design's directions, on its design graph. */
export interface ParkedPick extends ParkedBase {
  /** The graph's ask: what the agent wants decided. */
  ask: string;
  directions: ParkedDirection[];
  kind: "directions";
  /** Its graph's canvas address on the artifact's origin (core stage.ts `canvasPath`): each direction's drawing keeps its spec, drawn from the design's build. */
  path: string;
  /**
   * How its agent judged the pick (core `ARTIFACT_PICKS`): `quick`, small
   * parts the card draws side by side; `enlarged`, whole screens, layouts
   * or flows, which the card names with their lines and opens on the graph
   * at full size, drawing none of them.
   */
  pick: ArtifactPick;
  /** The direction he picked, by its key ({@link ParkedDirection}); null while none is. */
  picked: string | null;
  /** When he picked it, ISO; null while none is. */
  pickedAt: string | null;
}

/** One card of a decision page, the person's by Decision rules. */
export interface ParkedCard extends ParkedBase {
  /** His answer as the page keeps it: the options picked (by id, those the card still offers) and his note; null before either, once he dismissed it, and while he answered in his own words. */
  answer: { at: string; note: string; options: string[] } | null;
  card: DecisionCard;
  kind: "card";
  /** How its agent judged its page's pick (core `ARTIFACT_PICKS`): `enlarged`, its options show more than a composer reads, so the card says them in words and opens the page. */
  pick: ArtifactPick;
  /** What its options share, drawn once under them as its page draws it. */
  shared: SharedPiece[];
  /** What each option shows, by the option's id, as its page draws it; an option of words alone is absent. */
  shows: Record<string, OptionPiece[]>;
}

export type ParkedItem = ParkedPick | ParkedCard;

/** `GET /api/instances/:id/parked`: the session's own items, oldest first. */
export interface ParkedRead {
  items: ParkedItem[];
}

/** An item's key across artifacts: what the composer and its minimize name it by. */
export const parkedId = (item: Pick<ParkedItem, "artifact" | "key">): string =>
  `parked:${item.artifact.id}/${item.key}`;

/** Whether `item` still waits on the person: what the composer parks. */
export const parkedOpen = (item: ParkedItem): boolean => item.state === "open";

/** Whether `item` is over for the person: not open, and not being changed, which brings it back. */
export const parkedOver = (item: ParkedItem): boolean =>
  !(item.state === "open" || item.state === "changing");
