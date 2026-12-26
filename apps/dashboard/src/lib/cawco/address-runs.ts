/** Where a path or an address may break: after one of these, never inside a run. */
const BREAK_AFTER = /(?<=[./&=?])/u;
/** A last run shorter than this joins the run before it, so no line holds a few characters alone. */
const TAIL_MIN = 12;

/**
 * A path, or an address's path and query, as the runs it breaks between: each run ends
 * after a dot, a slash, `&`, `=` or `?`, and a short last run (`k2Jx9` of
 * `state=k2Jx9`, `svelte` of a file's name) is held to the runs before it until it is no orphan.
 */
export function addressRuns(rest: string): string[] {
  const runs = rest.split(BREAK_AFTER).filter((run) => run !== "");
  while (runs.length > 1 && (runs.at(-1)?.length ?? 0) < TAIL_MIN) {
    const tail = runs.pop() ?? "";
    runs[runs.length - 1] += tail;
  }
  return runs;
}
