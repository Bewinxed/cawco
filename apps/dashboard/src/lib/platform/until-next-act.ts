import { LET_GO } from "@cawco/core/let-go";

/**
 * Calls `letGo` at the person's next press, key or scroll, once: how long a
 * mark on what a link brought them to stands. Timed from the press instead,
 * it was over before a sheet had risen and scrolled to it. Answers its stop.
 */
export function untilNextAct(letGo: () => void): () => void {
  const acts = new AbortController();
  for (const act of ["pointerdown", "keydown", "wheel"] as const) {
    document.addEventListener(
      act,
      () => {
        acts.abort(LET_GO);
        letGo();
      },
      { capture: true, passive: true, signal: acts.signal }
    );
  }
  return () => acts.abort(LET_GO);
}
