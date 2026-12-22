/**
 * What a decision card shows, as data: each option's media and the media its
 * options share, as its page's program writes them (decisions-library.ts
 * `Option.media`, `Decision.media`), one shape for each component the
 * library lets media be. The hub reads them out of the program
 * ({@link piecesOf}, {@link sharedOf}) and sends them with the card it parks in a
 * composer (parked.ts `ParkedCard`), each with what the hub already knows of
 * how it draws, so the card there shows what its page shows.
 */
import type { ElementNode } from "@openuidev/lang-core";
import type { DecisionComponentName } from "./decisions-library";
import { isRecord } from "./is-record";
import type { EmbedShape } from "./stage";
import { VIEW_TEXT_ROLES, VIEW_TONES, type ViewTone } from "./views";

/** A picture's or a drawing's own size, CSS px. */
interface PieceSize {
  h: number;
  w: number;
}

/** A picture beside the page. */
export interface ImagePiece {
  alt: string;
  caption?: string;
  /** Its file, as the program names it. */
  file: string;
  piece: "Image";
  /** The size it draws at: its pixels over the scale its file records. None where no reader knew it. */
  size?: PieceSize;
  /** Where the hub serves it, on the hub's own origin; none once the page holds no such file. */
  src?: string;
}

/** A Mermaid diagram: its size is known once it is drawn. */
interface DiagramPiece {
  caption?: string;
  mermaid: string;
  piece: "Diagram";
}

/** A canvas's drawing. */
export interface CanvasPiece {
  artifact: string;
  caption?: string;
  piece: "Canvas";
  size?: PieceSize;
}

/** Another artifact live: a design graph's stories, a page, a preview. */
export interface PreviewPiece {
  artifact: string;
  caption?: string;
  /** It is a whole screen that names no width: it takes the card's whole width. */
  fills?: true;
  piece: "Preview";
  /** The size it reserves from its first paint; none where nothing has drawn it. */
  size?: EmbedShape;
  stories: string[];
  width?: number;
}

interface TextPiece {
  piece: "Text";
  text: string;
  variant?: (typeof VIEW_TEXT_ROLES)[number];
}

interface BadgePiece {
  piece: "Badge";
  text: string;
  tone?: ViewTone;
}

/** Pieces side by side. */
interface RowPiece {
  align?: string;
  children: OptionPiece[];
  justify?: string;
  piece: "Row";
}

/** Pieces one under another. */
interface ColumnPiece {
  align?: string;
  children: OptionPiece[];
  piece: "Column";
}

export type StackPiece = RowPiece | ColumnPiece;

export type OptionPiece =
  | ImagePiece
  | DiagramPiece
  | CanvasPiece
  | PreviewPiece
  | TextPiece
  | BadgePiece
  | StackPiece;

/** Values the person tunes, which a card's shared media may hold and an option's may not. */
interface DialsPiece {
  /** Its controls, as agents write them (dial-config.ts). */
  config: Record<string, unknown>;
  name: string;
  piece: "Dials";
}

/** What a card's options share, drawn once under them. */
export type SharedPiece = OptionPiece | DialsPiece;

/** A piece's component, by the name the decision library gives it. */
export type OptionPieceName = Extract<
  DecisionComponentName,
  SharedPiece["piece"]
>;

const text = (value: unknown): string =>
  typeof value === "string" ? value : "";

/** `{ [key]: value }` where `value` is words, else nothing. */
const said = <K extends string>(
  key: K,
  value: unknown
): Partial<Record<K, string>> =>
  typeof value === "string" && value !== ""
    ? ({ [key]: value } as Record<K, string>)
    : {};

const isElement = (value: unknown): value is ElementNode =>
  typeof value === "object" &&
  value !== null &&
  "type" in value &&
  value.type === "element";

/** One element of a program's media as its piece; none for a component media can't be. */
const pieceOf = ({ props, typeName }: ElementNode): OptionPiece[] => {
  const caption = said("caption", props.caption);
  switch (typeName) {
    case "Image":
      return [
        {
          piece: "Image",
          file: text(props.file),
          alt: text(props.alt),
          ...caption,
        },
      ];
    case "Diagram":
      return [{ piece: "Diagram", mermaid: text(props.mermaid), ...caption }];
    case "Canvas":
      return [{ piece: "Canvas", artifact: text(props.artifact), ...caption }];
    case "Preview":
      return [
        {
          piece: "Preview",
          artifact: text(props.artifact),
          stories: Array.isArray(props.stories)
            ? props.stories.filter((one) => typeof one === "string")
            : [],
          ...(typeof props.width === "number" && props.width > 0
            ? { width: props.width }
            : {}),
          ...caption,
        },
      ];
    case "Text": {
      const variant = VIEW_TEXT_ROLES.find((role) => role === props.variant);
      return [
        {
          piece: "Text",
          text: text(props.text),
          ...(variant ? { variant } : {}),
        },
      ];
    }
    case "Badge": {
      const tone = VIEW_TONES.find((one) => one === props.tone);
      return [
        { piece: "Badge", text: text(props.text), ...(tone ? { tone } : {}) },
      ];
    }
    case "Row":
      return [
        {
          piece: "Row",
          children: piecesOf(props.children),
          ...said("align", props.align),
          ...said("justify", props.justify),
        },
      ];
    case "Column":
      return [
        {
          piece: "Column",
          children: piecesOf(props.children),
          ...said("align", props.align),
        },
      ];
    default:
      return [];
  }
};

/** The pieces a program's media hold, in order; none for anything else. */
export const piecesOf = (media: unknown): OptionPiece[] =>
  Array.isArray(media) ? media.filter(isElement).flatMap(pieceOf) : [];

/** The pieces a card's own media hold, in order: an option's kinds, and Dials. */
export const sharedOf = (media: unknown): SharedPiece[] =>
  Array.isArray(media)
    ? media.filter(isElement).flatMap((one): SharedPiece[] =>
        one.typeName === "Dials"
          ? [
              {
                piece: "Dials",
                name: text(one.props.name),
                config: isRecord(one.props.config) ? one.props.config : {},
              },
            ]
          : pieceOf(one)
      )
    : [];

/** Every piece of `pieces` that draws or says something itself, those in a Row or a Column among them. */
export const leavesOf = (
  pieces: readonly SharedPiece[]
): Exclude<SharedPiece, StackPiece>[] =>
  pieces.flatMap((one) =>
    one.piece === "Row" || one.piece === "Column"
      ? leavesOf(one.children)
      : [one]
  );
