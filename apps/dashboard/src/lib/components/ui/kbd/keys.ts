import type { KeySymbolName } from "#lib/icons.js";

/** A key a hint names: the symbol its cap draws, and what it is called. */
export interface KeyName {
  /** Its name, read out in place of the symbol. */
  name: string;
  symbol: KeySymbolName;
}

const COMMAND: KeyName = { symbol: "command", name: "Command" };
const SHIFT: KeyName = { symbol: "shift", name: "Shift" };
const OPTION: KeyName = { symbol: "option", name: "Option" };
const CONTROL: KeyName = { symbol: "control", name: "Control" };
const RETURN: KeyName = { symbol: "return", name: "Return" };
const ESCAPE: KeyName = { symbol: "escape", name: "Escape" };
const DELETE: KeyName = { symbol: "delete", name: "Delete" };
const TAB: KeyName = { symbol: "tab", name: "Tab" };
const UP: KeyName = { symbol: "up", name: "Up Arrow" };
const DOWN: KeyName = { symbol: "down", name: "Down Arrow" };
const LEFT: KeyName = { symbol: "left", name: "Left Arrow" };
const RIGHT: KeyName = { symbol: "right", name: "Right Arrow" };

/**
 * The one place a key's symbol is named: what a caller writes (the symbol,
 * or the modifier's name) to the symbol its cap draws (IconKeySymbol) and the
 * name read out for it. A word key a hint spells out (Esc, Enter, Tab, and
 * a PC keyboard's Ctrl and Alt) is drawn as its word.
 */
const KEYS: Record<string, KeyName> = {
  "⌘": COMMAND,
  Command: COMMAND,
  Cmd: COMMAND,
  "⇧": SHIFT,
  Shift: SHIFT,
  "⌥": OPTION,
  Option: OPTION,
  "⌃": CONTROL,
  Control: CONTROL,
  "↵": RETURN,
  "⏎": RETURN,
  Return: RETURN,
  "⎋": ESCAPE,
  Escape: ESCAPE,
  "⌫": DELETE,
  Backspace: DELETE,
  "⇥": TAB,
  "↑": UP,
  ArrowUp: UP,
  "↓": DOWN,
  ArrowDown: DOWN,
  "←": LEFT,
  ArrowLeft: LEFT,
  "→": RIGHT,
  ArrowRight: RIGHT,
};

/** The key `text` names, when its cap draws a symbol. */
export const keyNamed = (text: string): KeyName | undefined =>
  Object.hasOwn(KEYS, text) ? KEYS[text] : undefined;

const SEPARATOR = /[\s+]+/u;

/**
 * Each key a hint's text names, in order: words apart by a space or a `+`,
 * and a run of symbols one key each, so `⇧⌘N` is three keys, `⌘ K` two and
 * `Ctrl+Enter` two.
 */
export const keysOf = (text: string): string[] =>
  text
    .split(SEPARATOR)
    .filter(Boolean)
    .flatMap((part) => {
      if (keyNamed(part)) {
        return [part];
      }
      const keys: string[] = [];
      let word = "";
      for (const char of part) {
        if (keyNamed(char)) {
          if (word) {
            keys.push(word);
            word = "";
          }
          keys.push(char);
        } else {
          word += char;
        }
      }
      return word ? [...keys, word] : keys;
    });
