/**
 * A decision card as a page's program hands it to its Decision (the
 * OpenUI node tree): its id, question, why, and each option as an Option
 * node, its media the nodes of what it shows (core option-pieces.ts). What the composer's parked card draws a card from
 * (transcript/ParkedPrompt), and a states fixture of a page's card.
 */

import type { DecisionCard } from "@cawco/core/decisions";
import type { OptionPiece, StackPiece } from "@cawco/core/option-pieces";

/** A piece an option shows, as the card's program names it. */
export type PieceNode =
  | {
      props: Exclude<OptionPiece, StackPiece>;
      typeName: Exclude<OptionPiece, StackPiece>["piece"];
    }
  | {
      props: Omit<StackPiece, "children"> & { children: PieceNode[] };
      typeName: StackPiece["piece"];
    };

/** An option as the card's program names it. */
export interface OptionNode {
  props: {
    builds?: string;
    cost?: string;
    id: string;
    label: string;
    line?: string;
    media?: PieceNode[];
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
const nodeOf = (piece: OptionPiece): PieceNode =>
  piece.piece === "Row" || piece.piece === "Column"
    ? {
        typeName: piece.piece,
        props: { ...piece, children: piece.children.map(nodeOf) },
      }
    : { typeName: piece.piece, props: piece };

/** Card `card` as the page's program would hand it its Decision, its options showing `shows`, by their ids. */
export const cardProps = (
  card: DecisionCard,
  shows: Readonly<Record<string, OptionPiece[]>> = {}
) => ({
  id: card.id,
  question: card.question,
  why: card.why || undefined,
  multiple: card.multiple,
  options: card.options.map((option): OptionNode => ({
    typeName: "Option",
    props: {
      id: option.id,
      label: option.label,
      line: option.line || undefined,
      cost: option.cost || undefined,
      builds: option.builds,
      recommended: option.recommended,
      media: shows[option.id]?.map(nodeOf),
    },
  })),
});
