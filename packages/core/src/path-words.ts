/**
 * A path as a person or an agent reads it and may hand it back: itself, or,
 * where a name in it holds a control character (a line break among them) or
 * bytes that are no UTF-8, as a shell takes it whole, `$'one\ntwo'`. The
 * bytes that are no UTF-8 are lone surrogates in a path (agent text-names.ts
 * `textName`), which nothing shows.
 */

/** What plain text can't show of a path: control characters, and the lone surrogates its bytes past UTF-8 are. */
const UNSHOWN = /[\p{Cc}\u{dc80}-\u{dcff}]/u;
/** What {@link pathWords} writes otherwise, once it quotes. */
const WRITTEN = /[\p{Cc}\u{dc80}-\u{dcff}\\']/gu;
const QUOTED = /^\$'(.*)'$/su;
/** An escape {@link pathWords} writes: `\n`, `\t`, `\r`, `\\`, `\'` or a byte. */
const ESCAPE = /\\(?:x([0-9a-f]{2})|([ntr\\']))/giu;

const NAMED: Readonly<Record<string, string>> = {
  "\n": "\\n",
  "\t": "\\t",
  "\r": "\\r",
  "\\": "\\\\",
  "'": "\\'",
};
const SAID: Readonly<Record<string, string>> = {
  n: "\n",
  t: "\t",
  r: "\r",
  "\\": "\\",
  "'": "'",
};

/** Where a byte that is no UTF-8 stands in a path. */
const LONE_BYTES = 0xdc_00;
/** The first byte that is no ASCII. */
const PAST_ASCII = 0x80;

/** The byte `code` stands for: a control character's own, or the one a lone surrogate is. */
const byteOf = (code: number): string =>
  (code >= LONE_BYTES ? code - LONE_BYTES : code).toString(16).padStart(2, "0");

/** `path` as it is read. */
export const pathWords = (path: string): string =>
  UNSHOWN.test(path)
    ? `$'${path.replace(WRITTEN, (char) => NAMED[char] ?? `\\x${byteOf(char.charCodeAt(0))}`)}'`
    : path;

/** The path `words` name, as {@link pathWords} wrote it; `words` themselves when they are no such writing. */
export const saidPath = (words: string): string => {
  const quoted = QUOTED.exec(words)?.[1];
  return quoted === undefined
    ? words
    : quoted.replace(ESCAPE, (whole, hex?: string, named?: string) => {
        if (named !== undefined) {
          return SAID[named] ?? whole;
        }
        const byte = Number.parseInt(hex ?? "", 16);
        return String.fromCharCode(
          byte < PAST_ASCII ? byte : LONE_BYTES + byte
        );
      });
};

/** How many paths {@link everyName} names before it counts the rest: as many as a landing's report lists (folder-conflict.ts). */
export const NAMED_AT_MOST = 50;

/** `paths` whole, each as it can be handed to a command: the reader may have to act on every one. */
export const everyName = (paths: readonly string[]): string => {
  const more = paths.length - NAMED_AT_MOST;
  const named = paths.slice(0, NAMED_AT_MOST).map(pathWords);
  return `${named.join(", ")}${more > 0 ? ` and ${more} more` : ""}`;
};
