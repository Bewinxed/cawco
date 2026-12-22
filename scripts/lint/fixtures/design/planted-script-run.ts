/** What house/script-run-names-limit must refuse (expected.txt), and what it lets stand. */
export function planted(box: HTMLElement, maybe: Element | null, ms: number) {
  box.animate([{ opacity: 0 }, { opacity: 1 }], ms);
  // It fades.
  maybe?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: ms });
  // CSS can't:
  box.animate(null, ms);
}

export const held = (wide: boolean, ms: number): KeyframeAnimationOptions[] => [
  { duration: ms, fill: "forwards" },
  { duration: ms, fill: "both" as const },
  { duration: ms, fill: wide ? "forwards" : "none" },
];

/** Stands: a run that says what stops CSS, a delay's hold, and a function of the name. */
const animate = (el: Element, _frames: Keyframe[]) => el;
export function stands(box: HTMLElement, from: number, ms: number) {
  animate(box, [{ opacity: 1 }]);
  // CSS can't: it goes on at the hand's own speed.
  box.animate([{ translate: `${from}px` }, { translate: "0px" }], {
    duration: ms,
    fill: "backwards",
  });
}
