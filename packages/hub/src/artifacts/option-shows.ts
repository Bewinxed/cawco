/**
 * What a decision card and its options show, as the hub sends it with the
 * card it parks in a composer (core parked.ts `ParkedCard`): each
 * piece as the page's program writes it (core option-pieces.ts), with the
 * size the hub already knows it draws at, by what its page reserves for it,
 * so the card opens at the width it ends at. A picture also carries where
 * the hub serves it ({@link pictureNamed}).
 */
import { type CanvasElement, drawingBox } from "@cawco/core/canvas";
import type { ProgramRead } from "@cawco/core/decisions";
import type { PictureSize } from "@cawco/core/decisions-library";
import type {
  CanvasPiece,
  ImagePiece,
  OptionPiece,
  PreviewPiece,
  SharedPiece,
} from "@cawco/core/option-pieces";
import { reservedShape } from "@cawco/core/reserved-shape";
import { type CanvasShapes, screenHeight } from "@cawco/core/stage";
import type { MediaBuild } from "@cawco/core/stage-build";
import { unhandled } from "@cawco/core/unhandled";
import type { ArtifactRow } from "../db/artifacts";

/** What a piece's size is read from. */
export interface ShowsReads {
  /** What design graph `id`'s media say of its build (deps `builtMedia`). */
  build: (id: string) => MediaBuild | undefined;
  /** Canvas `id`'s elements as they stand. */
  elements: (id: string) => CanvasElement[];
  /** The page these are on. */
  page: string;
  /** Where the page keeps each picture, by the name its program gives it (decision-program.ts `keptImagePaths`). */
  paths: Map<string, string>;
  /** Each picture's size, by where the page keeps it (page-pictures.ts). */
  pictures: Record<string, PictureSize>;
  /** Artifact `id` as the page draws it now; undefined once it is gone. */
  row: (id: string) => ArtifactRow | undefined;
  shapes: (row: ArtifactRow) => CanvasShapes;
}

/** The folder a page keeps its pictures in, which their address leaves out. */
const PICTURES = "files/";

const imageSent = (piece: ImagePiece, reads: ShowsReads): ImagePiece => {
  const path = reads.paths.get(piece.file);
  if (!path) {
    return piece;
  }
  const size = reads.pictures[path];
  return {
    ...piece,
    src: `/api/artifacts/${reads.page}/pictures/${encodeURIComponent(path.slice(PICTURES.length))}`,
    ...(size
      ? {
          size: {
            w: Math.round(size.width / size.scale),
            h: Math.round(size.height / size.scale),
          },
        }
      : {}),
  };
};

const canvasSent = (piece: CanvasPiece, reads: ShowsReads): CanvasPiece => {
  const row = reads.row(piece.artifact);
  const box =
    row?.kind === "canvas" ? drawingBox(reads.elements(row.id)) : null;
  return box ? { ...piece, size: { w: box.width, h: box.height } } : piece;
};

const previewSent = (piece: PreviewPiece, reads: ShowsReads): PreviewPiece => {
  const row = reads.row(piece.artifact);
  if (!row) {
    return piece;
  }
  const width = piece.width ?? null;
  const build = row.kind === "component" ? reads.build(row.id) : undefined;
  if (!build) {
    // A whole screen: at its named width and that screen's height, else the card's.
    return width === null
      ? { ...piece, fills: true }
      : { ...piece, size: { w: width, h: screenHeight(width) } };
  }
  const shape = reservedShape(
    { build, shapes: reads.shapes(row) },
    { engine: null, stories: piece.stories, width }
  );
  if (!shape) {
    return width === null
      ? piece
      : { ...piece, size: { w: width, h: screenHeight(width) } };
  }
  const h = shape.parts.reduce((sum, part) => sum + part.h, 0);
  const w = Math.max(width ?? 0, shape.w ?? 0);
  return { ...piece, size: { h, w: w > 0 ? w : null } };
};

/** `piece` as it is sent: what the hub knows of how it draws beside what the program says. */
const pieceSent = (piece: OptionPiece, reads: ShowsReads): OptionPiece => {
  switch (piece.piece) {
    case "Image":
      return imageSent(piece, reads);
    case "Canvas":
      return canvasSent(piece, reads);
    case "Preview":
      return previewSent(piece, reads);
    case "Row":
    case "Column":
      return {
        ...piece,
        children: piece.children.map((child) => pieceSent(child, reads)),
      };
    case "Badge":
    case "Diagram":
    case "Text":
      return piece;
    default:
      return unhandled("option piece", piece);
  }
};

/** What a page's cards and their options show, as they are sent. */
export const showsSent = (
  { shared, shows }: Pick<ProgramRead, "shared" | "shows">,
  reads: ShowsReads
): Pick<ProgramRead, "shared" | "shows"> => ({
  shared: Object.fromEntries(
    Object.entries(shared).map(([card, pieces]) => [
      card,
      pieces.map((piece): SharedPiece =>
        piece.piece === "Dials" ? piece : pieceSent(piece, reads)
      ),
    ])
  ),
  shows: Object.fromEntries(
    Object.entries(shows).map(([card, options]) => [
      card,
      Object.fromEntries(
        Object.entries(options).map(([option, pieces]) => [
          option,
          pieces.map((piece) => pieceSent(piece, reads)),
        ])
      ),
    ])
  ),
});

/** Where a page whose program names pictures at `paths` keeps the one addressed `name`; undefined for a name none of them has, so an address reaches nothing else of the page's folder. */
export const pictureNamed = (
  paths: Map<string, string>,
  name: string
): string | undefined =>
  [...paths.values()].find((path) => path === `${PICTURES}${name}`);
