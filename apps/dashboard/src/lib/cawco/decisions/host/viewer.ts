/**
 * This browser as what draws a story, by all that is known to change how
 * big one is (core stage.ts `Viewer`): a size told under it is reserved by
 * the next view in one like it, so a phone's and a desk's never stand in
 * each other's place.
 */
import { viewerSays } from "@cawco/core/stage";
import { engineHere } from "#lib/platform/engine.js";

/** The size text set in `font` stands at with nothing of the page's on it, px. */
function textSize(font: string): string {
  const probe = document.createElement("span");
  probe.style.cssText = `all:initial;position:fixed;visibility:hidden;font:${font}`;
  document.documentElement.append(probe);
  const { fontSize } = getComputedStyle(probe);
  probe.remove();
  return String(Number.parseFloat(fontSize));
}

let said: { by: string; ratio: number; touch: boolean } | null = null;

/** Who draws here, as a told shape names it ({@link viewerSays}): read again as the pointer or the screen's pixels change, a text size as the page opens. */
export function viewerHere(): string {
  const touch = matchMedia("(pointer: coarse)").matches;
  const ratio = devicePixelRatio;
  if (said?.touch !== touch || said.ratio !== ratio) {
    // iOS's own text size, the person's setting: the system's body font under a finger (design.css `body`).
    const system = touch && CSS.supports("font", "-apple-system-body");
    const text = system
      ? `${textSize("medium serif")}/${textSize("-apple-system-body")}`
      : textSize("medium serif");
    said = {
      by: viewerSays({
        engine: engineHere(),
        pointer: touch ? "coarse" : "fine",
        ratio: Math.round(ratio * 100) / 100,
        text,
      }),
      ratio,
      touch,
    };
  }
  return said.by;
}
