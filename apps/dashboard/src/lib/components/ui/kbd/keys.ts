/**
 * A key a hint names: what its cap draws, and what it is called. The cap is
 * the house face's own glyph where Source Sans 3 has one (⌘ ⇧ ⌥ ⌃ ⌫ ⌦ and
 * the arrows, set in `--font-keys` so every font set draws the same), and a
 * word where it has none (Return, Tab, Esc).
 */
export interface KeyName {
  /** What its cap shows: a glyph, or a word. */
  cap: string;
  /** Its name, read out in place of a glyph. */
  name: string;
  /**
   * How far its glyph is raised, in ems, to stand centred on the capitals
   * as a word's letters do: Source Sans 3 draws ⌘ (its ink's centre at 260
   * of 1000) and the arrows (252) below the capitals' centre (328), each
   * measured from the file's outlines at the regular weight. ⌃ stands high
   * by design, as Apple's does, and keeps its place.
   */
  rise?: number;
}

/** The capitals' centre less the glyph's, of the em. */
const COMMAND_RISE = 0.068;
const ARROW_RISE = 0.076;

const COMMAND: KeyName = { cap: "⌘", name: "Command", rise: COMMAND_RISE };
const SHIFT: KeyName = { cap: "⇧", name: "Shift" };
const OPTION: KeyName = { cap: "⌥", name: "Option" };
const CONTROL: KeyName = { cap: "⌃", name: "Control" };
const RETURN: KeyName = { cap: "Return", name: "Return" };
const ESCAPE: KeyName = { cap: "Esc", name: "Escape" };
const DELETE: KeyName = { cap: "⌫", name: "Delete" };
const FORWARD_DELETE: KeyName = { cap: "⌦", name: "Forward Delete" };
const TAB: KeyName = { cap: "Tab", name: "Tab" };
const UP: KeyName = {
  cap: "↑",
  name: "Up Arrow",
  rise: ARROW_RISE,
};
const DOWN: KeyName = {
  cap: "↓",
  name: "Down Arrow",
  rise: ARROW_RISE,
};
const LEFT: KeyName = {
  cap: "←",
  name: "Left Arrow",
  rise: ARROW_RISE,
};
const RIGHT: KeyName = {
  cap: "→",
  name: "Right Arrow",
  rise: ARROW_RISE,
};

/**
 * The one place a key's cap is named: what a caller writes (the symbol, or
 * the key's name) to what its cap draws and the name read out for it. A
 * word key a hint spells out otherwise (Enter, and a PC keyboard's Ctrl and
 * Alt) is drawn as its word.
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
  Esc: ESCAPE,
  Escape: ESCAPE,
  "⌫": DELETE,
  Backspace: DELETE,
  "⌦": FORWARD_DELETE,
  "⇥": TAB,
  Tab: TAB,
  "↑": UP,
  ArrowUp: UP,
  "↓": DOWN,
  ArrowDown: DOWN,
  "←": LEFT,
  ArrowLeft: LEFT,
  "→": RIGHT,
  ArrowRight: RIGHT,
};

/** The key `text` names, when it is one the map above knows. */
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
