/** How a harness's process ended, read off what its keeper reaped (sessiond-client.ts {@link ProcessExit}). */
import { constants as osConstants } from "node:os";
import { lastOutput, OUTPUT_TAIL_KEPT } from "@cawco/core/output-tail";
import { redactText } from "../redaction";
import type { ProcessExit } from "../sessiond-client";

/**
 * The signal a process's end names or encodes, as sessiond reaped it: the signal
 * that ended it, or an exit over 128, a signal it caught and exited on
 * (128 + its number: SIGTERM is 143). Undefined for an exit of its own.
 */
export const signalOfExit = ({
  code,
  signal,
}: ProcessExit): string | undefined => {
  if (signal) {
    return signal;
  }
  if (!(code !== null && code > 128)) {
    return;
  }
  return Object.entries(osConstants.signals).find(
    ([, number]) => number === code - 128
  )?.[0];
};

/**
 * What a process that ended said last on stderr, as its row quotes it: the tail
 * its keeper kept (sessiond server.ts `STDERR_TAIL_BYTES`), its last lines
 * up to {@link OUTPUT_TAIL_KEPT}, on one line, and redacted as everything
 * the agent says is (redaction.ts `redactText`). Undefined when it said
 * nothing there.
 */
export const stderrSaid = (stderr: string | undefined): string | undefined => {
  const lines = (stderr ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const kept: string[] = [];
  let length = 0;
  for (const line of lines.reverse()) {
    if (kept.length > 0 && length + line.length > OUTPUT_TAIL_KEPT) {
      break;
    }
    kept.unshift(line);
    length += line.length + 1;
  }
  const said = lastOutput(kept.join(" "));
  const cut = lines.join(" ").length - said.length;
  if (!said) {
    return undefined;
  }
  return redactText(cut > 0 ? `… (${cut} chars cut) ${said}` : said);
};
