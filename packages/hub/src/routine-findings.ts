/**
 * What the command of a `tasks` routine prints, read as findings
 * (routines.ts `fileFindings`; tasks.ts `fileFound` files them): a program
 * on a machine puts work on the board with no model in between.
 *
 * - **One finding a line.** A line that parses as a JSON object gives
 *   `title`, and may give `description`, `labels` and `key`; its other
 *   fields are ignored, a stage, a type or a machine among them. Any other
 *   line is a title as it stands. A line with no title is not read, and is
 *   told by its number.
 * - **Its key** names it within its routine: `key`, or its title where it
 *   gives none.
 * - **The words are a program's**: a title, a label and a key are one line
 *   of text with no control characters, and a description stands in a block
 *   it cannot close, after a sentence that says it is from outside
 *   (inbound-event.ts `printedData`).
 */

import { stripVTControlCharacters } from "node:util";
import { isRecord } from "@cawco/core/is-record";
import { checkWords } from "@cawco/core/words/routine-check";
import { z } from "zod";
import { printedData } from "./inbound-event";
import { CHECK_OUTPUT_MAX, cutOutput } from "./routine-check";
import type { FoundTask } from "./tasks";

/** What a command printed on one machine. */
export interface Printed {
  machine: string;
  output: string;
}

/** One finding, as its line gives it. */
interface Finding {
  description: string;
  key: string;
  labels: string[];
  title: string;
}

/** What one machine's output reads as: its findings in order, and the numbers of the lines that did not read. */
export interface Findings {
  found: Finding[];
  unread: number[];
}

/** The line ends a JSON string or a terminal may carry, and what markdown may read as one. */
const LINE_ENDS = /\r\n?|[\v\f\u0085\u2028\u2029]/gu;
const SPACES = /\s+/gu;
/** Every control character but the tab and the line feed. */
const CONTROLS = /[^\P{Cc}\t\n]/gu;

/** A program's text as a file keeps it: no terminal's escapes, one kind of line end, no other control character. */
const plainText = (text: string): string =>
  stripVTControlCharacters(text)
    .replace(LINE_ENDS, "\n")
    .replace(CONTROLS, "")
    .toWellFormed();

/** {@link plainText} on one line, no longer than an output a session is handed. */
const plainLine = (text: string): string =>
  plainText(text).replace(SPACES, " ").trim().slice(0, CHECK_OUTPUT_MAX).trim();

/** A line as a JSON object; undefined for one that is none. */
const objectOf = (line: string): Record<string, unknown> | undefined => {
  if (!line.startsWith("{")) {
    return;
  }
  try {
    const value: unknown = JSON.parse(line);
    return isRecord(value) ? value : undefined;
  } catch {
    // Not JSON: a title that starts with a brace.
  }
};

const lineOf = (value: unknown): string =>
  typeof value === "string" || typeof value === "number"
    ? plainLine(String(value))
    : "";

/** What a label takes in its task's file beside its own words: its quotes, a comma and a space. */
const LABEL_FRAME = '"", '.length;

/** A line's labels, each once, as many as one output a session is handed holds: with its title and description cut to the same, its file is one the folder takes. */
const labelsOf = (given: unknown): string[] => {
  const labels = new Set<string>();
  let room = CHECK_OUTPUT_MAX;
  for (const one of Array.isArray(given) ? given : []) {
    const label = lineOf(one);
    if (!label || labels.has(label)) {
      continue;
    }
    room -= label.length + LABEL_FRAME;
    if (room < 0) {
      break;
    }
    labels.add(label);
  }
  return [...labels];
};

/** One line's finding; undefined for a line that names none. */
const findingOf = (line: string): Finding | undefined => {
  const given = objectOf(line) ?? { title: line };
  const title = lineOf(given.title);
  if (!title) {
    return;
  }
  const { description } = given;
  return {
    title,
    key: lineOf(given.key) || title,
    description:
      typeof description === "string"
        ? cutOutput(plainText(description).trim())
        : "",
    labels: labelsOf(given.labels),
  };
};

/** What a command's stdout reads as, line by line. */
export const findingsIn = (output: string): Findings => {
  const read: Findings = { found: [], unread: [] };
  for (const [index, raw] of output.split("\n").entries()) {
    const line = raw.trim();
    if (!line) {
      continue;
    }
    const finding = findingOf(line);
    if (finding) {
      read.found.push(finding);
    } else {
      read.unread.push(index + 1);
    }
  }
  return read;
};

/** Findings as the tasks to file for them: `routine` a link to the routine, whose command printed them on `machine`. */
export const tasksFor = (
  found: readonly Finding[],
  routine: string,
  machine: string
): FoundTask[] =>
  found.map(({ description, ...finding }) => ({
    ...finding,
    description: `${checkWords.filedFrom(routine, machine)}\n\n${printedData(description)}`,
  }));

const KEPT = z.array(z.object({ machine: z.string(), output: z.string() }));

/** What each machine printed, as the run keeps it (db `task_runs.check_input`) for its retry, and for a hub that stops while it files. */
export const keptOutputs = (printed: readonly Printed[]): string =>
  JSON.stringify(printed);

/** {@link keptOutputs} read back; undefined for an input another target's run kept. */
export const outputsKept = (kept: string): Printed[] | undefined => {
  try {
    return KEPT.safeParse(JSON.parse(kept)).data;
  } catch {
    // Another target's input, which is words: nothing here reads it.
  }
};
