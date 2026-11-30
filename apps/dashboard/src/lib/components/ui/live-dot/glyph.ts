/**
 * The dot-matrix status glyphs' statuses, as tokens/dot-matrix.css draws
 * them in the kit's dot-matrix language: which loop, which play once and
 * hold, and which keep turning under reduced motion.
 */
export type GlyphStatus =
  | "idle"
  | "away"
  | "working"
  | "thinking"
  | "loading"
  | "sending"
  | "connecting"
  | "needs"
  | "queued"
  | "done"
  | "failed";

/** Draws its mark once and holds it. */
export const ONCE: ReadonlySet<GlyphStatus> = new Set(["done", "failed"]);

/** Keeps turning under reduced motion (The Reduced Motion Rule). */
export const KEEPS: ReadonlySet<GlyphStatus> = new Set(["loading", "sending"]);
