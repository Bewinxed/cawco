/**
 * Which of Solar's cuts an icon is drawn in, by where it stands: a bar's
 * items put their icons in Solar's bare linear cut, every other place keeps
 * the bold duotone, small pieces included (the owner, 2026-11-30: "actually
 * duotone looks better when small", over pin 106). A bar item calls
 * `placeIconCut` as it is made; each Solar duotone icon (compiler.ts) and
 * each local glyph drawn in two cuts reads `iconCut()` and draws its linear
 * twin there, a separate icon, never its duotone with a layer changed. No
 * call site picks a cut.
 *
 * The context holds a reader, so a piece whose size changes after it is
 * made changes its icons' cut with it.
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

/** The reader of the cut of the place the calling component stands in. */
export function iconCut(): CutReader {
  return getContext<CutReader | undefined>(KEY) ?? (() => "duotone");
}
