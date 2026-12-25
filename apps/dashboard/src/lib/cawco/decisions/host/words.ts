/**
 * A page's words as runs (core reference-faces.ts `referenceRuns`, the one
 * pass the hub reads a program's references by too): its text as written,
 * each `cawco:` reference and each link to the web in it.
 */
import { referenceRuns } from "@cawco/core/reference-faces";

/** `text`'s runs, in order: one text run when it names no reference and links nowhere. */
export const runsOf = referenceRuns;
