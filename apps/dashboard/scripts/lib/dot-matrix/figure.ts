/** One strip of a figure on the fine grid (figures.ts). */
import type { Frame } from "./language";

export interface FigureStrip {
  frames: Frame[];
  /** Its class's last word. */
  name: string;
  /** Plays once and holds its last frame. */
  once?: boolean;
  /** The frame it holds standing still, and under less motion. */
  rest: number;
}
