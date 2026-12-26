/** What `${name…}` comes to with an operation on a value the line says (`${name%.sh}`, `${name:1:2}`). */
import { unhandled } from "@cawco/core/unhandled";
import type { ParameterExpansionPart, Word as Written } from "unbash";

const GLOB = /[*?[\\]/u;

/** `value` with `pattern` in it replaced; none where either isn't said, or it is a pattern. */
const replaced = (
  value: string,
  operator: string,
  [pattern, by]: readonly (string | undefined)[]
): string | undefined => {
  if (!pattern || by === undefined || GLOB.test(pattern)) {
    return;
  }
  switch (operator) {
    case "//":
      return value.replaceAll(pattern, () => by);
    case "/#":
      return value.startsWith(pattern)
        ? `${by}${value.slice(pattern.length)}`
        : value;
    case "/%":
      return value.endsWith(pattern)
        ? `${value.slice(0, -pattern.length)}${by}`
        : value;
    default:
      return value.replace(pattern, () => by);
  }
};

/** `value` with `pattern` off its start or its end; none where it isn't said, or is a pattern. */
const without = (
  value: string,
  operator: string,
  pattern: string | undefined
): string | undefined => {
  if (!pattern || GLOB.test(pattern)) {
    return;
  }
  if (operator.startsWith("#")) {
    return value.startsWith(pattern) ? value.slice(pattern.length) : value;
  }
  return value.endsWith(pattern) ? value.slice(0, -pattern.length) : value;
};

/** `value` after `operation`, where every part of it is said and it is no pattern. */
export const operated = (
  value: string,
  operation: ParameterExpansionPart["operation"],
  said: (word: Written | undefined) => string | undefined
): string | undefined => {
  switch (operation?.type) {
    case "CaseModification": {
      const upper = operation.operator.startsWith("^");
      const turn = (text: string) =>
        upper ? text.toUpperCase() : text.toLowerCase();
      return operation.operator.length === 2
        ? turn(value)
        : `${turn(value.slice(0, 1))}${value.slice(1)}`;
    }
    case "Slice": {
      const from = Number(said(operation.offset) ?? Number.NaN);
      const length = operation.length
        ? Number(said(operation.length) ?? Number.NaN)
        : value.length;
      if (Number.isNaN(from) || Number.isNaN(length)) {
        return;
      }
      const start = from < 0 ? value.length + from : from;
      return value.slice(start, length < 0 ? length : start + length);
    }
    case "Replace":
      return replaced(value, operation.operator, [
        said(operation.pattern),
        said(operation.replacement),
      ]);
    case "Remove":
      return without(value, operation.operator, said(operation.operand));
    // What a default gives is read where the variable is (command-line.ts), and
    // the rest is not told.
    case "Default":
    case "Names":
    case "Transform":
    case "Unknown":
    case undefined:
      return;
    default:
      return unhandled("operation", operation);
  }
};
