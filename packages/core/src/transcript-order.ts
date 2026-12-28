/**
 * READING A TRANSCRIPT BACK INTO WHAT IS HELD OF IT, one rule for the hub's
 * builder (hub transcript.ts, a read of the machine's store) and a screen's
 * view (dashboard stores/transcripts.svelte.ts, a read of the hub's pages),
 * the main transcript's rows and a subagent's alike.
 *
 * Whoever holds rows can fall behind: frames lost, a hub restarted, a read
 * that failed while the stream went on. From there on rows may be missing,
 * and only after the ones held then ({@link reachesBack}); what the read back
 * brings stands where the conversation has it ({@link inStoredOrder}).
 */
import type { TranscriptBlock } from "./transcript-types";

/**
 * Whether a read goes back to what was held before the gap (`beforeGap`, by
 * id), so that nothing stands between the two: it names a row held then. A
 * row heard since says nothing, as the gap is before it; nor does a send,
 * which a read can name again far from where it was first read (handed over a
 * second time, {@link inStoredOrder}).
 */
export const reachesBack = (
  read: readonly TranscriptBlock[],
  beforeGap: ReadonlySet<string>
): boolean =>
  read.some(
    ({ id, state, type }) =>
      type !== "send.ref" && state === undefined && beforeGap.has(id)
  );

/**
 * THE ORDER OF A TRANSCRIPT READ AGAIN: the stored conversation's. A
 * session's frames and sends are heard as they arrive, which is not always
 * the order they happened in, nor all of them: a machine's agent killed with
 * its link down takes what it had not said with it, and the message that
 * turn read is reported only after the note that resumes it. So every row a
 * read names stands where the read has it, whatever order it was heard in,
 * and the rows it brings stand among them.
 *
 * A held row the read lacks (a turn's end, an interrupt's receipt, a hub
 * line) stays after the row it followed, past what the read brings there
 * that is dated before it (`dateOf`, ms epoch).
 *
 * A read of a window (`complete` false) says nothing of what stands before
 * the first held row it names: those rows came with older windows, and one
 * the window names again (a send handed over a second time) stays where it
 * was first named, as the hub's `TranscriptBuilder.prepend` puts it.
 *
 * `restated` is a held row as the read's word on it leaves it.
 */
export function inStoredOrder<Row extends { id: string }>(
  held: readonly Row[],
  read: readonly Row[],
  {
    complete,
    dateOf,
    restated,
  }: {
    complete: boolean;
    dateOf: (row: Row) => number | undefined;
    restated: (held: Row, read: Row) => Row;
  }
): Row[] {
  const named = new Map(read.map((row) => [row.id, row]));
  const known = new Map(held.map((row) => [row.id, row]));
  const first = complete ? undefined : read.find(({ id }) => known.has(id));
  const opens = first ? held.findIndex(({ id }) => id === first.id) : 0;
  const next = held.slice(0, opens).map((row) => {
    const word = named.get(row.id);
    return word ? restated(row, word) : row;
  });
  const older = new Set(next.map((row) => row.id));
  // The held rows the read lacks, by the row it names that they followed;
  // `waiting` starts as those that followed none.
  const followers = new Map<string, Row[]>();
  let waiting: Row[] = [];
  let run = waiting;
  for (const row of held.slice(opens)) {
    if (named.has(row.id)) {
      run = [];
      followers.set(row.id, run);
    } else {
      run.push(row);
    }
  }
  for (const row of read) {
    if (older.has(row.id)) {
      continue;
    }
    const was = known.get(row.id);
    if (was) {
      next.push(...waiting, restated(was, row));
      waiting = followers.get(row.id) ?? [];
      continue;
    }
    const at = dateOf(row) ?? Number.POSITIVE_INFINITY;
    const later = waiting.findIndex(
      (one) => (dateOf(one) ?? Number.NEGATIVE_INFINITY) > at
    );
    next.push(...waiting.splice(0, later < 0 ? waiting.length : later), row);
  }
  next.push(...waiting);
  return next;
}
