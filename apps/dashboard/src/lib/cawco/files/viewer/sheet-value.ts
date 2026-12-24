/**
 * A workbook's cell as its field holds it to edit (SheetView): its formula,
 * else its value as a person would type it, which the hub reads back (hub
 * office-edit.ts `cell_value`): a percentage with its sign, a date as
 * 2026-12-25, a number with no format on it.
 */
import type { XlsxSelectionContextCell } from "@silurus/ooxml/xlsx";

/** Letters in the alphabet a column is counted in. */
const LETTERS = 26;
const LETTER_A = 65;
const DAY_MS = 86_400_000;
/** The day a workbook's first serial counts from (1900's date system, past its 29 February that never was). */
const SERIAL_ZERO = Date.UTC(1899, 11, 30);
/** The last day a workbook can hold, 9999-12-31. */
const SERIAL_LAST = 2_958_465;
const DIGITS = /\d+/gu;
const MONTH_WORD = /\p{L}{3,}/u;

/** A cell's name, from its column (1 is A) and its row: B7. */
export const cellName = (col: number, row: number): string => {
  let at = col;
  let letters = "";
  while (at > 0) {
    const rest = (at - 1) % LETTERS;
    letters = String.fromCharCode(LETTER_A + rest) + letters;
    at = Math.floor((at - 1) / LETTERS);
  }
  return `${letters}${row}`;
};

/**
 * The day the number `serial` stands for, when the cell shows it as one:
 * `shown` says that day's month (in figures or in words) and its day or its
 * year. A price, a week or a plain number shows no such thing. Null for one
 * that is no date.
 */
const dateOf = (serial: number, shown: string): string | null => {
  if (!(serial >= 1 && serial < SERIAL_LAST + 1)) {
    return null;
  }
  const iso = new Date(SERIAL_ZERO + Math.round(serial * DAY_MS)).toISOString();
  const [year = 0, month = 0, day = 0] = iso
    .slice(0, 10)
    .split("-")
    .map(Number);
  const figures = (shown.match(DIGITS) ?? []).map(Number);
  const saysMonth = figures.includes(month) || MONTH_WORD.test(shown);
  const saysYear = figures.includes(year) || figures.includes(year % 100);
  if (!(saysMonth && (saysYear || figures.includes(day)))) {
    return null;
  }
  return Number.isInteger(serial)
    ? iso.slice(0, 10)
    : iso.slice(0, 16).replace("T", " ");
};

/** What a cell's field holds to edit. */
export const editable = (
  held: XlsxSelectionContextCell | undefined
): string => {
  if (!held) {
    return "";
  }
  const { displayText, formula, value, valueType } = held;
  if (formula) {
    return formula.startsWith("=") ? formula : `=${formula}`;
  }
  switch (valueType) {
    case "number": {
      const number = Number(value);
      if (displayText.trim().endsWith("%")) {
        // Fifteen digits are what a workbook keeps of a number.
        return `${Number((number * 100).toPrecision(15))}%`;
      }
      return dateOf(number, displayText) ?? String(number);
    }
    case "bool":
      return value ? "TRUE" : "FALSE";
    case "text":
    case "shared":
      return typeof value === "string" ? value : displayText;
    case "empty":
      return "";
    case "error":
      return displayText;
    default:
      return valueType satisfies never;
  }
};
