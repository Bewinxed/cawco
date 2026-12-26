/**
 * A decision card as a page's program hands it to its Decision (the
 * OpenUI node tree): its id, question, why, and each option as an Option
 * node, its media the nodes of what it shows (core option-pieces.ts), and
 * the media its options share. What the composer's parked card draws a card
 * from (transcript/ParkedPrompt), and a states fixture of a page's card.
 */

import type { DecisionCard } from "@cawco/core/decisions";
import type {
  OptionPiece,
  SharedPiece,
  StackPiece,
} from "@cawco/core/option-pieces";
import { askStanceLine } from "@cawco/core/words/ask-lines";
import { decisionsWords as words } from "@cawco/core/words/decisions";

/** A piece a card or an option shows, as the card's program names it. */
export type PieceNode =
  | {
      props: Exclude<SharedPiece, StackPiece>;
      typeName: Exclude<SharedPiece, StackPiece>["piece"];
    }
  | {
      props: Omit<StackPiece, "children"> & { children: PieceNode[] };
      typeName: StackPiece["piece"];
    };

/** An option as the card's program names it. */
export interface OptionNode {
  props: {
    current?: boolean;
    id: string;
    irreversible?: boolean;
    label: string;
    media?: PieceNode[];
    next?: string;
    recommended: boolean;
  };
  typeName: "Option";
}

/** Whether `value` is a piece an option shows, as {@link cardProps} makes one. */
export const isPieceNode = (value: unknown): value is PieceNode =>
  typeof value === "object" &&
  value !== null &&
  "props" in value &&
  typeof value.props === "object" &&
  value.props !== null &&
  "piece" in value.props;

/** Whether `value` is an Option node. */
export const isOptionNode = (value: unknown): value is OptionNode =>
  typeof value === "object" &&
  value !== null &&
  "typeName" in value &&
  value.typeName === "Option";

/** Piece `piece` as its node, a Row's or a Column's own pieces nodes too. */
const nodeOf = (piece: SharedPiece): PieceNode =>
  piece.piece === "Row" || piece.piece === "Column"
    ? {
        typeName: piece.piece,
        props: { ...piece, children: piece.children.map(nodeOf) },
      }
    : { typeName: piece.piece, props: piece };

/** Card `card` as the page's program would hand it its Decision, its options showing `shows`, by their ids, and sharing `shared`. */
export const cardProps = (
  card: DecisionCard,
  shows: Readonly<Record<string, OptionPiece[]>> = {},
  shared: readonly SharedPiece[] = []
) => ({
  id: card.id,
  question: card.question,
  why: card.why || undefined,
  doubt: card.doubt,
  since: card.since,
  stopped: card.waits?.stopped,
  goesOn: card.waits?.goesOn,
  multiple: card.multiple,
  media: shared.map(nodeOf),
  options: card.options.map((option): OptionNode => ({
    typeName: "Option",
    props: {
      id: option.id,
      label: option.label,
      next: option.next || undefined,
      recommended: option.recommended,
      current: option.current,
      irreversible: option.irreversible,
      media: shows[option.id]?.map(nodeOf),
    },
  })),
});

/**
 * One sentence of what a card says beside its options: the writer's words,
 * the product's lead to them where it has one, and the option the advice
 * recommends by its label. The lead and the label each stand apart (a
 * `bdi`), so the paragraph takes its direction from the writer's words and
 * the lead's colon stays with it.
 */
export interface CardSaid {
  lead?: string;
  option?: string;
  words: string;
}

/** What parked card `card` says beside its question and its options ({@link cardReads}). */
export const parkedCardReads = (card: DecisionCard): CardSaid[][] =>
  cardReads({ ...card, ...card.waits });

/**
 * What a card says beside its question and its options, a paragraph each:
 * what changed since the person left and what waits on the pick, then the
 * writer's reason, led by the option it recommends by its label
 * (`recommended`) where nothing else names it, and its doubt.
 */
export const cardReads = (
  said: {
    doubt?: string;
    goesOn?: string;
    since?: string;
    stopped?: string;
    why?: string;
  },
  recommended?: string
): CardSaid[][] => {
  const led = (
    text: string | undefined,
    lead?: string,
    option?: string
  ): CardSaid | undefined => (text ? { lead, option, words: text } : undefined);
  return [
    [led(said.since), led(askStanceLine(said))],
    [
      led(said.why, recommended && words.adviceLead, recommended),
      led(said.doubt, words.doubtLead),
    ],
  ]
    .map((paragraph) => paragraph.filter((one) => one !== undefined))
    .filter((paragraph) => paragraph.length > 0);
};
