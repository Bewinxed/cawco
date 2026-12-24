/**
 * A PLACE IN A CONVERSATION, AS A LINK, A FIND OR A KEPT VIEW NAMES IT: one of
 * its records, by any id it goes by, or a time in it. The hub reads a page
 * back to it by these rules (transcripts.ts `page`'s `through`) and the
 * dashboard finds its row by the same ones (transcript/open-at.svelte.ts), so
 * a record the hub says it holds is one the dashboard knows.
 */
import type { TranscriptBlock } from "./transcript-types";

/** What a place is told by, of a block or of the message a screen makes of it. */
type Placed = Pick<TranscriptBlock, "id" | "sdkUuid"> & {
  metadata?: { resultRecord?: string };
};

/**
 * Whether `block` is the record `at`: its id, the stored entry's (a send's row
 * carries the hub's id), or, for a call, the record its result came in
 * (`resultRecord`): where an index finds the words of its output.
 */
export const isRecordAt = (block: Placed, at: string): boolean =>
  block.id === at ||
  block.sdkUuid === at ||
  block.metadata?.resultRecord === at;

/** A date and time by its shape, as no record id is. */
const MOMENT = /^\d{4}-\d{2}-\d{2}T/u;

/** Whether `at` names a time (ISO 8601, its date and time) rather than a record. */
export const isMoment = (at: string): boolean => MOMENT.test(at);
