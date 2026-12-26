/**
 * The figures drawn on the fine grid (language.ts `FINE`), each a shape of
 * its own at a status dot's size, which the generator writes beside the
 * agent marks (tokens/agent-mark.css). A new one is a line here: its name,
 * its class (`<id>-<strip>`) and its strips.
 */
import type { FigureStrip } from "./figure";

export const FIGURES: { id: string; of: string; strips: FigureStrip[] }[] = [];
