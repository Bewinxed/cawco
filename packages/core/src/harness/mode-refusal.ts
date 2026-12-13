/**
 * Whether a machine's harness takes a permission mode: the one rule the hub
 * refuses a start by (hub launches.ts `modeOf`) and the New Session form
 * holds Start by, so the form never holds a start the hub would take.
 */

import { spawnWords } from "../words/spawn";
import { HARNESS_NAMES } from "./kinds";
import { permissionModeNamed } from "./modes";

/** A mode as a sentence names it: its product name, else as the harness said it. */
const modeName = (mode: string): string => {
  const offered = permissionModeNamed(mode);
  return offered ? spawnWords.modes[offered] : `"${mode}"`;
};

/**
 * Why `machine`'s `harness` cannot run in `mode`, or nothing when it can.
 * `modes` is what the machine reports the harness takes; a machine that has
 * not reported it is taken at its word.
 */
export const modeRefusal = (
  machine: string,
  harness: string,
  mode: string,
  modes: readonly string[] | undefined
): string | undefined => {
  if (!modes || modes.includes(mode)) {
    return undefined;
  }
  const named = HARNESS_NAMES[harness] ?? harness;
  return modes.length === 0
    ? spawnWords.modeNone(named, modeName(mode))
    : spawnWords.modeNotTaken(
        machine,
        named,
        modeName(mode),
        modes.map(modeName).join(", ")
      );
};
