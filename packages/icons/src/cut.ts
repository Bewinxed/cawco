/**
 * Which of Solar's cuts an icon is drawn in, by where it stands: the kit's
 * small pieces (a badge, a small button, a bar's item) put their icons in
 * Solar's linear cut, every other place keeps the bold duotone (the owner,
 * pin 106 on the design system: "use bare solar icons not the duotone ones
 * in small buttons/badges"). A small piece calls `placeIconCut` as it is
 * made; each Solar duotone icon (compiler.ts) and each local glyph drawn
 * in two cuts reads `iconCut()` and draws its linear twin there, a separate
 * icon, never its duotone with a layer changed. No call site picks a cut.
 *
 * The context holds a reader, so a piece whose size changes after it is
 * made (a button turned compact) changes its icons' cut with it.
 */
import { getContext, setContext } from "svelte";
import { ICON_CUT_KEY_NAME } from "./cut-key";

export type IconCut = "linear" | "duotone";

type CutReader = () => IconCut;

const KEY = Symbol.for(ICON_CUT_KEY_NAME);

/**
 * Sets the cut of every icon inside the calling component: `cut()`'s, or
 * where it says none (a button at its default size), the cut of the place
 * the component stands in. Call it while the component is made.
 */
export function placeIconCut(cut: () => IconCut | undefined): void {
  const outer = getContext<CutReader | undefined>(KEY);
  setContext<CutReader>(KEY, () => cut() ?? outer?.() ?? "duotone");
}

/**
 * The context a component `mount`ed by hand into a small piece is given
 * (Svelte's `mount`, its `context` option), where no component stands
 * round it to set the cut.
 */
export function iconCutContext(cut: IconCut): Map<symbol, CutReader> {
  return new Map([[KEY, () => cut]]);
}

/** The reader of the cut of the place the calling component stands in. */
export function iconCut(): CutReader {
  return getContext<CutReader | undefined>(KEY) ?? (() => "duotone");
}
