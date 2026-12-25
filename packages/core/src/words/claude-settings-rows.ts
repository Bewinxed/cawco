/** What is said of the fleet's rows of Claude Code settings (core harness-config.ts, `claudeSettings`), where they are listed, as one is written and on a machine that holds them. */
import { andList } from "@cawco/providers/names";
import type { SettingsConflict } from "../claude-settings-join";

const quoted = (keys: readonly string[]): string =>
  andList(keys.map((key) => `\`${key}\``));

const them = (keys: readonly string[]): string =>
  keys.length === 1 ? "it" : "them";

/** The end of a sentence on two rows that differ: which one is in force, and why. */
const inForce = ({ by, over, why }: SettingsConflict): string => {
  switch (why) {
    case "last":
      return `${by}'s is in force, as the last by name.`;
    case "stricter":
      return `${by}'s is in force, as the stricter.`;
    case "refused":
      return `${by} refuses it, and ${andList(over)} can't allow it.`;
    default:
      return why satisfies never;
  }
};

const LEFT_OUT = "Claude Code can't read `";

/** Whether `said` is what a machine says of values it left out of a row ({@link claudeSettingsRowsWords.leftOut}): shown whole. */
export const saysLeftOut = (said: string): boolean => said.startsWith(LEFT_OUT);

export const claudeSettingsRowsWords = {
  /** Under more than one row. */
  joined:
    "Rows that reach the same session add up, and none hides another: their lists join, and a rule that refuses wins over one that allows. A single value is the project's, else its area's, else the fleet's, and in one place the last row's by name; a protection one row turns on stays on.",
  /** A setting several rows hold a part of. */
  shared: (key: string, rows: readonly string[]) =>
    `\`${key}\` is set by ${andList(rows)}.`,
  /** Two rows of one place that say different things. */
  conflict: (one: SettingsConflict) =>
    one.why === "refused"
      ? `\`${one.key}\`: ${inForce(one)}`
      : `\`${one.key}\` differs between ${andList([...one.over, one.by])}: ${inForce(one)}`,
  /** Keys Claude Code doesn't document. */
  unknown: (keys: readonly string[]) =>
    `Claude Code's documentation has no ${quoted(keys)}. Kept as written: check the spelling.`,
  /** A row refused as it is written. */
  refused: (keys: readonly string[]) =>
    `Claude Code can't read ${quoted(keys)}: ${keys.length === 1 ? "its value is" : "their values are"} of the wrong kind. Nothing was saved. Fix or remove ${them(keys)}, then save again.`,
  /** Values of a stored row that are left out, on a machine and where the rows are listed. */
  leftOut: (keys: readonly string[]) =>
    `Claude Code can't read ${quoted(keys)}, so sessions run without ${them(keys)}. The rest of the row is in force. Fix or remove ${them(keys)}.`,
};
