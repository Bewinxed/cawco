/** What of a word stands before a place in a text, and what after it. */
const WORD_BEFORE = /\S*$/u;
const WORD_AFTER = /^\S*/u;

/** The nearer edge of the word `at` lies in, in `text`; `at` itself between words. */
const wordEdge = (text: string, at: number): number => {
  const before = WORD_BEFORE.exec(text.slice(0, at))?.[0].length ?? 0;
  const after = WORD_AFTER.exec(text.slice(at))?.[0].length ?? 0;
  if (before === 0 || after === 0) {
    return at;
  }
  return before < after ? at - before : at + after;
};

/**
 * The caret put in `field`, which has the focus, where a finger tapped it
 * (`x`, `y`, of the window): at the nearer edge of the tapped word, as iOS
 * puts it. A tap where the field holds no text, or on a browser that can't
 * say what lies there, leaves the caret as it is.
 */
export const caretAt = (field: HTMLElement, x: number, y: number): void => {
  if (
    field instanceof HTMLTextAreaElement ||
    field instanceof HTMLInputElement
  ) {
    const place = document.caretPositionFromPoint?.(x, y);
    // An input of a kind that holds no text (a number, a date) has no selection.
    if (place?.offsetNode === field && field.selectionStart !== null) {
      const at = wordEdge(field.value, place.offset);
      field.setSelectionRange(at, at);
    }
    return;
  }
  const place = document.caretRangeFromPoint?.(x, y);
  if (!(place && field.contains(place.startContainer))) {
    return;
  }
  const { startContainer: node, startOffset: at } = place;
  const held = (node instanceof Element ? node : node.parentElement)?.closest(
    '[contenteditable="false"]'
  );
  if (held && field.contains(held)) {
    // On a chip: after it, since no caret stands in one.
    place.setStartAfter(held);
    getSelection()?.collapse(place.startContainer, place.startOffset);
    return;
  }
  getSelection()?.collapse(
    node,
    node instanceof Text ? wordEdge(node.data, at) : at
  );
};
