/**
 * A call a harness refused with nobody asked, said to the person in the
 * session's transcript (core harness.ts `CALL_REFUSED`): one line a call,
 * the same on every harness.
 */

import { CALL_REFUSED } from "@cawco/core/harness";
import { isRecord } from "@cawco/core/is-record";
import type { NeutralMessage } from "@cawco/core/session-messages";
import { refusedCallWords } from "@cawco/core/words/refused-calls";

/** The argument that says what a call was about, by the names the harnesses give it, the first a call has. */
const SAYS_WHAT = [
  "command",
  "file_path",
  "filePath",
  "notebook_path",
  "path",
  "Path",
  "url",
  "pattern",
] as const;

const whatOf = (input: unknown): string | undefined =>
  isRecord(input)
    ? SAYS_WHAT.map((name) => input[name]).find(
        (value): value is string => typeof value === "string" && value !== ""
      )
    : undefined;

/** The line for call `id`: the hub keeps it once under its id, so one said again after a restart stands as it did. */
export const refusedCallLine = (
  harness: string,
  id: string,
  call: { readonly input: unknown; readonly name: string } | undefined,
  why: string
): NeutralMessage => ({
  type: "system",
  subtype: CALL_REFUSED,
  uuid: `refused-${id}`,
  timestamp: new Date().toISOString(),
  content: refusedCallWords.line(harness, call?.name, whatOf(call?.input), why),
});
