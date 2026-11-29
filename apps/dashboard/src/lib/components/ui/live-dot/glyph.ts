/**
 * The dot-matrix status glyphs' statuses (B · Micro-glyph, the owner's pick
 * on artifact 5b3d81ce), as tokens/dot-matrix.css draws them: which loop,
 * which play once and hold, and which keep turning under reduced motion.
 */
export type GlyphStatus =
  | "working"
  | "thinking"
  | "loading"
  | "connecting"
  | "needs"
  | "queued"
  | "done"
  | "failed";

/** Draws its mark once and holds it. */
export const ONCE: ReadonlySet<GlyphStatus> = new Set(["done", "failed"]);

/** Keeps turning under reduced motion (The Reduced Motion Rule). */
export const KEEPS: ReadonlySet<GlyphStatus> = new Set(["loading"]);
