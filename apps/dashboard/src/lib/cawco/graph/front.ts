/**
 * What a design's ask names in front: the direction, component or state
 * whose name it holds, as a person writes it, the longest first. The design
 * graph opens on it, and the last build that stands in for the graph draws
 * it (preview/last-drawing.svelte.ts).
 */

/** The one of `named` whose name `ask` holds, the longest; none where it names none of them. */
export const namedIn = <Named extends { name: string }>(
  ask: string,
  named: readonly Named[]
): Named | undefined => {
  const said = ask.toLowerCase();
  let best: Named | undefined;
  for (const one of named) {
    if (
      one.name.length > (best?.name.length ?? 0) &&
      said.includes(one.name.toLowerCase())
    ) {
      best = one;
    }
  }
  return best;
};
