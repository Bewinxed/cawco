/**
 * The room a block's sized piece draws in (core views-library.ts
 * `DIAGRAM_SIZES`: its agent's pick), on the reply's size container
 * (reply-frame.ts): `small` and `medium` their token (`c-diagram-small`,
 * `c-diagram-medium`) under the container's width, `full` that whole width
 * (`--block-room`, design.css: `100cqi`, the turn's once the reply holds a
 * `full` one, `data-block-wide`, less the room an inline block keeps at its
 * side for its acts, `block-acts-room`), and on a phone every size that
 * whole width. A
 * Diagram, a picture, a clip and a page all take it.
 */
import { DIAGRAM_SIZES, type DiagramSize } from "@cawco/core/views-library";

export const BLOCK_ROOM: Record<DiagramSize, string> = {
  small: "w-100 max-w-block-room max-phone:w-block-room",
  medium: "w-measure max-w-block-room",
  full: "w-block-room",
};

/** The reply's measure, never past its room: a slideshow's and a sound's width. */
export const MEASURE_ROOM = BLOCK_ROOM.medium;

/**
 * A picture given no size: its own size up to the reply's measure, and in
 * a Row a share of the row, never under `--picture-min` before the Row
 * wraps it.
 */
export const PICTURE_ROOM =
  "w-fit max-w-measure in-data-layout-row:w-auto in-data-layout-row:flex-1 in-data-layout-row:basis-40";

/** The size a program gives, when it gives one the library has. */
export const blockSize = (size: unknown): DiagramSize | undefined =>
  DIAGRAM_SIZES.find((one) => one === size);
