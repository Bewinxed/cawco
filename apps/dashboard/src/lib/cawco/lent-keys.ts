/**
 * The keys as a conversation's composer lends them to a preview the mouse
 * goes to work in, and as typing takes them back. The focus itself says who
 * has them: lent, it stands on the preview's own region, so the pane hears
 * its keys as after a press on it, and the composer's caret and edge are out.
 *
 * A pane under the pointer hearing the keys is Blender's way, whose editors
 * take the keys of the mouse over them; a field written in keeping them is
 * every design tool's (tldraw's editor and Figma's canvas hear none while a
 * field has the focus). The composer stands between the two: its words are
 * kept where they are, and the next one typed goes on from there.
 */
import { LET_GO } from "@cawco/core/let-go";
import type { Attachment } from "svelte/attachments";
import { on } from "svelte/events";
import { softKeyboard } from "#lib/platform/keyboard.svelte.js";

/** A move this soon after a key in the composer is a hand brushing the mouse, ms: past the gap between two letters of a word. Our call. */
const TYPING_MS = 500;

interface Lent {
  field: HTMLElement;
  /** Ends the watch on who has the focus. */
  over: AbortController;
  /** The composer's selection, each end a live range, so it holds through a word put in from outside. */
  selection: { anchor: Range; focus: Range } | null;
  to: HTMLElement;
}
let lent: Lent | null = null;

/** Each composer's field that lends its keys: when it last heard one, and whether a word is being composed in it. */
const lenders = new Map<Element, { composing: boolean; typedAt: number }>();

/** On a conversation's composer's field: it lends its keys. */
export const lendsKeys: Attachment<HTMLElement> = (field) => {
  const typing = { composing: false, typedAt: Number.NEGATIVE_INFINITY };
  lenders.set(field, typing);
  const heard = (event: Event) => {
    typing.typedAt = performance.now();
    typing.composing =
      event instanceof KeyboardEvent
        ? event.isComposing || event.key === "Dead" || event.key === "Process"
        : event.type !== "compositionend";
  };
  const offs = [
    "keydown",
    "compositionstart",
    "compositionupdate",
    "compositionend",
  ].map((type) => on(field, type, heard, { capture: true, passive: true }));
  return () => {
    lenders.delete(field);
    for (const off of offs) {
      off();
    }
  };
};

const endAt = (node: Node | null, offset: number): Range | null => {
  if (!node) {
    return null;
  }
  const range = document.createRange();
  range.setStart(node, offset);
  return range;
};

/** The selection in `field`, each end held as a range of its own. */
function selectionIn(field: HTMLElement): Lent["selection"] {
  const selection = getSelection();
  const anchor = endAt(
    selection?.anchorNode ?? null,
    selection?.anchorOffset ?? 0
  );
  const focus = endAt(
    selection?.focusNode ?? null,
    selection?.focusOffset ?? 0
  );
  return anchor &&
    focus &&
    field.contains(anchor.startContainer) &&
    field.contains(focus.startContainer)
    ? { anchor, focus }
    : null;
}

function end(): void {
  lent?.over.abort(LET_GO);
  lent = null;
}

/** Whether `to` has the keys a composer lent. */
export const holdsLent = (to: HTMLElement | undefined): boolean =>
  !!to && lent?.to === to && document.activeElement === to;

/**
 * The mouse moved over `to`, a preview's region. The composer lends it the
 * keys while a tool is on there (`working`), unless it was typed in just now,
 * is in the middle of a composed word, or has a menu of its own open; keys
 * lent to another preview come along whatever is on. Anything else that has the
 * focus keeps it, and so does a composer an on-screen keyboard stands under.
 */
export function lendKeys(to: HTMLElement, working: boolean): void {
  const from = document.activeElement;
  if (from === to) {
    return;
  }
  const typing = from && lenders.get(from);
  let next: Pick<Lent, "field" | "selection">;
  if (lent && from === lent.to) {
    next = lent;
  } else if (
    working &&
    typing &&
    from instanceof HTMLElement &&
    from.ariaExpanded !== "true" &&
    !typing.composing &&
    performance.now() - typing.typedAt >= TYPING_MS &&
    !softKeyboard.up
  ) {
    next = { field: from, selection: selectionIn(from) };
  } else {
    return;
  }
  end();
  to.focus({ focusVisible: false, preventScroll: true });
  if (document.activeElement !== to) {
    return;
  }
  const over = new AbortController();
  lent = { field: next.field, over, selection: next.selection, to };
  // Whatever takes the focus since ends it; the window left and come back to doesn't.
  const moved = () => {
    if (document.activeElement !== to) {
      end();
    }
  };
  const options = { capture: true, signal: over.signal } as const;
  document.addEventListener("focusin", moved, options);
  window.addEventListener("blur", moved, options);
}

/**
 * The composer has its keys back, its selection where it stood, with
 * `words` typed there. Called as a key goes down, so what the key types
 * lands in the composer by itself, after them. Whether it took them.
 */
export function takeKeysBack(words: string): boolean {
  if (!lent) {
    return false;
  }
  const { field, selection } = lent;
  field.focus({ preventScroll: true });
  if (document.activeElement !== field) {
    return false;
  }
  end();
  const typing = lenders.get(field);
  if (typing) {
    typing.typedAt = performance.now();
  }
  if (selection) {
    const { anchor, focus } = selection;
    getSelection()?.setBaseAndExtent(
      anchor.startContainer,
      anchor.startOffset,
      focus.startContainer,
      focus.startOffset
    );
  }
  if (words) {
    document.execCommand("insertText", false, words);
  }
  return true;
}
