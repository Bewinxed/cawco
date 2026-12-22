/**
 * Whether a story lets the person type beside it, read as its build is
 * (core stage-build.ts `BuiltSize.typable`): a plain field stands on the
 * story's page as a decision page's note stands beside it there, in a
 * shadow root what is typed doesn't leave (core house-edge.ts), and the
 * daemon presses it and types in it through the browser (agent
 * stage-render.ts `typedBeside`). What a story does to it is what it would
 * do to the note, however its listeners stand: one that hears the page's
 * keys in capture and cancels none costs it nothing.
 */
import { keepIn } from "@cawco/core/house-edge";

/** The field, for the daemon to type in and read. */
interface FieldBeside {
  /** Its middle, in the window's px. */
  at: { x: number; y: number };
  /**
   * Whether a paste, a copy, a cut and their keys reach it uncancelled. Told
   * it by the page itself, never made: the machine's own Chromium shares the
   * person's clipboard, which a read neither takes from nor writes.
   */
  clips: () => boolean;
  /** What it holds while the focus is on it; null once the focus is elsewhere. */
  holds: () => string | null;
}

declare global {
  interface Window {
    /** Stands the field on this page (agent in-page/page.ts `fieldBeside`). */
    __cawcoField?: () => FieldBeside;
  }
}

const CLIPS = [
  ["paste", "v"],
  ["copy", "c"],
  ["cut", "x"],
] as const;

/** A field stood over the page, past whatever the story paints. */
function standField(): FieldBeside {
  const edge = document.createElement("div");
  edge.style.cssText =
    "all: initial; position: fixed; inset: 0 auto auto 0; z-index: 2147483647; pointer-events: auto";
  const field = document.createElement("textarea");
  edge.attachShadow({ mode: "open" }).append(field);
  keepIn(edge);
  document.body.append(edge);
  const { height, left, top, width } = field.getBoundingClientRect();
  /** Whether `event`, told to the field, gets to it with nothing cancelling it. */
  const arrives = (event: Event): boolean => {
    let came = false;
    field.addEventListener(
      event.type,
      () => {
        came = true;
      },
      { once: true }
    );
    return field.dispatchEvent(event) && came;
  };
  const how = { bubbles: true, cancelable: true, composed: true };
  return {
    at: { x: left + width / 2, y: top + height / 2 },
    clips: () =>
      CLIPS.every(
        ([type, key]) =>
          arrives(
            new KeyboardEvent("keydown", {
              ...how,
              code: `Key${key.toUpperCase()}`,
              ctrlKey: true,
              key,
            })
          ) &&
          arrives(
            new ClipboardEvent(type, {
              ...how,
              clipboardData: new DataTransfer(),
            })
          )
      ),
    holds: () =>
      edge.shadowRoot?.activeElement === field && document.hasFocus()
        ? field.value
        : null,
  };
}

/** This page can stand the field, from now on. */
export const offerField = (): void => {
  window.__cawcoField = standField;
};
