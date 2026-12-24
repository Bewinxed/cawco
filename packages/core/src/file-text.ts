/**
 * A file's bytes read as words: what the file viewer (dashboard
 * files/viewer/) and a preview's page of a text file (file-viewer.ts) show
 * of one, so both draw the same files as text and cut a long one alike.
 */

/** The most of a text file that is drawn, bytes. Our call: a long log reads, and the page stays a few MB. */
export const TEXT_MOST = 2 * 1024 * 1024;
/** How much of a file is read to tell text from bytes. */
const SNIFF_BYTES = 8192;
/** The longest a UTF-8 character runs past its first byte. */
const UTF8_TAIL = 3;

/** Whether `bytes` read as UTF-8 words: no NUL, and no byte UTF-8 refuses (a sequence cut at the end aside). */
export function readsAsText(bytes: Uint8Array): boolean {
  const head = bytes.subarray(0, SNIFF_BYTES);
  if (head.includes(0)) {
    return false;
  }
  // A character the read cut in half at its end is no refusal.
  const whole =
    head.length < SNIFF_BYTES
      ? head
      : head.subarray(0, head.length - UTF8_TAIL);
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(whole);
    return true;
  } catch {
    return false;
  }
}

/** The words of `bytes`, a file's first {@link TEXT_MOST} at most: of one that holds `more`, up to its last whole line. */
export function wordsOf(bytes: Uint8Array, more: boolean): string {
  const text = new TextDecoder("utf-8").decode(bytes);
  const end = more ? text.lastIndexOf("\n") : -1;
  return end > 0 ? text.slice(0, end) : text;
}
